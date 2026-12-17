//! The machine's iroh state, in one folder (`<app home>/iroh`, folder 700,
//! files 600):
//!
//! | file | what |
//! | --- | --- |
//! | `secret.key` | the endpoint's secret key (64 hex digits), made on first use |
//! | `paired.json` | the endpoints let in: `{"version":1,"paired":[{"id","name","added","via"}]}` |
//! | `pending.json` | one-time pairing codes, hashed: `{"version":1,"codes":[{"sha256","expires"}]}` |
//! | `status.json` | what a running `serve` says about itself (pid, id, relay, addresses) |
//! | `serve.lock` | held by the one running `serve` |
//! | `serve.log`, `serve.plist` | a `serve` that Fireflies started: its output, its launchd job (macOS) |
//! | `apns.json` | Developer's APNs key for notifications (`fireflies phone apns`): key id, team id, the key ([`crate::apns`]) |
//! | `notify.json` | what the running sender says about itself ([`crate::notify`]) |
//!
//! Nothing here is made before the first pairing or `serve`: reading the
//! paired list of a fresh install creates no folder.
//!
//! Every change is a read, modify and write under `iroh/.lock` (the CLI and
//! `serve` are separate processes), written to a temp file and renamed over.

use crate::proto::PairError;
use crate::ticket::CODE_LEN;
use anyhow::{Context as _, Result, bail};
use iroh::{EndpointId, SecretKey};
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const VERSION: u32 = 1;

/// How long a starting `serve` waits out a lock held by someone else's
/// passing copy (a fork before its exec) before it decides another `serve` runs.
pub const SERVE_SETTLE: Duration = Duration::from_secs(1);

/// How long [`Store::serving`] lets the lock stay held before it says a `serve` runs.
pub const SERVING_SETTLE: Duration = Duration::from_millis(300);

/// How long a pairing code from `fireflies iroh pair` stays good.
pub const CODE_TTL: Duration = Duration::from_secs(10 * 60);

/// One endpoint on the paired list.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Peer {
    /// The endpoint id (its public key), as iroh prints it.
    pub id: String,
    /// What the phone called itself, or what `pair --name` gave.
    #[serde(default)]
    pub name: String,
    /// When it was added, in seconds since 1970.
    pub added: u64,
    /// `code` (paired by a ticket's code) or `cli` (`fireflies iroh pair <id>`).
    pub via: String,
    /// Which code paired it ([`crate::ticket::code_id`]): a waiting
    /// `fireflies pair` and the window's card look for their own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    /// The authorized_keys file its SSH key went into (taken out at unpair).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_file: Option<String>,
    /// Where its notifications go (`fireflies phone register`, sent by the
    /// phone over its SSH session): kept with the entry, so unpairing drops it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub push: Option<Push>,
}

/// A phone's APNs registration on this machine.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Push {
    /// The APNs device token, lowercase hex.
    pub token: String,
    /// The app's `aps-environment`: `development` (APNs' sandbox) or `production`.
    pub env: String,
    /// The app's bundle id: the APNs topic.
    pub topic: String,
    /// Which events it wants: `all`, `blocked` or `off` ([`crate::notify::Wants`]).
    pub events: String,
    /// What the phone calls this machine (a notification's subtitle).
    #[serde(default)]
    pub machine: String,
    /// When it registered, in seconds since 1970.
    pub at: u64,
}

#[derive(Debug, Serialize, Deserialize, Default)]
pub struct Paired {
    pub version: u32,
    #[serde(default)]
    pub paired: Vec<Peer>,
}

