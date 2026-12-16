//! The phone's line in the machine's `~/.ssh/authorized_keys`.
//!
//! A phone paired by a ticket's code sends its SSH public key along
//! ([`crate::proto::PairRequest::ssh_key`]); the machine adds it as one line
//! that ends in `fireflies-phone <endpoint id>`, the marker [`remove`] finds
//! again at unpair. Nothing else in the file changes: the other lines stay
//! byte for byte, the file keeps its mode (a new file is 600 in a 700
//! folder), and a symlinked file is written where the link points.
//!
//! Only plain key lines go in: a known key type, base64 whose blob names
//! that type, nothing else. A phone cannot add options (`command=`,
//! `from=`) or a second line.

use anyhow::{Context as _, Result, bail};
use std::path::{Path, PathBuf};

/// The comment that marks the lines added here.
pub const MARK: &str = "fireflies-phone";

/// Key types a phone may send.
const TYPES: &[&str] = &[
    "ssh-ed25519",
    "ecdsa-sha2-nistp256",
    "ecdsa-sha2-nistp384",
    "ecdsa-sha2-nistp521",
    "sk-ssh-ed25519@openssh.com",
    "sk-ecdsa-sha2-nistp256@openssh.com",
    "ssh-rsa",
];

/// What [`add`] did.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Added {
    /// A new line.
    Added,
    /// The same line was there already.
    Kept,
    /// This phone's line was there with another key: replaced.
    Replaced,
}

/// `~/.ssh/authorized_keys` of `home`.
pub fn default_file(home: &Path) -> PathBuf {
    home.join(".ssh").join("authorized_keys")
}

/// The line for `key` (type and base64; a comment is dropped) and phone `id`.
pub fn line(key: &str, id: &str) -> Result<String> {
    let (kind, b64) = parse_key(key)?;
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        bail!("not an endpoint id: {id:?}");
    }
    Ok(format!("{kind} {b64} {MARK} {id}"))
}

/// The type and base64 of an OpenSSH public key line, checked.
pub fn parse_key(key: &str) -> Result<(String, String)> {
    use base64::Engine as _;
    if key.contains(['\n', '\r', '\0']) {
        bail!("an SSH public key is one line");
    }
    let mut words = key.split_whitespace();
    let kind = words.next().context("an empty SSH public key")?;
    if !TYPES.contains(&kind) {
        bail!("not an SSH public key type: {kind:?}");
    }
    let b64 = words.next().context("the SSH public key has no key")?;
    let blob = base64::engine::general_purpose::STANDARD.decode(b64).context("the SSH public key is not base64")?;
    let named = blob.get(..4).map(|n| u32::from_be_bytes(n.try_into().unwrap()) as usize).context("the SSH public key is too short")?;
    if blob.get(4..4 + named) != Some(kind.as_bytes()) {
        bail!("the SSH public key's blob is not a {kind} key");
    }
    if blob.len() > 4096 {
        bail!("the SSH public key is too long");
    }
    Ok((kind.into(), b64.into()))
}

/// Whether `line` is phone `id`'s: its last two words are the marker and the id.
fn is_phones(line: &str, id: &str) -> bool {
    let mut words = line.split_whitespace().rev();
    words.next() == Some(id) && words.next() == Some(MARK)
}

