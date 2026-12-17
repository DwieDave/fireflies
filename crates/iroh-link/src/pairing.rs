//! The one-QR pairing (`fireflies pair`, the window's "Pair a phone"):
//! check that sshd answers, start the endpoint if it does not run, open a
//! one-time code and make the ticket that carries both routes: the LAN ssh
//! route (port, `.local` name, LAN addresses, sshd's host key) and the iroh
//! address. Then wait until a phone used the code.
//!
//! Its settings are settings.json's `iroh` ([`Config::from_setting`]):
//! `false` turns the phone's way in off; an object sets `relay`, `ssh` (where
//! sshd listens, default `127.0.0.1:22`), `bind` (the endpoint's UDP
//! address) and `lan` (`"off"`, or `host:port` in place of what the machine
//! finds).

use crate::launch::{How, Program};
use crate::relay::Relay;
use crate::store::{Peer, Status, Store};
use crate::ticket::{MAX_LAN_ADDRS, SshRoute, Ticket, code_id};
use anyhow::{Context as _, Result, bail};
use std::io::Read as _;
use std::net::{IpAddr, SocketAddr, TcpStream};
use std::path::PathBuf;
use std::time::Duration;

/// Where the phone finds sshd on the LAN.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Lan {
    /// This machine's `.local` name and LAN addresses, sshd's port.
    Auto,
    /// No LAN route in the ticket: iroh only.
    Off,
    /// This host (a name or an address) and port.
    Fixed { host: String, port: u16 },
}

/// The phone's way in on this machine, from settings.json's `iroh`.
#[derive(Clone, Debug)]
pub struct Config {
    /// `"iroh": false` turns it off: no endpoint, no pairing.
    pub enabled: bool,
    pub relay: Relay,
    /// Where sshd listens (streams go there; the pairing checks it).
    pub ssh: SocketAddr,
    /// The endpoint's UDP address (default: every interface, a free port).
    pub bind: Option<SocketAddr>,
    pub lan: Lan,
    /// Where paired phones' SSH keys go (`~/.ssh/authorized_keys`).
    pub authorized_keys: Option<PathBuf>,
    /// How Fireflies starts `serve`.
    pub launch: How,
    /// This fireflies (what the started `serve` runs) and its environment.
    pub exe: Option<PathBuf>,
    pub env: Vec<(String, String)>,
}

impl Default for Config {
    fn default() -> Config {
        Config {
            enabled: true,
            relay: Relay::N0,
            ssh: SocketAddr::from(([127, 0, 0, 1], 22)),
            bind: None,
            lan: Lan::Auto,
            authorized_keys: home().map(|h| crate::authorized::default_file(&h)),
            launch: How::for_this_system(),
            exe: std::env::current_exe().ok(),
            env: vec![],
        }
    }
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME").filter(|h| !h.is_empty()).map(PathBuf::from)
}

