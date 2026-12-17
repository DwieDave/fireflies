//! The popup cases (tests/popup.rs, examples/chromium_popup.rs): a fake
//! identity provider on loopback, two origins on two ports, and the browser
//! mod's part played against the crate's own `macos::ensure`, for either
//! engine. tests/popup.rs says what each case proves.

#![allow(dead_code)]

use fireflies_native_view::{Event, macos};
use objc2::rc::Retained;
use objc2::{MainThreadMarker, MainThreadOnly};
use objc2_app_kit::NSView;
use objc2_foundation::{NSDate, NSPoint, NSRect, NSRunLoop, NSSize};
use objc2_web_kit::WKWebView;
use serde_json::{Value, json};
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::rc::Rc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

type Results = Arc<Mutex<BTreeMap<String, String>>>;

// ---- the fake identity provider

pub fn serve(listener: TcpListener, app: String, idp: String, results: Results) {
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let (app, idp, results) = (app.clone(), idp.clone(), results.clone());
            std::thread::spawn(move || answer(stream, &app, &idp, &results));
        }
    });
}

pub fn query(path: &str, name: &str) -> Option<String> {
    let q = path.split_once('?')?.1;
    q.split('&').find_map(|kv| {
        let (k, v) = kv.split_once('=')?;
        (k == name).then(|| v.replace("%3A", ":").replace("%2F", "/").replace("%20", " "))
    })
}

pub fn answer(mut stream: TcpStream, app: &str, idp: &str, results: &Results) {
    let mut line = String::new();
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    if reader.read_line(&mut line).is_err() {
        return;
    }
    loop {
        let mut h = String::new();
        if reader.read_line(&mut h).is_err() || h == "\r\n" || h.is_empty() {
            break;
        }
    }
    let path = line.split_whitespace().nth(1).unwrap_or("/").to_owned();
    let route = path.split('?').next().unwrap_or("/");
    let (status, location, body) = match route {
        "/result" => {
            if let (Some(k), Some(v)) = (query(&path, "k"), query(&path, "v")) {
                results.lock().unwrap().insert(k, v);
            }
            ("200 OK", None, String::new())
        }
        "/app" => ("200 OK", None, app_page(idp, query(&path, "auto").is_some())),
        "/login" => match query(&path, "case").as_deref() {
            Some("a") => ("200 OK", None, post_message_page(app)),
            Some("b") => ("302 Found", Some(format!("{app}/callback?code=B1")), String::new()),
            Some("c") => ("302 Found", Some(format!("{app}/broadcast?code=C1")), String::new()),
            Some("d") => ("200 OK", None, noopener_page()),
            Some("g") => ("200 OK", None, "<script>window.close()</script>".into()),
            _ => ("200 OK", None, "<p>login</p>".into()),
        },
        "/callback" => ("200 OK", None, "<title>callback</title><p>signed in</p>".into()),
        "/broadcast" => ("200 OK", None, broadcast_page()),
        _ => ("404 Not Found", None, String::new()),
    };
    let mut head = format!("HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n", body.len());
    if let Some(l) = location {
        head.push_str(&format!("Location: {l}\r\n"));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body.as_bytes());
}

/// Reports go to the page's own server (`/result?k=&v=`).
const REPORT: &str = "const report = (k, v) => fetch(`/result?k=${k}&v=${encodeURIComponent(v)}`);";

