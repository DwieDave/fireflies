//! The ticket: a machine's iroh address as text the phone takes in once,
//! with the machine's user name and, for pairing, a one-time code.
//!
//! Text: `fireflies` and lowercase base32 of a postcard record, the same
//! scheme as iroh-tickets' `endpoint…` tickets, with our own kind so the two
//! are never mistaken for each other. The wire record is versioned by an enum:
//! V1 (feature l's first cut) is the iroh address, the user and the code; V2
//! (the one-QR pairing) adds the machine's LAN ssh route and its sshd's host
//! key. A ticket without a LAN route is still written as V1, so phones that
//! read only V1 keep reading `fireflies iroh ticket`. Both are read.
//!
//! In a QR code the text goes upper case ([`Ticket::qr_text`]): base32 in
//! capitals is QR's alphanumeric mode, 5.5 bits a character in place of 8.

use iroh::EndpointAddr;
use iroh_tickets::ParseError;
use serde::{Deserialize, Serialize};
use std::net::IpAddr;

/// Bytes in a pairing code.
pub const CODE_LEN: usize = 16;

/// The most LAN addresses a ticket carries (the QR stays small).
pub const MAX_LAN_ADDRS: usize = 4;

/// How the phone reaches the machine's sshd on the same network, before iroh.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SshRoute {
    /// sshd's TCP port.
    pub port: u16,
    /// The machine's `.local` name (Bonjour), which outlives a DHCP change.
    pub host: Option<String>,
    /// Its LAN addresses when the ticket was made.
    pub addrs: Vec<IpAddr>,
    /// The sshd's ed25519 host key (32 bytes): the phone pins it without
    /// asking, since the QR came from the machine itself.
    pub host_key: Option<[u8; 32]>,
}

impl SshRoute {
    /// The host key as an OpenSSH public key line (`ssh-ed25519 AAAA…`).
    pub fn host_key_line(&self) -> Option<String> {
        self.host_key.map(|k| ed25519_line(&k))
    }

    /// Where the phone dials first: the `.local` name, else the first address.
    pub fn first_host(&self) -> Option<String> {
        self.host.clone().or_else(|| self.addrs.first().map(IpAddr::to_string))
    }
}

/// An ed25519 public key as an OpenSSH line, without a comment.
pub fn ed25519_line(key: &[u8; 32]) -> String {
    use base64::Engine as _;
    let mut blob = Vec::with_capacity(51);
    blob.extend_from_slice(&11u32.to_be_bytes());
    blob.extend_from_slice(b"ssh-ed25519");
    blob.extend_from_slice(&32u32.to_be_bytes());
    blob.extend_from_slice(key);
    format!("ssh-ed25519 {}", base64::engine::general_purpose::STANDARD.encode(blob))
}