impl Config {
    /// From settings.json's `iroh` value: absent or `true` (on, defaults),
    /// `false` (off), or `{"enabled", "relay", "ssh", "bind", "lan"}`.
    pub fn from_setting(value: Option<&serde_json::Value>) -> Result<Config> {
        let mut c = Config::default();
        match value {
            None | Some(serde_json::Value::Null) => {}
            Some(serde_json::Value::Bool(on)) => c.enabled = *on,
            Some(serde_json::Value::Object(o)) => {
                let text = |k: &str| o.get(k).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty());
                if let Some(on) = o.get("enabled") {
                    c.enabled = on.as_bool().context("settings.json iroh.enabled: true or false")?;
                }
                if let Some(r) = text("relay") {
                    c.relay = Relay::parse(r).context("settings.json iroh.relay")?;
                }
                if let Some(s) = text("ssh") {
                    c.ssh = s.parse().with_context(|| format!("settings.json iroh.ssh: an address and port, like 127.0.0.1:22, not {s:?}"))?;
                }
                if let Some(b) = text("bind") {
                    c.bind = Some(bind_addr(b).context("settings.json iroh.bind")?);
                }
                if let Some(l) = o.get("lan") {
                    c.lan = match l {
                        serde_json::Value::Bool(false) => Lan::Off,
                        serde_json::Value::String(s) if s == "off" => Lan::Off,
                        serde_json::Value::String(s) if s == "auto" || s.is_empty() => Lan::Auto,
                        serde_json::Value::String(s) => parse_lan(s)?,
                        _ => bail!("settings.json iroh.lan: \"off\", \"auto\" or \"host:port\""),
                    };
                }
            }
            Some(_) => bail!("settings.json iroh: true, false or an object"),
        }
        Ok(c)
    }

    /// `serve`'s arguments for a `serve` Fireflies starts (it stops once no
    /// phone is paired and no pairing is open).
    pub fn serve_args(&self) -> Vec<String> {
        let mut a: Vec<String> = ["iroh", "serve", "--while-paired", "--ssh"].map(String::from).into();
        a.push(self.ssh.to_string());
        a.push("--relay".into());
        a.push(self.relay.to_string());
        if let Some(b) = self.bind {
            a.push("--bind".into());
            a.push(b.to_string());
        }
        a
    }

    /// The program Fireflies starts for `serve`: this executable (the
    /// window's, the bundle's `Fireflies`, a `fireflies` link: whichever
    /// runs) under the name `fireflies`, the one it answers to as the CLI.
    pub fn program(&self, store: &Store) -> Result<Program> {
        let exe = self.exe.clone().context("this fireflies' own path is unknown")?;
        let mut env = self.env.clone();
        // launchd gives a job almost no environment: the app home and HOME
        // (for ~/.ssh) go along.
        if let Some(app) = store.dir().parent() {
            env.push(("HERDR_APP_HOME".into(), app.to_string_lossy().into_owned()));
        }
        if let Some(h) = home().filter(|_| !env.iter().any(|(k, _)| k == "HOME")) {
            env.push(("HOME".into(), h.to_string_lossy().into_owned()));
        }
        Ok(Program { exe, arg0: Some("fireflies".into()), args: self.serve_args(), env })
    }
}

/// `host:port` (or `host`, port 22; `[v6]:port`) for `lan`.
pub fn parse_lan(text: &str) -> Result<Lan> {
    if let Ok(a) = text.parse::<SocketAddr>() {
        return Ok(Lan::Fixed { host: a.ip().to_string(), port: a.port() });
    }
    let (host, port) = match text.rsplit_once(':') {
        Some((h, p)) if !h.contains(':') => (h, p.parse().with_context(|| format!("lan: {p:?} is not a port"))?),
        _ => (text, 22),
    };
    if host.is_empty() || host.contains(char::is_whitespace) {
        bail!("lan: \"off\", \"auto\" or \"host:port\", not {text:?}");
    }
    Ok(Lan::Fixed { host: host.trim_matches(['[', ']']).into(), port })
}

/// `127.0.0.1` or `127.0.0.1:4000`.
pub fn bind_addr(text: &str) -> Result<SocketAddr> {
    if let Ok(a) = text.parse() {
        return Ok(a);
    }
    let ip: IpAddr = text.parse().with_context(|| format!("an address (127.0.0.1) or address:port, not {text:?}"))?;
    Ok((ip, 0).into())
}

/// Whether sshd answers at `addr`: its first line (`SSH-2.0-…`).
pub fn sshd_answers(addr: SocketAddr, limit: Duration) -> Result<String> {
    let mut tcp = TcpStream::connect_timeout(&addr, limit).with_context(|| format!("nothing answers at {addr}"))?;
    tcp.set_read_timeout(Some(limit))?;
    let mut buf = [0u8; 256];
    let n = tcp.read(&mut buf).with_context(|| format!("{addr} said nothing"))?;
    let line = String::from_utf8_lossy(&buf[..n]).lines().next().unwrap_or_default().to_string();
    if !line.starts_with("SSH-") {
        bail!("{addr} is not an sshd (it said {line:?})");
    }
    Ok(line)
}

