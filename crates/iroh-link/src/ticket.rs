//! The ticket: a machine's iroh address as text the phone takes in once,
//! with the machine's user name and, for pairing, a one-time code.
//!
//! Text: `fireflies` and lowercase base32 of a postcard record, the same
//! scheme as iroh-tickets' `endpoint…` tickets, with our own kind so the two
//! are never mistaken for each other. The wire record is versioned by an enum.

use iroh::EndpointAddr;
use iroh_tickets::ParseError;
use serde::{Deserialize, Serialize};

/// Bytes in a pairing code.
pub const CODE_LEN: usize = 16;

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
}

#[derive(Serialize, Deserialize)]
enum Wire {
    V1 { addr: EndpointAddr, user: Option<String>, code: Option<[u8; CODE_LEN]> },
}

impl iroh_tickets::Ticket for Ticket {
    const KIND: &'static str = "fireflies";

    fn encode_bytes(&self) -> Vec<u8> {
        postcard::to_stdvec(&Wire::V1 { addr: self.addr.clone(), user: self.user.clone(), code: self.code }).expect("a ticket always encodes")
    }

    fn decode_bytes(bytes: &[u8]) -> Result<Self, ParseError> {
        let Wire::V1 { addr, user, code } = postcard::from_bytes(bytes)?;
        Ok(Ticket { addr, user, code })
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

    /// The pairing code as hex (what the phone sends).
    pub fn code_hex(&self) -> Option<String> {
        self.code.map(|c| crate::hex(&c))
    }
}

/// A pairing code from its hex.
pub fn code_from_hex(text: &str) -> Option<[u8; CODE_LEN]> {
    crate::unhex(text)?.try_into().ok()
}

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
        let t = Ticket { addr: addr(), user: Some("dev".into()), code: Some([7; CODE_LEN]) };
        let text = t.encode();
        assert!(text.starts_with("fireflies"), "{text}");
        assert_eq!(Ticket::decode(&text).unwrap(), t);
        let bare = Ticket { addr: addr(), user: None, code: None };
        assert_eq!(Ticket::decode(&bare.encode()).unwrap(), bare);
        assert!(bare.encode().len() < t.encode().len());
    }

    #[test]
    fn a_paste_with_noise_still_reads() {
        let t = Ticket { addr: addr(), user: Some("dev".into()), code: Some([1; CODE_LEN]) };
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

    #[test]
    fn codes_in_hex() {
        let t = Ticket { addr: addr(), user: None, code: Some([0xab; CODE_LEN]) };
        let hex = t.code_hex().unwrap();
        assert_eq!(hex.len(), CODE_LEN * 2);
        assert_eq!(code_from_hex(&hex), t.code);
        assert_eq!(code_from_hex("ab"), None);
    }
}
