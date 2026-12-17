//! `fireflies phone <word>`: the phone's notifications from this machine
//! (the sender in `serve`, [`crate::notify`]; Apple's push service,
//! [`crate::apns`]).

use crate::apns::{self, Credentials};
use crate::notify::{self, Wants};
use crate::store::{Push, Store, date, now};
use anyhow::{Context as _, Result, bail};
use serde_json::json;

pub const HELP: &str = "\
fireflies phone: notifications on the Fireflies phone app when an agent here is blocked,
fails or finishes (sent through Apple's push service while the app is closed).

  fireflies phone status [--json]
                         the APNs key (ids only), the sender in the iroh endpoint, and
                         each paired phone's registration and setting
  fireflies phone apns <AuthKey_ID.p8> --key-id ID --team-id ID
                         Developer's APNs key from his Apple account into
                         <app home>/iroh/apns.json (mode 600); it never leaves this machine
  fireflies phone apns --remove
                         take the key out: nothing is sent any more
  fireflies phone register --id PHONE --token HEX|- --env development|production
                         --topic BUNDLE-ID [--events all|blocked|off] [--machine NAME]
                         the app runs this over its SSH session when it connects
                         (--token -: the token on stdin)
  fireflies phone unregister --id PHONE
                         forget a phone's token (unpairing does it too)
  fireflies phone test [--id PHONE]
                         a test notification to the registered phones, now

The sender runs inside the iroh endpoint (fireflies pair starts it) and follows the
agents only while the key is here and a phone has registered. --events: all (blocked,
error, and done after 2 min of work), blocked (blocked only), off.
";

/// Runs `fireflies phone` with its words after `phone` (`words`) and flags.
pub fn run(store: &Store, words: &[String], get: &dyn Fn(&str) -> Option<String>, has: &dyn Fn(&str) -> bool) -> Result<i32> {
    match words.first().map(String::as_str) {
        None | Some("help") => {
            print!("{HELP}");
            Ok(if words.is_empty() && !has("--help") { 2 } else { 0 })
        }
        _ if has("--help") => {
            print!("{HELP}");
            Ok(0)
        }
        Some("status") => status(store, has("--json")),
        Some("apns") if has("--remove") => {
            if apns::remove(store)? {
                println!("the APNs key is gone from {}: no notifications are sent", store.path("apns.json").display());
            } else {
                println!("no APNs key was here");
            }
            Ok(0)
        }
        Some("apns") => {
            let file = words.get(1).context("apns takes the .p8 file Apple gave (fireflies phone --help)")?;
            let pem = std::fs::read_to_string(file).with_context(|| format!("reading {file}"))?;
            let key_id = get("--key-id").context("--key-id: the key's id (ten characters, shown beside the key in Developer's Apple account)")?;
            let team_id = get("--team-id").context("--team-id: the team's id (ten characters, under Membership details)")?;
            let c = Credentials::new(&pem, &key_id, &team_id)?;
            apns::save(store, &c)?;
            println!("the APNs key {key_id} of team {team_id} is in {} (mode 600)", store.path("apns.json").display());
            println!("{}", sender_line(store));
            Ok(0)
        }
        Some("register") => {
            let id = get("--id").context("--id: the phone's endpoint id")?;
            let token = get("--token").context("--token: the phone's APNs device token")?;
            // `-`: on stdin (the app sends it so, out of its logged command line).
            let token = if token == "-" {
                let mut line = String::new();
                std::io::stdin().read_line(&mut line).context("reading the token from stdin")?;
                line.trim().to_ascii_lowercase()
            } else {
                token.to_ascii_lowercase()
            };
            if !apns::valid_token(&token) {
                bail!("--token is the device token in hex");
            }
            let env = get("--env").unwrap_or_else(|| "development".into());
            if !matches!(env.as_str(), "development" | "production") {
                bail!("--env is development or production (the app's aps-environment)");
            }
            let topic = get("--topic").context("--topic: the app's bundle id")?;
            if topic.is_empty() || !topic.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-') {
                bail!("--topic is a bundle id");
            }
            let events = Wants::parse(&get("--events").unwrap_or_else(|| "all".into()))?;
            let machine: String = get("--machine").unwrap_or_default().chars().filter(|c| !c.is_control()).take(64).collect();
            let push = Push { token, env, topic, events: events.as_str().into(), machine, at: now() };
            if !store.set_push(&id, Some(push))? {
                bail!("{id} is not a paired phone here: notifications come with the pairing (fireflies pair)");
            }
            let key = apns::load(store).ok().flatten().is_some();
            println!("{}", json!({ "registered": true, "events": events.as_str(), "apns_key": key, "serving": store.status().is_some() }));
            Ok(0)
        }
        Some("unregister") => {
            let id = get("--id").context("--id: the phone's endpoint id")?;
            if !store.set_push(&id, None)? {
                bail!("{id} is not a paired phone here");
            }
            println!("{}", json!({ "registered": false }));
            Ok(0)
        }
        Some("test") => {
            let Some(key) = apns::load(store)? else { bail!("{}", notify::NO_KEY) };
            let machine_id = store.secret_key()?.public().to_string();
            let only = get("--id");
            let phones: Vec<_> = store.paired()?.paired.into_iter().filter(|q| q.push.is_some() && only.as_ref().is_none_or(|o| q.id.starts_with(o.as_str()))).collect();
            if phones.is_empty() {
                bail!("{}", notify::NO_PHONE);
            }
            let rt = tokio::runtime::Builder::new_current_thread().enable_all().build()?;
            let client = apns::Client::new(None)?;
            let mut failed = false;
            for q in phones {
                let push = q.push.as_ref().expect("filtered");
                let machine = if push.machine.is_empty() { notify::default_machine_name() } else { push.machine.clone() };
                let sent = rt.block_on(client.send(&key, push, &notify::test_note(&machine_id, &machine)));
                if matches!(sent, apns::Sent::Gone(_)) {
                    store.drop_push(&q.id, &push.token)?;
                }
                failed |= !matches!(sent, apns::Sent::Ok(_));
                println!("{} ({}): {sent}", q.name, crate::short_id_text(&q.id));
            }
            Ok(if failed { 1 } else { 0 })
        }
        Some(other) => bail!("unknown word {other:?} (fireflies phone --help)"),
    }
}