/// Where to turn sshd on, for the person (it needs an admin password: Fireflies does not do it).
pub fn sshd_hint() -> &'static str {
    if cfg!(target_os = "macos") {
        "turn on Remote Login: System Settings › General › Sharing › Remote Login (it asks for an admin password)"
    } else {
        "start the SSH server (for example `sudo systemctl enable --now ssh`, or `sshd` on your distribution)"
    }
}

/// sshd's ed25519 host key at `addr`, as `ssh-keyscan` sees it (None when
/// it has none or the scan fails: the phone then asks to trust the key).
pub fn host_key(addr: SocketAddr) -> Option<[u8; 32]> {
    let out = std::process::Command::new("ssh-keyscan")
        .args(["-T", "3", "-t", "ed25519", "-p", &addr.port().to_string(), &addr.ip().to_string()])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    keyscan_key(&String::from_utf8_lossy(&out.stdout))
}

/// The ed25519 key in `ssh-keyscan`'s output (`host ssh-ed25519 AAAA…`).
pub fn keyscan_key(text: &str) -> Option<[u8; 32]> {
    text.lines().filter(|l| !l.starts_with('#')).find_map(|l| l.split_once(' ').and_then(|(_, key)| crate::ticket::ed25519_of_line(key)))
}

/// This machine's Bonjour name (`name.local`).
pub fn local_name() -> Option<String> {
    let name = if cfg!(target_os = "macos") {
        let out = std::process::Command::new("scutil").args(["--get", "LocalHostName"]).output().ok()?;
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    } else {
        let out = std::process::Command::new("hostname").output().ok()?;
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    if name.is_empty() || name.contains(char::is_whitespace) {
        return None;
    }
    Some(if name.contains('.') { name } else { format!("{name}.local") })
}

/// The LAN addresses among an endpoint's direct ones: private IPv4 and
/// unique-local IPv6 (not loopback, not link-local), at most [`MAX_LAN_ADDRS`].
pub fn lan_ips(addr: &iroh::EndpointAddr) -> Vec<IpAddr> {
    let mut out: Vec<IpAddr> = vec![];
    for a in &addr.addrs {
        let iroh::TransportAddr::Ip(sa) = a else { continue };
        let ip = sa.ip();
        let lan = match ip {
            IpAddr::V4(v4) => v4.is_private(),
            IpAddr::V6(v6) => (v6.segments()[0] & 0xfe00) == 0xfc00,
        };
        if lan && !out.contains(&ip) {
            out.push(ip);
        }
    }
    out.sort_by_key(|ip| ip.is_ipv6());
    out.truncate(MAX_LAN_ADDRS);
    out
}

/// The ticket's LAN route under `config`, from the running endpoint's addresses.
pub fn lan_route(config: &Config, status: Option<&Status>, host_key: Option<[u8; 32]>) -> Option<SshRoute> {
    match &config.lan {
        Lan::Off => None,
        Lan::Fixed { host, port } => {
            let (host, addrs) = match host.parse::<IpAddr>() {
                Ok(ip) => (None, vec![ip]),
                Err(_) => (Some(host.clone()), vec![]),
            };
            Some(SshRoute { port: *port, host, addrs, host_key })
        }
        Lan::Auto => {
            let addrs = status.map(|s| lan_ips(&s.addr)).unwrap_or_default();
            let host = local_name();
            (host.is_some() || !addrs.is_empty()).then(|| SshRoute { port: config.ssh.port(), host, addrs, host_key })
        }
    }
}

/// A pairing opened: its ticket and its code's id.
#[derive(Clone, Debug)]
pub struct Opened {
    pub ticket: Ticket,
    pub code_id: String,
    /// Seconds since 1970.
    pub expires: u64,
    /// Whether the endpoint was started for it.
    pub started: bool,
}

/// The phone's way in is off in settings.json.
#[derive(Debug)]
pub struct Off;

impl std::fmt::Display for Off {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("the phone's way in is off in settings.json (\"iroh\": false): set it to true to pair a phone")
    }
}

impl std::error::Error for Off {}

