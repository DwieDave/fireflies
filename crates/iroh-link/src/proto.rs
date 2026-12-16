//! The wire: two ALPNs, the close codes, the pairing exchange.

use serde::{Deserialize, Serialize};

/// One bidirectional stream is one SSH session, piped to the machine's sshd.
pub const SSH_ALPN: &[u8] = b"fireflies/ssh/0";

/// The pairing exchange: one stream, one [`PairRequest`] line, one
/// [`PairReply`] line.
pub const PAIR_ALPN: &[u8] = b"fireflies/pair/0";

/// Connection close codes the machine uses, so the phone can say why.
pub mod close {
    /// The dialing endpoint is not on the machine's paired list.
    pub const NOT_PAIRED: u32 = 0x4e50; // "NP"
    /// It was, and was just removed (`fireflies iroh unpair`).
    pub const UNPAIRED: u32 = 0x5550; // "UP"
    /// The machine's endpoint is shutting down.
    pub const SHUTDOWN: u32 = 0x5344; // "SD"
    /// The pairing exchange is over (either outcome).
    pub const PAIR_DONE: u32 = 0x5044; // "PD"
    /// The machine could not reach its own sshd.
    pub const NO_SSHD: u32 = 0x4e53; // "NS"
}

/// The reason text sent with [`close::NOT_PAIRED`].
pub const NOT_PAIRED_REASON: &str = "this endpoint is not paired with the machine";

/// Longest pairing line either side reads.
pub const MAX_PAIR_LINE: usize = 1024;

/// What the phone sends on [`PAIR_ALPN`].
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct PairRequest {
    /// The one-time code from the ticket, as hex.
    pub code: String,
    /// What the machine's list calls this phone (its device name).
    #[serde(default)]
    pub name: String,
    /// The phone's SSH public key for this machine (`ssh-ed25519 AAAA…`):
    /// the machine puts it into its `~/.ssh/authorized_keys` as one marked
    /// line, so the phone can log in without a step on the machine. Absent
    /// from phones before the one-QR pairing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ssh_key: Option<String>,
}

/// What the machine answers.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct PairReply {
    pub ok: bool,
    /// Why not, when `ok` is false: [`PairError`] as text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<PairError>,
    /// What became of the request's `ssh_key`: `added`, `kept` (the line was
    /// there), or why not (the phone then shows its key line to put there by hand).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ssh_key: Option<String>,
}

/// Why a pairing was refused.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PairError {
    /// No pending code matches (never made, already used, or mistyped).
    UnknownCode,
    /// The code matched but its time was up.
    Expired,
    /// Too many wrong codes lately: wait a minute.
    TooMany,
    /// The request was not readable.
    BadRequest,
}

impl std::fmt::Display for PairError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            PairError::UnknownCode => "the machine does not know this pairing code (already used, or from an older ticket)",
            PairError::Expired => "the pairing code has expired: make a new ticket with `fireflies iroh pair`",
            PairError::TooMany => "too many wrong pairing codes: wait a minute",
            PairError::BadRequest => "the machine could not read the pairing request",
        })
    }
}

impl std::error::Error for PairError {}
