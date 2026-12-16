//! The machine's endpoint (`fireflies iroh serve`).
//!
//! It accepts two ALPNs and does nothing else:
//! - [`SSH_ALPN`]: the connecting endpoint must be on the paired list,
//!   checked right after the QUIC handshake, before a TCP connection to sshd
//!   exists. Each bidirectional stream of a paired endpoint is piped to the
//!   machine's sshd (`ssh`, loopback by default), byte for byte. sshd does
//!   the login; this endpoint never runs anything.
//! - [`PAIR_ALPN`]: one request carrying a one-time code from a ticket; a
//!   good code puts the connecting endpoint on the paired list.
//!
//! Every few seconds the paired list is read again and the connections of
//! endpoints no longer on it are closed ([`close::UNPAIRED`]). A `serve`
//! that Fireflies started ([`Options::while_paired`]) stops by itself once
//! no phone is paired and no pairing code is open.
//!
//! A phone paired by a code may send its SSH public key: it goes into
//! [`Options::authorized_keys`] as one marked line ([`crate::authorized`]).

use crate::proto::{MAX_PAIR_LINE, NOT_PAIRED_REASON, PAIR_ALPN, PairError, PairReply, PairRequest, SSH_ALPN, close};
use crate::relay::Relay;
use crate::store::{Peer, Status, Store, now};
use anyhow::{Context as _, Result};
use iroh::endpoint::{Connection, VarInt};
use iroh::{Endpoint, EndpointAddr, EndpointId};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt as _, AsyncReadExt as _};

/// How often the paired list is read again.
pub const SWEEP: Duration = Duration::from_secs(2);

/// How `serve` runs.
#[derive(Clone, Debug)]
pub struct Options {
    /// The sshd streams are piped to.
    pub ssh: SocketAddr,
    pub relay: Relay,
    /// The UDP address to bind (default: iroh's, every interface on a free port).
    pub bind: Option<SocketAddr>,
    /// Whether to take direct (IP) paths; off means relay only.
    pub direct: bool,
    /// Where a paired phone's SSH key goes (`~/.ssh/authorized_keys`);
    /// None leaves keys to Developer.
    pub authorized_keys: Option<std::path::PathBuf>,
    /// Stop once no phone is paired and no pairing code is open.
    pub while_paired: bool,
}

impl Default for Options {
    fn default() -> Options {
        Options { ssh: SocketAddr::from(([127, 0, 0, 1], 22)), relay: Relay::N0, bind: None, direct: true, authorized_keys: None, while_paired: false }
    }
}

/// Something worth a line in `serve`'s output (the CLI prints them; tests read them).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Event {
    /// A paired endpoint connected for SSH.
    Accepted { peer: EndpointId, name: String },
    /// An unknown endpoint was turned away before sshd.
    Refused { peer: EndpointId },
    /// A stream went to sshd and ended: bytes each way.
    Piped { peer: EndpointId, up: u64, down: u64 },
    /// sshd did not answer.
    NoSshd { peer: EndpointId, error: String },
    Paired { peer: EndpointId, name: String },
    /// Its SSH key went into authorized_keys (`added`, `kept`, `replaced`), or why not.
    Key { peer: EndpointId, outcome: String },
    /// No phone paired and no code open: a `while_paired` serve stops.
    Idle,
    PairRefused { peer: EndpointId, why: PairError },
    /// Its entry left the paired list: its connection was closed.
    Dropped { peer: EndpointId },
}

impl std::fmt::Display for Event {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let s = crate::short_id;
        match self {
            Event::Accepted { peer, name } => write!(f, "accepted {} ({name})", s(peer)),
            Event::Refused { peer } => write!(f, "refused {}: not paired (closed before sshd)", s(peer)),
            Event::Piped { peer, up, down } => write!(f, "stream of {} ended: {up} bytes to sshd, {down} back", s(peer)),
            Event::NoSshd { peer, error } => write!(f, "stream of {}: sshd did not answer: {error}", s(peer)),
            Event::Paired { peer, name } => write!(f, "paired {} as {name:?}", s(peer)),
            Event::Key { peer, outcome } => write!(f, "ssh key of {} in authorized_keys: {outcome}", s(peer)),
            Event::Idle => write!(f, "no phone paired and no pairing open: stopping"),
            Event::PairRefused { peer, why } => write!(f, "pairing of {} refused: {why}", s(peer)),
            Event::Dropped { peer } => write!(f, "dropped {}: no longer paired", s(peer)),
        }
    }
}

type Sink = Arc<dyn Fn(Event) + Send + Sync>;

/// A running endpoint.
pub struct Server {
    endpoint: Endpoint,
    store: Store,
    options: Options,
    events: Sink,
    live: Arc<Mutex<HashMap<usize, Connection>>>,
    failures: Arc<Mutex<Vec<Instant>>>,
    idle: Arc<tokio::sync::Notify>,
}

