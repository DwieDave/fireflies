//! The phone's notifications from this machine, sent while the app is
//! closed: when an agent here gets blocked on Developer (a permission, a
//! question), stops with an error, or finishes after working a while, each
//! phone that asked for it gets a notification through Apple (APNs,
//! [`crate::apns`]) with the agent's title, the machine and its space, and
//! one line that says what happened.
//!
//! The sender runs inside `fireflies iroh serve` ([`run`]), so it starts and
//! stops with the phone pairing (`--while-paired`). It follows herdr-core's
//! agents (`fireflies events --json`) only while Developer's APNs key is
//! here and some paired phone has registered a token without turning
//! notifications off; otherwise nothing runs and `notify.json` says why
//! (`fireflies phone status`).
//!
//! Which changes notify follows the desktop's rule (src/model.rs `alert`):
//! entering `blocked` and entering `error` always, leaving busy (working,
//! blocked, error) for `idle` or `done` only when the turn worked
//! [`DONE_AFTER`] or longer, one per stop. Sub-agents (a terminal with a
//! parent) report to their parent and notify nothing; other machines'
//! terminals (`machine/t3`) are their own sender's. A change waits
//! [`QUIET`] before it goes out: a newer one of the same terminal replaces
//! it, and one that no longer holds (blocked, then answered at the desk) is
//! dropped. On the phone a notification of a terminal replaces the one
//! before it (`apns-collapse-id`).
//!
//! What leaves the machine (through Apple): the agent's title (its name,
//! its own title, or the program), the space's name, the machine's name as
//! the phone calls it, and the line: for `blocked` the question the agent
//! reports (its 7501 message, else the question of Claude Code's
//! AskUserQuestion, else the tool it asks to use and that tool's
//! description), capped at [`LINE_MAX`] characters; never the screen.

use crate::apns::{self, Client, Credentials, Note, Sent};
use crate::store::{Push, Store, now};
use anyhow::{Result, bail};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tokio::io::AsyncBufReadExt as _;

/// How long a turn must have worked for its end to notify.
pub const DONE_AFTER: Duration = Duration::from_secs(120);
/// How long a change waits for a newer one of the same terminal.
pub const QUIET: Duration = Duration::from_secs(3);
/// How often the sender looks again at the key and the phones.
pub const CHECK: Duration = Duration::from_secs(2);
/// The longest line a notification carries (characters).
pub const LINE_MAX: usize = 160;
/// The longest title (characters).
pub const TITLE_MAX: usize = 60;

/// Which events a phone wants from this machine (its setting on the phone).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Wants {
    /// Blocked, error and done.
    All,
    /// Blocked only.
    Blocked,
    /// None (the token stays, for turning it on again).
    Off,
}

impl Wants {
    pub fn parse(s: &str) -> Result<Wants> {
        Ok(match s {
            "all" => Wants::All,
            "blocked" => Wants::Blocked,
            "off" => Wants::Off,
            _ => bail!("--events is all, blocked or off (got {s:?})"),
        })
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Wants::All => "all",
            Wants::Blocked => "blocked",
            Wants::Off => "off",
        }
    }

    pub fn takes(self, kind: Kind) -> bool {
        match self {
            Wants::All => true,
            Wants::Blocked => kind == Kind::Blocked,
            Wants::Off => false,
        }
    }
}

/// What a push registration wants (an unknown word: nothing).
pub fn wants(push: &Push) -> Wants {
    Wants::parse(&push.events).unwrap_or(Wants::Off)
}

/// What happened to an agent.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    Blocked,
    Done,
    Error,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Blocked => "blocked",
            Kind::Done => "done",
            Kind::Error => "error",
        }
    }
}