/// Puts phone `id`'s `key` into `file` once.
pub fn add(file: &Path, key: &str, id: &str) -> Result<Added> {
    let new = line(key, id)?;
    let (path, old) = read(file)?;
    let Some(old) = old else {
        let dir = path.parent().context("authorized_keys has no folder")?;
        if !dir.exists() {
            std::fs::create_dir_all(dir).with_context(|| format!("making {}", dir.display()))?;
            set_mode(dir, 0o700)?;
        }
        write(&path, format!("{new}\n").as_bytes(), 0o600)?;
        return Ok(Added::Added);
    };
    let lines: Vec<&str> = old.split_inclusive('\n').collect();
    let mine: Vec<usize> = (0..lines.len()).filter(|&i| is_phones(lines[i], id)).collect();
    if mine.len() == 1 && lines[mine[0]].trim_end_matches(['\n', '\r']) == new {
        return Ok(Added::Kept);
    }
    let mut out = String::with_capacity(old.len() + new.len() + 2);
    let mut placed = false;
    for (i, l) in lines.iter().enumerate() {
        if !mine.contains(&i) {
            out.push_str(l);
        } else if !placed {
            out.push_str(&new);
            out.push('\n');
            placed = true;
        }
    }
    if !placed {
        if !out.is_empty() && !out.ends_with('\n') {
            out.push('\n');
        }
        out.push_str(&new);
        out.push('\n');
    }
    write(&path, out.as_bytes(), mode_of(&path)?)?;
    Ok(if mine.is_empty() { Added::Added } else { Added::Replaced })
}

/// Takes phone `id`'s lines out of `file`; whether there were any.
pub fn remove(file: &Path, id: &str) -> Result<bool> {
    let (path, old) = read(file)?;
    let Some(old) = old else { return Ok(false) };
    let kept: String = old.split_inclusive('\n').filter(|l| !is_phones(l, id)).collect();
    if kept.len() == old.len() {
        return Ok(false);
    }
    write(&path, kept.as_bytes(), mode_of(&path)?)?;
    Ok(true)
}

/// Whether `file` has a line of phone `id`.
pub fn has(file: &Path, id: &str) -> bool {
    std::fs::read_to_string(file).is_ok_and(|t| t.lines().any(|l| is_phones(l, id)))
}

/// Where the file really is (a symlink followed) and its text, None when absent.
fn read(file: &Path) -> Result<(PathBuf, Option<String>)> {
    let path = std::fs::canonicalize(file).unwrap_or_else(|_| file.to_path_buf());
    match std::fs::read(&path) {
        Ok(bytes) => Ok((path.clone(), Some(String::from_utf8(bytes).with_context(|| format!("{} is not UTF-8: not changed", path.display()))?))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok((path, None)),
        Err(e) => Err(e).with_context(|| format!("reading {}", path.display())),
    }
}

fn mode_of(path: &Path) -> Result<u32> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        Ok(std::fs::metadata(path).with_context(|| format!("reading {}", path.display()))?.permissions().mode() & 0o7777)
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        Ok(0o600)
    }
}

