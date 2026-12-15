//! `fireflies iroh <word>`: the machine's iroh endpoint and its paired list.

use crate::machine::{Options, Server};
use crate::relay::Relay;
use crate::store::{CODE_TTL, Store, date};
use crate::ticket::Ticket;
use anyhow::{Context as _, Result, bail};
use std::path::Path;
use std::time::Duration;

pub const HELP: &str = "\
fireflies iroh: reach this machine's sshd from the Fireflies phone app over iroh.

  fireflies iroh serve [--ssh 127.0.0.1:22] [--relay n0|off|URL] [--bind ADDR] [--relay-only]
                         run the endpoint in the foreground (a terminal, launchd, systemd);
                         paired phones' streams go to --ssh, nothing else is offered
  fireflies iroh pair [--name NAME] [--minutes 10] [--no-qr]
                         a pairing ticket: this machine's address and a one-time code;
                         paste it on the phone's machines form within the time
  fireflies iroh pair <endpoint-id> [--name NAME]
                         let that phone in directly (its id is on the phone's form)
  fireflies iroh ticket  the address alone (no code), for a phone already paired
  fireflies iroh list    the paired phones
  fireflies iroh unpair <id-start|name>
                         remove one; a live connection of it is closed within seconds
  fireflies iroh status  whether serve runs, its id, relay and addresses

Files: <app home>/iroh (secret.key, paired.json, pending.json, status.json), mode 600.
--relay: n0 (default: n0's public relays and its DNS lookup), off (direct paths only),
or a self-hosted iroh-relay's URL.
";

/// Runs `fireflies iroh` with `args` (after `iroh`); the exit code.
pub fn main(app_home: &Path, args: &[String]) -> i32 {
    let store = Store::in_app_home(app_home);
    match run(&store, args) {
        Ok(code) => code,
        Err(e) => {
            eprintln!("fireflies iroh: {e:#}");
            1
        }
    }
}

struct Args {
    words: Vec<String>,
    flags: Vec<(String, Option<String>)>,
}

const VALUED: &[&str] = &["--ssh", "--relay", "--bind", "--name", "--minutes"];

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

fn run(store: &Store, args: &[String]) -> Result<i32> {
    let a = parse(args)?;
    let word = a.words.first().map(String::as_str);
    match word {
        None | Some("help") => {
            print!("{HELP}");
            Ok(if word.is_none() && !a.has("--help") && !a.has("-h") { 2 } else { 0 })
        }
        _ if a.has("--help") => {
            print!("{HELP}");
            Ok(0)
        }
        Some("serve") => {
            a.check(&["--ssh", "--relay", "--bind", "--relay-only"])?;
            let options = Options {
                ssh: a.get("--ssh").unwrap_or("127.0.0.1:22").parse().context("--ssh takes an address and port, like 127.0.0.1:22")?,
                relay: Relay::parse(a.get("--relay").unwrap_or("n0"))?,
                bind: a.get("--bind").map(|b| bind_addr(b)).transpose()?,
                direct: !a.has("--relay-only"),
            };
            if options.relay == Relay::Off && !options.direct {
                bail!("--relay off with --relay-only leaves no path");
            }
            serve(store, options)
        }
        Some("pair") => {
            a.check(&["--name", "--minutes", "--no-qr"])?;
            match a.words.get(1) {
                Some(id) => {
                    let id = crate::parse_id(id)?;
                    let peer = store.add(&id, a.get("--name").unwrap_or("phone"), "cli")?;
                    println!("paired {} as {:?}", peer.id, peer.name);
                    Ok(0)
                }
                None => {
                    let minutes: u64 = a.get("--minutes").map(str::parse).transpose().context("--minutes takes a number")?.unwrap_or(CODE_TTL.as_secs() / 60);
                    let code = store.new_code(Duration::from_secs(minutes * 60))?;
                    let ticket = Ticket { addr: address(store)?, user: user(), code: Some(code) };
                    print_ticket(&ticket, !a.has("--no-qr"));
                    println!("Paste it on the phone (machines form: paste ticket) within {minutes} minutes. It works once.");
                    Ok(0)
                }
            }
        }
        Some("ticket") => {
            a.check(&["--no-qr"])?;
            let ticket = Ticket { addr: address(store)?, user: user(), code: None };
            print_ticket(&ticket, !a.has("--no-qr"));
            Ok(0)
        }
        Some("list") => {
            a.check(&["--json"])?;
            let paired = store.paired()?;
            if a.has("--json") {
                println!("{}", serde_json::to_string_pretty(&paired.paired)?);
            } else if paired.paired.is_empty() {
                println!("no paired phones (fireflies iroh pair)");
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
            let gone = store.remove(which)?;
            if gone.is_empty() {
                bail!("no paired phone matches {which:?} (fireflies iroh list)");
            }
            for p in gone {
                println!("unpaired {} ({})", p.id, p.name);
            }
            Ok(0)
        }
        Some("status") => {
            a.check(&["--json"])?;
            let key = store.secret_key()?;
            let status = store.status();
            if a.has("--json") {
                println!("{}", serde_json::json!({"id": key.public().to_string(), "serving": status, "paired": store.paired()?.paired.len(), "pending_codes": store.pending_codes()}));
                return Ok(0);
            }
            println!("id:       {}", key.public());
            match status {
                Some(s) => {
                    println!("serve:    running (pid {}, since {})", s.pid, date(s.started));
                    println!("relay:    {}", s.relay);
                    println!("to sshd:  {}", s.ssh);
                    for addr in &s.addr.addrs {
                        println!("address:  {}", show_addr(addr));
                    }
                }
                None => println!("serve:    not running (fireflies iroh serve)"),
            }
            println!("paired:   {} (fireflies iroh list)", store.paired()?.paired.len());
            println!("folder:   {}", store.dir().display());
            Ok(0)
        }
        Some(other) => bail!("unknown word {other:?} (fireflies iroh --help)"),
    }
}

fn bind_addr(text: &str) -> Result<std::net::SocketAddr> {
    if let Ok(a) = text.parse() {
        return Ok(a);
    }
    let ip: std::net::IpAddr = text.parse().with_context(|| format!("--bind takes an address (127.0.0.1) or address:port, not {text:?}"))?;
    Ok((ip, 0).into())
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

/// The address to put in a ticket: the running serve's, else the id alone
/// (enough with n0's lookup; serve has to run before the phone connects).
fn address(store: &Store) -> Result<iroh::EndpointAddr> {
    let key = store.secret_key()?;
    match store.status() {
        Some(s) if s.id == key.public().to_string() => Ok(s.addr),
        _ => {
            eprintln!("note: `fireflies iroh serve` is not running: the ticket holds this machine's id only, and the phone reaches it only while serve runs (with n0's relays, the default)");
            Ok(iroh::EndpointAddr::new(key.public()))
        }
    }
}

fn print_ticket(ticket: &Ticket, qr: bool) {
    let text = ticket.encode();
    if qr {
        if let Some(code) = qr_text(&text) {
            println!("{code}");
        }
    }
    println!("{text}");
}

fn qr_text(text: &str) -> Option<String> {
    use qrcode::render::unicode::Dense1x2;
    let code = qrcode::QrCode::with_error_correction_level(text.to_ascii_uppercase().as_bytes(), qrcode::EcLevel::L).ok()?;
    Some(code.render::<Dense1x2>().dark_color(Dense1x2::Light).light_color(Dense1x2::Dark).quiet_zone(true).build())
}

fn serve(store: &Store, options: Options) -> Result<i32> {
    let rt = runtime()?;
    rt.block_on(async {
        let server = Server::bind(store.clone(), options.clone(), |e| eprintln!("fireflies iroh: {e}")).await?;
        server.online(Duration::from_secs(10)).await;
        server.publish_status()?;
        eprintln!("fireflies iroh: serving {} (relay {}, streams to sshd at {}), {} paired", server.id(), options.relay, options.ssh, store.paired()?.paired.len());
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
        server.run(stop).await?;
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
        let id = crate::new_secret_key().public();
        assert_eq!(run(&store, &s(&["pair", &id.to_string(), "--name", "iPhone"])).unwrap(), 0);
        assert!(store.is_paired(&id));
        assert_eq!(run(&store, &s(&["list"])).unwrap(), 0);
        assert!(run(&store, &s(&["unpair", "nobody"])).is_err());
        assert_eq!(run(&store, &s(&["unpair", "iPhone"])).unwrap(), 0);
        assert!(!store.is_paired(&id));
        assert!(run(&store, &s(&["pair", "not-an-id"])).is_err());
        assert!(run(&store, &s(&["frobnicate"])).is_err());
    }

    #[test]
    fn a_pairing_ticket_carries_a_pending_code() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        assert_eq!(run(&store, &s(&["pair", "--no-qr", "--minutes", "1"])).unwrap(), 0);
        assert_eq!(store.pending_codes(), 1);
        assert!(qr_text("fireflies").is_some());
    }

    #[test]
    fn bind_takes_an_address_with_or_without_port() {
        assert_eq!(bind_addr("127.0.0.1").unwrap().to_string(), "127.0.0.1:0");
        assert_eq!(bind_addr("127.0.0.1:4000").unwrap().to_string(), "127.0.0.1:4000");
        assert!(bind_addr("x").is_err());
    }
}
