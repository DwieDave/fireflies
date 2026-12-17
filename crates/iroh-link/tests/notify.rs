//! The notification sender against a fake APNs (HTTP/2 on loopback, no
//! TLS: it checks each JWT's ES256 signature with a throwaway key and keeps
//! every request) and a fake core (`tail -f` of a file the test writes
//! `events --json` lines to). Nothing reaches Apple.

use base64::Engine as _;
use fireflies_iroh::apns::{self, Credentials};
use fireflies_iroh::notify::{self, CoreCommand, Options, State};
use fireflies_iroh::store::{Push, Store};
use http_body_util::{BodyExt as _, Full};
use hyper::body::Bytes;
use serde_json::{Value, json};
use std::io::Write as _;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// What the fake APNs was sent.
#[derive(Clone, Debug)]
struct Got {
    path: String,
    topic: String,
    collapse: String,
    push_type: String,
    /// The JWT's claims, when its signature checked out.
    claims: Option<Value>,
    body: Value,
}

/// Device tokens the fake says are gone (410 Unregistered).
const GONE: &str = "dead";

fn throwaway_p8() -> String {
    use ring::signature::{ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair};
    let der = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &ring::rand::SystemRandom::new()).unwrap();
    let b = base64::engine::general_purpose::STANDARD.encode(der.as_ref());
    format!("-----BEGIN PRIVATE KEY-----\n{b}\n-----END PRIVATE KEY-----\n")
}

fn verify(jwt: &str, public: &[u8]) -> Option<Value> {
    let d = |s: &str| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(s).ok();
    let mut parts = jwt.split('.');
    let (h, c, s) = (parts.next()?, parts.next()?, parts.next()?);
    let header: Value = serde_json::from_slice(&d(h)?).ok()?;
    if header["alg"] != "ES256" {
        return None;
    }
    ring::signature::UnparsedPublicKey::new(&ring::signature::ECDSA_P256_SHA256_FIXED, public).verify(format!("{h}.{c}").as_bytes(), &d(s)?).ok()?;
    let mut claims: Value = serde_json::from_slice(&d(c)?).ok()?;
    claims["kid"] = header["kid"].clone();
    Some(claims)
}