/// Writes beside and renames over, with `mode`.
fn write(path: &Path, bytes: &[u8], mode: u32) -> Result<()> {
    use std::io::Write as _;
    let name = path.file_name().context("authorized_keys has no name")?.to_string_lossy();
    let tmp = path.with_file_name(format!(".{name}.fireflies-tmp"));
    {
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
        let mut f = opts.open(&tmp).with_context(|| format!("writing {}", tmp.display()))?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    set_mode(&tmp, mode)?;
    std::fs::rename(&tmp, path).with_context(|| format!("writing {}", path.display()))
}

fn set_mode(path: &Path, mode: u32) -> Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).with_context(|| format!("setting the mode of {}", path.display()))?;
    }
    #[cfg(not(unix))]
    let _ = (path, mode);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJ fireflies-phone";
    const OTHER: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI";
    const ID: &str = "4d1c2b6f0a9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d3c";

    #[cfg(unix)]
    fn mode(p: &Path) -> u32 {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::metadata(p).unwrap().permissions().mode() & 0o777
    }

    #[test]
    fn added_once_removed_at_unpair_other_lines_byte_identical() {
        let dir = tempfile::tempdir().unwrap();
        let file = default_file(dir.path());
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        // Other lines as people have them: options, comments, CRLF, no newline at the end.
        let before = "# my keys\r\nfrom=\"10.0.0.0/8\" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI laptop\n\nssh-rsa AAAAB3NzaC1yc2EAAAADAQAB work";
        std::fs::write(&file, before).unwrap();
        #[cfg(unix)]
        set_mode(&file, 0o640).unwrap();
        assert_eq!(add(&file, KEY, ID).unwrap(), Added::Added);
        let after = std::fs::read_to_string(&file).unwrap();
        let line = format!("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJ fireflies-phone {ID}\n");
        assert_eq!(after, format!("{before}\n{line}"), "appended after a newline; the rest as it was");
        assert!(has(&file, ID));
        #[cfg(unix)]
        assert_eq!(mode(&file), 0o640, "the file keeps its mode");
        // Once: pairing again keeps it, a new key replaces it in place.
        assert_eq!(add(&file, KEY, ID).unwrap(), Added::Kept);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), after);
        assert_eq!(add(&file, OTHER, ID).unwrap(), Added::Replaced);
        let replaced = std::fs::read_to_string(&file).unwrap();
        assert_eq!(replaced.matches(MARK).count(), 1);
        assert!(replaced.starts_with(before));
        // Unpair: exactly the lines before it, plus the newline the last line got.
        assert!(remove(&file, ID).unwrap());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), format!("{before}\n"));
        assert!(!remove(&file, ID).unwrap(), "nothing more to take out");
        #[cfg(unix)]
        assert_eq!(mode(&file), 0o640);
    }

    #[test]
    fn another_phones_line_and_a_lookalike_stay() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("authorized_keys");
        let other_id = ID.replace('4', "5");
        add(&file, KEY, ID).unwrap();
        add(&file, OTHER, &other_id).unwrap();
        // Someone's own line that only mentions the marker elsewhere.
        let mut text = std::fs::read_to_string(&file).unwrap();
        text.push_str(&format!("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI fireflies-phone {ID} copy\n"));
        std::fs::write(&file, &text).unwrap();
        assert!(remove(&file, ID).unwrap());
        let left = std::fs::read_to_string(&file).unwrap();
        assert!(left.contains(&other_id));
        assert!(left.contains(&format!("{ID} copy")), "not ours: the id is not its last word");
        assert_eq!(left.lines().count(), 2);
    }

    #[test]
    fn a_new_file_is_private_in_a_private_folder() {
        let dir = tempfile::tempdir().unwrap();
        let file = default_file(dir.path());
        assert_eq!(add(&file, KEY, ID).unwrap(), Added::Added);
        #[cfg(unix)]
        {
            assert_eq!(mode(&file), 0o600);
            assert_eq!(mode(file.parent().unwrap()), 0o700);
        }
        assert!(remove(&file, ID).unwrap());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "");
    }

    #[cfg(unix)]
    #[test]
    fn a_symlinked_file_is_written_where_it_points() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("dotfiles-keys");
        std::fs::write(&real, "ssh-rsa AAAAB3NzaC1yc2EAAAADAQAB me\n").unwrap();
        let link = dir.path().join("authorized_keys");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        add(&link, KEY, ID).unwrap();
        assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink(), "the link stays a link");
        assert!(has(&real, ID));
        remove(&link, ID).unwrap();
        assert_eq!(std::fs::read_to_string(&real).unwrap(), "ssh-rsa AAAAB3NzaC1yc2EAAAADAQAB me\n");
    }

    #[test]
    fn only_plain_key_lines_go_in() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("authorized_keys");
        for bad in [
            "command=\"sh\" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJ",
            "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJ\nssh-rsa AAAA",
            "ssh-ed25519 not-base64!",
            "ssh-ed25519 AAAAB3NzaC1yc2EAAAADAQAB",
            "",
        ] {
            assert!(add(&file, bad, ID).is_err(), "{bad:?}");
        }
        assert!(add(&file, KEY, "../../etc").is_err());
        assert!(!file.exists());
        // The phone's comment is not kept: the marker is the comment.
        assert_eq!(line(KEY, ID).unwrap().split_whitespace().count(), 4);
    }
}