/// One change worth a notification.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Happened {
    /// herdr-core's address (`t12`).
    pub terminal: String,
    pub kind: Kind,
    /// What a person calls the agent.
    pub title: String,
    /// The space's name, or empty.
    pub space: String,
    /// For blocked: what it asks for (`permission`, `question`, `auth`), as the agent said.
    pub asks: String,
    /// The agent's own message (7501 `msg`).
    pub msg: String,
    /// How long the turn worked (for done).
    pub worked: Duration,
    /// When, in ms since 1970.
    pub at: u64,
}

#[derive(Clone, Debug, Default)]
struct Term {
    word: Option<String>,
    asks: String,
    msg: String,
    title: String,
    app: String,
    name: String,
    space: String,
    terminal_title: String,
    program: String,
    sub_agent: bool,
    working_since: Option<u64>,
    /// ms worked in this turn so far.
    worked: u64,
}

fn busy(word: Option<&str>) -> bool {
    matches!(word, Some("working" | "blocked" | "error"))
}

fn text(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_string()
}

impl Term {
    /// Takes a whole record (`created`, a snapshot).
    fn record(&mut self, r: &Value, now_ms: u64) {
        self.labels(&r["labels"], &r["name"]);
        self.sub_agent = !r["parent"].is_null();
        self.terminal_title = text(&r["title"]);
        self.program = r["argv"][0].as_str().map(|p| p.rsplit('/').next().unwrap_or(p).to_string()).unwrap_or_default();
        let word = r["status"]["state"].as_str().map(String::from);
        if word.as_deref() == Some("working") && self.word.as_deref() != Some("working") {
            self.working_since = Some(r["status_ms"].as_u64().unwrap_or(now_ms));
        }
        if word.as_deref() != Some("working") {
            self.working_since = None;
        }
        self.word = word;
        self.said(&r["status"]);
    }

    fn labels(&mut self, labels: &Value, name: &Value) {
        let given = labels["nocturne.name"].as_str().filter(|s| !s.trim().is_empty());
        self.name = given.map(String::from).unwrap_or_else(|| text(name));
        self.space = text(&labels["herdr.space"]);
    }

    fn said(&mut self, s: &Value) {
        self.asks = text(&s["kind"]);
        self.msg = text(&s["msg"]);
        self.title = text(&s["title"]);
        if let Some(app) = s["app"].as_str() {
            self.app = app.into();
        }
    }

    /// What a person calls it: its name, its own title, the terminal's title, the program.
    fn called(&self, address: &str) -> String {
        let title = self.terminal_title.trim_start_matches(|c: char| !c.is_alphanumeric()).trim();
        [self.name.trim(), self.title.trim(), title, self.app.trim(), self.program.trim()]
            .into_iter()
            .find(|s| !s.is_empty())
            .map(String::from)
            .unwrap_or_else(|| format!("terminal {address}"))
    }
}

/// The agents' words as `fireflies events --json` tells them, and what of
/// it is worth a notification.
pub struct Tracker {
    terms: HashMap<String, Term>,
    done_after: Duration,
}

impl Tracker {
    pub fn new(done_after: Duration) -> Tracker {
        Tracker { terms: HashMap::new(), done_after }
    }

    /// A terminal's word now (`blocked`, `working`, …).
    pub fn word(&self, terminal: &str) -> Option<&str> {
        self.terms.get(terminal).and_then(|t| t.word.as_deref())
    }

    /// One line of `events --json`: the snapshot it starts with, an event,
    /// or `missed` (a new snapshot). What it started, if worth a notification.
    pub fn line(&mut self, v: &Value, now_ms: u64) -> Option<Happened> {
        if v.get("method").is_none() && v.get("terminals").is_some() {
            self.resync(&v["terminals"], now_ms);
            return None;
        }
        match v["method"].as_str() {
            Some("missed") => {
                self.resync(&v["params"]["terminals"], now_ms);
                None
            }
            Some("event") => self.event(&v["params"], now_ms),
            _ => None,
        }
    }

