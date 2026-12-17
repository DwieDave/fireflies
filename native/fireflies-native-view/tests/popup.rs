//! A login popup opened as a tab keeps talking to the page that opened it
//! (WebKit engine). A fake identity provider on loopback, two origins on two
//! ports: an app page whose login button opens a popup, and provider pages
//! for each way a popup hands its result back:
//!
//! - a: `opener.postMessage` from the provider's page, then `window.close()`
//! - b: a redirect back to the app's origin; the opener polls `popup.closed`
//!   and reads `popup.location`, then closes the popup itself
//! - c: a redirect back to the app's origin, which tells the opener on a
//!   `BroadcastChannel`, then `window.close()`
//! - d: a `rel=noopener` link: the tab has no opener (and stays without one)
//! - e: a `window.open` with no user gesture: blocked, no tab at all
//! - g: a popup that closes itself before its tab took its view: it goes,
//!   and its page sees it closed
//! - f: the opener's tab closes while its popup is open: the popup's tab
//!   stays and keeps working
//!
//! The test plays the browser mod: it makes the opener's view with
//! `macos::ensure` as the mod's tab does, opens a tab for each `web.newTab`
//! (with its `popup` token, as the mod does), and disposes a tab on its
//! `web.close`. A click is `evaluateJavaScript`, which WebKit runs as a user
//! gesture. No window: the views sit in a plain view, off screen (no
//! NSApplication, no NSWindow).
//!
//! The run is a one-shot launchd job (`main` says why) with its own HOME
//! (CFFIXED_USER_HOME): the persistent store the mod uses (`persist: true`)
//! lands in a folder that goes after the run.

#[cfg(not(target_os = "macos"))]
fn main() {
    println!("popup: macOS only");
}

#[cfg(target_os = "macos")]
fn main() {
    mac::main();
}