impl Server {
    /// Binds the endpoint with the store's secret key.
    pub async fn bind(store: Store, options: Options, events: impl Fn(Event) + Send + Sync + 'static) -> Result<Server> {
        let key = store.secret_key()?;
        let mut builder = options.relay.builder().secret_key(key).alpns(vec![SSH_ALPN.to_vec(), PAIR_ALPN.to_vec()]);
        if !options.direct {
            builder = builder.clear_ip_transports();
        } else if let Some(bind) = options.bind {
            builder = builder.clear_ip_transports().bind_addr(bind).context("the bind address")?;
        }
        let endpoint = builder.bind().await.context("binding the iroh endpoint")?;
        Ok(Server { endpoint, store, options, events: Arc::new(events), live: Default::default(), failures: Default::default(), idle: Default::default() })
    }

    pub fn id(&self) -> EndpointId {
        self.endpoint.id()
    }

    /// The address now (relay URL once connected to it, direct addresses).
    pub fn addr(&self) -> EndpointAddr {
        self.endpoint.addr()
    }

    /// Waits until the endpoint is reachable: its home relay connected, or
    /// (without a relay) its sockets bound. At most `limit`.
    pub async fn online(&self, limit: Duration) {
        if self.options.relay != Relay::Off {
            let _ = tokio::time::timeout(limit, self.endpoint.online()).await;
        }
    }

    /// Writes `status.json` for the other `fireflies iroh` words.
    pub fn publish_status(&self) -> Result<()> {
        self.store.write_status(&Status {
            pid: std::process::id(),
            id: self.id().to_string(),
            relay: self.options.relay.to_string(),
            addr: self.addr(),
            ssh: self.options.ssh.to_string(),
            started: now(),
        })
    }

    /// Serves until `stop` resolves, then closes every connection.
    pub async fn run(self, stop: impl Future<Output = ()>) -> Result<()> {
        let this = Arc::new(self);
        let sweeper = tokio::spawn(sweep(this.clone()));
        let accept = {
            let this = this.clone();
            async move {
                while let Some(incoming) = this.endpoint.accept().await {
                    let this = this.clone();
                    tokio::spawn(async move {
                        let Ok(accepting) = incoming.accept() else { return };
                        let Ok(conn) = accepting.await else { return };
                        this.handle(conn).await;
                    });
                }
            }
        };
        let idle = this.idle.clone();
        tokio::select! {
            _ = stop => {}
            _ = accept => {}
            _ = idle.notified() => {}
        }
        sweeper.abort();
        for conn in this.live.lock().unwrap().drain().map(|(_, c)| c) {
            conn.close(VarInt::from_u32(close::SHUTDOWN), b"the machine's endpoint is stopping");
        }
        this.endpoint.close().await;
        this.store.clear_status(std::process::id());
        Ok(())
    }

    async fn handle(self: &Arc<Self>, conn: Connection) {
        let peer = conn.remote_id();
        match conn.alpn() {
            SSH_ALPN => self.ssh(conn, peer).await,
            PAIR_ALPN => self.pair(conn, peer).await,
            _ => conn.close(VarInt::from_u32(0), b"unknown protocol"),
        }
    }

    async fn ssh(self: &Arc<Self>, conn: Connection, peer: EndpointId) {
        // Before anything reaches sshd: is it on the list?
        let name = match self.store.paired().ok().and_then(|p| p.paired.into_iter().find(|q| q.id == peer.to_string())) {
            Some(q) => q.name,
            None => {
                (self.events)(Event::Refused { peer });
                conn.close(VarInt::from_u32(close::NOT_PAIRED), NOT_PAIRED_REASON.as_bytes());
                return;
            }
        };
        (self.events)(Event::Accepted { peer, name });
        let key = conn.stable_id();
        self.live.lock().unwrap().insert(key, conn.clone());
        loop {
            let (send, recv) = match conn.accept_bi().await {
                Ok(s) => s,
                Err(_) => break,
            };
            // The list may have changed since the connection began.
            if !self.store.is_paired(&peer) {
                (self.events)(Event::Dropped { peer });
                conn.close(VarInt::from_u32(close::UNPAIRED), NOT_PAIRED_REASON.as_bytes());
                break;
            }
            let this = self.clone();
            let conn = conn.clone();
            tokio::spawn(async move {
                match tokio::time::timeout(Duration::from_secs(5), tokio::net::TcpStream::connect(this.options.ssh)).await {
                    Ok(Ok(tcp)) => {
                        let _ = tcp.set_nodelay(true);
                        let (up, down) = pipe(tokio::io::join(recv, send), tcp).await;
                        (this.events)(Event::Piped { peer, up, down });
                    }
                    Ok(Err(e)) => {
                        (this.events)(Event::NoSshd { peer, error: e.to_string() });
                        conn.close(VarInt::from_u32(close::NO_SSHD), b"the machine's sshd did not answer");
                    }
                    Err(_) => {
                        (this.events)(Event::NoSshd { peer, error: "timed out".into() });
                        conn.close(VarInt::from_u32(close::NO_SSHD), b"the machine's sshd did not answer");
                    }
                }
            });
        }
        self.live.lock().unwrap().remove(&key);
    }