    /// A snapshot: every terminal as it is (a change is not an event).
    fn resync(&mut self, list: &Value, now_ms: u64) {
        let mut old = std::mem::take(&mut self.terms);
        for r in list.as_array().into_iter().flatten() {
            let Some(address) = r["address"].as_str() else { continue };
            let mut t = old.remove(address).unwrap_or_default();
            t.record(r, now_ms);
            self.terms.insert(address.into(), t);
        }
    }

    fn event(&mut self, p: &Value, now_ms: u64) -> Option<Happened> {
        let address = p["terminal"].as_str()?;
        let data = &p["data"];
        match p["type"].as_str()? {
            "created" | "restarted" => self.terms.entry(address.into()).or_default().record(data, now_ms),
            "labels" => {
                let t = self.terms.entry(address.into()).or_default();
                match data.get("record") {
                    Some(r) => t.record(r, now_ms),
                    None => t.labels(&data["labels"], &Value::String(t.name.clone())),
                }
            }
            "title" => self.terms.entry(address.into()).or_default().terminal_title = text(&data["title"]),
            "removed" => {
                self.terms.remove(address);
            }
            "finished" => {
                let t = self.terms.entry(address.into()).or_default();
                (t.word, t.working_since, t.worked) = (None, None, 0);
            }
            "status" => return self.status(address, &data["status"], now_ms),
            _ => {}
        }
        None
    }

    fn status(&mut self, address: &str, s: &Value, now_ms: u64) -> Option<Happened> {
        let t = self.terms.entry(address.into()).or_default();
        let new = s["state"].as_str().map(String::from);
        let prev = std::mem::replace(&mut t.word, new.clone());
        t.said(s);
        let (prev, new) = (prev.as_deref(), new.as_deref());
        if prev == Some("working") && new != Some("working") {
            t.worked += now_ms.saturating_sub(t.working_since.take().unwrap_or(now_ms));
        }
        if new == Some("working") && prev != Some("working") {
            t.working_since = Some(now_ms);
        }
        let kind = if new == Some("blocked") && prev != Some("blocked") {
            Some(Kind::Blocked)
        } else if new == Some("error") && prev != Some("error") {
            Some(Kind::Error)
        } else if busy(prev) && matches!(new, Some("idle" | "done")) && Duration::from_millis(t.worked) >= self.done_after {
            Some(Kind::Done)
        } else {
            None
        };
        let worked = Duration::from_millis(t.worked);
        if !busy(new) {
            t.worked = 0;
        }
        if t.sub_agent || address.contains('/') {
            return None;
        }
        Some(Happened { terminal: address.into(), kind: kind?, title: t.called(address), space: t.space.clone(), asks: t.asks.clone(), msg: t.msg.clone(), worked, at: now_ms })
    }

    /// Whether `h` still holds (the agent is still blocked, still in error, still stopped).
    pub fn still(&self, h: &Happened) -> bool {
        let word = self.word(&h.terminal);
        match h.kind {
            Kind::Blocked => word == Some("blocked"),
            Kind::Error => word == Some("error"),
            Kind::Done => !busy(word),
        }
    }
}

fn cap(s: &str, max: usize) -> String {
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if s.chars().count() <= max {
        return s;
    }
    let mut out: String = s.chars().take(max - 1).collect();
    out.push('…');
    out
}

/// The question in a Claude Code hook record (defaults/mods/notifications/bin/claude-hook):
/// AskUserQuestion's first question, else the tool it asks to use and that tool's description.
pub fn hook_line(record: &Value) -> Option<String> {
    let tool = record["tool_name"].as_str()?;
    let input = &record["tool_input"];
    if tool == "AskUserQuestion" {
        return input["questions"][0]["question"].as_str().map(String::from);
    }
    Some(match input["description"].as_str().filter(|d| !d.trim().is_empty()) {
        Some(d) => format!("asks to use {tool}: {d}"),
        None => format!("asks to use {tool}"),
    })
}