async fn fake_apns(public: Vec<u8>) -> (String, Arc<Mutex<Vec<Got>>>) {
    let got: Arc<Mutex<Vec<Got>>> = Default::default();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let kept = got.clone();
    tokio::spawn(async move {
        while let Ok((tcp, _)) = listener.accept().await {
            let (got, public) = (kept.clone(), public.clone());
            tokio::spawn(async move {
                let service = hyper::service::service_fn(move |req: hyper::Request<hyper::body::Incoming>| {
                    let (got, public) = (got.clone(), public.clone());
                    async move {
                        let (parts, body) = req.into_parts();
                        let body = body.collect().await.map(|b| b.to_bytes()).unwrap_or_default();
                        let header = |k: &str| parts.headers.get(k).and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
                        let jwt = header("authorization").strip_prefix("bearer ").unwrap_or_default().to_string();
                        let path = parts.uri.path().to_string();
                        got.lock().unwrap().push(Got {
                            path: path.clone(),
                            topic: header("apns-topic"),
                            collapse: header("apns-collapse-id"),
                            push_type: header("apns-push-type"),
                            claims: verify(&jwt, &public),
                            body: serde_json::from_slice(&body).unwrap_or(Value::Null),
                        });
                        let (status, answer) = if verify(&jwt, &public).is_none() {
                            (403, r#"{"reason":"InvalidProviderToken"}"#)
                        } else if path.ends_with(&GONE.repeat(16)) {
                            (410, r#"{"reason":"Unregistered"}"#)
                        } else {
                            (200, "")
                        };
                        Ok::<_, std::convert::Infallible>(hyper::Response::builder().status(status).header("apns-id", "0000-1").body(Full::new(Bytes::from(answer))).unwrap())
                    }
                });
                let _ = hyper::server::conn::http2::Builder::new(hyper_util::rt::TokioExecutor::new()).serve_connection(hyper_util::rt::TokioIo::new(tcp), service).await;
            });
        }
    });
    (url, got)
}

fn ev(terminal: &str, kind: &str, data: Value) -> String {
    json!({ "jsonrpc": "2.0", "method": "event", "params": { "terminal": terminal, "type": kind, "data": data } }).to_string()
}

fn status(terminal: &str, state: &str, extra: Value) -> String {
    let mut s = json!({ "state": state });
    for (k, v) in extra.as_object().cloned().unwrap_or_default() {
        s[k] = v;
    }
    ev(terminal, "status", json!({ "status": s, "records": {}, "reported": true }))
}

fn created(terminal: &str, name: &str, parent: Option<&str>) -> String {
    ev(terminal, "created", json!({ "address": terminal, "argv": ["claude"], "name": name, "parent": parent, "labels": { "herdr.space": "api" }, "status": null, "title": "" }))
}

struct Core(std::path::PathBuf);

impl Core {
    fn say(&self, lines: &[String]) {
        let mut f = std::fs::OpenOptions::new().append(true).open(&self.0).unwrap();
        for l in lines {
            writeln!(f, "{l}").unwrap();
        }
    }
}

fn wait_for(what: &str, limit: Duration, mut ok: impl FnMut() -> bool) {
    let until = Instant::now() + limit;
    while !ok() {
        assert!(Instant::now() < until, "waited {limit:?} for {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn push(token: &str, events: &str) -> Push {
    Push { token: token.into(), env: "development".into(), topic: "dev.fireflies.phone".into(), events: events.into(), machine: "studio".into(), at: 1 }
}

#[test]
fn the_sender_tells_the_phones_what_their_settings_ask_for() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let home = tempfile::tempdir().unwrap();
    let store = Store::in_app_home(home.path());
    let machine_id = store.secret_key().unwrap().public().to_string();
    let phone = fireflies_iroh::new_secret_key().public();
    let quiet_phone = fireflies_iroh::new_secret_key().public();
    let gone_phone = fireflies_iroh::new_secret_key().public();
    for (p, name) in [(phone, "iPhone"), (quiet_phone, "iPad"), (gone_phone, "old")] {
        store.add(&p, name, "cli").unwrap();
    }
    let events = home.path().join("events.jsonl");
    std::fs::write(&events, "{\"channel\":null,\"seq\":0,\"terminals\":[]}\n").unwrap();
    let core = Core(events.clone());

    let creds = Credentials::new(&throwaway_p8(), "KEY1234567", "TEAM765432").unwrap();
    let (url, got) = rt.block_on(fake_apns(creds.public_key().unwrap()));
    let options = Options {
        core: CoreCommand { program: "/usr/bin/tail".into(), arg0: None, args: vec!["-n".into(), "+1".into(), "-f".into(), events.display().to_string()] },
        apns_url: Some(url),
        done_after: Duration::from_millis(1200),
        quiet: Duration::from_millis(400),
        check: Duration::from_millis(100),
    };
    let log: Arc<Mutex<Vec<String>>> = Default::default();
    let kept = log.clone();
    rt.spawn(notify::run(store.clone(), machine_id.clone(), options, move |l| kept.lock().unwrap().push(l)));
    let state = || notify::state(&store).unwrap_or_default();

    // 1. No key: the sender waits and says so; the core is not followed.
    wait_for("the state without a key", Duration::from_secs(5), || state().why == notify::NO_KEY);
    assert!(!state().watching);
    apns::save(&store, &creds).unwrap();
    wait_for("the state without a phone", Duration::from_secs(5), || state().why == notify::NO_PHONE);
    assert!(!state().watching);

    // 2. Phones register: one for all, one for blocked only, one whose token Apple says is gone.
    let token = "ab".repeat(32);
    store.set_push(&phone.to_string(), Some(push(&token, "all"))).unwrap();
    store.set_push(&quiet_phone.to_string(), Some(push(&"cd".repeat(32), "blocked"))).unwrap();
    store.set_push(&gone_phone.to_string(), Some(push(&GONE.repeat(16), "all"))).unwrap();
    wait_for("the sender following the core", Duration::from_secs(5), || state().watching);

    // 3. Blocked: every phone that wants it, once, with the agent's question.
    core.say(&[created("t1", "fix login", None), status("t1", "working", json!({})), status("t1", "blocked", json!({ "kind": "question", "msg": "Which file?" }))]);
    wait_for("the blocked notification", Duration::from_secs(5), || got.lock().unwrap().len() >= 3);
    std::thread::sleep(Duration::from_millis(600));
    let all = got.lock().unwrap().clone();
    assert_eq!(all.len(), 3, "one per phone: {all:#?}");
    let to_phone = all.iter().find(|g| g.path == format!("/3/device/{token}")).expect("the phone's");
    assert_eq!(to_phone.claims.as_ref().expect("a JWT signed with the key")["iss"], "TEAM765432");
    assert_eq!(to_phone.claims.as_ref().unwrap()["kid"], "KEY1234567");
    assert_eq!((to_phone.topic.as_str(), to_phone.push_type.as_str()), ("dev.fireflies.phone", "alert"));
    assert_eq!(to_phone.collapse, notify::collapse_id(&machine_id, "t1"));
    assert_eq!(to_phone.body["aps"]["alert"], json!({ "title": "fix login", "subtitle": "studio · api", "body": "Needs you: Which file?" }));
    assert_eq!(to_phone.body["ff"], json!({ "v": 1, "machine": machine_id, "terminal": "t1", "event": "blocked", "space": "api" }));
    // Apple said the old phone's token is gone: it left the paired entry, the entry stayed.
    let entry = |id: &fireflies_iroh::EndpointId| store.paired().unwrap().paired.into_iter().find(|q| q.id == id.to_string());
    wait_for("the gone token dropped", Duration::from_secs(2), || entry(&gone_phone).is_some_and(|q| q.push.is_none()));
    assert!(log.lock().unwrap().iter().any(|l| l.contains("token is gone")), "{:?}", log.lock().unwrap());

    // 4. Several changes within the quiet time: the last one that still holds, once.
    got.lock().unwrap().clear();
    core.say(&[status("t1", "working", json!({})), status("t1", "error", json!({ "msg": "rate limited" }))]);
    // Blocked and answered at the desk within the quiet time: nothing.
    core.say(&[created("t2", "docs", None), status("t2", "working", json!({})), status("t2", "blocked", json!({ "kind": "permission" })), status("t2", "working", json!({}))]);
    // A sub-agent: its parent's business.
    core.say(&[created("t3", "helper", Some("t1")), status("t3", "working", json!({})), status("t3", "blocked", json!({}))]);
    wait_for("the error", Duration::from_secs(5), || !got.lock().unwrap().is_empty());
    std::thread::sleep(Duration::from_millis(1000));
    let all = got.lock().unwrap().clone();
    assert_eq!(all.len(), 1, "the error to the phone that wants all, nothing else: {all:#?}");
    assert_eq!(all[0].body["ff"]["event"], "error");
    assert_eq!(all[0].body["aps"]["alert"]["body"], "Error: rate limited");

    // 5. Done: under the threshold nothing; over it once, to the phone that wants all.
    got.lock().unwrap().clear();
    core.say(&[created("t4", "tests", None), status("t4", "working", json!({})), status("t4", "idle", json!({}))]);
    std::thread::sleep(Duration::from_millis(900));
    assert!(got.lock().unwrap().is_empty(), "a short turn: {:#?}", got.lock().unwrap());
    core.say(&[status("t4", "working", json!({}))]);
    std::thread::sleep(Duration::from_millis(1400));
    core.say(&[status("t4", "done", json!({}))]);
    wait_for("the done notification", Duration::from_secs(5), || !got.lock().unwrap().is_empty());
    std::thread::sleep(Duration::from_millis(600));
    let all = got.lock().unwrap().clone();
    assert_eq!(all.len(), 1, "{all:#?}");
    assert_eq!(all[0].path, format!("/3/device/{token}"));
    assert_eq!(all[0].body["aps"]["alert"]["body"], "Finished after 1 s");
    assert!(state().sent >= 3);

    // 6. Unpairing takes the token with it; with no phone left the core is no longer followed.
    got.lock().unwrap().clear();
    assert_eq!(fireflies_iroh::pairing::unpair(&store, &phone.to_string()).unwrap().len(), 1);
    assert_eq!(fireflies_iroh::pairing::unpair(&store, &quiet_phone.to_string()).unwrap().len(), 1);
    wait_for("the sender idle again", Duration::from_secs(5), || state().why == notify::NO_PHONE && !state().watching);
    core.say(&[status("t1", "blocked", json!({}))]);
    std::thread::sleep(Duration::from_millis(800));
    assert!(got.lock().unwrap().is_empty());
    let st: State = state();
    assert_eq!(st.last.as_ref().map(|l| l.event.as_str()), Some("done"));
    rt.shutdown_background();
}