fn sender_line(store: &Store) -> String {
    match (store.status(), notify::state(store)) {
        (None, _) => "sender: not running (it runs in the iroh endpoint; fireflies pair starts it)".into(),
        (Some(_), None) => "sender: the endpoint runs without one (an older fireflies: fireflies iroh stop, then fireflies iroh start)".into(),
        (Some(_), Some(s)) if s.watching => format!("sender: following the agents since {} (pid {}), {} sent", date(s.since), s.pid, s.sent),
        (Some(_), Some(s)) => format!("sender: waiting: {}", s.why),
    }
}

fn status(store: &Store, as_json: bool) -> Result<i32> {
    let key = apns::load(store);
    let state = notify::state(store);
    let paired = store.paired()?.paired;
    if as_json {
        let phones: Vec<_> = paired
            .iter()
            .map(|q| json!({ "id": q.id, "name": q.name, "events": q.push.as_ref().map(|p| p.events.clone()), "env": q.push.as_ref().map(|p| p.env.clone()), "machine": q.push.as_ref().map(|p| p.machine.clone()), "registered": q.push.as_ref().map(|p| p.at) }))
            .collect();
        let key = match &key {
            Ok(Some(c)) => json!({ "key_id": c.key_id, "team_id": c.team_id }),
            Ok(None) => json!(null),
            Err(e) => json!({ "error": format!("{e:#}") }),
        };
        println!("{}", serde_json::to_string_pretty(&json!({ "apns": key, "serving": store.status().is_some(), "sender": state, "phones": phones }))?);
        return Ok(0);
    }
    print!("{}", status_text(store)?);
    Ok(0)
}

/// `fireflies phone status` as text.
pub fn status_text(store: &Store) -> Result<String> {
    use std::fmt::Write as _;
    let mut out = String::new();
    match apns::load(store) {
        Ok(Some(c)) => writeln!(out, "APNs key: {} of team {} ({})", c.key_id, c.team_id, store.path("apns.json").display())?,
        Ok(None) => writeln!(out, "APNs key: none, so nothing is sent: fireflies phone apns <AuthKey.p8> --key-id … --team-id … (docs/ios-push.md)")?,
        Err(e) => writeln!(out, "APNs key: unreadable: {e:#}")?,
    }
    writeln!(out, "{}", sender_line(store))?;
    if let Some(last) = notify::state(store).and_then(|s| s.last) {
        writeln!(out, "last: {} {} of {} to {}: {}", date(last.at), last.event, last.terminal, last.to, last.outcome)?;
    }
    let paired = store.paired()?.paired;
    if paired.is_empty() {
        writeln!(out, "phones: none paired (fireflies pair)")?;
    }
    for q in &paired {
        match &q.push {
            Some(p) => writeln!(out, "phone {} ({}): {} ({}), registered {}", q.name, crate::short_id_text(&q.id), p.events, p.env, date(p.at))?,
            None => writeln!(out, "phone {} ({}): not registered (the app registers when it connects with notifications allowed)", q.name, crate::short_id_text(&q.id))?,
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_says_what_is_missing() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::in_app_home(dir.path());
        let text = status_text(&store).unwrap();
        assert!(text.contains("APNs key: none, so nothing is sent: fireflies phone apns"), "{text}");
        assert!(text.contains("sender: not running"), "{text}");
        assert!(text.contains("phones: none paired"), "{text}");
        let phone = crate::new_secret_key().public();
        store.add(&phone, "iPhone", "cli").unwrap();
        assert!(status_text(&store).unwrap().contains("phone iPhone"));
        assert!(status_text(&store).unwrap().contains("not registered"));
        let push = Push { token: "ab".repeat(32), env: "development".into(), topic: "dev.x".into(), events: "blocked".into(), machine: String::new(), at: 0 };
        assert!(store.set_push(&phone.to_string(), Some(push)).unwrap());
        assert!(status_text(&store).unwrap().contains("phone iPhone ("), "registered");
        assert!(status_text(&store).unwrap().contains("): blocked (development)"));
        assert!(!store.set_push(&crate::new_secret_key().public().to_string(), None).unwrap(), "only a paired phone");
    }
}