/// The hook record Claude Code's hook wrote for `terminal` since `since_ms` (less a few seconds).
pub fn hook_record(terminal: &str, since_ms: u64) -> Option<Value> {
    if terminal.is_empty() || !terminal.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return None;
    }
    let state = std::env::var_os("XDG_STATE_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/state")))?;
    for app in ["fireflies", "herdr-app"] {
        let path = state.join(app).join("notify").join(format!("{terminal}.claude.json"));
        let Ok(meta) = std::fs::metadata(&path) else { continue };
        let written = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
        if written + 10_000 < since_ms {
            return None;
        }
        return serde_json::from_slice(&std::fs::read(&path).ok()?).ok();
    }
    None
}

fn minutes(d: Duration) -> String {
    let m = d.as_secs() / 60;
    match m {
        0 => format!("{} s", d.as_secs()),
        1..=59 => format!("{m} min"),
        _ => format!("{} h {} min", m / 60, m % 60),
    }
}

/// The notification's title (the agent), subtitle (the machine and the
/// space) and body (what happened); `hook`: a blocked agent's hook record.
pub fn lines(h: &Happened, machine: &str, hook: Option<&Value>) -> (String, String, String) {
    let subtitle = if h.space.trim().is_empty() { cap(machine, TITLE_MAX) } else { cap(&format!("{machine} · {}", h.space), TITLE_MAX) };
    let body = match h.kind {
        Kind::Blocked => {
            let question = Some(h.msg.trim()).filter(|m| !m.is_empty()).map(String::from).or_else(|| hook.and_then(hook_line));
            match question {
                Some(q) => format!("Needs you: {q}"),
                None => match h.asks.as_str() {
                    "permission" => "Needs you: asks for permission".into(),
                    "question" => "Needs you: asks a question".into(),
                    "auth" => "Needs you: asks to log in".into(),
                    _ => "Needs you".into(),
                },
            }
        }
        Kind::Error if h.msg.trim().is_empty() => "Stopped with an error".into(),
        Kind::Error => format!("Error: {}", h.msg.trim()),
        Kind::Done => format!("Finished after {}", minutes(h.worked)),
    };
    (cap(&h.title, TITLE_MAX), subtitle, cap(&body, LINE_MAX))
}

/// `apns-collapse-id` for a terminal of this machine (64 bytes at most):
/// a later notification of it replaces the one before on the phone.
pub fn collapse_id(machine_id: &str, terminal: &str) -> String {
    let id: String = machine_id.chars().take(20).collect();
    format!("{id}.{terminal}").chars().take(64).collect()
}

/// The notification for `h` from machine `machine_id`, called `machine` on the phone.
/// Its `ff` key is the contract with the phone app (docs/iroh.md, "Notifications").
pub fn note(h: &Happened, machine_id: &str, machine: &str, hook: Option<&Value>) -> Note {
    let (title, subtitle, body) = lines(h, machine, hook);
    let payload = json!({
        "aps": {
            "alert": { "title": title, "subtitle": subtitle, "body": body },
            "sound": "default",
            "thread-id": machine_id,
            "category": format!("ff.{}", h.kind.as_str()),
        },
        "ff": { "v": 1, "machine": machine_id, "terminal": h.terminal, "event": h.kind.as_str(), "space": h.space },
    });
    Note { collapse: collapse_id(machine_id, &h.terminal), payload }
}

/// A test notification (`fireflies phone test`): no `ff` key, a tap opens the app.
pub fn test_note(machine_id: &str, machine: &str) -> Note {
    let payload = json!({
        "aps": {
            "alert": { "title": "Fireflies", "subtitle": cap(machine, TITLE_MAX), "body": "A test: notifications from this machine reach this phone." },
            "sound": "default",
            "thread-id": machine_id,
        },
    });
    Note { collapse: collapse_id(machine_id, "test"), payload }
}