/// The 32 key bytes of an OpenSSH `ssh-ed25519 AAAA…` line (a comment may follow).
pub fn ed25519_of_line(line: &str) -> Option<[u8; 32]> {
    use base64::Engine as _;
    let mut words = line.split_whitespace();
    if words.next()? != "ssh-ed25519" {
        return None;
    }
    let blob = base64::engine::general_purpose::STANDARD.decode(words.next()?).ok()?;
    let rest = blob.strip_prefix(&[0, 0, 0, 11][..])?.strip_prefix(&b"ssh-ed25519"[..])?.strip_prefix(&[0, 0, 0, 32][..])?;
    rest.try_into().ok()
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ticket {
    /// The machine's endpoint: its id, and the relay and IP addresses it had
    /// when the ticket was made.
    pub addr: EndpointAddr,
    /// The machine's user name (a hint for the phone's form: SSH logs in as it).
    pub user: Option<String>,
    /// A one-time pairing code (`fireflies iroh pair`), absent in an
    /// address-only ticket (`fireflies iroh ticket`).
    pub code: Option<[u8; CODE_LEN]>,
    /// The machine's sshd on its LAN (V2): tried first, iroh second.
    pub ssh: Option<SshRoute>,
}

#[derive(Serialize, Deserialize)]
enum Wire {
    V1 { addr: EndpointAddr, user: Option<String>, code: Option<[u8; CODE_LEN]> },
    V2 { addr: EndpointAddr, user: Option<String>, code: Option<[u8; CODE_LEN]>, ssh: SshRoute },
}

impl iroh_tickets::Ticket for Ticket {
    const KIND: &'static str = "fireflies";

    fn encode_bytes(&self) -> Vec<u8> {
        let (addr, user, code) = (self.addr.clone(), self.user.clone(), self.code);
        let wire = match self.ssh.clone() {
            None => Wire::V1 { addr, user, code },
            Some(ssh) => Wire::V2 { addr, user, code, ssh },
        };
        postcard::to_stdvec(&wire).expect("a ticket always encodes")
    }

    fn decode_bytes(bytes: &[u8]) -> Result<Self, ParseError> {
        Ok(match postcard::from_bytes(bytes)? {
            Wire::V1 { addr, user, code } => Ticket { addr, user, code, ssh: None },
            Wire::V2 { addr, user, code, ssh } => Ticket { addr, user, code, ssh: Some(ssh) },
        })
    }
}

impl Ticket {
    /// The ticket as text.
    pub fn encode(&self) -> String {
        iroh_tickets::Ticket::encode_string(self)
    }

    /// A ticket from text, forgiving what a paste brings along: spaces,
    /// line breaks, a `fireflies iroh` prefix, upper case.
    pub fn decode(text: &str) -> anyhow::Result<Ticket> {
        let clean: String = text.chars().filter(|c| !c.is_whitespace()).collect::<String>().to_ascii_lowercase();
        let start = clean.find("fireflies").ok_or_else(|| anyhow::anyhow!("not a fireflies ticket: it starts with `fireflies`"))?;
        // Skip a leading `fireflies iroh pair` and the like: the ticket is
        // the last word starting with the kind.
        let start = clean.rfind("fireflies").filter(|&i| i >= start).unwrap_or(start);
        <Ticket as iroh_tickets::Ticket>::decode_string(&clean[start..]).map_err(|e| anyhow::anyhow!("not a readable fireflies ticket: {e}"))
    }

    /// The text for a QR code: the same ticket in capitals (alphanumeric mode).
    pub fn qr_text(&self) -> String {
        self.encode().to_ascii_uppercase()
    }

    /// The pairing code as hex (what the phone sends).
    pub fn code_hex(&self) -> Option<String> {
        self.code.map(|c| crate::hex(&c))
    }
}

/// A pairing code from its hex.
pub fn code_from_hex(text: &str) -> Option<[u8; CODE_LEN]> {
    crate::unhex(text)?.try_into().ok()
}

/// A short public name for a pairing code: the first 8 hex digits of its
/// SHA-256 (what the paired list records, so a waiting `fireflies pair` and
/// the window's card know which phone their code let in).
pub fn code_id(code: &[u8]) -> String {
    use sha2::Digest as _;
    crate::hex(&sha2::Sha256::digest(code)[..4])
}

/// [`tests::an_old_v1_ticket_still_reads`]'s ticket.
#[cfg(test)]
const V1_VECTOR: &str = "firefliesacfiry65oqe7dfp5klns2pf2lvzmuzyjx4ozieq36n2iqanub5xvyaibab7qaaab2eraca3emv3acbyha4dqobyha4dqobyha4dqoby";

#[cfg(test)]
mod tests {
    use super::*;
    use iroh::TransportAddr;

    fn addr() -> EndpointAddr {
        let id = crate::new_secret_key().public();
        let mut a = EndpointAddr::new(id);
        a.addrs.insert(TransportAddr::Ip("127.0.0.1:4433".parse().unwrap()));
        a.addrs.insert(TransportAddr::Relay("https://relay.example.org".parse().unwrap()));
        a
    }

    #[test]
    fn a_ticket_survives_its_text() {
        let t = Ticket { addr: addr(), user: Some("dev".into()), code: Some([7; CODE_LEN]), ssh: None };
        let text = t.encode();
        assert!(text.starts_with("fireflies"), "{text}");
        assert_eq!(Ticket::decode(&text).unwrap(), t);
        let bare = Ticket { addr: addr(), user: None, code: None, ssh: None };
        assert_eq!(Ticket::decode(&bare.encode()).unwrap(), bare);
        assert!(bare.encode().len() < t.encode().len());
    }

    #[test]
    fn a_paste_with_noise_still_reads() {
        let t = Ticket { addr: addr(), user: Some("dev".into()), code: Some([1; CODE_LEN]), ssh: None };
        let text = t.encode();
        let (a, b) = text.split_at(40);
        let pasted = format!("  {}\n{} \n", a.to_ascii_uppercase(), b);
        assert_eq!(Ticket::decode(&pasted).unwrap(), t);
        assert_eq!(Ticket::decode(&format!("fireflies iroh pair: {text}")).unwrap(), t);
    }

    #[test]
    fn other_text_is_refused_with_a_reason() {
        assert!(Ticket::decode("hello").unwrap_err().to_string().contains("not a fireflies ticket"));
        assert!(Ticket::decode("firefliesabc").is_err());
        // iroh's own endpoint ticket is not ours.
        let other = iroh_tickets::endpoint::EndpointTicket::new(addr()).to_string();
        assert!(Ticket::decode(&other).is_err());
    }

    /// A machine's ticket as `fireflies pair` makes it: n0's relay, two
    /// direct addresses, the user, a code, the LAN route with two addresses
    /// and the host key.
    pub(crate) fn full() -> Ticket {
        let id = iroh::SecretKey::from_bytes(&[3; 32]).public();
        let mut a = EndpointAddr::new(id);
        a.addrs.insert(TransportAddr::Relay("https://euc1-1.relay.n0.iroh-canary.iroh.link./".parse().unwrap()));
        a.addrs.insert(TransportAddr::Ip("192.168.178.24:52113".parse().unwrap()));
        a.addrs.insert(TransportAddr::Ip("[fd00::1c2b:5a3f:9e10:77d4]:52113".parse().unwrap()));
        let ssh = SshRoute {
            port: 22,
            host: Some("Developers-MacBook-Pro.local".into()),
            addrs: vec!["192.168.178.24".parse().unwrap(), "fd00::1c2b:5a3f:9e10:77d4".parse().unwrap()],
            host_key: Some([9; 32]),
        };
        Ticket { addr: a, user: Some("developer".into()), code: Some([7; CODE_LEN]), ssh: Some(ssh) }
    }

    #[test]
    fn a_v2_ticket_with_its_lan_route_survives_its_text_and_its_qr_text() {
        let t = full();
        assert_eq!(Ticket::decode(&t.encode()).unwrap(), t);
        assert_eq!(Ticket::decode(&t.qr_text()).unwrap(), t, "the QR's capitals read back");
        assert!(t.qr_text().chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()), "alphanumeric mode");
        let route = t.ssh.as_ref().unwrap();
        assert_eq!(route.first_host().as_deref(), Some("Developers-MacBook-Pro.local"));
        let line = route.host_key_line().unwrap();
        assert!(line.starts_with("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI"), "{line}");
        assert_eq!(ed25519_of_line(&format!("{line} root@host")), Some([9; 32]));
        assert_eq!(ed25519_of_line("ssh-rsa AAAA"), None);
        // Without a LAN route it is still V1 (phones that read only V1).
        let v1 = Ticket { ssh: None, ..t.clone() };
        let bytes = iroh_tickets::Ticket::encode_bytes(&v1);
        assert_eq!(bytes[0], 0, "Wire::V1");
        assert_eq!(iroh_tickets::Ticket::encode_bytes(&t)[0], 1, "Wire::V2");
    }

    /// A V1 ticket as feature l's first cut wrote it (fixed key [1; 32],
    /// 127.0.0.1:4433, user `dev`, code [7; 16]) still reads.
    #[test]
    fn an_old_v1_ticket_still_reads() {
        const OLD: &str = V1_VECTOR;
        let t = Ticket::decode(OLD).unwrap();
        assert_eq!(t.addr.id, iroh::SecretKey::from_bytes(&[1; 32]).public());
        assert!(t.addr.addrs.contains(&TransportAddr::Ip("127.0.0.1:4433".parse().unwrap())));
        assert_eq!(t.user.as_deref(), Some("dev"));
        assert_eq!(t.code, Some([7; CODE_LEN]));
        assert_eq!(t.ssh, None);
    }

    #[test]
    fn the_qr_stays_scannable_at_arms_length() {
        let text = full().qr_text();
        let code = qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::L).unwrap();
        let modules = code.width();
        eprintln!("full ticket: {} characters, QR {modules}x{modules} modules ({:?})", text.len(), code.version());
        // In byte mode (lower case) the same text needs a bigger code.
        let lower = qrcode::QrCode::with_error_correction_level(full().encode().as_bytes(), qrcode::EcLevel::L).unwrap();
        assert!(lower.width() > modules, "capitals: {modules}, lower case: {}", lower.width());
        // Version 13 and below: 69 modules, ~4 px each on a 300 px card.
        assert!(modules <= 69, "{modules} modules");
    }

    #[test]
    fn code_ids_are_short_and_stable() {
        assert_eq!(code_id(&[7; CODE_LEN]).len(), 8);
        assert_eq!(code_id(&[7; CODE_LEN]), code_id(&[7; CODE_LEN]));
        assert_ne!(code_id(&[7; CODE_LEN]), code_id(&[8; CODE_LEN]));
    }

    #[test]
    fn codes_in_hex() {
        let t = Ticket { addr: addr(), user: None, code: Some([0xab; CODE_LEN]), ssh: None };
        let hex = t.code_hex().unwrap();
        assert_eq!(hex.len(), CODE_LEN * 2);
        assert_eq!(code_from_hex(&hex), t.code);
        assert_eq!(code_from_hex("ab"), None);
    }
}
