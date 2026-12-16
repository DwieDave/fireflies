//! The phone's side: one endpoint, dialing machines for SSH and pairing.
//!
//! [`Dialer::ssh`] gives a stream to hand to an SSH client in place of a TCP
//! socket (russh's `connect_stream`), and the connection under it, to ask
//! after a failure why the machine closed it ([`why_closed`]).

use crate::proto::{MAX_PAIR_LINE, PAIR_ALPN, PairError, PairReply, PairRequest, SSH_ALPN, close};
use crate::relay::Relay;
use anyhow::{Context as _, Result, anyhow};
use iroh::endpoint::{Connection, ConnectionError, RecvStream, SendStream};
use iroh::{Endpoint, EndpointAddr, EndpointId, SecretKey};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt as _, AsyncReadExt as _};

pub use iroh::endpoint::Connection as IrohConnection;

/// A machine's address from the parts the phone keeps (its machines.json):
/// the endpoint id, the relay URL and direct `ip:port`s from its ticket.
pub fn endpoint_addr(id: &str, relay: Option<&str>, direct: &[String]) -> Result<EndpointAddr> {
    let mut addr = EndpointAddr::new(crate::parse_id(id)?);
    if let Some(relay) = relay.filter(|r| !r.is_empty()) {
        addr.addrs.insert(iroh::TransportAddr::Relay(relay.parse().with_context(|| format!("{relay:?} is not a relay URL"))?));
    }
    for d in direct {
        addr.addrs.insert(iroh::TransportAddr::Ip(d.parse().with_context(|| format!("{d:?} is not an ip:port"))?));
    }
    Ok(addr)
}

/// An address as those parts: the id, the relay URL, the direct addresses.
pub fn addr_parts(addr: &EndpointAddr) -> (String, Option<String>, Vec<String>) {
    let relay = addr.addrs.iter().find_map(|a| match a {
        iroh::TransportAddr::Relay(url) => Some(url.to_string()),
        _ => None,
    });
    let direct = addr
        .addrs
        .iter()
        .filter_map(|a| match a {
            iroh::TransportAddr::Ip(ip) => Some(ip.to_string()),
            _ => None,
        })
        .collect();
    (addr.id.to_string(), relay, direct)
}

/// The phone's endpoint.
#[derive(Clone, Debug)]
pub struct Dialer {
    endpoint: Endpoint,
    relay: Relay,
}

/// One SSH session's stream: read and write it like a socket.
pub type SshStream = tokio::io::Join<RecvStream, SendStream>;

/// Why the machine closed a connection, as far as the phone can tell.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Closed {
    /// This phone is not on the machine's paired list.
    NotPaired,
    /// It was, and was removed while connected.
    Unpaired,
    /// The machine's sshd did not answer.
    NoSshd,
    /// The machine's endpoint stopped.
    Shutdown,
    /// Something else (the network, a timeout): its text.
    Other(String),
}

impl Dialer {
    /// Binds the phone's endpoint with its key (kept by the app: the Keychain).
    pub async fn bind(key: SecretKey, relay: Relay) -> Result<Dialer> {
        Dialer::bind_on(key, relay, None).await
    }

    /// [`Dialer::bind`] on one local address (proofs: 127.0.0.1, so nothing
    /// leaves the machine).
    pub async fn bind_on(key: SecretKey, relay: Relay, local: Option<std::net::SocketAddr>) -> Result<Dialer> {
        let mut builder = relay.builder().secret_key(key);
        if let Some(local) = local {
            builder = builder.clear_ip_transports().bind_addr(local).context("the local address")?;
        }
        let endpoint = builder.bind().await.context("binding the phone's iroh endpoint")?;
        Ok(Dialer { endpoint, relay })
    }

    pub fn id(&self) -> EndpointId {
        self.endpoint.id()
    }

    pub fn relay(&self) -> &Relay {
        &self.relay
    }

    /// A new connection to `addr` for SSH, and its first stream. When the
    /// machine closes it at once (an unknown phone is closed right after the
    /// handshake), the error is a [`Refused`] saying why.
    pub async fn ssh(&self, addr: EndpointAddr, limit: Duration) -> Result<(Connection, SshStream)> {
        let conn = match tokio::time::timeout(limit, self.endpoint.connect(addr, SSH_ALPN)).await {
            Err(_) => return Err(anyhow!("no answer over iroh in {} s", limit.as_secs())),
            Ok(Err(e)) => return Err(connect_error(e)),
            Ok(Ok(c)) => c,
        };
        let (send, recv) = conn.open_bi().await.map_err(|e| refused_or(&e, "opening a stream"))?;
        Ok((conn, tokio::io::join(recv, send)))
    }