/// This machine's name for a phone that gave none.
pub fn default_machine_name() -> String {
    crate::pairing::local_name().map(|n| n.trim_end_matches(".local").to_string()).unwrap_or_else(|| "this machine".into())
}

/// What the running sender says about itself (`notify.json`).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct State {
    pub pid: u32,
    /// Seconds since 1970.
    pub since: u64,
    /// Following the core's agents now.
    pub watching: bool,
    /// Why not, when not.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub why: String,
    /// Notifications Apple took.
    pub sent: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last: Option<Last>,
}

/// The last notification and what came of it.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Last {
    pub at: u64,
    /// The phone's name.
    pub to: String,
    pub event: String,
    pub terminal: String,
    pub outcome: String,
}

/// The running sender's state; None when no `serve` runs it.
pub fn state(store: &Store) -> Option<State> {
    let s: Option<State> = store.read_json("notify.json").ok().flatten();
    s.filter(|s| crate::store::alive(s.pid))
}

fn publish(store: &Store, state: &State, written: &mut Option<State>) {
    if written.as_ref() != Some(state) && store.write_json("notify.json", state).is_ok() {
        *written = Some(state.clone());
    }
}

/// What the sender waits for, if anything: the key, a phone.
pub const NO_KEY: &str = "no APNs key on this machine: fireflies phone apns <AuthKey.p8> --key-id … --team-id …";
pub const NO_PHONE: &str = "no paired phone asked for notifications (the app registers when it connects)";

/// Whether there is something to send to: the key and how many phones want notifications.
pub fn ready(store: &Store) -> std::result::Result<(Credentials, usize), String> {
    let key = match apns::load(store) {
        Ok(Some(k)) => k,
        Ok(None) => return Err(NO_KEY.into()),
        Err(e) => return Err(format!("{e:#}")),
    };
    let phones = store.paired().map(|p| p.paired.iter().filter(|q| q.push.as_ref().is_some_and(|p| wants(p) != Wants::Off)).count()).unwrap_or(0);
    if phones == 0 {
        return Err(NO_PHONE.into());
    }
    Ok((key, phones))
}

/// How the sender reaches the core's events.
#[derive(Clone, Debug)]
pub struct CoreCommand {
    pub program: PathBuf,
    /// The name it runs under (the app binary is the CLI only as `fireflies`).
    pub arg0: Option<String>,
    pub args: Vec<String>,
}

impl CoreCommand {
    /// `fireflies events --json` through this binary: it finds the core as every `fireflies` word does.
    pub fn this_fireflies() -> Option<CoreCommand> {
        Some(CoreCommand { program: std::env::current_exe().ok()?, arg0: Some("fireflies".into()), args: vec!["events".into(), "--json".into()] })
    }
}

/// How the sender runs.
#[derive(Clone, Debug)]
pub struct Options {
    pub core: CoreCommand,
    /// Another APNs server (tests); None: Apple's, or [`apns::URL_ENV`].
    pub apns_url: Option<String>,
    pub done_after: Duration,
    pub quiet: Duration,
    pub check: Duration,
}

