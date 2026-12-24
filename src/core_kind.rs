//! The two cores Fireflies works with, herdr-core and fireflies-core, and
//! everything that differs between them. Which one runs is found out from its
//! `--version` (core_bin.rs); nothing else in the app asks "is this ffc?".

#[derive(Debug, PartialEq)]
pub struct CoreKind {
    /// Its command, and the first word of its `--version`.
    pub command: &'static str,
    /// Its long name: what people read, its other binary, and its folder under
    /// `~/.config`, `~/.local/state` and `~/.local/share`.
    pub name: &'static str,
    /// Its macOS bundle.
    pub bundle: &'static str,
    /// What its environment variables start with.
    pub env: &'static str,
    /// The TERM_PROGRAM it takes for this app's and answers for (as ghostty):
    /// any other word reaches the program as it is.
    pub term_program: &'static str,
    /// Who installs and updates it when Fireflies must not, as Settings says it
    /// ("Managed by …"). None: Fireflies does, from Herdr's releases.
    pub managed: Option<&'static str>,
}

pub static HC: CoreKind = CoreKind {
    command: "hc",
    name: "herdr-core",
    bundle: "Herdr Core.app",
    env: "HC_",
    term_program: "herdr",
    managed: None,
};

pub static FFC: CoreKind = CoreKind {
    command: "ffc",
    name: "fireflies-core",
    bundle: "Fireflies Core.app",
    env: "FF_",
    term_program: "fireflies",
    // It has no releases yet.
    managed: Some("its own builds"),
};

/// Every core a binary may turn out to be; a terminal's variables are read in this order.
pub static KNOWN: [&CoreKind; 2] = [&FFC, &HC];

/// The cores looked for when settings.json names none, the preferred one first.
pub static SEARCH: &[&CoreKind] = &[&FFC, &HC];

/// The one Fireflies can install, so the one it speaks of while there is none.
pub static OFFERED: &CoreKind = &HC;

impl CoreKind {
    /// Its variable `name`: `HC_SESSION`, `FF_SESSION`.
    pub fn var(&self, name: &str) -> String {
        format!("{}{name}", self.env)
    }

    /// The core that says `version` (`hc 0.1.23`), if it is one.
    pub fn of(version: &str) -> Option<&'static CoreKind> {
        let word = version.split_once(' ')?.0;
        KNOWN.into_iter().find(|k| k.command == word)
    }
}

/// `0.1.23` from `hc 0.1.23`; a bare number stays.
pub fn bare_version(version: &str) -> &str {
    let version = version.trim();
    CoreKind::of(version).map_or(version, |k| version[k.command.len()..].trim_start())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_core_is_known_by_the_whole_first_word_of_its_version() {
        assert_eq!(CoreKind::of("hc 0.1.23"), Some(&HC));
        assert_eq!(CoreKind::of("ffc 0.1.23"), Some(&FFC));
        for other in ["", "hc", "hcx 1", "ff 1.0", "herbstclient 0.9", "0.1.23"] {
            assert_eq!(CoreKind::of(other), None, "{other:?}");
        }
        for v in ["hc 0.1.23\n", "ffc 0.1.23", "0.1.23"] {
            assert_eq!(bare_version(v), "0.1.23");
        }
        assert_eq!((HC.var("SESSION"), FFC.var("SESSION")), ("HC_SESSION".into(), "FF_SESSION".into()));
    }
}