#[derive(Debug, Serialize, Deserialize, Default)]
struct Pending {
    version: u32,
    #[serde(default)]
    codes: Vec<PendingCode>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct PendingCode {
    sha256: String,
    /// Seconds since 1970.
    expires: u64,
}

/// What a running `serve` writes about itself.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Status {
    pub pid: u32,
    pub id: String,
    pub relay: String,
    /// Its address now: the relay URL and direct IPs (iroh's `EndpointAddr`).
    pub addr: iroh::EndpointAddr,
    /// Where accepted streams go.
    pub ssh: String,
    /// Seconds since 1970.
    pub started: u64,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// The machine's iroh folder.
#[derive(Clone, Debug)]
pub struct Store {
    dir: PathBuf,
}

impl Store {
    /// The folder under the app's home (`~/.config/fireflies/app/iroh`).
    pub fn in_app_home(app_home: &Path) -> Store {
        Store { dir: app_home.join("iroh") }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub(crate) fn path(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }

    fn ensure_dir(&self) -> Result<()> {
        std::fs::create_dir_all(&self.dir).with_context(|| format!("making {}", self.dir.display()))?;
        set_mode(&self.dir, 0o700)
    }

    /// Holds the folder's lock while `f` runs.
    pub(crate) fn locked<T>(&self, f: impl FnOnce() -> Result<T>) -> Result<T> {
        self.ensure_dir()?;
        let mut opts = std::fs::OpenOptions::new();
        opts.create(true).truncate(false).write(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
        let lock = opts.open(self.path(".lock")).context("opening the iroh folder's lock")?;
        lock.lock().context("locking the iroh folder")?;
        let out = f();
        let _ = lock.unlock();
        out
    }

    pub(crate) fn read_json<T: for<'de> Deserialize<'de> + Default>(&self, name: &str) -> Result<T> {
        match std::fs::read_to_string(self.path(name)) {
            Ok(text) => serde_json::from_str(&text).with_context(|| format!("reading {}", self.path(name).display())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(T::default()),
            Err(e) => Err(e).with_context(|| format!("reading {}", self.path(name).display())),
        }
    }

    pub(crate) fn write(&self, name: &str, bytes: &[u8]) -> Result<()> {
        self.ensure_dir()?;
        let tmp = self.path(&format!(".{name}.tmp"));
        {
            use std::io::Write as _;
            let mut opts = std::fs::OpenOptions::new();
            opts.write(true).create(true).truncate(true);
            #[cfg(unix)]
            std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
            let mut f = opts.open(&tmp).with_context(|| format!("writing {}", tmp.display()))?;
            f.write_all(bytes)?;
            f.sync_all()?;
        }
        set_mode(&tmp, 0o600)?;
        std::fs::rename(&tmp, self.path(name)).with_context(|| format!("writing {}", self.path(name).display()))
    }

    pub(crate) fn write_json<T: Serialize>(&self, name: &str, value: &T) -> Result<()> {
        let mut text = serde_json::to_string_pretty(value)?;
        text.push('\n');
        self.write(name, text.as_bytes())
    }

    /// The endpoint's secret key, made and saved on first use.
    pub fn secret_key(&self) -> Result<SecretKey> {
        self.locked(|| {
            match std::fs::read_to_string(self.path("secret.key")) {
                Ok(text) => return crate::secret_key_from_text(&text).with_context(|| format!("reading {}", self.path("secret.key").display())),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(e).context("reading the iroh secret key"),
            }
            let key = crate::new_secret_key();
            self.write("secret.key", format!("{}\n", crate::secret_key_to_text(&key)).as_bytes())?;
            Ok(key)
        })
    }

    /// The paired list as it is on disk now.
    pub fn paired(&self) -> Result<Paired> {
        let p: Paired = self.read_json("paired.json")?;
        if p.version > VERSION {
            bail!("{} is version {}, newer than this fireflies reads ({VERSION})", self.path("paired.json").display(), p.version);
        }
        Ok(p)
    }

    /// Whether `id` is on the paired list. Unreadable means no.
    pub fn is_paired(&self, id: &EndpointId) -> bool {
        let id = id.to_string();
        self.paired().map(|p| p.paired.iter().any(|peer| peer.id == id)).unwrap_or(false)
    }

    /// Adds `id` (or renames it, when it is there already).
    pub fn add(&self, id: &EndpointId, name: &str, via: &str) -> Result<Peer> {
        self.add_peer(Peer { id: id.to_string(), name: name.into(), added: now(), via: via.into(), code: None, key_file: None, push: None })
    }

    /// Adds `peer` (or updates its name, code and key file, when its id is there already).
    pub fn add_peer(&self, peer: Peer) -> Result<Peer> {
        let peer = Peer { name: clean_name(&peer.name), ..peer };
        self.locked(|| {
            let mut p = self.paired()?;
            p.version = VERSION;
            match p.paired.iter_mut().find(|q| q.id == peer.id) {
                Some(q) => {
                    q.name = peer.name.clone();
                    q.code = peer.code.clone().or(q.code.take());
                    q.key_file = peer.key_file.clone().or(q.key_file.take());
                }
                None => p.paired.push(peer.clone()),
            }
            self.write_json("paired.json", &p)?;
            Ok(peer)
        })
    }

    /// Removes the endpoints whose id starts with `which` (at least 6
    /// characters) or whose name is `which`; returns them.
    pub fn remove(&self, which: &str) -> Result<Vec<Peer>> {
        let which = which.trim();
        self.locked(|| {
            let mut p = self.paired()?;
            let hit = |q: &Peer| q.name == which || (which.len() >= 6 && q.id.starts_with(which));
            let gone: Vec<Peer> = p.paired.iter().filter(|q| hit(q)).cloned().collect();
            if gone.len() > 1 && !gone.iter().all(|q| q.name == which) {
                bail!("{which:?} matches {} paired endpoints: give more of the id", gone.len());
            }
            p.paired.retain(|q| !hit(q));
            p.version = VERSION;
            self.write_json("paired.json", &p)?;
            Ok(gone)
        })
    }

    /// Sets (or with None, drops) the push registration of paired endpoint
    /// `id`; false when `id` is not on the paired list.
    pub fn set_push(&self, id: &str, push: Option<Push>) -> Result<bool> {
        self.locked(|| {
            let mut p = self.paired()?;
            let Some(q) = p.paired.iter_mut().find(|q| q.id == id) else { return Ok(false) };
            if q.push == push {
                return Ok(true);
            }
            q.push = push;
            p.version = VERSION;
            self.write_json("paired.json", &p)?;
            Ok(true)
        })
    }

    /// Drops endpoint `id`'s push registration if it still holds `token`
    /// (Apple said the token is gone; a newer one stays).
    pub fn drop_push(&self, id: &str, token: &str) -> Result<bool> {
        self.locked(|| {
            let mut p = self.paired()?;
            let Some(q) = p.paired.iter_mut().find(|q| q.id == id && q.push.as_ref().is_some_and(|x| x.token == token)) else { return Ok(false) };
            q.push = None;
            self.write_json("paired.json", &p)?;
            Ok(true)
        })
    }

    /// A new one-time pairing code, good for `ttl`; its hash is kept.
    pub fn new_code(&self, ttl: Duration) -> Result<[u8; CODE_LEN]> {
        let mut code = [0u8; CODE_LEN];
        getrandom::fill(&mut code).map_err(|e| anyhow::anyhow!("the system's randomness: {e}"))?;
        self.locked(|| {
            let mut p: Pending = self.read_json("pending.json")?;
            let now = now();
            p.version = VERSION;
            p.codes.retain(|c| c.expires > now);
            p.codes.push(PendingCode { sha256: digest(&code), expires: now + ttl.as_secs() });
            self.write_json("pending.json", &p)?;
            Ok(code)
        })
    }

    /// Uses up `code`: Ok if it was pending and in time. A used or expired
    /// code is gone afterwards either way.
    pub fn take_code(&self, code: &[u8]) -> Result<(), PairError> {
        let wanted = digest(code);
        self.locked(|| {
            let mut p: Pending = self.read_json("pending.json")?;
            let now = now();
            let found = p.codes.iter().position(|c| same(c.sha256.as_bytes(), wanted.as_bytes()));
            let outcome = match found {
                Some(i) if p.codes[i].expires > now => Ok(()),
                Some(_) => Err(PairError::Expired),
                None => Err(PairError::UnknownCode),
            };
            if let Some(i) = found {
                p.codes.remove(i);
            }
            p.codes.retain(|c| c.expires > now);
            self.write_json("pending.json", &p)?;
            Ok(outcome)
        })
        .unwrap_or(Err(PairError::UnknownCode))
    }

    /// Drops the pending code whose id ([`crate::ticket::code_id`]) is
    /// `code_id`: the pairing was closed before a phone used it.
    pub fn cancel_code(&self, code_id: &str) -> Result<bool> {
        if code_id.len() < 8 || !self.dir.exists() {
            return Ok(false);
        }
        self.locked(|| {
            let mut p: Pending = self.read_json("pending.json")?;
            let before = p.codes.len();
            p.codes.retain(|c| !c.sha256.starts_with(code_id));
            let gone = p.codes.len() != before;
            if gone {
                self.write_json("pending.json", &p)?;
            }
            Ok(gone)
        })
    }

    /// The paired entry that code `code_id` let in, if one has.
    pub fn paired_by(&self, code_id: &str) -> Option<Peer> {
        self.paired().ok()?.paired.into_iter().find(|q| q.code.as_deref() == Some(code_id))
    }

    /// Takes the lock only one `serve` holds while it runs: None when another
    /// has it. "Has it" means held throughout [`SERVE_SETTLE`]: a process that
    /// forks while some thread of it holds this lock (even for a moment, as
    /// [`Store::serving`] does) hands the child a copy of the descriptor, and
    /// with it the flock, until the child's exec closes it. Such a copy is
    /// gone within milliseconds; a running `serve` holds the lock for good.
    pub fn serve_lock(&self) -> Result<Option<std::fs::File>> {
        self.ensure_dir()?;
        self.lock_within(SERVE_SETTLE)
    }

    fn lock_within(&self, settle: Duration) -> Result<Option<std::fs::File>> {
        let mut opts = std::fs::OpenOptions::new();
        opts.create(true).truncate(false).write(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut opts, 0o600);
        let lock = opts.open(self.path("serve.lock")).context("opening serve.lock")?;
        let until = std::time::Instant::now() + settle;
        loop {
            match lock.try_lock() {
                Ok(()) => return Ok(Some(lock)),
                Err(std::fs::TryLockError::WouldBlock) if std::time::Instant::now() < until => std::thread::sleep(Duration::from_millis(20)),
                Err(std::fs::TryLockError::WouldBlock) => return Ok(None),
                Err(std::fs::TryLockError::Error(e)) => return Err(e).context("locking serve.lock"),
            }
        }
    }

    /// Whether a `serve` runs on this folder now: its lock stays held through
    /// [`SERVING_SETTLE`] (a fork's passing copy of someone's check does not
    /// count; see [`Store::serve_lock`]). Makes nothing on a fresh install.
    pub fn serving(&self) -> bool {
        if !self.path("serve.lock").exists() {
            return false;
        }
        matches!(self.lock_within(SERVING_SETTLE), Ok(None))
    }

    /// Whether any phone is paired (a fresh install: no, and no folder made).
    pub fn any_paired(&self) -> bool {
        self.paired().is_ok_and(|p| !p.paired.is_empty())
    }

    /// Codes still pending (not used, not expired).
    pub fn pending_codes(&self) -> usize {
        let now = now();
        self.read_json::<Pending>("pending.json").map(|p| p.codes.iter().filter(|c| c.expires > now).count()).unwrap_or(0)
    }

    pub fn write_status(&self, status: &Status) -> Result<()> {
        self.write_json("status.json", status)
    }

    pub fn clear_status(&self, pid: u32) {
        if self.status_file().is_some_and(|s| s.pid == pid) {
            let _ = std::fs::remove_file(self.path("status.json"));
        }
    }

    pub fn status_file(&self) -> Option<Status> {
        let text = std::fs::read_to_string(self.path("status.json")).ok()?;
        serde_json::from_str(&text).ok()
    }

    /// The running `serve`'s status: None when none runs (a stale file of
    /// a process that is gone counts as none).
    pub fn status(&self) -> Option<Status> {
        self.status_file().filter(|s| alive(s.pid))
    }
}

fn clean_name(name: &str) -> String {
    name.chars().filter(|c| !c.is_control()).take(64).collect::<String>().trim().to_string()
}

fn digest(code: &[u8]) -> String {
    crate::hex(&Sha256::digest(code))
}

/// Equal, in time that does not depend on where they differ.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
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

/// Whether process `pid` exists.
pub fn alive(pid: u32) -> bool {
    #[cfg(unix)]
    {
        // Signal 0: only the existence (and permission) check.
        let r = unsafe { libc::kill(pid as libc::pid_t, 0) };
        r == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
    }
    #[cfg(not(unix))]
    {
        let _ = pid;
        true
    }
}

/// `2026-12-15 14:03` (UTC) for seconds since 1970.
pub fn date(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let (h, m) = ((secs % 86_400) / 3600, (secs % 3600) / 60);
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(mo <= 2);
    format!("{y:04}-{mo:02}-{d:02} {h:02}:{m:02} UTC")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::in_app_home(dir.path());
        (dir, s)
    }

    #[cfg(unix)]
    fn mode(p: &Path) -> u32 {
        use std::os::unix::fs::PermissionsExt as _;
        std::fs::metadata(p).unwrap().permissions().mode() & 0o777
    }

    #[test]
    fn the_secret_key_is_made_once_and_kept_private() {
        let (_d, s) = store();
        let a = s.secret_key().unwrap();
        let b = s.secret_key().unwrap();
        assert_eq!(a.public(), b.public());
        #[cfg(unix)]
        {
            assert_eq!(mode(s.dir()), 0o700);
            assert_eq!(mode(&s.dir().join("secret.key")), 0o600);
        }
    }

    #[test]
    fn the_paired_list_adds_renames_and_removes() {
        let (_d, s) = store();
        let a = crate::new_secret_key().public();
        let b = crate::new_secret_key().public();
        assert!(!s.is_paired(&a));
        s.add(&a, "phone\u{7}", "code").unwrap();
        s.add(&b, "tablet", "cli").unwrap();
        assert!(s.is_paired(&a) && s.is_paired(&b));
        s.add(&a, "iPhone", "code").unwrap();
        let p = s.paired().unwrap();
        assert_eq!(p.version, VERSION);
        assert_eq!(p.paired.len(), 2);
        assert_eq!(p.paired[0].name, "iPhone");
        #[cfg(unix)]
        assert_eq!(mode(&s.dir().join("paired.json")), 0o600);
        // By name, and by a long enough start of the id.
        assert_eq!(s.remove("tablet").unwrap().len(), 1);
        assert!(!s.is_paired(&b));
        assert!(s.remove("ab").unwrap().is_empty(), "too short to match an id");
        assert_eq!(s.remove(&a.to_string()[..8]).unwrap().len(), 1);
        assert!(s.paired().unwrap().paired.is_empty());
    }

    #[test]
    fn a_newer_list_is_not_read_as_empty_and_counts_as_not_paired() {
        let (_d, s) = store();
        let a = crate::new_secret_key().public();
        s.add(&a, "x", "cli").unwrap();
        let path = s.dir().join("paired.json");
        let text = std::fs::read_to_string(&path).unwrap().replace("\"version\": 1", "\"version\": 9");
        std::fs::write(&path, text).unwrap();
        assert!(s.paired().is_err());
        assert!(!s.is_paired(&a));
        assert!(s.add(&a, "y", "cli").is_err(), "never overwrites a newer file");
    }

    #[test]
    fn a_code_works_once_and_only_in_time() {
        let (_d, s) = store();
        let code = s.new_code(CODE_TTL).unwrap();
        assert_eq!(s.pending_codes(), 1);
        let text = std::fs::read_to_string(s.dir().join("pending.json")).unwrap();
        assert!(!text.contains(&crate::hex(&code)), "only the hash is stored");
        assert_eq!(s.take_code(&[0; CODE_LEN]), Err(PairError::UnknownCode));
        assert_eq!(s.take_code(&code), Ok(()));
        assert_eq!(s.take_code(&code), Err(PairError::UnknownCode), "single use");
        let old = s.new_code(Duration::ZERO).unwrap();
        assert_eq!(s.take_code(&old), Err(PairError::Expired));
        assert_eq!(s.take_code(&old), Err(PairError::UnknownCode));
        assert_eq!(s.pending_codes(), 0);
    }

    #[test]
    fn status_of_a_gone_process_is_none() {
        let (_d, s) = store();
        let id = crate::new_secret_key().public();
        let st = Status { pid: std::process::id(), id: id.to_string(), relay: "off".into(), addr: iroh::EndpointAddr::new(id), ssh: "127.0.0.1:22".into(), started: now() };
        s.write_status(&st).unwrap();
        assert_eq!(s.status(), Some(st.clone()));
        s.write_status(&Status { pid: 999_999_999, ..st.clone() }).unwrap();
        assert_eq!(s.status(), None);
        s.write_status(&st).unwrap();
        s.clear_status(st.pid);
        assert_eq!(s.status(), None);
    }

    #[test]
    fn dates() {
        assert_eq!(date(0), "1970-01-01 00:00 UTC");
        assert_eq!(date(1_797_343_380), "2026-12-15 14:03 UTC");
    }
}