impl Options {
    pub fn new(core: CoreCommand) -> Options {
        Options { core, apns_url: None, done_after: DONE_AFTER, quiet: QUIET, check: CHECK }
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Sends `h` to every phone that wants it; what came of each.
pub async fn deliver(store: &Store, client: &Client, machine_id: &str, h: &Happened) -> Vec<(String, Sent)> {
    let Ok((key, _)) = ready(store) else { return vec![] };
    let Ok(paired) = store.paired() else { return vec![] };
    let hook = if h.kind == Kind::Blocked && h.msg.trim().is_empty() { hook_record(&h.terminal, h.at) } else { None };
    let mut out = vec![];
    for peer in paired.paired {
        let Some(push) = peer.push.as_ref().filter(|p| wants(p).takes(h.kind)) else { continue };
        let machine = if push.machine.trim().is_empty() { default_machine_name() } else { push.machine.clone() };
        let sent = client.send(&key, push, &note(h, machine_id, &machine, hook.as_ref())).await;
        if matches!(sent, Sent::Gone(_)) {
            let _ = store.drop_push(&peer.id, &push.token);
        }
        out.push((if peer.name.is_empty() { crate::short_id_text(&peer.id) } else { peer.name.clone() }, sent));
    }
    out
}

/// The sender: runs until its task is dropped (with `serve`).
pub async fn run(store: Store, machine_id: String, options: Options, log: impl Fn(String) + Send + Sync + 'static) {
    let client = match Client::new(options.apns_url.clone()) {
        Ok(c) => c,
        Err(e) => return log(format!("notifications: no APNs client: {e:#}")),
    };
    let mut state = State { pid: std::process::id(), since: now(), ..Default::default() };
    let mut written = None;
    let mut backoff = Duration::from_secs(1);
    loop {
        if let Err(why) = ready(&store) {
            (state.watching, state.why) = (false, why);
            publish(&store, &state, &mut written);
            tokio::time::sleep(options.check).await;
            continue;
        }
        let mut cmd = tokio::process::Command::new(&options.core.program);
        cmd.args(&options.core.args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).kill_on_drop(true);
        #[cfg(unix)]
        if let Some(arg0) = &options.core.arg0 {
            cmd.arg0(arg0);
        }
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                (state.watching, state.why) = (false, format!("cannot run {}: {e}", options.core.program.display()));
                publish(&store, &state, &mut written);
                tokio::time::sleep(backoff).await;
                backoff = (backoff * 2).min(Duration::from_secs(30));
                continue;
            }
        };
        let started = Instant::now();
        (state.watching, state.why) = (true, String::new());
        publish(&store, &state, &mut written);
        log("notifications: following the agents".into());
        let mut lines = tokio::io::BufReader::new(child.stdout.take().expect("piped")).lines();
        let mut tracker = Tracker::new(options.done_after);
        let mut waiting: HashMap<String, (Happened, Instant)> = HashMap::new();
        let mut tick = tokio::time::interval(Duration::from_millis(200));
        let mut checked = Instant::now();
        let why = loop {
            tokio::select! {
                line = lines.next_line() => match line {
                    Ok(Some(l)) => {
                        let Ok(v) = serde_json::from_str::<Value>(&l) else { continue };
                        if let Some(h) = tracker.line(&v, now_ms()) {
                            waiting.insert(h.terminal.clone(), (h, Instant::now() + options.quiet));
                        }
                    }
                    Ok(None) => break "the core's events ended".to_string(),
                    Err(e) => break format!("reading the core's events: {e}"),
                },
                _ = tick.tick() => {
                    let due: Vec<String> = waiting.iter().filter(|(_, (_, at))| *at <= Instant::now()).map(|(k, _)| k.clone()).collect();
                    for k in due {
                        let Some((h, _)) = waiting.remove(&k) else { continue };
                        if !tracker.still(&h) {
                            continue;
                        }
                        for (to, sent) in deliver(&store, &client, &machine_id, &h).await {
                            log(format!("notifications: {} of {} to {to}: {sent}", h.kind.as_str(), h.terminal));
                            if matches!(sent, Sent::Ok(_)) {
                                state.sent += 1;
                            }
                            state.last = Some(Last { at: now(), to, event: h.kind.as_str().into(), terminal: h.terminal.clone(), outcome: sent.to_string() });
                        }
                        publish(&store, &state, &mut written);
                    }
                    if checked.elapsed() >= options.check {
                        checked = Instant::now();
                        if let Err(why) = ready(&store) {
                            break why;
                        }
                    }
                }
            }
        };
        let _ = child.kill().await;
        log(format!("notifications: stopped following the agents: {why}"));
        (state.watching, state.why) = (false, why);
        publish(&store, &state, &mut written);
        if started.elapsed() < Duration::from_secs(10) {
            tokio::time::sleep(backoff).await;
            backoff = (backoff * 2).min(Duration::from_secs(30));
        } else {
            backoff = Duration::from_secs(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ev(terminal: &str, kind: &str, data: Value) -> Value {
        json!({ "jsonrpc": "2.0", "method": "event", "params": { "terminal": terminal, "type": kind, "data": data, "seq": 1 } })
    }

    fn status(terminal: &str, s: Value) -> Value {
        ev(terminal, "status", json!({ "status": s, "records": {}, "reported": true }))
    }

    fn created(terminal: &str, name: &str, parent: Option<&str>) -> Value {
        ev(terminal, "created", json!({ "address": terminal, "argv": ["/usr/bin/claude"], "name": name, "parent": parent, "labels": { "herdr.space": "api" }, "status": null, "title": "" }))
    }

    const MIN: u64 = 60_000;

    #[test]
    fn blocked_and_error_notify_on_entry_done_only_after_long_work() {
        let mut t = Tracker::new(DONE_AFTER);
        assert_eq!(t.line(&json!({ "channel": null, "seq": 0, "terminals": [] }), 0), None);
        assert_eq!(t.line(&created("t1", "fix login", None), 0), None);
        assert_eq!(t.line(&status("t1", json!({ "state": "working" })), 0), None);
        let b = t.line(&status("t1", json!({ "state": "blocked", "kind": "question", "msg": "Which file?", "app": "claude-code" })), MIN).unwrap();
        assert_eq!((b.kind, b.title.as_str(), b.space.as_str(), b.msg.as_str(), b.asks.as_str()), (Kind::Blocked, "fix login", "api", "Which file?", "question"));
        // Still blocked with a new message: no second notification.
        assert_eq!(t.line(&status("t1", json!({ "state": "blocked", "kind": "question", "msg": "Which file now?" })), MIN + 1), None);
        assert!(t.still(&b));
        // Answered, works on: one minute before the block, one after: 2 min in all.
        assert_eq!(t.line(&status("t1", json!({ "state": "working" })), 5 * MIN), None);
        let d = t.line(&status("t1", json!({ "state": "idle" })), 6 * MIN).unwrap();
        assert_eq!((d.kind, d.worked), (Kind::Done, Duration::from_secs(120)));
        assert!(t.still(&d));
        // A short turn ends without a word.
        assert_eq!(t.line(&status("t1", json!({ "state": "working" })), 7 * MIN), None);
        assert_eq!(t.line(&status("t1", json!({ "state": "done" })), 8 * MIN), None);
        // An error, always.
        assert_eq!(t.line(&status("t1", json!({ "state": "working" })), 9 * MIN), None);
        let e = t.line(&status("t1", json!({ "state": "error", "msg": "rate limited" })), 9 * MIN + 5).unwrap();
        assert_eq!((e.kind, e.msg.as_str()), (Kind::Error, "rate limited"));
        // Blocked again after the error goes out again.
        assert_eq!(t.line(&status("t1", json!({ "state": "blocked" })), 10 * MIN).map(|h| h.kind), Some(Kind::Blocked));
    }

    #[test]
    fn sub_agents_and_other_machines_say_nothing_and_a_snapshot_is_no_event() {
        let mut t = Tracker::new(DONE_AFTER);
        let snap = json!({ "seq": 3, "terminals": [
            { "address": "t2", "argv": ["claude"], "parent": "t1", "status": { "state": "working" }, "labels": {} },
            { "address": "t3", "argv": ["claude"], "parent": null, "status": { "state": "blocked" }, "status_ms": 5, "labels": {}, "title": "✳ Review the parser" },
        ] });
        assert_eq!(t.line(&snap, 0), None, "already blocked when the sender started: no notification");
        assert_eq!(t.word("t3"), Some("blocked"));
        assert_eq!(t.line(&status("t2", json!({ "state": "blocked" })), 10), None, "a sub-agent tells its parent");
        assert_eq!(t.line(&status("rohan/t4", json!({ "state": "blocked" })), 10), None, "another machine's own sender");
        assert_eq!(t.line(&status("t3", json!({ "state": "working" })), 10), None);
        let h = t.line(&status("t3", json!({ "state": "blocked" })), 20).unwrap();
        assert_eq!(h.title, "Review the parser", "the terminal's title, without its spinner");
        // A missed stream starts over from its snapshot.
        assert_eq!(t.line(&json!({ "method": "missed", "params": { "seq": 9, "terminals": [] } }), 30), None);
        assert_eq!(t.word("t3"), None);
    }

    #[test]
    fn the_lines_say_who_where_and_what_capped() {
        let h = Happened { terminal: "t3".into(), kind: Kind::Blocked, title: "fix login".into(), space: "api".into(), asks: "permission".into(), msg: String::new(), worked: Duration::ZERO, at: 0 };
        assert_eq!(lines(&h, "studio", None), ("fix login".into(), "studio · api".into(), "Needs you: asks for permission".into()));
        let ask = json!({ "tool_name": "AskUserQuestion", "tool_input": { "questions": [{ "question": "Which database?" }] } });
        assert_eq!(lines(&h, "studio", Some(&ask)).2, "Needs you: Which database?");
        let bash = json!({ "tool_name": "Bash", "tool_input": { "command": "rm -rf build", "description": "Clean the build" } });
        assert_eq!(lines(&h, "studio", Some(&bash)).2, "Needs you: asks to use Bash: Clean the build", "the agent's description, never the command");
        let long = Happened { msg: "x".repeat(500), ..h.clone() };
        let body = lines(&long, "studio", None).2;
        assert_eq!(body.chars().count(), LINE_MAX);
        assert!(body.ends_with('…'));
        let done = Happened { kind: Kind::Done, worked: Duration::from_secs(250), space: String::new(), ..h.clone() };
        assert_eq!(lines(&done, "studio", None), ("fix login".into(), "studio".into(), "Finished after 4 min".into()));
        let err = Happened { kind: Kind::Error, ..h };
        assert_eq!(lines(&err, "studio", None).2, "Stopped with an error");
    }

    #[test]
    fn the_payload_keeps_the_contract_with_the_phone() {
        let h = Happened { terminal: "t12".into(), kind: Kind::Done, title: "a".into(), space: "web".into(), asks: String::new(), msg: String::new(), worked: Duration::from_secs(200), at: 0 };
        let id = "a6ed431ff9".repeat(6) + "abcd";
        let n = note(&h, &id, "studio", None);
        assert_eq!(n.payload["ff"], json!({ "v": 1, "machine": id, "terminal": "t12", "event": "done", "space": "web" }));
        assert_eq!(n.payload["aps"]["alert"]["subtitle"], "studio · web");
        assert_eq!(n.payload["aps"]["thread-id"], id.as_str());
        assert!(n.collapse.len() <= 64 && n.collapse.ends_with(".t12"), "{}", n.collapse);
        assert_ne!(collapse_id(&id, "t1"), collapse_id(&id, "t12"));
        assert!(n.payload.to_string().len() < 4096);
        assert!(test_note(&id, "studio").payload.get("ff").is_none());
    }

    #[test]
    fn settings_pick_events() {
        assert!(Wants::All.takes(Kind::Done) && Wants::All.takes(Kind::Error));
        assert!(Wants::Blocked.takes(Kind::Blocked) && !Wants::Blocked.takes(Kind::Error) && !Wants::Blocked.takes(Kind::Done));
        assert!(!Wants::Off.takes(Kind::Blocked));
        assert!(Wants::parse("loud").is_err());
        for w in [Wants::All, Wants::Blocked, Wants::Off] {
            assert_eq!(Wants::parse(w.as_str()).unwrap(), w);
        }
    }
}