    async fn pair(self: &Arc<Self>, conn: Connection, peer: EndpointId) {
        let reply = match tokio::time::timeout(Duration::from_secs(10), conn.accept_bi()).await {
            Ok(Ok((mut send, recv))) => {
                let outcome = match read_line(recv).await.and_then(|l| serde_json::from_str::<PairRequest>(&l).ok()) {
                    None => Err(PairError::BadRequest),
                    Some(req) => self.check_code(&req.code).map(|code_id| (req, code_id)),
                };
                let reply = match outcome {
                    Ok((req, code_id)) => {
                        let name = if req.name.trim().is_empty() { "phone".to_string() } else { req.name.clone() };
                        // The key first: the entry records the file it went into.
                        let key = match (&self.options.authorized_keys, &req.ssh_key) {
                            (Some(file), Some(key)) => Some(match crate::authorized::add(file, key, &peer.to_string()) {
                                Ok(added) => (format!("{added:?}").to_lowercase(), Some(file.display().to_string())),
                                Err(e) => (format!("not added: {e:#}"), None),
                            }),
                            (None, Some(_)) => Some(("not added: this machine leaves authorized_keys to its owner".to_string(), None)),
                            (_, None) => None,
                        };
                        if let Some((outcome, _)) = &key {
                            (self.events)(Event::Key { peer, outcome: outcome.clone() });
                        }
                        let entry = Peer { id: peer.to_string(), name, added: now(), via: "code".into(), code: Some(code_id), key_file: key.as_ref().and_then(|k| k.1.clone()) };
                        match self.store.add_peer(entry) {
                            Ok(peer_entry) => {
                                (self.events)(Event::Paired { peer, name: peer_entry.name });
                                PairReply { ok: true, error: None, ssh_key: key.map(|k| k.0) }
                            }
                            Err(_) => PairReply { ok: false, error: Some(PairError::BadRequest), ssh_key: None },
                        }
                    }
                    Err(why) => {
                        (self.events)(Event::PairRefused { peer, why });
                        PairReply { ok: false, error: Some(why), ssh_key: None }
                    }
                };
                let mut line = serde_json::to_vec(&reply).unwrap_or_default();
                line.push(b'\n');
                let _ = send.write_all(&line).await;
                let _ = send.finish();
                // Let the reply arrive before the connection closes.
                let _ = tokio::time::timeout(Duration::from_secs(3), conn.closed()).await;
                Some(reply)
            }
            _ => None,
        };
        let _ = reply;
        conn.close(VarInt::from_u32(close::PAIR_DONE), b"pairing done");
    }

    /// The code's check, with at most 5 wrong codes a minute; the code's id.
    fn check_code(&self, hex: &str) -> Result<String, PairError> {
        let mut failures = self.failures.lock().unwrap();
        failures.retain(|t| t.elapsed() < Duration::from_secs(60));
        if failures.len() >= 5 {
            return Err(PairError::TooMany);
        }
        let outcome = match crate::ticket::code_from_hex(hex.trim()) {
            Some(code) => self.store.take_code(&code).map(|()| crate::ticket::code_id(&code)),
            None => Err(PairError::UnknownCode),
        };
        if outcome.is_err() {
            failures.push(Instant::now());
        }
        outcome
    }
}

/// Closes the connections of endpoints that left the paired list; stops a
/// `while_paired` serve that has nothing left to serve.
async fn sweep(this: Arc<Server>) {
    loop {
        tokio::time::sleep(SWEEP).await;
        let Ok(paired) = this.store.paired() else { continue };
        let gone: Vec<Connection> = this
            .live
            .lock()
            .unwrap()
            .values()
            .filter(|c| !paired.paired.iter().any(|q| q.id == c.remote_id().to_string()))
            .cloned()
            .collect();
        for conn in gone {
            (this.events)(Event::Dropped { peer: conn.remote_id() });
            conn.close(VarInt::from_u32(close::UNPAIRED), NOT_PAIRED_REASON.as_bytes());
            this.live.lock().unwrap().remove(&conn.stable_id());
        }
        // After the drops: a phone just unpaired hears why before the endpoint goes.
        if this.options.while_paired && paired.paired.is_empty() && this.store.pending_codes() == 0 {
            (this.events)(Event::Idle);
            this.idle.notify_one();
        }
    }
}

async fn read_line(recv: iroh::endpoint::RecvStream) -> Option<String> {
    let mut reader = tokio::io::BufReader::new(recv.take(MAX_PAIR_LINE as u64));
    let mut line = String::new();
    tokio::time::timeout(Duration::from_secs(10), reader.read_line(&mut line)).await.ok()?.ok()?;
    Some(line)
}

/// Copies both ways until both ends are done; bytes up (to sshd) and down.
async fn pipe(mut stream: impl tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin, mut tcp: tokio::net::TcpStream) -> (u64, u64) {
    tokio::io::copy_bidirectional(&mut stream, &mut tcp).await.unwrap_or((0, 0))
}