#[cfg(target_os = "macos")]
mod mac {
    use fireflies_native_view::{Event, macos};
    use objc2::rc::Retained;
    use objc2::{MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::NSView;
    use objc2_foundation::{NSDate, NSPoint, NSRect, NSRunLoop, NSSize, NSString};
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

    pub fn main() {
        if std::env::var_os("FF_POPUP_TEST_HOME").is_some() {
            run();
            return;
        }
        // A WKWebView makes its process an app for LaunchServices (it gets an
        // ASN), and an app that ends takes its launchd coalition with it
        // (the coalition of the terminal it ran in: Developer's core and
        // agents). So the run is a one-shot launchd job, a coalition of its
        // own, with a HOME of its own for WebKit's store; this process waits
        // for it and prints what it printed. /private/tmp: the boot drive, whatever TMPDIR says.
        let home = std::path::PathBuf::from(format!("/private/tmp/ff-popup-test-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        let out = home.join("out.txt");
        let label = format!("dev.fireflies.native-view.popup-test.{}", std::process::id());
        let plist = home.join(format!("{label}.plist"));
        // A copy on the boot drive: a launchd job may not open a binary on
        // an external volume (target/ on one waits for a privacy prompt).
        let exe = home.join("popup-run");
        std::fs::copy(std::env::current_exe().unwrap(), &exe).unwrap();
        let esc = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
        std::fs::write(&plist, format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>{label}</string>
<key>ProgramArguments</key><array><string>{exe}</string></array>
<key>EnvironmentVariables</key><dict>
<key>CFFIXED_USER_HOME</key><string>{home}</string>
<key>FF_POPUP_TEST_HOME</key><string>{home}</string>
</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><false/>
<key>StandardOutPath</key><string>{out}</string>
<key>StandardErrorPath</key><string>{out}</string>
</dict></plist>"#,
            exe = esc(&exe.to_string_lossy()),
            home = esc(&home.to_string_lossy()),
            out = esc(&out.to_string_lossy()),
        )).unwrap();
        let uid = String::from_utf8(std::process::Command::new("/usr/bin/id").arg("-u").output().unwrap().stdout).unwrap();
        let domain = format!("gui/{}", uid.trim());
        let target = format!("{domain}/{label}");
        let launchctl = |args: &[&str]| std::process::Command::new("/bin/launchctl").args(args).output().unwrap();
        let booted = launchctl(&["bootstrap", &domain, &plist.to_string_lossy()]);
        assert!(booted.status.success(), "launchctl bootstrap: {}", String::from_utf8_lossy(&booted.stderr));
        let until = Instant::now() + Duration::from_secs(300);
        let mut code = None;
        while Instant::now() < until {
            std::thread::sleep(Duration::from_millis(500));
            let p = String::from_utf8_lossy(&launchctl(&["print", &target]).stdout).into_owned();
            if p.contains("state = running") {
                continue;
            }
            code = p.lines().find_map(|l| l.trim().strip_prefix("last exit code = ").map(|c| c.trim().parse::<i32>().unwrap_or(1)));
            if code.is_some() {
                break;
            }
        }
        launchctl(&["bootout", &target]);
        print!("{}", std::fs::read_to_string(&out).unwrap_or_default());
        let _ = std::fs::remove_dir_all(&home);
        match code {
            Some(0) => {}
            Some(c) => std::process::exit(c),
            None => {
                println!("popup: the run did not end in 300 s");
                std::process::exit(1);
            }
        }
    }

    // ---- the fake identity provider

    fn serve(listener: TcpListener, app: String, idp: String, results: Results) {
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (app, idp, results) = (app.clone(), idp.clone(), results.clone());
                std::thread::spawn(move || answer(stream, &app, &idp, &results));
            }
        });
    }

    fn query(path: &str, name: &str) -> Option<String> {
        let q = path.split_once('?')?.1;
        q.split('&').find_map(|kv| {
            let (k, v) = kv.split_once('=')?;
            (k == name).then(|| v.replace("%3A", ":").replace("%2F", "/").replace("%20", " "))
        })
    }

    fn answer(mut stream: TcpStream, app: &str, idp: &str, results: &Results) {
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

    fn app_page(idp: &str, auto: bool) -> String {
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

    fn post_message_page(app: &str) -> String {
        format!(
            r#"<!doctype html><title>idp a</title><script>
{REPORT}
report("a.opener", window.opener ? "yes" : "null");
if (window.opener) window.opener.postMessage({{ code: "A1" }}, "{app}");
setTimeout(() => window.close(), 300);
</script>"#
        )
    }

    fn broadcast_page() -> String {
        format!(
            r#"<!doctype html><title>callback c</title><script>
{REPORT}
new BroadcastChannel("auth").postMessage({{ code: new URLSearchParams(location.search).get("code") }});
setTimeout(() => window.close(), 300);
</script>"#
        )
    }

    fn noopener_page() -> String {
        format!(
            r#"<!doctype html><title>idp d</title><script>
{REPORT}
report("d.opener", window.opener ? "yes" : "null");
</script>"#
        )
    }

    // ---- the browser mod's part, played here

    struct Harness {
        mtm: MainThreadMarker,
        gpui: Retained<NSView>,
        container: Retained<NSView>,
        events: Rc<RefCell<Vec<Event>>>,
        /// Every event seen, by key: (name, data).
        seen: Vec<(String, &'static str, Value)>,
        /// The open tabs' keys.
        tabs: Vec<String>,
        /// Popups left without a tab (case g: the mod never draws it).
        ignore_popups: bool,
        next: u32,
    }

    impl Harness {
        fn new(mtm: MainThreadMarker) -> Self {
            let frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(800.0, 600.0));
            let container = NSView::initWithFrame(NSView::alloc(mtm), frame);
            let gpui = NSView::initWithFrame(NSView::alloc(mtm), frame);
            container.addSubview(&gpui);
            let events: Rc<RefCell<Vec<Event>>> = Rc::default();
            let sink = events.clone();
            macos::set_event_sink(move |e| sink.borrow_mut().push(e));
            Self { mtm, gpui, container, events, seen: Vec::new(), tabs: Vec::new(), ignore_popups: false, next: 1 }
        }

        fn props(url: &str, popup: Option<&str>) -> Value {
            let mut p = json!({ "kind": "web", "url": url, "persist": true, "zoom": 1.0, "pip": true, "tabs": true });
            if let Some(t) = popup {
                p["popup"] = json!(t);
            }
            p
        }

        /// A tab's view, as the mod's tab makes it.
        fn open(&mut self, url: &str, popup: Option<&str>) -> String {
            let key = format!("1:web-{}", self.next);
            self.next += 1;
            let gpui = Retained::as_ptr(&self.gpui) as *mut std::ffi::c_void;
            macos::ensure(&key, gpui, &Self::props(url, popup)).expect("ensure");
            self.tabs.push(key.clone());
            key
        }

        fn close(&mut self, key: &str) {
            macos::dispose(key);
            self.tabs.retain(|k| k != key);
        }

        /// Runs the main run loop a little and does what the mod does with
        /// the events that came.
        fn pump(&mut self, for_: Duration) {
            let until = Instant::now() + for_;
            while Instant::now() < until {
                let date = NSDate::dateWithTimeIntervalSinceNow(0.02);
                unsafe { NSRunLoop::currentRunLoop().runMode_beforeDate(objc2_foundation::NSDefaultRunLoopMode, &date) };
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
                        "web.close" if self.tabs.contains(&e.key) => self.close(&e.key.clone()),
                        _ => {}
                    }
                }
            }
        }

        fn pump_until(&mut self, timeout: Duration, done: impl Fn(&Self) -> bool) -> bool {
            let until = Instant::now() + timeout;
            while Instant::now() < until {
                if done(self) {
                    return true;
                }
                self.pump(Duration::from_millis(50));
            }
            done(self)
        }

        fn saw(&self, key: &str, name: &str) -> bool {
            self.seen.iter().any(|(k, n, _)| k == key && *n == name)
        }

        fn new_tabs_of(&self, key: &str) -> usize {
            self.seen.iter().filter(|(k, n, _)| k == key && *n == "web.newTab").count()
        }

        /// The WKWebView of the view made last (hosts go into the container in order).
        fn web_view(&self, nth_host: usize) -> Retained<WKWebView> {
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

        fn click(&self, web: &WKWebView, script: &str) {
            let _ = self.mtm;
            unsafe { web.evaluateJavaScript_completionHandler(&NSString::from_str(script), None) };
        }
    }

    fn run() {
        let mtm = MainThreadMarker::new().expect("main thread");
        let results: Results = Arc::default();
        let app_l = TcpListener::bind("127.0.0.1:0").unwrap();
        let idp_l = TcpListener::bind("127.0.0.1:0").unwrap();
        let app = format!("http://127.0.0.1:{}", app_l.local_addr().unwrap().port());
        let idp = format!("http://127.0.0.1:{}", idp_l.local_addr().unwrap().port());
        serve(app_l, app.clone(), idp.clone(), results.clone());
        serve(idp_l, app.clone(), idp.clone(), results.clone());
        println!("popup: app {app}, provider {idp}");

        let mut h = Harness::new(mtm);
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
            let hosts_before = h.container.subviews().count() - 1;
            let opener = h.open(&format!("{app}/app"), None);
            let loaded = h.pump_until(Duration::from_secs(10), |h| h.saw(&opener, "load.finish"));
            assert!(loaded, "the app page loaded");
            let web = h.web_view(hosts_before);
            let script = if case == "d" { "document.getElementById('d').click()".to_owned() } else { format!("login('{case}')") };
            h.click(&web, &script);
            let tabs = h.pump_until(Duration::from_secs(5), |h| h.new_tabs_of(&opener) > 0);
            check(&format!("{case}: the popup is a tab"), tabs, format!("web.newTab {}", if tabs { "seen" } else { "never came" }));
            let popup_key = h.tabs.last().cloned().unwrap_or_default();
            match case {
                "a" => {
                    h.pump_until(Duration::from_secs(6), |_| get("a").is_some() && get("a.opener").is_some());
                    let closed = h.pump_until(Duration::from_secs(3), |h| h.saw(&popup_key, "web.close"));
                    check("a: window.open gives the page a window", get("a.handle").as_deref() == Some("window"), format!("{:?}", get("a.handle")));
                    check("a: the popup has window.opener", get("a.opener").as_deref() == Some("yes"), format!("{:?}", get("a.opener")));
                    check("a: the opener hears postMessage", get("a").as_deref() == Some("ok:A1"), format!("{:?}", get("a")));
                    check("a: window.close() closes the tab", closed && !h.tabs.contains(&popup_key), format!("web.close {}", if closed { "seen" } else { "never came" }));
                }
                "b" => {
                    h.pump_until(Duration::from_secs(6), |_| get("b").is_some());
                    let closed = h.pump_until(Duration::from_secs(3), |h| h.saw(&popup_key, "web.close"));
                    h.pump_until(Duration::from_secs(1), |_| get("b.closed").is_some());
                    check("b: window.open gives the page a window", get("b.handle").as_deref() == Some("window"), format!("{:?}", get("b.handle")));
                    check("b: the opener reads popup.location after the redirect", get("b").as_deref() == Some("ok:B1"), format!("{:?}", get("b")));
                    check("b: popup.close() from the opener closes the tab", closed && !h.tabs.contains(&popup_key), format!("web.close {}, popup.closed {:?}", if closed { "seen" } else { "never came" }, get("b.closed")));
                }
                "c" => {
                    h.pump_until(Duration::from_secs(6), |_| get("c").is_some());
                    let closed = h.pump_until(Duration::from_secs(3), |h| h.saw(&popup_key, "web.close"));
                    check("c: the opener hears the BroadcastChannel", get("c").as_deref() == Some("ok:C1"), format!("{:?}", get("c")));
                    check("c: window.close() closes the tab", closed && !h.tabs.contains(&popup_key), format!("web.close {}", if closed { "seen" } else { "never came" }));
                }
                _ => {
                    h.pump_until(Duration::from_secs(6), |_| get("d.opener").is_some());
                    check("d: a noopener tab has no window.opener", get("d.opener").as_deref() == Some("null"), format!("{:?}", get("d.opener")));
                    if tabs {
                        h.close(&popup_key);
                    }
                }
            }
            for k in h.tabs.clone() {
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
        let hosts_before = h.container.subviews().count() - 1;
        let opener = h.open(&format!("{app}/app"), None);
        h.pump_until(Duration::from_secs(10), |h| h.saw(&opener, "load.finish"));
        let web = h.web_view(hosts_before);
        h.ignore_popups = true;
        h.click(&web, "login('g')");
        let closed = h.pump_until(Duration::from_secs(6), |_| get("g.closed").is_some());
        h.ignore_popups = false;
        check("g: a popup closed before its tab came is closed for its page", closed && get("g.handle").as_deref() == Some("window"), format!("handle {:?}, popup.closed {:?}", get("g.handle"), get("g.closed")));
        drop(web);
        for k in h.tabs.clone() {
            h.close(&k);
        }
        h.pump(Duration::from_millis(200));

        // The opener's tab closes while its popup is open: nothing crashes,
        // and the popup's tab stays, working.
        println!("case f");
        let hosts_before = h.container.subviews().count() - 1;
        let opener = h.open(&format!("{app}/app"), None);
        h.pump_until(Duration::from_secs(10), |h| h.saw(&opener, "load.finish"));
        let web = h.web_view(hosts_before);
        h.click(&web, "login('x')");
        h.pump_until(Duration::from_secs(5), |h| h.new_tabs_of(&opener) > 0);
        let popup_key = h.tabs.last().cloned().unwrap_or_default();
        h.pump_until(Duration::from_secs(5), |h| h.saw(&popup_key, "load.finish") || h.saw(&popup_key, "web.location"));
        let address = h.seen.iter().rev().find(|(k, n, _)| *k == popup_key && *n == "web.location").and_then(|(_, _, d)| d["href"].as_str().map(str::to_owned));
        check("f: the popup's tab hears its address", address.as_deref().is_some_and(|a| a.starts_with(&format!("{idp}/login"))), format!("{address:?}"));
        drop(web);
        h.close(&opener);
        h.pump(Duration::from_millis(300));
        let finished = h.seen.iter().filter(|(k, n, _)| *k == popup_key && *n == "load.finish").count();
        macos::call(&popup_key, "browser.navigate", &json!({ "url": format!("{app}/callback?code=F1") })).expect("navigate");
        let again = h.pump_until(Duration::from_secs(6), |h| h.seen.iter().filter(|(k, n, _)| *k == popup_key && *n == "load.finish").count() > finished);
        check("f: the popup outlives its opener's tab", again, format!("a load after the opener closed: {}", if again { "finished" } else { "never" }));
        for k in h.tabs.clone() {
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
}