/// Opens a pairing: a code good for `ttl`, the endpoint started when
/// `start` and none runs, the ticket with both routes.
pub fn open(store: &Store, config: &Config, ttl: Duration, start: bool, user: Option<String>) -> Result<Opened> {
    if start && !config.enabled {
        return Err(Off.into());
    }
    // The code first: a `serve` started for it sees an open pairing and stays.
    let code = store.new_code(ttl)?;
    let id = code_id(&code);
    let started = if start && store.status().is_none() {
        match config.program(store).and_then(|p| crate::launch::start(store, &p, &config.launch, Duration::from_secs(20))) {
            Ok(s) => s,
            Err(e) => {
                let _ = store.cancel_code(&id);
                // A NotStarted says what it is; anything else gets the step.
                return Err(if e.downcast_ref::<crate::launch::NotStarted>().is_some() { e } else { e.context("starting the iroh endpoint") });
            }
        }
    } else {
        false
    };
    let key = store.secret_key()?;
    let status = store.status().filter(|s| s.id == key.public().to_string());
    let addr = status.as_ref().map(|s| s.addr.clone()).unwrap_or_else(|| iroh::EndpointAddr::new(key.public()));
    let host_key = host_key(config.ssh);
    let ssh = lan_route(config, status.as_ref(), host_key);
    Ok(Opened { ticket: Ticket { addr, user, code: Some(code), ssh }, code_id: id, expires: crate::store::now() + ttl.as_secs(), started })
}

/// Removes the phones `which` names (an id's start or a name) and their
/// authorized_keys lines; returns them.
pub fn unpair(store: &Store, which: &str) -> Result<Vec<Peer>> {
    let gone = store.remove(which)?;
    for p in &gone {
        if let Some(file) = &p.key_file {
            crate::authorized::remove(std::path::Path::new(file), &p.id).with_context(|| format!("taking {}'s line out of {file}", p.name))?;
        }
    }
    Ok(gone)
}

/// What [`with_fireflies`] did.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kept {
    /// Started the endpoint: a phone is paired and the setting is on.
    Started,
    /// Stopped it: the setting is off.
    Stopped,
    /// Nothing to do (running already, nothing paired, or off and not running).
    Nothing,
}

/// The endpoint as Fireflies keeps it, at its start and when settings.json
/// changes: running while a phone is paired and the setting is on, stopped
/// when the setting is off. A fresh install (nothing paired) makes nothing.
pub fn with_fireflies(store: &Store, config: &Config) -> Result<Kept> {
    if !config.enabled {
        return Ok(if crate::launch::stop(store) { Kept::Stopped } else { Kept::Nothing });
    }
    if !store.any_paired() || store.serving() || store.status().is_some() {
        return Ok(Kept::Nothing);
    }
    let started = crate::launch::start(store, &config.program(store)?, &config.launch, Duration::from_secs(20))?;
    Ok(if started { Kept::Started } else { Kept::Nothing })
}

/// What a waiting pairing came to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    Paired(Peer),
    Expired,
}

/// Waits until the code `code_id` paired a phone, or `expires` passed.
pub fn wait(store: &Store, code_id: &str, expires: u64, every: Duration, stop: &dyn Fn() -> bool) -> Option<Outcome> {
    loop {
        if let Some(p) = store.paired_by(code_id) {
            return Some(Outcome::Paired(p));
        }
        if crate::store::now() >= expires {
            return Some(Outcome::Expired);
        }
        if stop() {
            return None;
        }
        std::thread::sleep(every);
    }
}

/// A QR code's modules for `text`: `rows` of `width` characters, `1` dark.
#[derive(Clone, Debug, serde::Serialize)]
pub struct Matrix {
    pub width: usize,
    pub rows: Vec<String>,
}