    /// Pairs with the machine at `addr` by a ticket's one-time code. With
    /// `ssh_key` (the phone's public key line for this machine) the machine
    /// puts it into its authorized_keys; Ok carries what it said about that
    /// (`added`, `kept`, `replaced`, or why not).
    pub async fn pair(&self, addr: EndpointAddr, code: &[u8], name: &str, ssh_key: Option<&str>, limit: Duration) -> Result<Option<String>, PairOutcome> {
        let work = async {
            let conn = self.endpoint.connect(addr, PAIR_ALPN).await.map_err(|e| PairOutcome::Unreachable(e.to_string()))?;
            let (mut send, recv) = conn.open_bi().await.map_err(|e| PairOutcome::Unreachable(e.to_string()))?;
            let mut line = serde_json::to_vec(&PairRequest { code: crate::hex(code), name: name.into(), ssh_key: ssh_key.map(str::to_owned) }).expect("a pairing request encodes");
            line.push(b'\n');
            send.write_all(&line).await.map_err(|e| PairOutcome::Unreachable(e.to_string()))?;
            let _ = send.finish();
            let mut reader = tokio::io::BufReader::new(recv.take(MAX_PAIR_LINE as u64));
            let mut answer = String::new();
            reader.read_line(&mut answer).await.map_err(|e| PairOutcome::Unreachable(e.to_string()))?;
            conn.close(0u32.into(), b"thanks");
            let reply: PairReply = serde_json::from_str(&answer).map_err(|_| PairOutcome::Unreachable("the machine's answer was not readable".into()))?;
            match (reply.ok, reply.error) {
                (true, _) => Ok(reply.ssh_key),
                (false, Some(e)) => Err(PairOutcome::Refused(e)),
                (false, None) => Err(PairOutcome::Refused(PairError::BadRequest)),
            }
        };
        tokio::time::timeout(limit, work).await.map_err(|_| PairOutcome::Unreachable(format!("no answer over iroh in {} s", limit.as_secs())))?
    }

    /// The phone's network changed (or it came back to the foreground):
    /// look for paths again now rather than at iroh's slow mobile pace.
    pub async fn network_change(&self) {
        self.endpoint.network_change().await;
    }

    /// Which path a connection uses now: `direct` or `relay`.
    pub fn path_kind(conn: &Connection) -> &'static str {
        let paths = conn.paths();
        match paths.iter().find(|p| p.is_selected()) {
            Some(p) if p.is_relay() => "relay",
            Some(_) => "direct",
            None => "none",
        }
    }

    pub async fn close(&self) {
        self.endpoint.close().await;
    }
}

/// Why pairing failed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PairOutcome {
    /// The machine answered no.
    Refused(PairError),
    /// It could not be reached (its text).
    Unreachable(String),
}

impl std::fmt::Display for PairOutcome {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PairOutcome::Refused(e) => write!(f, "{e}"),
            PairOutcome::Unreachable(e) => write!(f, "the machine could not be reached over iroh: {e}"),
        }
    }
}

impl std::error::Error for PairOutcome {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_survives_its_parts() {
        let id = crate::new_secret_key().public();
        let a = endpoint_addr(&id.to_string(), Some("https://relay.example.org"), &["127.0.0.1:4000".into(), "[::1]:4000".into()]).unwrap();
        let (i, r, d) = addr_parts(&a);
        assert_eq!(i, id.to_string());
        assert_eq!(r.as_deref(), Some("https://relay.example.org/"));
        assert_eq!(d.len(), 2);
        assert_eq!(endpoint_addr(&i, r.as_deref(), &d).unwrap(), a);
        assert!(endpoint_addr("x", None, &[]).is_err());
        assert!(endpoint_addr(&i, None, &["nope".into()]).is_err());
    }
}

/// The machine closed the connection on purpose: why.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Refused(pub Closed);

impl std::fmt::Display for Refused {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match &self.0 {
            Closed::NotPaired => f.write_str(crate::proto::NOT_PAIRED_REASON),
            Closed::Unpaired => f.write_str("this endpoint was removed from the machine's paired list"),
            Closed::NoSshd => f.write_str("the machine's sshd did not answer"),
            Closed::Shutdown => f.write_str("the machine's endpoint is stopping"),
            Closed::Other(why) => f.write_str(why),
        }
    }
}

impl std::error::Error for Refused {}

/// Why a connection error closed it.
fn closed_of(e: &ConnectionError) -> Closed {
    match e {
        ConnectionError::ApplicationClosed(c) => match u32::try_from(c.error_code.into_inner()).unwrap_or(0) {
            close::NOT_PAIRED => Closed::NotPaired,
            close::UNPAIRED => Closed::Unpaired,
            close::NO_SSHD => Closed::NoSshd,
            close::SHUTDOWN => Closed::Shutdown,
            code => Closed::Other(format!("closed by the machine ({code:#x}: {})", String::from_utf8_lossy(&c.reason))),
        },
        other => Closed::Other(other.to_string()),
    }
}

/// A [`Refused`] when the machine closed on purpose, else `what: e`.
fn refused_or(e: &ConnectionError, what: &str) -> anyhow::Error {
    match closed_of(e) {
        Closed::Other(_) => anyhow!("{what}: {e}"),
        why => Refused(why).into(),
    }
}

fn connect_error(e: iroh::endpoint::ConnectError) -> anyhow::Error {
    use iroh::endpoint::{ConnectError, ConnectingError};
    match &e {
        ConnectError::Connection { source, .. } | ConnectError::Connecting { source: ConnectingError::ConnectionError { source, .. }, .. } => refused_or(source, "connecting over iroh"),
        _ => anyhow!("connecting over iroh: {e}"),
    }
}

/// Why `conn` was closed, once it is (None while it is open).
pub fn why_closed(conn: &Connection) -> Option<Closed> {
    conn.close_reason().map(|e| closed_of(&e))
}

/// Why a dial failed, when the machine said: from [`Dialer::ssh`]'s error.
pub fn refused(e: &anyhow::Error) -> Option<Closed> {
    e.chain().find_map(|c| c.downcast_ref::<Refused>()).map(|r| r.0.clone())
}
