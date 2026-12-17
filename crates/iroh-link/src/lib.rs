//! Reaching a machine's sshd over iroh, for the Fireflies phone app.
//!
//! The machine runs an iroh endpoint (`fireflies iroh serve`) that does one
//! thing: it pipes each bidirectional stream of a paired endpoint to the
//! machine's own sshd on loopback. It never runs a command or gives a shell
//! itself; SSH's key login and the phone's pinned host key stay in force on
//! top. The phone dials that endpoint by its id and runs its SSH session
//! over the stream.
//!
//! What both sides need lives here once:
//! - [`proto`]: the ALPNs, the close codes, the pairing messages;
//! - [`ticket`]: how a machine's address (and a one-time pairing code)
//!   travels to the phone as text;
//! - [`relay`]: the relay setting (n0's public relays, a self-hosted one, or none);
//! - [`store`]: the machine's paired list and pending codes (feature `machine`);
//! - [`machine`]: the endpoint that serves, and [`cli`]: `fireflies iroh` (feature `machine`);
//! - [`pairing`]: the one-QR pairing (`fireflies pair`, the window's card),
//!   [`launch`]: starting `serve` so it outlives its starter, [`authorized`]:
//!   the phone's line in `~/.ssh/authorized_keys` (feature `machine`);
//! - [`notify`]: the sender of the phone's notifications, run inside
//!   `serve`, [`apns`]: Apple's push service, [`phone_cli`]: `fireflies
//!   phone` (feature `machine`);
//! - [`phone`]: dialing and pairing (feature `phone`).
//!
//! docs/iroh.md has the design, the threat model and how to turn it on.

pub mod proto;
pub mod relay;
pub mod ticket;

#[cfg(feature = "machine")]
pub mod store;

#[cfg(feature = "machine")]
pub mod machine;

#[cfg(feature = "machine")]
pub mod cli;

#[cfg(feature = "machine")]
pub mod authorized;

#[cfg(feature = "machine")]
pub mod launch;

#[cfg(feature = "machine")]
pub mod pairing;

#[cfg(feature = "machine")]
pub mod apns;

#[cfg(feature = "machine")]
pub mod notify;

#[cfg(feature = "machine")]
pub mod phone_cli;

#[cfg(feature = "phone")]
pub mod phone;

pub use iroh::{EndpointAddr, EndpointId, SecretKey};
pub use relay::Relay;
pub use ticket::Ticket;

/// A new secret key from the system's randomness.
pub fn new_secret_key() -> SecretKey {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("the system's randomness");
    SecretKey::from_bytes(&bytes)
}

/// A secret key as text (64 hex digits), for a file or the Keychain.
pub fn secret_key_to_text(key: &SecretKey) -> String {
    hex(&key.to_bytes())
}

/// A secret key from its text ([`secret_key_to_text`]).
pub fn secret_key_from_text(text: &str) -> anyhow::Result<SecretKey> {
    let bytes = unhex(text.trim()).ok_or_else(|| anyhow::anyhow!("a secret key is 64 hex digits"))?;
    let bytes: [u8; 32] = bytes.try_into().map_err(|_| anyhow::anyhow!("a secret key is 64 hex digits"))?;
    Ok(SecretKey::from_bytes(&bytes))
}

/// The path a connection runs on now: `direct`, `relay`, or `none` (no
/// path selected: it is looking for one).
pub fn path_kind(conn: &iroh::endpoint::Connection) -> &'static str {
    let paths = conn.paths();
    match paths.iter().find(|p| p.is_selected()) {
        Some(p) if p.is_relay() => "relay",
        Some(_) => "direct",
        None => "none",
    }
}

/// An endpoint id shortened for screens and logs: its first 10 characters.
pub fn short_id(id: &EndpointId) -> String {
    id.to_string().chars().take(10).collect()
}

/// [`short_id`] of an id kept as text.
pub fn short_id_text(id: &str) -> String {
    id.chars().take(10).collect()
}

/// An endpoint id from its text (as `fireflies iroh status` and the phone print it).
pub fn parse_id(text: &str) -> anyhow::Result<EndpointId> {
    text.trim().parse().map_err(|e| anyhow::anyhow!("{:?} is not an endpoint id: {e}", text.trim()))
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub(crate) fn unhex(text: &str) -> Option<Vec<u8>> {
    if text.len() % 2 != 0 || !text.is_ascii() {
        return None;
    }
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_secret_key_survives_its_text() {
        let key = new_secret_key();
        let back = secret_key_from_text(&secret_key_to_text(&key)).unwrap();
        assert_eq!(back.public(), key.public());
        assert!(secret_key_from_text("abc").is_err());
        assert!(secret_key_from_text(&"zz".repeat(32)).is_err());
    }

    #[test]
    fn an_id_survives_its_text() {
        let id = new_secret_key().public();
        assert_eq!(parse_id(&format!(" {id}\n")).unwrap(), id);
        assert!(parse_id("nope").is_err());
        assert_eq!(short_id(&id).len(), 10);
    }
}