pub fn app_page(idp: &str, auto: bool) -> String {
    format!(
        r#"<!doctype html><title>app</title>
<a id="d" href="{idp}/login?case=d" target="_blank" rel="noopener">d</a>
<script>
{REPORT}
const IDP = "{idp}";
let popup = null;
function login(kind) {{
  popup = window.open(`${{IDP}}/login?case=${{kind}}`, "login", "width=480,height=640");
  report(kind + ".handle", popup ? "window" : "null");
  if (kind === "g" && popup) {{
const t = setInterval(() => {{ if (popup.closed) {{ clearInterval(t); report("g.closed", "true"); }} }}, 50);
  }}
  if (kind === "b" && popup) {{
const t = setInterval(() => {{
  if (popup.closed) {{ clearInterval(t); report("b", "closed before the code"); return; }}
  let href = null;
  try {{ href = popup.location.href; }} catch (e) {{ return; }}
  if (href && href.startsWith(location.origin + "/callback")) {{
    clearInterval(t);
    report("b", "ok:" + new URL(href).searchParams.get("code"));
    popup.close();
    setTimeout(() => report("b.closed", String(popup.closed)), 300);
  }}
}}, 50);
  }}
}}
addEventListener("message", (e) => {{ if (e.origin === IDP && e.data && e.data.code) report("a", "ok:" + e.data.code); }});
new BroadcastChannel("auth").onmessage = (e) => report("c", "ok:" + e.data.code);
{auto}
</script>"#,
        auto = if auto { r#"addEventListener("load", () => report("e.handle", window.open(IDP + "/login?case=e") ? "window" : "null"));"# } else { "" },
    )
}

pub fn post_message_page(app: &str) -> String {
    format!(
        r#"<!doctype html><title>idp a</title><script>
{REPORT}
report("a.opener", window.opener ? "yes" : "null");
if (window.opener) window.opener.postMessage({{ code: "A1" }}, "{app}");
setTimeout(() => window.close(), 300);
</script>"#
    )
}

pub fn broadcast_page() -> String {
    format!(
        r#"<!doctype html><title>callback c</title><script>
{REPORT}
new BroadcastChannel("auth").postMessage({{ code: new URLSearchParams(location.search).get("code") }});
setTimeout(() => window.close(), 300);
</script>"#
    )
}

pub fn noopener_page() -> String {
    format!(
        r#"<!doctype html><title>idp d</title><script>
{REPORT}
report("d.opener", window.opener ? "yes" : "null");
</script>"#
    )
}

// ---- the browser mod's part, played here

/// The engine under test: its views' kind and how a click is given.
pub struct Engine {
    /// `web` (WebKit) or `chromium`.
    pub kind: &'static str,
    /// Runs `script` in the tab `key`'s page as a click would (a user gesture);
    /// `host`: its view's place among the views made (WebKit finds its view by it).
    pub click: fn(&Harness, key: &str, host: usize, script: &str),
}

pub struct Harness {
    pub engine: Engine,
    pub gpui: Retained<NSView>,
    pub container: Retained<NSView>,
    events: Rc<RefCell<Vec<Event>>>,
    /// Every event seen, by key: (name, data).
    pub seen: Vec<(String, &'static str, Value)>,
    /// The open tabs: key and props (each pump draws them again, as frames do).
    pub tabs: Vec<(String, Value)>,
    /// Popups left without a tab (case g: the mod never draws it).
    pub ignore_popups: bool,
    next: u32,
}

impl Harness {
    pub fn new(mtm: MainThreadMarker, engine: Engine) -> Self {
        let frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(800.0, 600.0));
        let container = NSView::initWithFrame(NSView::alloc(mtm), frame);
        let gpui = NSView::initWithFrame(NSView::alloc(mtm), frame);
        container.addSubview(&gpui);
        let events: Rc<RefCell<Vec<Event>>> = Rc::default();
        let sink = events.clone();
        macos::set_event_sink(move |e| sink.borrow_mut().push(e));
        Self { engine, gpui, container, events, seen: Vec::new(), tabs: Vec::new(), ignore_popups: false, next: 1 }
    }

    fn props(&self, url: &str, popup: Option<&str>) -> Value {
        let mut p = json!({ "kind": self.engine.kind, "url": url, "persist": true, "zoom": 1.0, "pip": true, "tabs": true });
        if let Some(t) = popup {
            p["popup"] = json!(t);
        }
        p
    }

    /// A tab's view, as the mod's tab makes it.
    pub fn open(&mut self, url: &str, popup: Option<&str>) -> String {
        let key = format!("1:web-{}", self.next);
        self.next += 1;
        let props = self.props(url, popup);
        macos::ensure(&key, self.gpui_ptr(), &props).expect("ensure");
        self.tabs.push((key.clone(), props));
        key
    }

    fn gpui_ptr(&self) -> *mut std::ffi::c_void {
        Retained::as_ptr(&self.gpui) as *mut std::ffi::c_void
    }

    pub fn keys(&self) -> Vec<String> {
        self.tabs.iter().map(|(k, _)| k.clone()).collect()
    }

    pub fn has(&self, key: &str) -> bool {
        self.tabs.iter().any(|(k, _)| k == key)
    }

    pub fn close(&mut self, key: &str) {
        macos::dispose(key);
        self.tabs.retain(|(k, _)| k != key);
    }

    /// Runs the main run loop a little and does what the mod does with
    /// the events that came.
    pub fn pump(&mut self, for_: Duration) {
        let until = Instant::now() + for_;
        while Instant::now() < until {
            let date = NSDate::dateWithTimeIntervalSinceNow(0.02);
            unsafe { NSRunLoop::currentRunLoop().runMode_beforeDate(objc2_foundation::NSDefaultRunLoopMode, &date) };
            // A frame: every tab's view is asked for again (a Chromium view
            // is made on the ask after Chromium's start).
            for (key, props) in self.tabs.clone() {
                let _ = macos::ensure(&key, self.gpui_ptr(), &props);
            }
            let events: Vec<Event> = std::mem::take(&mut *self.events.borrow_mut());
            for e in events {
                self.seen.push((e.key.clone(), e.name, e.data.clone()));
                match e.name {
                    "web.newTab" if self.ignore_popups => {}
                    "web.newTab" => {
                        let url = e.data["url"].as_str().unwrap_or("").to_owned();
                        let popup = e.data["popup"].as_str().map(str::to_owned);
                        self.open(&url, popup.as_deref());
                    }
                    "web.close" if self.has(&e.key) => self.close(&e.key.clone()),
                    _ => {}
                }
            }
        }
    }

    pub fn pump_until(&mut self, timeout: Duration, done: impl Fn(&Self) -> bool) -> bool {
        let until = Instant::now() + timeout;
        while Instant::now() < until {
            if done(self) {
                return true;
            }
            self.pump(Duration::from_millis(50));
        }
        done(self)
    }

    pub fn saw(&self, key: &str, name: &str) -> bool {
        self.seen.iter().any(|(k, n, _)| k == key && *n == name)
    }

    pub fn new_tabs_of(&self, key: &str) -> usize {
        self.seen.iter().filter(|(k, n, _)| k == key && *n == "web.newTab").count()
    }

    /// The WKWebView of the view made last (hosts go into the container in order).
    pub fn web_view(&self, nth_host: usize) -> Retained<WKWebView> {
        fn find(v: &NSView) -> Option<Retained<WKWebView>> {
            for s in v.subviews().iter() {
                if let Ok(w) = s.clone().downcast::<WKWebView>() {
                    return Some(w);
                }
                if let Some(w) = find(&s) {
                    return Some(w);
                }
            }
            None
        }
        let hosts = self.container.subviews();
        // Index 0 is the stand-in for GPUI's view.
        find(&hosts.objectAtIndex(nth_host + 1)).expect("a web view in the host")
    }
}

/// Every case on `engine`; exits 1 when one fails.
pub fn run(engine: Engine) {
    let mtm = MainThreadMarker::new().expect("main thread");
    let results: Results = Arc::default();
    let app_l = TcpListener::bind("127.0.0.1:0").unwrap();
    let idp_l = TcpListener::bind("127.0.0.1:0").unwrap();
    let app = format!("http://127.0.0.1:{}", app_l.local_addr().unwrap().port());
    let idp = format!("http://127.0.0.1:{}", idp_l.local_addr().unwrap().port());
    serve(app_l, app.clone(), idp.clone(), results.clone());
    serve(idp_l, app.clone(), idp.clone(), results.clone());
    println!("popup ({}): app {app}, provider {idp}", engine.kind);

    let mut h = Harness::new(mtm, engine);
    let get = |k: &str| results.lock().unwrap().get(k).cloned();
    let mut failed = Vec::new();
    let mut check = |name: &str, ok: bool, what: String| {
        println!("  {} {name}: {what}", if ok { "ok  " } else { "FAIL" });
        if !ok {
            failed.push(name.to_owned());
        }
    };

    // Each case: a fresh app tab, its login button, then the hand-back.
    for case in ["a", "b", "c", "d"] {
        println!("case {case}");
        let hosts_before = h.container.subviews().count().saturating_sub(1);
        let opener = h.open(&format!("{app}/app"), None);
        // The first page also waits for Chromium's start.
        let loaded = h.pump_until(Duration::from_secs(if case == "a" { 40 } else { 10 }), |h| h.saw(&opener, "load.finish"));
        if !loaded {
            println!("  FAIL {case}: the app page never loaded; its events:");
            for (k, n, d) in h.seen.iter().filter(|(k, _, _)| *k == opener) {
                println!("    {k} {n} {d}");
            }
            println!("  native.debug: {}", macos::debug());
            std::process::exit(1);
        }
        let script = if case == "d" { "document.getElementById('d').click()".to_owned() } else { format!("login('{case}')") };
        (h.engine.click)(&h, &opener, hosts_before, &script);
        let tabs = h.pump_until(Duration::from_secs(5), |h| h.new_tabs_of(&opener) > 0);
        check(&format!("{case}: the popup is a tab"), tabs, format!("web.newTab {}", if tabs { "seen" } else { "never came" }));
        let popup_key = h.keys().last().cloned().unwrap_or_default();
        match case {
            "a" => {
                h.pump_until(Duration::from_secs(6), |_| get("a").is_some() && get("a.opener").is_some());
                let closed = h.pump_until(Duration::from_secs(3), |h| h.saw(&popup_key, "web.close"));
                check("a: window.open gives the page a window", get("a.handle").as_deref() == Some("window"), format!("{:?}", get("a.handle")));
                check("a: the popup has window.opener", get("a.opener").as_deref() == Some("yes"), format!("{:?}", get("a.opener")));
                check("a: the opener hears postMessage", get("a").as_deref() == Some("ok:A1"), format!("{:?}", get("a")));
                check("a: window.close() closes the tab", closed && !h.has(&popup_key), format!("web.close {}", if closed { "seen" } else { "never came" }));
            }
            "b" => {
                h.pump_until(Duration::from_secs(6), |_| get("b").is_some());
                let closed = h.pump_until(Duration::from_secs(3), |h| h.saw(&popup_key, "web.close"));
                h.pump_until(Duration::from_secs(1), |_| get("b.closed").is_some());
                check("b: window.open gives the page a window", get("b.handle").as_deref() == Some("window"), format!("{:?}", get("b.handle")));
                check("b: the opener reads popup.location after the redirect", get("b").as_deref() == Some("ok:B1"), format!("{:?}", get("b")));
                check("b: popup.close() from the opener closes the tab", closed && !h.has(&popup_key), format!("web.close {}, popup.closed {:?}", if closed { "seen" } else { "never came" }, get("b.closed")));
            }
            "c" => {
                h.pump_until(Duration::from_secs(6), |_| get("c").is_some());
                let closed = h.pump_until(Duration::from_secs(3), |h| h.saw(&popup_key, "web.close"));
                check("c: the opener hears the BroadcastChannel", get("c").as_deref() == Some("ok:C1"), format!("{:?}", get("c")));
                check("c: window.close() closes the tab", closed && !h.has(&popup_key), format!("web.close {}", if closed { "seen" } else { "never came" }));
            }
            _ => {
                h.pump_until(Duration::from_secs(6), |_| get("d.opener").is_some());
                check("d: a noopener tab has no window.opener", get("d.opener").as_deref() == Some("null"), format!("{:?}", get("d.opener")));
                if tabs {
                    h.close(&popup_key);
                }
            }
        }
        for k in h.keys() {
            h.close(&k);
        }
        h.pump(Duration::from_millis(200));
    }

    // e: no user gesture, no tab.
    println!("case e");
    let opener = h.open(&format!("{app}/app?auto=1"), None);
    h.pump_until(Duration::from_secs(10), |h| h.saw(&opener, "load.finish"));
    h.pump_until(Duration::from_secs(3), |_| get("e.handle").is_some());
    h.pump(Duration::from_millis(500));
    check("e: a popup without a gesture is blocked", h.new_tabs_of(&opener) == 0 && get("e.handle").as_deref() == Some("null"), format!("web.newTab x{}, handle {:?}", h.new_tabs_of(&opener), get("e.handle")));

    // g: a popup that closes itself before its tab took its view goes,
    // and its page sees it closed.
    println!("case g");
    let hosts_before = h.container.subviews().count().saturating_sub(1);
    let opener = h.open(&format!("{app}/app"), None);
    h.pump_until(Duration::from_secs(10), |h| h.saw(&opener, "load.finish"));
    h.ignore_popups = true;
    (h.engine.click)(&h, &opener, hosts_before, "login('g')");
    let closed = h.pump_until(Duration::from_secs(6), |_| get("g.closed").is_some());
    h.ignore_popups = false;
    check("g: a popup closed before its tab came is closed for its page", closed && get("g.handle").as_deref() == Some("window"), format!("handle {:?}, popup.closed {:?}", get("g.handle"), get("g.closed")));
    for k in h.keys() {
        h.close(&k);
    }
    h.pump(Duration::from_millis(200));

    // The opener's tab closes while its popup is open: nothing crashes,
    // and the popup's tab stays, working.
    println!("case f");
    let hosts_before = h.container.subviews().count().saturating_sub(1);
    let opener = h.open(&format!("{app}/app"), None);
    h.pump_until(Duration::from_secs(10), |h| h.saw(&opener, "load.finish"));
    (h.engine.click)(&h, &opener, hosts_before, "login('x')");
    h.pump_until(Duration::from_secs(5), |h| h.new_tabs_of(&opener) > 0);
    let popup_key = h.keys().last().cloned().unwrap_or_default();
    h.pump_until(Duration::from_secs(5), |h| h.saw(&popup_key, "load.finish") || h.saw(&popup_key, "web.location"));
    let address = h.seen.iter().rev().find(|(k, n, _)| *k == popup_key && *n == "web.location").and_then(|(_, _, d)| d["href"].as_str().map(str::to_owned));
    check("f: the popup's tab hears its address", address.as_deref().is_some_and(|a| a.starts_with(&format!("{idp}/login"))), format!("{address:?}"));
    h.close(&opener);
    h.pump(Duration::from_millis(300));
    let finished = h.seen.iter().filter(|(k, n, _)| *k == popup_key && *n == "load.finish").count();
    macos::call(&popup_key, "browser.navigate", &json!({ "url": format!("{app}/callback?code=F1") })).expect("navigate");
    let again = h.pump_until(Duration::from_secs(6), |h| h.seen.iter().filter(|(k, n, _)| *k == popup_key && *n == "load.finish").count() > finished);
    check("f: the popup outlives its opener's tab", again, format!("a load after the opener closed: {}", if again { "finished" } else { "never" }));
    for k in h.keys() {
        h.close(&k);
    }
    h.pump(Duration::from_millis(200));

    if failed.is_empty() {
        println!("popup: all green");
    } else {
        println!("popup: {} failed: {}", failed.len(), failed.join(", "));
        std::process::exit(1);
    }
}
