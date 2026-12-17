//! `fireflies iroh <word>`: the machine's iroh endpoint and its paired list.

use crate::launch::NotStarted;
use crate::machine::{Options, Server};
use crate::notify;
use crate::pairing::{Config, Off, Outcome, bind_addr};
use crate::relay::Relay;
use crate::store::{CODE_TTL, Store, date};
use crate::ticket::Ticket;
use anyhow::{Context as _, Result, bail};
use std::path::Path;
use std::time::Duration;

pub const HELP: &str = "\
fireflies iroh: reach this machine's sshd from the Fireflies phone app over iroh.

  fireflies pair         the one-QR pairing: checks sshd, starts the endpoint, shows a QR
                         with both routes (LAN ssh and iroh) and waits for the phone
                         (the same as `fireflies iroh pair --start --wait`)
  fireflies iroh serve [--ssh 127.0.0.1:22] [--relay n0|off|URL] [--bind ADDR] [--relay-only]
                         [--while-paired]
                         run the endpoint in the foreground (a terminal, launchd, systemd);
                         paired phones' streams go to --ssh, nothing else is offered;
                         --while-paired: stop once no phone is paired and no pairing is open
  fireflies iroh pair [--name NAME] [--minutes 10] [--no-qr] [--start] [--wait] [--json]
                         a pairing ticket: both routes and a one-time code, as a QR and
                         as text; --start starts the endpoint, --wait waits for the phone,
                         --json prints it for the window's card (the QR's modules too)
  fireflies iroh pair <endpoint-id> [--name NAME]
                         let that phone in directly (its id is on the phone's form)
  fireflies iroh ticket  the address alone (no code), for a phone already paired
  fireflies iroh list [--json]
                         the paired phones
  fireflies iroh unpair <id-start|name>
                         remove one and its authorized_keys line; a live connection of it
                         is closed within seconds
  fireflies iroh cancel <code-id>
                         close an open pairing before a phone used it
  fireflies iroh status [--json]
                         whether serve runs, its id, relay and addresses
  fireflies iroh start   start the endpoint as Fireflies does at its start: while a phone
                         is paired and settings.json does not turn it off (a machine
                         without the window: a login script)
  fireflies iroh stop    stop the running serve
  fireflies phone ...    the phone's notifications (fireflies phone --help)

Files: <app home>/iroh (secret.key, paired.json, pending.json, status.json), mode 600.
A phone paired by a code sends its SSH key: it goes into ~/.ssh/authorized_keys as one
line ending in `fireflies-phone <its id>`, and leaves at unpair.
--relay: n0 (default: n0's public relays and its DNS lookup), off (direct paths only),
or a self-hosted iroh-relay's URL. settings.json's `iroh` sets the defaults
(`false` turns the phone's way in off).
";

/// Runs `fireflies iroh` with `args` (after `iroh`) under `config`
/// (settings.json's `iroh`); the exit code.
pub fn main(app_home: &Path, config: &Config, args: &[String]) -> i32 {
    let store = Store::in_app_home(app_home);
    match run(&store, config, args) {
        Ok(code) => code,
        Err(e) if e.downcast_ref::<Off>().is_some() => {
            eprintln!("fireflies: {e}");
            3
        }
        Err(e) => {
            let word = if args.first().map(String::as_str) == Some("phone") { "phone" } else { "iroh" };
            eprintln!("fireflies {word}: {e:#}");
            1
        }
    }
}

struct Args {
    words: Vec<String>,
    flags: Vec<(String, Option<String>)>,
}

const VALUED: &[&str] = &["--ssh", "--relay", "--bind", "--name", "--minutes", "--key-id", "--team-id", "--id", "--token", "--env", "--topic", "--events", "--machine"];

fn parse(args: &[String]) -> Result<Args> {
    let mut out = Args { words: vec![], flags: vec![] };
    let mut it = args.iter();
    while let Some(a) = it.next() {
        if let Some((k, v)) = a.split_once('=').filter(|(k, _)| k.starts_with("--")) {
            out.flags.push((k.into(), Some(v.into())));
        } else if VALUED.contains(&a.as_str()) {
            let v = it.next().with_context(|| format!("{a} needs a value"))?;
            out.flags.push((a.clone(), Some(v.clone())));
        } else if a.starts_with("--") {
            out.flags.push((a.clone(), None));
        } else {
            out.words.push(a.clone());
        }
    }
    Ok(out)
}

impl Args {
    fn get(&self, name: &str) -> Option<&str> {
        self.flags.iter().rev().find(|(k, _)| k == name).and_then(|(_, v)| v.as_deref())
    }
    fn has(&self, name: &str) -> bool {
        self.flags.iter().any(|(k, _)| k == name)
    }
    fn check(&self, allowed: &[&str]) -> Result<()> {
        for (k, _) in &self.flags {
            if !allowed.contains(&k.as_str()) {
                bail!("unknown option {k} (fireflies iroh --help)");
            }
        }
        Ok(())
    }
}

fn runtime() -> Result<tokio::runtime::Runtime> {
    tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().context("starting the async runtime")
}

fn run(store: &Store, config: &Config, args: &[String]) -> Result<i32> {
    let a = parse(args)?;
    let word = a.words.first().map(String::as_str);
    match word {
        None | Some("help") => {
            print!("{HELP}");
            Ok(if word.is_none() && !a.has("--help") && !a.has("-h") { 2 } else { 0 })
        }
        Some("phone") => {
            a.check(&["--json", "--remove", "--key-id", "--team-id", "--id", "--token", "--env", "--topic", "--events", "--machine", "--help"])?;
            crate::phone_cli::run(store, &a.words[1..], &|k| a.get(k).map(String::from), &|k| a.has(k))
        }
        _ if a.has("--help") => {
            print!("{HELP}");
            Ok(0)
        }
        Some("serve") => {
            a.check(&["--ssh", "--relay", "--bind", "--relay-only", "--while-paired"])?;
            let options = Options {
                ssh: match a.get("--ssh") {
                    Some(s) => s.parse().context("--ssh takes an address and port, like 127.0.0.1:22")?,
                    None => config.ssh,
                },
                relay: match a.get("--relay") {
                    Some(r) => Relay::parse(r)?,
                    None => config.relay.clone(),
                },
                bind: match a.get("--bind") {
                    Some(b) => Some(bind_addr(b)?),
                    None => config.bind,
                },
                direct: !a.has("--relay-only"),
                authorized_keys: config.authorized_keys.clone(),
                while_paired: a.has("--while-paired"),
            };
            if options.relay == Relay::Off && !options.direct {
                bail!("--relay off with --relay-only leaves no path");
            }
            serve(store, options)
        }
        Some("pair") => {
            a.check(&["--name", "--minutes", "--no-qr", "--start", "--wait", "--json"])?;
            match a.words.get(1) {
                Some(id) => {
                    let id = crate::parse_id(id)?;
                    let peer = store.add(&id, a.get("--name").unwrap_or("phone"), "cli")?;
                    println!("paired {} as {:?}", peer.id, peer.name);
                    Ok(0)
                }
                None => pair(store, config, &a),
            }
        }
        Some("ticket") => {
            a.check(&["--no-qr"])?;
            let key = store.secret_key()?;
            let status = store.status().filter(|s| s.id == key.public().to_string());
            if status.is_none() {
                eprintln!("note: the endpoint is not running: the ticket holds this machine's id only (fireflies pair starts it)");
            }
            let addr = status.as_ref().map(|s| s.addr.clone()).unwrap_or_else(|| iroh::EndpointAddr::new(key.public()));
            let ssh = crate::pairing::lan_route(config, status.as_ref(), crate::pairing::host_key(config.ssh));
            let ticket = Ticket { addr, user: user(), code: None, ssh };
            print_ticket(&ticket, !a.has("--no-qr"));
            Ok(0)
        }
        Some("list") => {
            a.check(&["--json"])?;
            let paired = store.paired()?;
            if a.has("--json") {
                println!("{}", serde_json::to_string_pretty(&paired.paired)?);
            } else if paired.paired.is_empty() {
                println!("no paired phones (fireflies pair)");
            } else {
                for p in &paired.paired {
                    println!("{}  {:<20}  {}  via {}", p.id, p.name, date(p.added), p.via);
                }
            }
            Ok(0)
        }
        Some("unpair") => {
            a.check(&[])?;
            let which = a.words.get(1).context("unpair what: an id's start (6 characters or more) or a name (fireflies iroh list)")?;
            let gone = crate::pairing::unpair(store, which)?;
            if gone.is_empty() {
                bail!("no paired phone matches {which:?} (fireflies iroh list)");
            }
            for p in gone {
                let key = p.key_file.as_ref().map(|f| format!("; its line left {f}")).unwrap_or_default();
                println!("unpaired {} ({}){key}", p.id, p.name);
            }
            Ok(0)
        }
        Some("cancel") => {
            a.check(&[])?;
            let id = a.words.get(1).context("cancel which pairing: its code id (8 hex digits)")?;
            println!("{}", if store.cancel_code(id)? { "pairing closed" } else { "no open pairing with that code id" });
            Ok(0)
        }
        Some("start") => {
            a.check(&[])?;
            println!(
                "{}",
                match crate::pairing::with_fireflies(store, config)? {
                    crate::pairing::Kept::Started => "started",
                    crate::pairing::Kept::Stopped => "stopped (settings.json \"iroh\": false)",
                    crate::pairing::Kept::Nothing if !config.enabled => "off (settings.json \"iroh\": false)",
                    crate::pairing::Kept::Nothing if store.status().is_some() => "running",
                    crate::pairing::Kept::Nothing => "not started: no phone is paired (fireflies pair)",
                }
            );
            Ok(0)
        }
        Some("stop") => {
            a.check(&[])?;
            println!("{}", if crate::launch::stop(store) { "stopped" } else { "not running" });
            Ok(0)
        }
        Some("status") => {
            a.check(&["--json"])?;
            let status = store.status();
            let id = status.as_ref().map(|s| s.id.clone()).or_else(|| std::fs::read_to_string(store.dir().join("secret.key")).ok().and_then(|t| crate::secret_key_from_text(&t).ok()).map(|k| k.public().to_string()));
            if a.has("--json") {
                println!("{}", serde_json::json!({"id": id, "enabled": config.enabled, "serving": status, "paired": store.paired()?.paired.len(), "pending_codes": store.pending_codes()}));
                return Ok(0);
            }
            println!("id:       {}", id.as_deref().unwrap_or("none yet (made at the first pairing)"));
            if !config.enabled {
                println!("setting:  off (settings.json \"iroh\": false)");
            }
            match status {
                Some(s) => {
                    println!("serve:    running (pid {}, since {})", s.pid, date(s.started));
                    println!("relay:    {}", s.relay);
                    println!("to sshd:  {}", s.ssh);
                    for addr in &s.addr.addrs {
                        println!("address:  {}", show_addr(addr));
                    }
                }
                None => println!("serve:    not running (fireflies pair starts it)"),
            }
            println!("paired:   {} (fireflies iroh list)", store.paired()?.paired.len());
            println!("folder:   {}", store.dir().display());
            Ok(0)
        }
        Some(other) => bail!("unknown word {other:?} (fireflies iroh --help)"),
    }
}

/// `fireflies iroh pair` without an id (and `fireflies pair`).
fn pair(store: &Store, config: &Config, a: &Args) -> Result<i32> {
    let minutes: u64 = a.get("--minutes").map(str::parse).transpose().context("--minutes takes a number")?.unwrap_or(CODE_TTL.as_secs() / 60);
    let (start, wait, json) = (a.has("--start"), a.has("--wait"), a.has("--json"));
    if start && !config.enabled {
        if json {
            println!("{}", serde_json::json!({"state": "off", "why": Off.to_string()}));
            return Ok(0);
        }
        return Err(Off.into());
    }
    // sshd first: the QR is no use while nothing answers.
    if let Err(e) = crate::pairing::sshd_answers(config.ssh, Duration::from_secs(2)) {
        let hint = crate::pairing::sshd_hint();
        if json {
            println!("{}", serde_json::json!({"state": "sshd-off", "ssh": config.ssh.to_string(), "why": format!("{e:#}"), "hint": hint}));
            return Ok(0);
        }
        if !wait {
            eprintln!("note: sshd does not answer at {} ({e:#}): {hint}", config.ssh);
        } else {
            eprintln!("sshd does not answer at {}: {hint}.\nWaiting for it (ctrl-c to stop)…", config.ssh);
            interrupts();
            while crate::pairing::sshd_answers(config.ssh, Duration::from_secs(2)).is_err() {
                if interrupted() {
                    return Ok(130);
                }
                std::thread::sleep(Duration::from_secs(2));
            }
            eprintln!("sshd answers at {}.", config.ssh);
        }
    }
    let opened = match crate::pairing::open(store, config, Duration::from_secs(minutes * 60), start, user()) {
        Ok(o) => o,
        // The card's own state: the endpoint did not start, with its log.
        Err(e) if json && e.downcast_ref::<NotStarted>().is_some() => {
            println!("{}", e.downcast_ref::<NotStarted>().map(not_started_line).unwrap_or_default());
            return Ok(1);
        }
        Err(e) => return Err(e),
    };
    let t = &opened.ticket;
    if json {
        let qr = crate::pairing::qr_matrix(&t.qr_text())?;
        let lan = t.ssh.as_ref().map(|r| serde_json::json!({"port": r.port, "host": r.host, "addrs": r.addrs, "host_key": r.host_key.is_some()}));
        println!(
            "{}",
            serde_json::json!({
                "state": "open", "ticket": t.encode(), "qr": qr, "code": opened.code_id, "expires": opened.expires,
                "id": t.addr.id.to_string(), "started": opened.started, "serving": store.status().is_some(), "lan": lan,
                "user": t.user, "authorized_keys": config.authorized_keys.as_ref().map(|p| p.display().to_string()),
            })
        );
        if !wait {
            return Ok(0);
        }
        use std::io::Write as _;
        let _ = std::io::stdout().flush();
        interrupts();
        let line = match crate::pairing::wait(store, &opened.code_id, opened.expires, Duration::from_millis(300), &interrupted) {
            Some(Outcome::Paired(p)) => serde_json::json!({"state": "paired", "name": p.name, "id": p.id, "key_file": p.key_file}),
            Some(Outcome::Expired) => serde_json::json!({"state": "expired"}),
            None => serde_json::json!({"state": "closed"}),
        };
        if line["state"] != "paired" {
            let _ = store.cancel_code(&opened.code_id);
        }
        println!("{line}");
        return Ok(if line["state"] == "paired" { 0 } else { 1 });
    }
    print_ticket(t, !a.has("--no-qr"));
    if opened.started {
        eprintln!("The iroh endpoint started (it runs while a phone is paired; settings.json \"iroh\": false turns it off).");
    } else if store.status().is_none() {
        eprintln!("note: the endpoint is not running: the phone reaches this machine over iroh only while it runs (fireflies pair starts it)");
    }
    match &t.ssh {
        Some(r) => eprintln!("LAN: ssh to {} port {}{}; iroh {} elsewhere.", r.first_host().unwrap_or_default(), r.port, if r.host_key.is_some() { ", host key in the QR" } else { "" }, crate::short_id(&t.addr.id)),
        None => eprintln!("iroh {} (no LAN route).", crate::short_id(&t.addr.id)),
    }
    if let Some(f) = &config.authorized_keys {
        eprintln!("The phone's SSH key goes into {} as one line (fireflies-phone <its id>); unpair takes it out.", f.display());
    }
    let until = crate::store::date(opened.expires);
    if !wait {
        println!("Scan it with Fireflies on the phone (+ › scan QR), or paste the text, before {until}. It works once.");
        return Ok(0);
    }
    println!("Scan it with Fireflies on the phone: + › scan QR. Waiting until {until} (the code works once; ctrl-c closes it)…");
    interrupts();
    match crate::pairing::wait(store, &opened.code_id, opened.expires, Duration::from_millis(300), &interrupted) {
        Some(Outcome::Paired(p)) => {
            println!("Paired with {} ({}). It reaches this machine over ssh on the LAN and over iroh from elsewhere.", p.name, crate::short_id(&crate::parse_id(&p.id)?));
            Ok(0)
        }
        Some(Outcome::Expired) => {
            let _ = store.cancel_code(&opened.code_id);
            println!("The code expired before a phone used it: run `fireflies pair` again.");
            Ok(1)
        }
        None => {
            let _ = store.cancel_code(&opened.code_id);
            println!("Pairing closed.");
            Ok(130)
        }
    }
}

/// `pair --json`'s line for an endpoint that did not start.
fn not_started_line(ns: &NotStarted) -> serde_json::Value {
    serde_json::json!({"state": "not-started", "why": ns.why, "log": ns.log.display().to_string(), "tail": ns.tail})
}

static INTERRUPTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[cfg(unix)]
extern "C" fn on_interrupt(_: libc::c_int) {
    INTERRUPTED.store(true, std::sync::atomic::Ordering::Relaxed);
}

/// ctrl-c sets [`interrupted`] (the wait closes its pairing) in place of ending the process.
fn interrupts() {
    #[cfg(unix)]
    unsafe {
        libc::signal(libc::SIGINT, on_interrupt as *const () as libc::sighandler_t);
        libc::signal(libc::SIGTERM, on_interrupt as *const () as libc::sighandler_t);
    }
}

fn interrupted() -> bool {
    INTERRUPTED.load(std::sync::atomic::Ordering::Relaxed)
}

fn show_addr(addr: &iroh::TransportAddr) -> String {
    match addr {
        iroh::TransportAddr::Relay(url) => format!("relay {url}"),
        iroh::TransportAddr::Ip(ip) => format!("direct {ip}"),
        other => format!("{other:?}"),
    }
}

fn user() -> Option<String> {
    std::env::var("USER").or_else(|_| std::env::var("LOGNAME")).ok().filter(|u| !u.is_empty())
}

fn print_ticket(ticket: &Ticket, qr: bool) {
    if qr {
        if let Some(code) = qr_text(&ticket.qr_text()) {
            println!("{code}");
        }
    }
    println!("{}", ticket.encode());
}

/// The QR as text for a terminal (two modules a character, light on dark).
fn qr_text(text: &str) -> Option<String> {
    use qrcode::render::unicode::Dense1x2;
    let code = qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::L).ok()?;
    Some(code.render::<Dense1x2>().dark_color(Dense1x2::Light).light_color(Dense1x2::Dark).quiet_zone(true).build())
}

fn serve(store: &Store, options: Options) -> Result<i32> {
    // Started by Fireflies, it outlives the terminal that started it.
    #[cfg(unix)]
    if options.while_paired {
        unsafe { libc::signal(libc::SIGHUP, libc::SIG_IGN) };
    }
    // One serve per folder: a second finds the lock held and leaves.
    let Some(_lock) = store.serve_lock()? else {
        eprintln!("fireflies iroh: already serving{}", store.status().map(|s| format!(" (pid {})", s.pid)).unwrap_or_default());
        return Ok(0);
    };
    let rt = runtime()?;
    rt.block_on(async {
        let server = Server::bind(store.clone(), options.clone(), |e| eprintln!("fireflies iroh: {e}")).await?;
        server.online(Duration::from_secs(10)).await;
        server.publish_status()?;
        eprintln!(
            "fireflies iroh: serving {} (relay {}, streams to sshd at {}), {} paired{}",
            server.id(),
            options.relay,
            options.ssh,
            store.paired()?.paired.len(),
            if options.while_paired { ", while a phone is paired" } else { "" }
        );
        for addr in &server.addr().addrs {
            eprintln!("fireflies iroh: address {}", show_addr(addr));
        }
        let stop = async {
            #[cfg(unix)]
            {
                let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("SIGTERM handler");
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {}
                    _ = term.recv() => {}
                }
            }
            #[cfg(not(unix))]
            let _ = tokio::signal::ctrl_c().await;
            eprintln!("fireflies iroh: stopping");
        };
        // The phone's notifications (crate::notify): it waits, running nothing,
        // until the APNs key and a phone's registration are here.
        let sender = notify::CoreCommand::this_fireflies().map(|core| {
            tokio::spawn(notify::run(store.clone(), server.id().to_string(), notify::Options::new(core), |line| eprintln!("fireflies iroh: {line}")))
        });
        server.run(stop).await?;
        if let Some(s) = sender {
            s.abort();
        }
        Ok(0)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(args: &[&str]) -> Vec<String> {
        args.iter().map(|a| a.to_string()).collect()
    }

    #[test]
    fn words_and_flags() {
        let a = parse(&s(&["serve", "--ssh", "127.0.0.1:2310", "--relay=off", "--relay-only"])).unwrap();
        assert_eq!(a.words, ["serve"]);
        assert_eq!(a.get("--ssh"), Some("127.0.0.1:2310"));
        assert_eq!(a.get("--relay"), Some("off"));
        assert!(a.has("--relay-only"));
        assert!(parse(&s(&["serve", "--ssh"])).is_err());
        assert!(a.check(&["--ssh"]).is_err());
    }

    #[test]
    fn pair_list_unpair_by_the_words() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        let c = config();
        let id = crate::new_secret_key().public();
        assert_eq!(run(&store, &c, &s(&["pair", &id.to_string(), "--name", "iPhone"])).unwrap(), 0);
        assert!(store.is_paired(&id));
        assert_eq!(run(&store, &c, &s(&["list"])).unwrap(), 0);
        assert!(run(&store, &c, &s(&["unpair", "nobody"])).is_err());
        assert_eq!(run(&store, &c, &s(&["unpair", "iPhone"])).unwrap(), 0);
        assert!(!store.is_paired(&id));
        assert!(run(&store, &c, &s(&["pair", "not-an-id"])).is_err());
        assert!(run(&store, &c, &s(&["frobnicate"])).is_err());
    }

    #[test]
    fn a_pairing_ticket_carries_a_pending_code() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        assert_eq!(run(&store, &config(), &s(&["pair", "--no-qr", "--minutes", "1"])).unwrap(), 0);
        assert_eq!(store.pending_codes(), 1);
        assert!(qr_text("FIREFLIES").is_some());
    }

    /// No sshd and no endpoint start here: a closed port, a lan route fixed.
    fn config() -> Config {
        let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        Config { ssh: free, lan: crate::pairing::Lan::Fixed { host: "127.0.0.1".into(), port: 2312 }, authorized_keys: None, ..Config::default() }
    }

    #[test]
    fn the_cards_json_says_sshd_off_or_off() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        // Off by the setting: nothing made.
        let off = Config { enabled: false, ..config() };
        assert_eq!(run(&store, &off, &s(&["pair", "--start", "--json"])).unwrap(), 0);
        assert!(!store.dir().exists());
        assert!(run(&store, &off, &s(&["pair", "--start"])).unwrap_err().downcast_ref::<Off>().is_some());
        // sshd off: no code is opened.
        assert_eq!(run(&store, &config(), &s(&["pair", "--start", "--json"])).unwrap(), 0);
        assert_eq!(store.pending_codes(), 0);
    }

    /// An sshd stand-in: it says its version and nothing more.
    fn banner() -> std::net::SocketAddr {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for mut c in l.incoming().flatten() {
                use std::io::Write as _;
                let _ = c.write_all(b"SSH-2.0-OpenSSH_9.9 stand-in\r\n");
            }
        });
        addr
    }

    /// The endpoint ends at once (here a shell given `iroh serve …` as a
    /// script, as the window's binary was given them by its own name): the
    /// pairing closes its code and says so, for the card as its own state
    /// with serve.log's lines, in a terminal as the error.
    #[cfg(unix)]
    #[test]
    fn an_endpoint_that_does_not_start_is_said_with_its_log() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        let c = Config { ssh: banner(), exe: Some("/bin/sh".into()), launch: crate::launch::How::Direct, ..config() };
        let begun = std::time::Instant::now();
        assert_eq!(run(&store, &c, &s(&["pair", "--start", "--json"])).unwrap(), 1);
        assert!(begun.elapsed() < Duration::from_secs(5), "{:?}", begun.elapsed());
        assert_eq!(store.pending_codes(), 0, "the code closed");
        let e = run(&store, &c, &s(&["pair", "--start", "--no-qr"])).unwrap_err();
        let ns = e.downcast_ref::<NotStarted>().expect("a NotStarted").clone();
        assert!(ns.why.starts_with("it ended at once (exit status: "), "{}", ns.why);
        assert!(ns.tail.iter().any(|l| l.contains("iroh")), "the shell's own words on `iroh`: {:?}", ns.tail);
        assert!(format!("{e:#}").contains("the iroh endpoint did not start: it ended at once"), "{e:#}");
        let line = not_started_line(&ns);
        assert_eq!(line["state"], "not-started");
        assert_eq!(line["log"], store.dir().join("serve.log").display().to_string());
        assert_eq!(line["tail"].as_array().map(Vec::len), Some(ns.tail.len()));
        assert_eq!(store.pending_codes(), 0);
    }

    #[test]
    fn start_with_no_phone_paired_starts_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        assert_eq!(run(&store, &config(), &s(&["start"])).unwrap(), 0);
        assert!(!store.dir().exists(), "nothing made");
    }

    #[test]
    fn a_pairing_closed_by_cancel() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        let code = store.new_code(Duration::from_secs(60)).unwrap();
        assert_eq!(run(&store, &config(), &s(&["cancel", &crate::ticket::code_id(&code)])).unwrap(), 0);
        assert_eq!(store.pending_codes(), 0);
    }

    #[test]
    fn bind_takes_an_address_with_or_without_port() {
        use crate::pairing::bind_addr;
        assert_eq!(bind_addr("127.0.0.1").unwrap().to_string(), "127.0.0.1:0");
        assert_eq!(bind_addr("127.0.0.1:4000").unwrap().to_string(), "127.0.0.1:4000");
        assert!(bind_addr("x").is_err());
    }
}