/// `text`'s QR code at level L (as the terminal and the window's card draw it).
pub fn qr_matrix(text: &str) -> Result<Matrix> {
    let code = qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::L).context("making the QR code")?;
    let width = code.width();
    let colors = code.to_colors();
    let rows = colors.chunks(width).map(|r| r.iter().map(|c| if *c == qrcode::Color::Dark { '1' } else { '0' }).collect()).collect();
    Ok(Matrix { width, rows })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_iroh_true_false_and_an_object() {
        assert!(Config::from_setting(None).unwrap().enabled);
        assert!(!Config::from_setting(Some(&serde_json::json!(false))).unwrap().enabled);
        let c = Config::from_setting(Some(&serde_json::json!({"relay": "off", "ssh": "127.0.0.1:2310", "bind": "127.0.0.1:2311", "lan": "127.0.0.1:2312"}))).unwrap();
        assert!(c.enabled);
        assert_eq!(c.relay, Relay::Off);
        assert_eq!(c.ssh.to_string(), "127.0.0.1:2310");
        assert_eq!(c.bind.map(|b| b.to_string()).as_deref(), Some("127.0.0.1:2311"));
        assert_eq!(c.lan, Lan::Fixed { host: "127.0.0.1".into(), port: 2312 });
        assert_eq!(c.serve_args(), ["iroh", "serve", "--while-paired", "--ssh", "127.0.0.1:2310", "--relay", "off", "--bind", "127.0.0.1:2311"]);
        assert!(!Config::from_setting(Some(&serde_json::json!({"enabled": false}))).unwrap().enabled);
        assert_eq!(Config::from_setting(Some(&serde_json::json!({"lan": "off"}))).unwrap().lan, Lan::Off);
        assert_eq!(Config::from_setting(Some(&serde_json::json!({"lan": "studio.local"}))).unwrap().lan, Lan::Fixed { host: "studio.local".into(), port: 22 });
        assert!(Config::from_setting(Some(&serde_json::json!("yes"))).is_err());
        assert!(Config::from_setting(Some(&serde_json::json!({"ssh": "nope"}))).is_err());
    }

    #[test]
    fn the_lan_route_takes_private_addresses_and_the_port() {
        let id = crate::new_secret_key().public();
        let mut addr = iroh::EndpointAddr::new(id);
        for a in ["127.0.0.1:5000", "192.168.1.20:5000", "10.0.0.5:5000", "[fe80::1]:5000", "[fd12::5]:5000", "[2001:db8::1]:5000", "100.101.102.103:5000"] {
            addr.addrs.insert(iroh::TransportAddr::Ip(a.parse().unwrap()));
        }
        let ips: Vec<String> = lan_ips(&addr).iter().map(|i| i.to_string()).collect();
        assert_eq!(ips, ["10.0.0.5", "192.168.1.20", "fd12::5"]);
        let status = Status { pid: 1, id: id.to_string(), relay: "off".into(), addr, ssh: "127.0.0.1:22".into(), started: 0 };
        let config = Config { lan: Lan::Fixed { host: "127.0.0.1".into(), port: 2312 }, ..Config::default() };
        let r = lan_route(&config, Some(&status), Some([1; 32])).unwrap();
        assert_eq!((r.port, r.host, r.addrs.len(), r.host_key), (2312, None, 1, Some([1; 32])));
        assert_eq!(lan_route(&Config { lan: Lan::Off, ..Config::default() }, Some(&status), None), None);
        let auto = lan_route(&Config::default(), Some(&status), None).unwrap();
        assert_eq!(auto.port, 22);
        assert_eq!(auto.addrs.len(), 3);
    }

    #[test]
    fn keyscan_output_gives_the_key() {
        let line = crate::ticket::ed25519_line(&[5; 32]);
        assert_eq!(keyscan_key(&format!("# 127.0.0.1:22 SSH-2.0-OpenSSH_9.9\n[127.0.0.1]:2310 {line}\n")), Some([5; 32]));
        assert_eq!(keyscan_key("[127.0.0.1]:2310 ssh-rsa AAAAB3NzaC1yc2EAAAADAQAB\n"), None);
        assert_eq!(keyscan_key(""), None);
    }

    #[test]
    fn sshd_answers_only_with_an_ssh_line() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let t = std::thread::spawn(move || {
            for (i, conn) in listener.incoming().take(2).enumerate() {
                let mut c = conn.unwrap();
                let _ = std::io::Write::write_all(&mut c, if i == 0 { b"SSH-2.0-OpenSSH_9.9\r\n" } else { b"HTTP/1.1 400\r\n" });
            }
        });
        assert_eq!(sshd_answers(addr, Duration::from_secs(2)).unwrap(), "SSH-2.0-OpenSSH_9.9");
        assert!(sshd_answers(addr, Duration::from_secs(2)).unwrap_err().to_string().contains("not an sshd"));
        t.join().unwrap();
        let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        assert!(sshd_answers(free, Duration::from_secs(1)).is_err());
    }

    /// A fresh install: nothing paired, nothing made; the window starts nothing.
    #[test]
    fn a_fresh_install_makes_no_folder() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        assert!(!store.any_paired());
        assert!(!store.serving());
        assert!(store.status().is_none());
        assert!(!store.cancel_code("abcdef12").unwrap());
        assert!(!store.dir().exists(), "no iroh folder before the first pairing");
    }

    #[test]
    fn a_pairing_when_off_is_refused_before_anything_is_made() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        let config = Config { enabled: false, ..Config::default() };
        let e = open(&store, &config, Duration::from_secs(60), true, None).unwrap_err();
        assert!(e.downcast_ref::<Off>().is_some(), "{e:#}");
        assert!(!store.dir().exists());
    }

    /// Opening a pairing starts the endpoint (here a fake launchctl that
    /// writes the status a `serve` would), and the ticket has both routes.
    #[cfg(unix)]
    #[test]
    fn opening_the_first_pairing_starts_the_endpoint() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(&dir.path().join("app"));
        let fake = dir.path().join("launchctl");
        let key = store.secret_key().unwrap();
        let mut addr = iroh::EndpointAddr::new(key.public());
        addr.addrs.insert(iroh::TransportAddr::Ip("192.168.1.20:5000".parse().unwrap()));
        let status = Status { pid: std::process::id(), id: key.public().to_string(), relay: "off".into(), addr, ssh: "127.0.0.1:22".into(), started: 0 };
        let json = serde_json::to_string(&status).unwrap();
        std::fs::write(&fake, format!("#!/bin/sh\ncase \"$1\" in kickstart) printf '%s' '{json}' > '{}';; esac\n", store.dir().join("status.json").display())).unwrap();
        std::fs::set_permissions(&fake, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        let config = Config { launch: How::Launchd { launchctl: fake }, exe: Some("/bin/echo".into()), ssh: free, lan: Lan::Auto, ..Config::default() };
        let opened = open(&store, &config, Duration::from_secs(60), true, Some("dev".into())).unwrap();
        assert!(opened.started);
        assert_eq!(store.pending_codes(), 1);
        let t = &opened.ticket;
        assert_eq!(t.addr.id, key.public());
        assert_eq!(t.code.map(|c| code_id(&c)), Some(opened.code_id.clone()));
        let route = t.ssh.as_ref().expect("a LAN route");
        assert_eq!(route.port, free.port());
        assert_eq!(route.addrs, ["192.168.1.20".parse::<IpAddr>().unwrap()]);
        assert_eq!(route.host_key, None, "nothing answered the key scan");
        // Waiting: a phone that used the code is found by it.
        let phone = crate::new_secret_key().public();
        store.add_peer(Peer { id: phone.to_string(), name: "iPhone".into(), added: 0, via: "code".into(), code: Some(opened.code_id.clone()), key_file: None, push: None }).unwrap();
        assert!(matches!(wait(&store, &opened.code_id, opened.expires, Duration::from_millis(10), &|| false), Some(Outcome::Paired(p)) if p.name == "iPhone"));
        assert_eq!(wait(&store, "00000000", 0, Duration::from_millis(10), &|| false), Some(Outcome::Expired));
    }

    /// A launchctl that writes, at kickstart, the status a running serve would.
    #[cfg(unix)]
    fn fake_launchctl(dir: &std::path::Path, store: &Store) -> PathBuf {
        let key = store.secret_key().unwrap();
        let status = Status { pid: std::process::id(), id: key.public().to_string(), relay: "off".into(), addr: iroh::EndpointAddr::new(key.public()), ssh: "127.0.0.1:22".into(), started: 0 };
        let fake = dir.join("launchctl");
        let calls = dir.join("calls");
        std::fs::write(&fake, format!("#!/bin/sh\necho \"$1\" >> '{}'\ncase \"$1\" in kickstart) printf '%s' '{}' > '{}';; esac\n", calls.display(), serde_json::to_string(&status).unwrap(), store.dir().join("status.json").display())).unwrap();
        std::fs::set_permissions(&fake, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        fake
    }

    /// At Fireflies' start: a paired phone starts the endpoint; none, or the
    /// setting off, starts nothing.
    #[cfg(unix)]
    #[test]
    fn fireflies_starts_the_endpoint_when_a_phone_is_paired() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(&dir.path().join("app"));
        let fresh = Config { launch: How::Launchd { launchctl: "/nonexistent".into() }, exe: Some("/bin/echo".into()), ..Config::default() };
        assert_eq!(with_fireflies(&store, &fresh).unwrap(), Kept::Nothing);
        assert!(!store.dir().exists(), "a fresh install: nothing made");
        let config = Config { launch: How::Launchd { launchctl: fake_launchctl(dir.path(), &store) }, ..fresh };
        assert_eq!(with_fireflies(&store, &config).unwrap(), Kept::Nothing, "nothing paired yet");
        store.add(&crate::new_secret_key().public(), "iPhone", "code").unwrap();
        assert_eq!(with_fireflies(&store, &Config { enabled: false, ..config.clone() }).unwrap(), Kept::Nothing, "off: not started");
        assert_eq!(with_fireflies(&store, &config).unwrap(), Kept::Started);
        assert_eq!(std::fs::read_to_string(dir.path().join("calls")).unwrap(), "bootout\nbootstrap\nkickstart\n");
        assert_eq!(with_fireflies(&store, &config).unwrap(), Kept::Nothing, "running already");
    }

    /// The setting turned off: the running endpoint is asked to stop.
    #[cfg(unix)]
    #[test]
    fn the_setting_off_stops_it() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        let mut child = std::process::Command::new("/bin/sleep").arg("30").spawn().unwrap();
        let key = store.secret_key().unwrap();
        store.write_status(&Status { pid: child.id(), id: key.public().to_string(), relay: "off".into(), addr: iroh::EndpointAddr::new(key.public()), ssh: "127.0.0.1:22".into(), started: 0 }).unwrap();
        // A status whose process holds no lock is not signalled.
        assert_eq!(with_fireflies(&store, &Config { enabled: false, ..Config::default() }).unwrap(), Kept::Nothing);
        // The "serve" holds the lock until it ends.
        let held = store.serve_lock().unwrap().unwrap();
        let ended = std::thread::spawn(move || {
            let status = child.wait().unwrap();
            drop(held);
            status
        });
        assert_eq!(with_fireflies(&store, &Config { enabled: false, ..Config::default() }).unwrap(), Kept::Stopped);
        let status = ended.join().unwrap();
        assert_eq!(std::os::unix::process::ExitStatusExt::signal(&status), Some(libc::SIGTERM));
    }

    /// `01234567` at level L: the modules as Apple's CIDetector reads them
    /// back to `01234567` (checked once by rendering these rows to a PNG); the
    /// window card's bun test draws the same rows (scripts/phone-pair.test.ts).
    pub(crate) const KNOWN: [&str; 21] = [
        "111111101100101111111", "100000100100101000001", "101110101010101011101", "101110101001001011101", "101110101110001011101",
        "100000100000001000001", "111111101010101111111", "000000000110000000000", "111100101010010011101", "111100011000100101100",
        "000011111100111110010", "110010011010110001010", "100100110011010010000", "000000001100010100001", "111111100110011010110",
        "100000100001111000101", "101110100101001000001", "101110101000010010110", "101110101001010010100", "100000101101101011011",
        "111111101101100100010",
    ];

    #[test]
    fn the_matrix_of_a_known_text() {
        let m = qr_matrix("01234567").unwrap();
        assert_eq!(m.width, 21);
        assert_eq!(m.rows, KNOWN);
    }
}
