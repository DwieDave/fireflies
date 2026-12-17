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
    /// A paired endpoint connected for SSH, on this path (`direct`, `relay`).
    Accepted { peer: EndpointId, name: String, path: &'static str },
    /// An unknown endpoint was turned away before sshd.
    Refused { peer: EndpointId },
    /// Stream `stream` of the connection opened and is piped to sshd.
    Opened { peer: EndpointId, stream: u64, path: &'static str },
    /// That stream ended after `secs`: bytes each way (counted up to the
    /// end, also when it ended in an error), and the error, if any.
    Piped { peer: EndpointId, stream: u64, up: u64, down: u64, secs: u64, error: Option<String> },
    /// The connection ended after `secs`: why (timed out, closed by the
    /// phone, …).
    Closed { peer: EndpointId, secs: u64, why: String },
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
            Event::Accepted { peer, name, path } => write!(f, "accepted {} ({name}) over {path}", s(peer)),
            Event::Refused { peer } => write!(f, "refused {}: not paired (closed before sshd)", s(peer)),
            Event::Opened { peer, stream, path } => write!(f, "stream {stream} of {} opened over {path}: piping to sshd", s(peer)),
            Event::Piped { peer, stream, up, down, secs, error } => {
                write!(f, "stream {stream} of {} ended after {secs} s: {up} bytes to sshd, {down} back", s(peer))?;
                match error {
                    Some(e) => write!(f, " ({e})"),
                    None => Ok(()),
                }
            }
            Event::Closed { peer, secs, why } => write!(f, "connection of {} ended after {secs} s: {why}", s(peer)),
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
        (self.events)(Event::Accepted { peer, name, path: crate::path_kind(&conn) });
        let key = conn.stable_id();
        let since = Instant::now();
        self.live.lock().unwrap().insert(key, conn.clone());
        let mut streams = 0u64;
        let why = loop {
            let (send, recv) = match conn.accept_bi().await {
                Ok(s) => s,
                Err(e) => break e.to_string(),
            };
            streams += 1;
            let stream = streams;
            // The list may have changed since the connection began.
            if !self.store.is_paired(&peer) {
                (self.events)(Event::Dropped { peer });
                conn.close(VarInt::from_u32(close::UNPAIRED), NOT_PAIRED_REASON.as_bytes());
                break "no longer paired".to_string();
            }
            (self.events)(Event::Opened { peer, stream, path: crate::path_kind(&conn) });
            let this = self.clone();
            let conn = conn.clone();
            tokio::spawn(async move {
                match tokio::time::timeout(Duration::from_secs(5), tokio::net::TcpStream::connect(this.options.ssh)).await {
                    Ok(Ok(tcp)) => {
                        let _ = tcp.set_nodelay(true);
                        let t = Instant::now();
                        let piped = pipe(recv, send, tcp).await;
                        (this.events)(Event::Piped { peer, stream, up: piped.up, down: piped.down, secs: t.elapsed().as_secs(), error: piped.error });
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
        };
        (self.events)(Event::Closed { peer, secs: since.elapsed().as_secs(), why });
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
                        let entry = Peer { id: peer.to_string(), name, added: now(), via: "code".into(), code: Some(code_id), key_file: key.as_ref().and_then(|k| k.1.clone()), push: None };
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

/// How a piped stream went: bytes up (to sshd) and down, and the error
/// that ended it, if one did.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Piped {
    pub up: u64,
    pub down: u64,
    pub error: Option<String>,
}

/// Copies both ways until both ends are done, or until one side fails (the
/// other is then dropped). The bytes are counted as they go, so a stream
/// that ends in an error still says what it carried.
pub async fn pipe(
    mut from_phone: impl tokio::io::AsyncRead + Unpin,
    mut to_phone: impl tokio::io::AsyncWrite + Unpin,
    tcp: tokio::net::TcpStream,
) -> Piped {
    let (mut from_sshd, mut to_sshd) = tcp.into_split();
    let (mut up, mut down) = (0u64, 0u64);
    let result = tokio::try_join!(
        copy_counted(&mut from_phone, &mut to_sshd, &mut up, "from the phone", "to sshd"),
        copy_counted(&mut from_sshd, &mut to_phone, &mut down, "from sshd", "to the phone"),
    );
    Piped { up, down, error: result.err().map(|e| e.to_string()) }
}

/// `r` to `w` until `r` ends (then `w` is shut down), counting into `n`.
async fn copy_counted(
    r: &mut (impl tokio::io::AsyncRead + Unpin),
    w: &mut (impl tokio::io::AsyncWrite + Unpin),
    n: &mut u64,
    from: &str,
    to: &str,
) -> std::io::Result<()> {
    use tokio::io::AsyncWriteExt as _;
    let mut buf = vec![0u8; 16 * 1024];
    loop {
        let k = r.read(&mut buf).await.map_err(|e| std::io::Error::new(e.kind(), format!("reading {from}: {e}")))?;
        if k == 0 {
            let _ = w.shutdown().await;
            return Ok(());
        }
        w.write_all(&buf[..k]).await.map_err(|e| std::io::Error::new(e.kind(), format!("writing {to}: {e}")))?;
        *n += k as u64;
    }
}
