//! Chromium (CEF) web views inside the Fireflies window (kind `chromium`).
//!
//! Ported from herdr-universal-preview's CEF engine (Apache-2.0, the same
//! origin as the rest of this crate) and fitted to the events the browser mod
//! reads from WebKit views (`web.location`, `load.*`, `web.newTab`, `web.icon`,
//! `web.video`).
//!
//! CEF runs in this process with an external message pump: a main-thread
//! timer calls `do_message_loop_work`, so GPUI keeps its own run loop. Each
//! browser is created as a child of its view's `HoleHost`; CEF's NSView is
//! then moved, hidden and masked like every other native view. On macOS a
//! browser with a parent view always runs in Alloy style: no `chrome://`
//! pages, no extensions.
//!
//! The CEF framework and its helper apps are not in the app bundle: they live
//! in one folder (`set_home`, the app's data folder), downloaded when the
//! person enables Chromium. The profile (logins, cache) is beside them, never
//! the person's Chrome profile.

use cef::*;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, AnyProtocol, Bool, Imp, Sel};
use objc2::{msg_send, sel};
use objc2_app_kit::NSView;
use objc2_foundation::NSTimer;
use serde_json::{Value, json};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::ffi::c_void;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

pub use crate::cef_layout::{FRAMEWORK, HELPER_BASE, HELPER_SUFFIXES};
use crate::cef_layout;

/// What the handlers learn about one browser, read by `state`.
#[derive(Default)]
pub struct Info {
    pub url: String,
    pub title: String,
    pub loading: bool,
    pub can_back: bool,
    pub can_forward: bool,
    pub progress: f64,
    pub video: bool,
    /// The page zoom the mod asked for (1 = 100%): Chromium keeps zoom per
    /// site, so it is set again after each page's load.
    pub zoom: f64,
}

pub struct ChromiumView {
    pub key: String,
    pub browser: Browser,
    pub info: Arc<Mutex<Info>>,
    pub generation: Arc<AtomicU64>,
    /// An inspector's view: its DevTools bridge token (crate::devtools).
    pub devtools_token: Option<String>,
}

/// A browser's view key, shared by its handlers: a popup's token until its
/// tab takes it (`adopt`), then the tab's key.
#[derive(Clone)]
pub struct ViewKey(Arc<Mutex<String>>);

impl ViewKey {
    fn new(key: &str) -> Self {
        Self(Arc::new(Mutex::new(key.to_owned())))
    }
    pub fn get(&self) -> String {
        self.0.lock().unwrap().clone()
    }
    fn set(&self, key: &str) {
        *self.0.lock().unwrap() = key.to_owned();
    }
}

/// The page that opened a popup, for the popup's `web.newTab` (said once
/// its browser exists: `on_after_created`).
#[derive(Clone)]
struct Opener {
    key: ViewKey,
    generation: Arc<AtomicU64>,
    url: String,
    token: String,
}

/// A page's popup (crate::popup): CEF keeps the opener relation for a popup
/// browser it creates itself (`on_before_popup` lets it, with the window
/// info and client given there), not for a browser made later on its
/// address. It is made as a child of a view out of any window (`PARKING`)
/// and waits here until its tab's view takes it (`adopt`).
struct Parked {
    browser: Browser,
    info: Arc<Mutex<Info>>,
    generation: Arc<AtomicU64>,
    key: ViewKey,
}

thread_local! {
    /// Popups waiting for their tab, by token.
    static PARKED: RefCell<HashMap<String, Parked>> = RefCell::new(HashMap::new());
    /// Where a popup's browser is made: a view in no window.
    static PARKING: RefCell<Option<Retained<NSView>>> = const { RefCell::new(None) };
    /// The browsers (by identifier, never reused) this app is closing
    /// (`ChromiumView::close`): their `do_close` goes on as before; any
    /// other is the page's `window.close()`.
    static CLOSING: RefCell<std::collections::HashSet<i32>> = RefCell::new(std::collections::HashSet::new());
    static STARTED: Cell<Option<bool>> = const { Cell::new(None) };
    static START_ERROR: RefCell<String> = const { RefCell::new(String::new()) };
    static PUMP: RefCell<Option<Retained<NSTimer>>> = const { RefCell::new(None) };
    static IN_PUMP: Cell<bool> = const { Cell::new(false) };
    /// Per DevTools bridge token: the observer on the inspected page.
    static OBSERVERS: RefCell<HashMap<String, Registration>> = RefCell::new(HashMap::new());
    /// CefAppProtocol's flag: `-[NSApplication sendEvent:]` is on the stack.
    static SENDING: Cell<bool> = const { Cell::new(false) };
    /// `sendEvent:` as the app class had it before ours wrapped it.
    static SEND_EVENT: Cell<Option<Imp>> = const { Cell::new(None) };
    /// This run's sandbox: on, or off and why (`sandbox_state`).
    static SANDBOX: RefCell<Option<Result<(), String>>> = const { RefCell::new(None) };
    /// When the sandboxed start counts as come up (its trial file goes).
    static TRIAL_UNTIL: Cell<Option<std::time::Instant>> = const { Cell::new(None) };
    /// The first start's steps (`startup_timings`).
    static STARTUP: RefCell<Vec<(&'static str, f64)>> = const { RefCell::new(Vec::new()) };
    /// When the first start began: later steps (the first browser, its first paint) count from it.
    static T0: Cell<Option<std::time::Instant>> = const { Cell::new(None) };
    /// Views waiting for Chromium's start (`defer`), told when it is done.
    static WAITING: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
    /// A start is scheduled (`defer`, `warm_after`).
    static SCHEDULED: Cell<bool> = const { Cell::new(false) };
    /// New browsers' views, see-through until their first paint (`reveal`), with a time it happens anyway.
    static HIDDEN: RefCell<HashMap<String, (Retained<NSView>, std::time::Instant)>> = RefCell::new(HashMap::new());
}

/// A step of the first start, at most once, in ms since it began.
fn step(name: &'static str) {
    let Some(t0) = T0.with(Cell::get) else { return };
    STARTUP.with(|s| {
        let mut s = s.borrow_mut();
        if !s.iter().any(|(n, _)| *n == name) {
            s.push((name, t0.elapsed().as_secs_f64() * 1000.0));
        }
    });
}

/// Whether a new Chromium view should wait for Chromium's start (not tried
/// yet in this run). The start then runs on a later turn of the run loop, so
/// the frame that asked for the view shows first with the mod's placeholder
/// under it (the start itself holds the main thread: loading the framework,
/// `initialize`). The view gets `chromium.starting`, then `chromium.started
/// { ok, error }`; its mod draws again and the view is made then.
pub fn defer(key: &str) -> bool {
    if STARTED.with(Cell::get).is_some() {
        return false;
    }
    let new = WAITING.with(|w| {
        let mut w = w.borrow_mut();
        let new = !w.iter().any(|k| k == key);
        if new {
            w.push(key.to_owned());
        }
        new
    });
    if new {
        crate::macos::emit_event(key, 0, "chromium.starting", json!({}));
    }
    schedule(0.05);
    true
}

/// Has a throwaway helper process load the framework once, on a thread, so
/// the app's own load (on the main thread, when Chromium starts) is quick.
/// The first load of a framework file the system hasn't loaded before takes
/// seconds (2.3 s measured for CEF 156 on an M-series Mac; later loads, in
/// any process, 25 ms): its one-time checks of a new 330 MB binary. Once per
/// run, when Chromium is there and not started.
pub fn preload() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    if started() || !present() {
        return;
    }
    let Some(p) = place() else { return };
    let helper = if p.bundled { cef_layout::helper_exe(&p.frameworks, "") } else { match helper_source() { Some(h) => h, None => return } };
    let lib = p.frameworks.join(FRAMEWORK).join(cef_layout::FRAMEWORK_BINARY);
    ONCE.call_once(|| {
        std::thread::spawn(move || {
            let _ = std::process::Command::new(&helper)
                .arg(cef_layout::PRELOAD_SWITCH)
                .arg(&lib)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status();
        });
    });
}

/// Starts Chromium `seconds` from now if nothing has (the app warms it when
/// new web panes open in Chromium, so the first one opens at once).
pub fn warm_after(seconds: f64) {
    if MainThreadMarker::new().is_some() && STARTED.with(Cell::get).is_none() && present() {
        schedule(seconds);
    }
}

fn schedule(seconds: f64) {
    if SCHEDULED.with(|s| s.replace(true)) {
        return;
    }
    let block = block2::RcBlock::new(|_t: std::ptr::NonNull<NSTimer>| {
        SCHEDULED.with(|s| s.set(false));
        let Some(mtm) = MainThreadMarker::new() else { return };
        let r = ensure_started(mtm);
        let waiting = WAITING.with(|w| std::mem::take(&mut *w.borrow_mut()));
        for key in waiting {
            crate::macos::emit_event(&key, 0, "chromium.started", json!({ "ok": r.is_ok(), "error": r.as_ref().err() }));
        }
    });
    let timer = unsafe { NSTimer::timerWithTimeInterval_repeats_block(seconds, false, &block) };
    unsafe {
        let run_loop: Retained<AnyObject> = msg_send![objc2::class!(NSRunLoop), mainRunLoop];
        let common = objc2_foundation::NSString::from_str("kCFRunLoopCommonModes");
        let _: () = msg_send![&*run_loop, addTimer: &*timer, forMode: &*common];
    }
}

/// How long a new page may stay see-through before it shows anyway.
const REVEAL_AFTER: std::time::Duration = std::time::Duration::from_secs(4);

/// A new browser's view stays see-through until its page has painted, so the
/// mod's placeholder shows under it instead of Chromium's white, then fades in.
fn hide_until_painted(key: &str, view: &Retained<NSView>) {
    view.setAlphaValue(0.0);
    HIDDEN.with(|h| h.borrow_mut().insert(key.to_owned(), (view.clone(), std::time::Instant::now() + REVEAL_AFTER)));
}

/// `key`'s page has painted (or loaded, failed, or waited long enough): it fades in.
fn reveal(key: &str) {
    let Some((view, _)) = HIDDEN.with(|h| h.borrow_mut().remove(key)) else { return };
    step("first paint");
    unsafe {
        let ctx = objc2::class!(NSAnimationContext);
        let _: () = msg_send![ctx, beginGrouping];
        let current: Retained<AnyObject> = msg_send![ctx, currentContext];
        let _: () = msg_send![&*current, setDuration: 0.16f64];
        let animator: Retained<AnyObject> = msg_send![&*view, animator];
        let _: () = msg_send![&*animator, setAlphaValue: 1.0f64];
        let _: () = msg_send![ctx, endGrouping];
    }
}

/// The pages that waited `REVEAL_AFTER` show anyway.
fn reveal_overdue() {
    let now = std::time::Instant::now();
    let due: Vec<String> = HIDDEN.with(|h| h.borrow().iter().filter(|(_, (_, at))| now >= *at).map(|(k, _)| k.clone()).collect());
    for k in due {
        reveal(&k);
    }
}

/// Forgets a view that goes before it was shown.
pub fn forget(key: &str) {
    HIDDEN.with(|h| h.borrow_mut().remove(key));
    WAITING.with(|w| w.borrow_mut().retain(|k| k != key));
}

/// Where Chromium lives (`<app home>/chromium`, crate::cef_install): the
/// download, the profile, the log.
pub fn home() -> Option<PathBuf> {
    crate::cef_install::home()
}

/// The downloaded layout's own bundle. Chromium's processes find each other
/// by the outer bundle's identifier (the main process is given it as
/// `main_bundle_path`; a helper looks four levels up from its executable),
/// so outside the app bundle they get one of their own: a bundle with no
/// executable, only `Contents/Info.plist` and `Contents/Frameworks`.
pub const BUNDLE: &str = "Fireflies Chromium.app";
pub const BUNDLE_ID: &str = "dev.herdr.app.chromium";

/// Where this run's Chromium is (crate::cef_layout): inside the app, else
/// the data folder.
#[derive(Clone, Debug)]
pub struct Place {
    /// The bundle Chromium's processes meet by (`main_bundle_path`).
    pub bundle: PathBuf,
    /// Its `Contents/Frameworks`: the framework and the helper apps.
    pub frameworks: PathBuf,
    /// Inside the app (built or installed with it), not downloaded.
    pub bundled: bool,
}

pub fn place() -> Option<Place> {
    if let Some((app, frameworks)) = cef_layout::this_app_bundled() {
        return Some(Place { bundle: app, frameworks, bundled: true });
    }
    let home = home()?;
    Some(Place {
        bundle: crate::cef_install::build_dir(&home).join(BUNDLE),
        frameworks: crate::cef_install::frameworks_dir(&home),
        bundled: false,
    })
}

/// Whether Chromium can start: bundled in the app, or downloaded with the
/// app's helper to build the helper apps from.
pub fn present() -> bool {
    match place() {
        Some(p) if p.bundled => true,
        Some(p) => p.frameworks.join(FRAMEWORK).join(cef_layout::FRAMEWORK_BINARY).exists() && helper_source().is_some(),
        None => false,
    }
}

/// The helper executable the app ships beside its own (`fireflies-cef-helper`).
pub fn helper_source() -> Option<PathBuf> {
    // Resolved: the app may run through a link (a nix profile's bin/fireflies).
    let exe = std::env::current_exe().ok()?;
    let exe = std::fs::canonicalize(&exe).unwrap_or(exe);
    let p = exe.parent()?.join("fireflies-cef-helper");
    p.exists().then_some(p)
}

/// The downloaded layout's helper apps, beside the framework (they find it at
/// ../../.. from their executable), and its outer bundle's Info.plist. Built
/// from the app's own helper executable: (re)written when missing or when
/// the app's helper changed (an update), so they always match the app.
pub fn prepare_helpers(place: &Place) -> Result<(), String> {
    let src = helper_source().ok_or("the app has no Chromium helper (fireflies-cef-helper)")?;
    let plist = place.bundle.join("Contents").join("Info.plist");
    if !plist.exists() {
        std::fs::create_dir_all(&place.frameworks).map_err(|e| format!("bundle: {e}"))?;
        std::fs::write(&plist, cef_layout::outer_info_plist(BUNDLE_ID)).map_err(|e| format!("bundle: {e}"))?;
    }
    cef_layout::write_helpers(&place.frameworks, &src, BUNDLE_ID, crate::cef_install::CEF_VERSION.split('+').next().unwrap_or("0"))
}

/// The app's main bundle as Chromium sees it (`NSBundle.mainBundle`): what
/// the sandbox lets a helper read.
fn main_bundle() -> Option<PathBuf> {
    let path = objc2_foundation::NSBundle::mainBundle().bundlePath();
    Some(PathBuf::from(path.to_string()))
}

pub use crate::cef_layout::{NO_SANDBOX_ENV, SANDBOX_TRIAL};
const TRIAL_SECONDS: u64 = 15;

/// Whether this start runs Chromium sandboxed, and if not, why (for the log).
fn sandbox_choice(framework: &std::path::Path, helper: &std::path::Path, trial: &std::path::Path) -> Result<(), String> {
    cef_layout::sandbox_choice(main_bundle().as_deref(), framework, helper, Some(trial), std::env::var_os(NO_SANDBOX_ENV).is_some())
}

fn report(key: &ViewKey, generation: &AtomicU64, name: &'static str, data: Value) {
    crate::macos::emit_event(&key.get(), generation.load(Ordering::Relaxed), name, data);
}

/// Whether a popup's browser waits under `token`.
pub(crate) fn parked(token: &str) -> bool {
    PARKED.with(|p| p.try_borrow().is_ok_and(|p| p.contains_key(token)))
}

/// The popup `token`'s browser, for the tab `key` (its view goes into
/// `parent`, the tab's host, as `ensure` places any view). None: no popup
/// waits under that token.
pub fn adopt(token: &str, key: &str, parent: &NSView, generation: u64) -> Option<Result<(Retained<NSView>, ChromiumView), String>> {
    let Parked { browser, info, generation: g, key: k } = PARKED.with(|p| p.borrow_mut().remove(token))?;
    k.set(key);
    g.store(generation, Ordering::Relaxed);
    Some(browser_view(&browser).map(|view| {
        view.removeFromSuperview();
        parent.addSubview(&view);
        (view, ChromiumView { key: key.to_owned(), browser, info, generation: g, devtools_token: None })
    }))
}

/// Runs `script` in `key`'s page as a click would start it (DevTools'
/// Runtime.evaluate with `userGesture`, on CEF's in-process channel): for
/// examples/chromium_popup.rs, whose pages open their popup from a button.
#[doc(hidden)]
pub fn evaluate_as_click(key: &str, script: &str) -> Result<(), String> {
    let browser = crate::macos::chromium_browser(key).ok_or("no Chromium view by that key")?;
    let host = browser.host().ok_or("browser has no host")?;
    let mut params = dictionary_value_create().ok_or("no dictionary")?;
    params.set_string(Some(&CefString::from("expression")), Some(&CefString::from(script)));
    params.set_bool(Some(&CefString::from("userGesture")), 1);
    host.execute_dev_tools_method(0, Some(&CefString::from("Runtime.evaluate")), Some(&mut params));
    Ok(())
}

/// A parked popup no tab took (or that closed itself first) goes: its page
/// sees it closed.
fn drop_parked(token: &str) {
    let Some(p) = PARKED.with(|m| m.borrow_mut().remove(token)) else { return };
    CLOSING.with(|c| c.borrow_mut().insert(p.browser.identifier()));
    if let Some(h) = p.browser.host() {
        h.close_browser(1);
    }
    if let Ok(view) = browser_view(&p.browser) {
        view.removeFromSuperview();
    }
}

/// The view popups are made in, out of any window.
fn parking_view() -> Option<Retained<NSView>> {
    let mtm = MainThreadMarker::new()?;
    Some(PARKING.with(|p| {
        p.borrow_mut()
            .get_or_insert_with(|| {
                let frame = objc2_foundation::NSRect::new(objc2_foundation::NSPoint::new(0.0, 0.0), objc2_foundation::NSSize::new(800.0, 600.0));
                NSView::initWithFrame(<NSView as objc2::MainThreadOnly>::alloc(mtm), frame)
            })
            .clone()
    }))
}

fn pump() {
    if IN_PUMP.with(|p| p.replace(true)) {
        return;
    }
    do_message_loop_work();
    end_trial();
    reveal_overdue();
    // What the DevTools frontends sent: to their pages, on this (CEF's UI) thread.
    for (token, message) in crate::devtools::take_inbox() {
        let Some(target) = crate::devtools::target_of(&token) else { continue };
        let Some(browser) = crate::macos::chromium_browser(&target) else { continue };
        let Some(host) = browser.host() else { continue };
        if !OBSERVERS.with(|o| o.borrow().contains_key(&token)) {
            let mut obs = BridgeObserver::new(Some(token.clone()));
            if let Some(r) = host.add_dev_tools_message_observer(Some(&mut obs)) {
                OBSERVERS.with(|o| o.borrow_mut().insert(token.clone(), r));
            }
        }
        host.send_dev_tools_message(Some(&message));
    }
    IN_PUMP.with(|p| p.set(false));
}

/// A sandboxed start that has run `TRIAL_SECONDS` came up: its trial file goes.
fn end_trial() {
    let due = TRIAL_UNTIL.with(|t| t.get().is_some_and(|at| std::time::Instant::now() >= at));
    if due {
        TRIAL_UNTIL.with(|t| t.set(None));
        if let Some(h) = home() {
            let _ = std::fs::remove_file(h.join(SANDBOX_TRIAL));
        }
    }
}

wrap_app! {
    struct FirefliesApp;

    impl App {
        fn browser_process_handler(&self) -> Option<BrowserProcessHandler> {
            Some(FirefliesBrowserProcess::new())
        }
        // No login keychain: CEF's keychain item has a fixed name ("Chromium
        // Safe Storage") and every rebuild of the app has a new ad-hoc
        // signature, so macOS would ask again after each one and every page
        // would wait for the answer. Cookies stay in the app's own profile,
        // protected by the account's file permissions.
        fn on_before_command_line_processing(&self, _process_type: Option<&CefString>, command_line: Option<&mut CommandLine>) {
            if let Some(cl) = command_line {
                cl.append_switch(Some(&CefString::from("use-mock-keychain")));
            }
        }
    }
}

wrap_browser_process_handler! {
    struct FirefliesBrowserProcess;

    impl BrowserProcessHandler {
        // The 60 Hz timer already pumps; nothing extra to schedule.
        fn on_schedule_message_pump_work(&self, _delay_ms: i64) {}
    }
}

/// Loads and initializes CEF once (main thread). Later calls return the first result.
pub fn ensure_started(_mtm: MainThreadMarker) -> Result<(), String> {
    match STARTED.with(Cell::get) {
        Some(true) => return Ok(()),
        Some(false) => {
            let why = START_ERROR.with(|e| e.borrow().clone());
            return Err(format!("Chromium failed to start earlier in this run: {why}"));
        }
        None => {}
    }
    let r = start();
    if let Err(e) = &r {
        START_ERROR.with(|s| *s.borrow_mut() = e.clone());
    }
    STARTED.with(|s| s.set(Some(r.is_ok())));
    r
}

/// Whether CEF is running in this process.
pub fn started() -> bool {
    STARTED.with(Cell::get) == Some(true)
}

fn start() -> Result<(), String> {
    T0.with(|t| t.set(Some(std::time::Instant::now())));
    let place = place().ok_or("Chromium has no home folder")?;
    if !present() {
        return Err("Chromium isn't installed: enable it in Settings".into());
    }
    if !place.bundled {
        prepare_helpers(&place)?;
    }
    step("helpers");
    let framework = place.frameworks.join(FRAMEWORK);
    let helper = cef_layout::helper_exe(&place.frameworks, "");
    let home = home().ok_or("no home")?;
    let trial = home.join(SANDBOX_TRIAL);
    let sandbox = sandbox_choice(&framework, &helper, &trial);
    let lib = framework.join(cef_layout::FRAMEWORK_BINARY);
    let name = std::ffi::CString::new(lib.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    // Loads the framework of the pinned build; its initializers run on the
    // main thread, as CEF expects. Never unloaded while the app runs.
    if load_library(Some(unsafe { &*name.as_ptr().cast() })) != 1 {
        return Err(format!("can't load the Chromium framework at {}", framework.display()));
    }
    step("framework");
    let _ = api_hash(sys::CEF_API_VERSION_LAST, 0);
    install_app_protocol()?;
    let profile = home.join("profile");
    std::fs::create_dir_all(&profile).map_err(|e| format!("profile folder: {e}"))?;
    // CEF compares the cache path with the root by prefix: both resolved
    // (/var/tmp is /private/var/tmp).
    let profile = std::fs::canonicalize(&profile).map_err(|e| format!("profile folder: {e}"))?;
    let args = args::Args::new();
    if sandbox.is_ok() {
        // Removed again once Chromium has run a while (pump).
        let _ = std::fs::write(&trial, b"");
        TRIAL_UNTIL.with(|t| t.set(Some(std::time::Instant::now() + std::time::Duration::from_secs(TRIAL_SECONDS))));
    }
    let settings = Settings {
        // On where the layout allows it (crate::cef_layout says why not).
        no_sandbox: i32::from(sandbox.is_err()),
        external_message_pump: 1,
        multi_threaded_message_loop: 0,
        main_bundle_path: CefString::from(place.bundle.to_string_lossy().as_ref()),
        framework_dir_path: CefString::from(framework.to_string_lossy().as_ref()),
        browser_subprocess_path: CefString::from(helper.to_string_lossy().as_ref()),
        root_cache_path: CefString::from(profile.to_string_lossy().as_ref()),
        cache_path: CefString::from(profile.join("Default").to_string_lossy().as_ref()),
        persist_session_cookies: 1,
        log_severity: LogSeverity::WARNING,
        log_file: CefString::from(profile.join("chromium.log").to_string_lossy().as_ref()),
        remote_debugging_port: std::env::var("FIREFLIES_CHROMIUM_DEBUG_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(0),
        ..Default::default()
    };
    let mut app = FirefliesApp::new();
    if initialize(Some(args.as_main_args()), Some(&settings), Some(&mut app), std::ptr::null_mut()) != 1 {
        let _ = std::fs::remove_file(&trial);
        TRIAL_UNTIL.with(|t| t.set(None));
        return Err(format!("Chromium did not initialize (see {})", profile.join("chromium.log").display()));
    }
    step("initialize");
    let line = match &sandbox {
        Ok(()) => format!("fireflies: Chromium runs in its sandbox ({})", if place.bundled { "inside the app" } else { "its layout allows it" }),
        Err(why) => format!("fireflies: Chromium runs WITHOUT its sandbox: {why}"),
    };
    log_line(&profile, &line);
    SANDBOX.with(|s| *s.borrow_mut() = Some(sandbox));
    let block = block2::RcBlock::new(|_t: std::ptr::NonNull<NSTimer>| pump());
    let timer = unsafe { NSTimer::scheduledTimerWithTimeInterval_repeats_block(1.0 / 60.0, true, &block) };
    // Also while a menu tracks or a window resizes (the default mode stops then).
    unsafe {
        let run_loop: Retained<AnyObject> = msg_send![objc2::class!(NSRunLoop), mainRunLoop];
        let common = objc2_foundation::NSString::from_str("kCFRunLoopCommonModes");
        let _: () = msg_send![&*run_loop, addTimer: &*timer, forMode: &*common];
    }
    PUMP.with(|p| *p.borrow_mut() = Some(timer));
    Ok(())
}

/// A line in the app's log (stderr) and in Chromium's own (`profile/chromium.log`).
fn log_line(profile: &std::path::Path, line: &str) {
    eprintln!("{line}");
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(profile.join("chromium.log")) {
        let _ = writeln!(f, "{line}");
    }
}

/// Whether Chromium runs sandboxed in this app, and why not: `{ on, why }`
/// (null before it starts). In `native.debug` and the capabilities.
pub fn sandbox_state() -> Value {
    SANDBOX.with(|s| match &*s.borrow() {
        None => Value::Null,
        Some(Ok(())) => json!({ "on": true, "why": null }),
        Some(Err(why)) => json!({ "on": false, "why": why }),
    })
}

/// How long the first start took, step by step, in ms since it began:
/// `[{ step, ms }]` (helpers, framework, initialize, browser: the first one
/// made, first paint: its page painted). In `native.debug`.
pub fn startup_timings() -> Value {
    STARTUP.with(|s| Value::Array(s.borrow().iter().map(|(n, ms)| json!({ "step": n, "ms": (ms * 10.0).round() / 10.0 })).collect()))
}

/// CEF requires the application object to implement CefAppProtocol
/// (`isHandlingSendEvent`, `setHandlingSendEvent:`) and to set the flag while
/// `sendEvent:` runs. GPUI's `GPUIApplication` doesn't, and isn't ours to
/// subclass: the methods and the protocols are added to its class at run
/// time, and its `sendEvent:` is wrapped. Runs once, after the framework is
/// loaded (the protocols are defined in it).
fn install_app_protocol() -> Result<(), String> {
    unsafe extern "C-unwind" fn is_handling(_this: &AnyObject, _cmd: Sel) -> Bool {
        Bool::new(SENDING.with(Cell::get))
    }
    unsafe extern "C-unwind" fn set_handling(_this: &AnyObject, _cmd: Sel, on: Bool) {
        SENDING.with(|s| s.set(on.as_bool()));
    }
    unsafe extern "C-unwind" fn send_event(this: &AnyObject, cmd: Sel, event: *mut AnyObject) {
        let was = SENDING.with(|s| s.replace(true));
        if let Some(orig) = SEND_EVENT.with(Cell::get) {
            // SAFETY: the implementation `sendEvent:` had before this wrapper.
            let f: unsafe extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) = unsafe { std::mem::transmute(orig) };
            unsafe { f(this, cmd, event) };
        }
        SENDING.with(|s| s.set(was));
    }
    let app: Option<Retained<AnyObject>> = unsafe { msg_send![objc2::class!(NSApplication), sharedApplication] };
    let app = app.ok_or("no NSApplication")?;
    let cls: &AnyClass = app.class();
    if cls.responds_to(sel!(isHandlingSendEvent)) {
        return Ok(());
    }
    let cls_ptr = cls as *const AnyClass as *mut AnyClass;
    unsafe {
        let types_bool = c"c@:";
        let types_set = c"v@:c";
        let types_send = c"v@:@";
        objc2::ffi::class_addMethod(cls_ptr.cast(), sel!(isHandlingSendEvent), std::mem::transmute::<_, Imp>(is_handling as unsafe extern "C-unwind" fn(_, _) -> _), types_bool.as_ptr());
        objc2::ffi::class_addMethod(cls_ptr.cast(), sel!(setHandlingSendEvent:), std::mem::transmute::<_, Imp>(set_handling as unsafe extern "C-unwind" fn(_, _, _)), types_set.as_ptr());
        let m = objc2::ffi::class_getInstanceMethod(cls_ptr.cast(), sel!(sendEvent:));
        if m.is_null() {
            return Err("NSApplication has no sendEvent:".into());
        }
        let orig = objc2::ffi::method_getImplementation(m);
        SEND_EVENT.with(|s| s.set(orig));
        let ours = std::mem::transmute::<_, Imp>(send_event as unsafe extern "C-unwind" fn(_, _, _));
        // Added on the app's own class (it may only inherit NSApplication's),
        // else replaced there.
        if !objc2::ffi::class_addMethod(cls_ptr.cast(), sel!(sendEvent:), ours, types_send.as_ptr()).as_bool() {
            objc2::ffi::method_setImplementation(m, ours);
        }
        for name in [c"CrAppProtocol", c"CrAppControlProtocol", c"CefAppProtocol"] {
            if let Some(p) = AnyProtocol::get(name) {
                objc2::ffi::class_addProtocol(cls_ptr.cast(), p as *const AnyProtocol as *mut _);
            }
        }
    }
    Ok(())
}

/// Whether the app object now answers CefAppProtocol (for native.debug).
pub fn app_protocol() -> bool {
    let app: Option<Retained<AnyObject>> = unsafe { msg_send![objc2::class!(NSApplication), sharedApplication] };
    app.is_some_and(|a| a.class().responds_to(sel!(isHandlingSendEvent)))
}

/// Creates a browser as a child of `parent` (its view's HoleHost).
pub fn create(
    mtm: MainThreadMarker,
    key: &str,
    parent: &NSView,
    url: &str,
    generation: u64,
    tabs: bool,
) -> Result<(Retained<NSView>, ChromiumView), String> {
    ensure_started(mtm)?;
    let info = Arc::new(Mutex::new(Info::default()));
    let gen_cell = Arc::new(AtomicU64::new(generation));
    let mut window_info = WindowInfo::default().set_as_child(
        parent as *const NSView as *mut c_void as _,
        &Rect { x: 0, y: 0, width: 1, height: 1 },
    );
    // A browser with a native parent is always Alloy style on macOS.
    window_info.runtime_style = RuntimeStyle::ALLOY;
    let mut client = FirefliesClient::new(ViewKey::new(key), info.clone(), gen_cell.clone(), tabs, None);
    let browser = browser_host_create_browser_sync(
        Some(&window_info),
        Some(&mut client),
        Some(&CefString::from(url)),
        Some(&BrowserSettings::default()),
        None,
        None,
    )
    .ok_or("Chromium could not create a browser")?;
    step("browser");
    watch_media(&browser);
    let view = browser_view(&browser)?;
    hide_until_painted(key, &view);
    Ok((view, ChromiumView { key: key.to_owned(), browser, info, generation: gen_cell, devtools_token: None }))
}

/// An inspector view for the Chromium view `target`: the DevTools frontend
/// CEF ships, on the bridge (crate::devtools). Loaded as the browser's first
/// address: a page can't navigate to devtools://, the app can.
pub fn create_inspector(mtm: MainThreadMarker, key: &str, parent: &NSView, target: &str, generation: u64) -> Result<(Retained<NSView>, ChromiumView), String> {
    let (url, token) = crate::devtools::frontend(target)?;
    match create(mtm, key, parent, &url, generation, false) {
        Ok((view, mut c)) => {
            c.devtools_token = Some(token);
            Ok((view, c))
        }
        Err(e) => {
            crate::devtools::forget(&token);
            Err(e)
        }
    }
}

wrap_dev_tools_message_observer! {
    struct BridgeObserver {
        token: Option<String>,
    }

    impl DevToolsMessageObserver {
        // Everything the inspected page's DevTools agent says goes to the
        // frontend as it is.
        fn on_dev_tools_message(&self, _browser: Option<&mut Browser>, message: Option<&[u8]>) -> i32 {
            if let (Some(t), Some(m)) = (self.token.as_deref(), message) {
                crate::devtools::to_frontend(t, m);
            }
            1
        }
    }
}


fn browser_view(browser: &Browser) -> Result<Retained<NSView>, String> {
    let host = browser.host().ok_or("browser has no host")?;
    let handle = host.window_handle();
    // SAFETY: CEF returns the browser's NSView (a subview of its parent); we retain it.
    unsafe { Retained::retain(handle as *mut NSView) }.ok_or_else(|| "browser has no view".into())
}

impl ChromiumView {
    pub fn load(&self, url: &str, generation: u64) {
        self.generation.store(generation, Ordering::Relaxed);
        if let Some(f) = self.browser.main_frame() {
            f.load_url(Some(&CefString::from(url)));
        }
    }

    pub fn state(&self) -> Value {
        let i = self.info.lock().unwrap();
        let zoom = self.browser.host().map(|h| h.zoom_level()).unwrap_or(0.0);
        json!({
            "url": crate::redact_url(&i.url),
            "href": i.url,
            "title": i.title,
            "loading": i.loading,
            "progress": i.progress,
            "canGoBack": i.can_back,
            "canGoForward": i.can_forward,
            "zoomLevel": zoom,
            "video": i.video,
            "engine": "chromium",
            "devTools": self.browser.host().is_some_and(|h| h.has_dev_tools() != 0),
        })
    }

    /// The page zoom as a factor (1 = 100%); Chromium's level is log-1.2.
    pub fn set_zoom(&self, factor: f64) {
        self.info.lock().unwrap().zoom = factor;
        if let Some(h) = self.browser.host() {
            h.set_zoom_level(zoom_level(factor));
        }
    }

    pub fn action(&self, action: &str, args: &Value) -> Result<Value, String> {
        let b = &self.browser;
        let host = b.host().ok_or("browser has no host")?;
        match action {
            "browser.back" => {
                let could = b.can_go_back() != 0;
                b.go_back();
                return Ok(json!(could));
            }
            "browser.forward" => {
                let could = b.can_go_forward() != 0;
                b.go_forward();
                return Ok(json!(could));
            }
            "browser.reload" => {
                b.reload();
                return Ok(json!(true));
            }
            "browser.stop" => b.stop_load(),
            "browser.scroll" => {
                let script = crate::scroll_script(args)?;
                let f = b.main_frame().ok_or("browser has no page")?;
                f.execute_java_script(Some(&CefString::from(script.as_str())), None, 0);
            }
            "browser.zoomIn" => host.set_zoom_level(host.zoom_level() + 0.5),
            "browser.zoomOut" => host.set_zoom_level(host.zoom_level() - 0.5),
            "browser.zoomReset" => host.set_zoom_level(0.0),
            "focus" => host.set_focus(1),
            _ => return Err(format!("`{action}` is not available for Chromium views")),
        }
        Ok(Value::Null)
    }

    /// A popup's tab took this view: what it said before then, said again.
    pub fn adopted(&self) {
        let (state, loading) = {
            let i = self.info.lock().unwrap();
            (page_state(&i), i.loading)
        };
        let g = self.generation.load(Ordering::Relaxed);
        crate::macos::emit_event(&self.key, g, "web.location", state.clone());
        if !loading {
            crate::macos::emit_event(&self.key, g, "load.finish", state);
        }
    }

    pub fn close(&self) {
        forget(&self.key);
        CLOSING.with(|c| c.borrow_mut().insert(self.browser.identifier()));
        if let Some(t) = &self.devtools_token {
            OBSERVERS.with(|o| o.borrow_mut().remove(t));
            crate::devtools::forget(t);
        }
        if let Some(h) = self.browser.host() {
            h.close_browser(1);
        }
    }
}

/// Chromium's zoom level for a factor (its levels are powers of 1.2).
fn zoom_level(factor: f64) -> f64 {
    factor.max(0.01).ln() / 1.2f64.ln()
}

/// The marker a page script prefixes its console messages with. The page can
/// write the same text, so what comes through it only drives a button (the
/// picture in picture button), never anything that matters more.
const MARK: &str = "\u{2063}fireflies:";

/// Per document: whether it has a <video>, debounced, as page.rs does for WebKit.
const PAGE_SCRIPT: &str = r#"(() => {
  if (window.__firefliesPage) return; window.__firefliesPage = true;
  const M = "⁣fireflies:";
  let has = null, queued = false;
  const check = () => { queued = false; const now = document.querySelector("video") !== null; if (now !== has) { has = now; console.debug(M + JSON.stringify({ type: "video", has: now })); } };
  const soon = () => { if (!queued) { queued = true; setTimeout(check, 150); } };
  new MutationObserver(soon).observe(document, { childList: true, subtree: true });
  check();
})();"#;

/// Before any page script, in every frame (Page.addScriptToEvaluateOnNewDocument
/// through CEF's in-process DevTools channel: no port is opened): what a page
/// wants of media that this Chromium can't play (its build has no H.264, AAC
/// or DRM), reported once per document as `{ type: "media", reason, codec, sure }`.
/// Sure: a media element's own error (not supported / can't decode), a source
/// set but nothing found to play (networkState NO_SOURCE, readyState 0: what a
/// plain .mp4 shows), a refused DRM request. Likely (`sure: false`): the page
/// asked for H.264 or AAC (canPlayType, MediaSource.isTypeSupported), heard no,
/// then a play started and nothing played for 8 s. A no alone never counts:
/// YouTube asks for H.264, hears no and plays VP9.
const MEDIA_SCRIPT: &str = r#"(() => {
  if (window.__firefliesMedia) return; window.__firefliesMedia = true;
  const M = "\u2063fireflies:";
  let said = false, asked = null;
  const tell = (reason, codec, sure) => { if (said) return; said = true; try { console.debug(M + JSON.stringify({ type: "media", reason, codec: codec || asked || null, sure })); } catch {} };
  const proprietary = /avc1|avc3|hev1|hvc1|mp4a|ac-3|ec-3|video\/mp4|audio\/mp4|x-m4v|quicktime|audio\/aac/i;
  const note = (t, ok) => { if (!ok && typeof t === "string" && proprietary.test(t) && !asked) asked = t; };
  const cpt = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (t) { const r = cpt.call(this, t); note(t, r !== ""); return r; };
  for (const name of ["MediaSource", "ManagedMediaSource"]) {
    const MS = window[name];
    if (MS && MS.isTypeSupported) { const f = MS.isTypeSupported.bind(MS); MS.isTypeSupported = (t) => { const r = f(t); note(t, r); return r; }; }
  }
  if (navigator.requestMediaKeySystemAccess) {
    const r = navigator.requestMediaKeySystemAccess.bind(navigator);
    navigator.requestMediaKeySystemAccess = (ks, cfg) => r(ks, cfg).catch((e) => { tell("drm", String(ks), true); throw e; });
  }
  const stuck = (m) => m.networkState === 3 && m.readyState === 0 && Boolean(m.currentSrc || m.getAttribute("src") || m.querySelector("source"));
  addEventListener("error", (e) => {
    const t = e.target;
    if (t instanceof HTMLMediaElement && t.error && (t.error.code === 3 || t.error.code === 4)) tell("error", t.currentSrc, true);
    else if (t instanceof HTMLSourceElement) setTimeout(() => { const m = t.parentElement; if (m instanceof HTMLMediaElement && stuck(m)) tell("nosource", t.type || t.src, true); }, 0);
  }, true);
  addEventListener("play", (e) => {
    const m = e.target;
    if (!(m instanceof HTMLMediaElement)) return;
    const at = m.currentTime;
    setTimeout(() => { if (asked && !m.paused && m.readyState < 2 && m.currentTime === at) tell("probe", asked, false); }, 8000);
  }, true);
  // Polled from the parsed document on, every second for 20 s: a media
  // element's failure sets no error when nothing in its source was playable.
  const look = () => { for (const m of document.querySelectorAll("video, audio")) if (stuck(m)) { tell("nosource", m.currentSrc || m.getAttribute("src"), true); return true; } return false; };
  const poll = () => { let n = 0; const id = setInterval(() => { if (said || look() || ++n >= 20) clearInterval(id); }, 1000); };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", poll, { once: true }); else poll();
})();"#;

/// Registers MEDIA_SCRIPT for every document `browser` loads from now on.
fn watch_media(browser: &Browser) {
    let Some(host) = browser.host() else { return };
    let Some(mut params) = dictionary_value_create() else { return };
    params.set_string(Some(&CefString::from("source")), Some(&CefString::from(MEDIA_SCRIPT)));
    host.execute_dev_tools_method(0, Some(&CefString::from("Page.addScriptToEvaluateOnNewDocument")), Some(&mut params));
    let Some(mut paint) = dictionary_value_create() else { return };
    paint.set_string(Some(&CefString::from("source")), Some(&CefString::from(PAINT_SCRIPT)));
    host.execute_dev_tools_method(0, Some(&CefString::from("Page.addScriptToEvaluateOnNewDocument")), Some(&mut paint));
}

/// The top document has painted: two animation frames after its content is
/// parsed. Said once per document (`{ type: "paint" }`); the view fades in.
const PAINT_SCRIPT: &str = r#"(() => {
  if (window.__firefliesPaint || window !== window.top) return; window.__firefliesPaint = true;
  const M = "⁣fireflies:";
  const tell = () => requestAnimationFrame(() => requestAnimationFrame(() => console.debug(M + JSON.stringify({ type: "paint" }))));
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", tell, { once: true }); else tell();
})();"#;

wrap_client! {
    struct FirefliesClient {
        key: ViewKey,
        info: Arc<Mutex<Info>>,
        generation: Arc<AtomicU64>,
        tabs: bool,
        // A popup's browser: the page that opened it.
        opener: Option<Opener>,
    }

    impl Client {
        fn display_handler(&self) -> Option<DisplayHandler> {
            Some(FirefliesDisplay::new(self.key.clone(), self.info.clone(), self.generation.clone()))
        }
        fn load_handler(&self) -> Option<LoadHandler> {
            Some(FirefliesLoad::new(self.key.clone(), self.info.clone(), self.generation.clone()))
        }
        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(FirefliesLifeSpan::new(self.key.clone(), self.info.clone(), self.generation.clone(), self.tabs, self.opener.clone()))
        }
        fn request_handler(&self) -> Option<RequestHandler> {
            Some(FirefliesRequest::new(self.key.clone(), self.generation.clone(), self.tabs))
        }
    }
}

fn page_state(info: &Info) -> Value {
    json!({
        "url": crate::redact_url(&info.url),
        "href": info.url,
        "title": info.title,
        "loading": info.loading,
        "progress": info.progress,
        "canGoBack": info.can_back,
        "canGoForward": info.can_forward,
    })
}

wrap_display_handler! {
    struct FirefliesDisplay {
        key: ViewKey,
        info: Arc<Mutex<Info>>,
        generation: Arc<AtomicU64>,
    }

    impl DisplayHandler {
        fn on_address_change(&self, _browser: Option<&mut Browser>, frame: Option<&mut Frame>, url: Option<&CefString>) {
            if frame.is_some_and(|f| f.is_main() == 0) {
                return;
            }
            let state = {
                let mut i = self.info.lock().unwrap();
                i.url = url.map(|u| u.to_string()).unwrap_or_default();
                page_state(&i)
            };
            report(&self.key, &self.generation, "web.location", state);
        }
        fn on_title_change(&self, _browser: Option<&mut Browser>, title: Option<&CefString>) {
            let state = {
                let mut i = self.info.lock().unwrap();
                i.title = title.map(|t| t.to_string()).unwrap_or_default();
                page_state(&i)
            };
            report(&self.key, &self.generation, "web.location", state);
        }
        fn on_loading_progress_change(&self, _browser: Option<&mut Browser>, progress: f64) {
            self.info.lock().unwrap().progress = progress;
        }
        fn on_favicon_urlchange(&self, _browser: Option<&mut Browser>, icon_urls: Option<&mut CefStringList>) {
            // Iterate CEF's own (borrowed) list: cef-rs's `clone()` copies the
            // opaque handle and comes back empty (HUP's finding).
            let urls: Vec<String> = icon_urls.map(|l| std::mem::take(l).into_iter().collect()).unwrap_or_default();
            let href = urls.into_iter().find(|u| u.starts_with("https://") || u.starts_with("http://"));
            report(&self.key, &self.generation, "web.icon", json!({ "href": href }));
        }
        fn on_console_message(&self, _browser: Option<&mut Browser>, _level: LogSeverity, message: Option<&CefString>, _source: Option<&CefString>, _line: i32) -> i32 {
            let Some(text) = message.map(|m| m.to_string()) else { return 0 };
            let Some(rest) = text.strip_prefix(MARK) else { return 0 };
            let Ok(v) = serde_json::from_str::<Value>(rest) else { return 1 };
            if v["type"] == "paint" {
                reveal(&self.key.get());
                return 1;
            }
            if v["type"] == "video" {
                let has = v["has"].as_bool().unwrap_or(false);
                self.info.lock().unwrap().video = has;
                report(&self.key, &self.generation, "web.video", json!({ "present": has }));
            }
            if v["type"] == "media" {
                let reason = v["reason"].as_str().filter(|r| ["error", "nosource", "drm", "probe"].contains(r)).unwrap_or("error");
                let codec = v["codec"].as_str().map(|c| c.chars().take(120).collect::<String>());
                let sure = v["sure"].as_bool().unwrap_or(false);
                report(&self.key, &self.generation, "web.mediaUnsupported", json!({ "reason": reason, "codec": codec, "sure": sure }));
            }
            // Not in the log.
            1
        }
    }
}

wrap_load_handler! {
    struct FirefliesLoad {
        key: ViewKey,
        info: Arc<Mutex<Info>>,
        generation: Arc<AtomicU64>,
    }

    impl LoadHandler {
        fn on_loading_state_change(&self, _browser: Option<&mut Browser>, is_loading: i32, can_go_back: i32, can_go_forward: i32) {
            let state = {
                let mut i = self.info.lock().unwrap();
                i.loading = is_loading != 0;
                i.can_back = can_go_back != 0;
                i.can_forward = can_go_forward != 0;
                page_state(&i)
            };
            if is_loading == 0 {
                reveal(&self.key.get());
            }
            report(&self.key, &self.generation, if is_loading != 0 { "load.start" } else { "load.finish" }, state);
        }
        fn on_load_start(&self, _browser: Option<&mut Browser>, frame: Option<&mut Frame>, _transition_type: TransitionType) {
            if frame.is_some_and(|f| f.is_main() == 0) {
                return;
            }
            let state = {
                let mut i = self.info.lock().unwrap();
                i.video = false;
                page_state(&i)
            };
            report(&self.key, &self.generation, "load.commit", state);
        }
        fn on_load_end(&self, browser: Option<&mut Browser>, frame: Option<&mut Frame>, _http_status_code: i32) {
            let Some(f) = frame else { return };
            f.execute_java_script(Some(&CefString::from(PAGE_SCRIPT)), None, 0);
            // The mod's zoom, again: Chromium's is per site.
            let zoom = self.info.lock().unwrap().zoom;
            if f.is_main() != 0
                && zoom > 0.0
                && let Some(h) = browser.and_then(|b| b.host())
            {
                h.set_zoom_level(zoom_level(zoom));
            }
        }
        fn on_load_error(&self, _browser: Option<&mut Browser>, frame: Option<&mut Frame>, error_code: Errorcode, error_text: Option<&CefString>, failed_url: Option<&CefString>) {
            if frame.is_some_and(|f| f.is_main() == 0) {
                return;
            }
            let code: i32 = unsafe { std::mem::transmute_copy(&error_code) };
            // ERR_ABORTED (-3): a navigation replaced by another; not a failure to show.
            if code == -3 {
                return;
            }
            reveal(&self.key.get());
            let mut state = page_state(&self.info.lock().unwrap());
            state["message"] = json!(error_text.map(|t| t.to_string()).unwrap_or_default());
            state["code"] = json!(code);
            state["domain"] = json!("chromium");
            state["failingUrl"] = json!(failed_url.map(|u| u.to_string()));
            report(&self.key, &self.generation, "load.error", state);
        }
    }
}

/// `WindowOpenDisposition`'s raw value.
fn disposition(d: &WindowOpenDisposition) -> i32 {
    unsafe { std::mem::transmute_copy(d) }
}
/// cef_window_open_disposition_t: NEW_FOREGROUND_TAB 3, NEW_BACKGROUND_TAB 4.
const NEW_BACKGROUND_TAB: i32 = 4;

wrap_life_span_handler! {
    struct FirefliesLifeSpan {
        key: ViewKey,
        info: Arc<Mutex<Info>>,
        generation: Arc<AtomicU64>,
        tabs: bool,
        opener: Option<Opener>,
    }

    impl LifeSpanHandler {
        // target=_blank and window.open (user-initiated), for a mod that keeps
        // tabs: a popup's tab in front. CEF creates the popup's browser (so
        // the page keeps its window reference and the popup its opener), as
        // a child of the parking view, with a client of ours; its tab takes
        // it (`adopt`) once the mod heard `web.newTab { popup }`, said when
        // the browser exists (`on_after_created`). A background disposition
        // (a modifier click): a plain tab behind. No user gesture: blocked,
        // as WebKit does. Without tabs: in place.
        fn on_before_popup(
            &self,
            browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _popup_id: i32,
            target_url: Option<&CefString>,
            _target_frame_name: Option<&CefString>,
            target_disposition: WindowOpenDisposition,
            user_gesture: i32,
            _popup_features: Option<&PopupFeatures>,
            window_info: Option<&mut WindowInfo>,
            client: Option<&mut Option<Client>>,
            _settings: Option<&mut BrowserSettings>,
            _extra_info: Option<&mut Option<DictionaryValue>>,
            _no_javascript_access: Option<&mut i32>,
        ) -> i32 {
            let url = target_url.map(|u| u.to_string()).unwrap_or_default();
            if !self.tabs {
                if user_gesture != 0
                    && !url.is_empty()
                    && let Some(f) = browser.and_then(|b| b.main_frame())
                {
                    f.load_url(Some(&CefString::from(url.as_str())));
                    report(&self.key, &self.generation, "web.newWindowInPlace", json!({}));
                }
                return 1;
            }
            if disposition(&target_disposition) == NEW_BACKGROUND_TAB {
                if !url.is_empty() {
                    report(&self.key, &self.generation, "web.newTab", json!({ "url": url, "background": true, "from": "window" }));
                }
                return 1;
            }
            if user_gesture == 0 {
                return 1;
            }
            let (Some(window_info), Some(client), Some(parking)) = (window_info, client, parking_view()) else { return 1 };
            let token = crate::popup::token();
            let mut info = WindowInfo::default().set_as_child(
                Retained::as_ptr(&parking) as *mut c_void as _,
                &Rect { x: 0, y: 0, width: 800, height: 600 },
            );
            info.runtime_style = RuntimeStyle::ALLOY;
            *window_info = info;
            let opener = Opener {
                key: self.key.clone(),
                generation: self.generation.clone(),
                url: if url.is_empty() { "about:blank".into() } else { url },
                token: token.clone(),
            };
            *client = Some(FirefliesClient::new(ViewKey::new(&token), Arc::new(Mutex::new(Info::default())), Arc::new(AtomicU64::new(0)), true, Some(opener)));
            0
        }

        // A popup's browser exists: it waits for its tab, which the mod is asked for now.
        fn on_after_created(&self, browser: Option<&mut Browser>) {
            let (Some(o), Some(browser)) = (&self.opener, browser) else { return };
            watch_media(browser);
            PARKED.with(|p| p.borrow_mut().insert(o.token.clone(), Parked { browser: browser.clone(), info: self.info.clone(), generation: self.generation.clone(), key: self.key.clone() }));
            let t = o.token.clone();
            crate::popup::after(crate::popup::WAIT, move || drop_parked(&t));
            report(&o.key, &o.generation, "web.newTab", json!({ "url": o.url, "background": false, "from": "window", "popup": o.token }));
        }

        // A close this app started goes on as before. Any other is the page's
        // window.close() (or its opener's popup.close()): its tab goes
        // (`web.close`), and the close stays ours, so CEF never sends the
        // Fireflies window a close of its own (what returning false does for
        // a windowed browser). A popup still waiting for its tab just goes.
        fn do_close(&self, browser: Option<&mut Browser>) -> i32 {
            let id = browser.map(|b| b.identifier());
            if id.is_some_and(|id| CLOSING.with(|c| c.borrow_mut().remove(&id))) {
                return 0;
            }
            let key = self.key.get();
            if parked(&key) {
                crate::popup::after(0.0, move || drop_parked(&key));
                return 1;
            }
            report(&self.key, &self.generation, "web.close", json!({}));
            1
        }
    }
}

wrap_request_handler! {
    struct FirefliesRequest {
        key: ViewKey,
        generation: Arc<AtomicU64>,
        tabs: bool,
    }

    impl RequestHandler {
        // A middle or Cmd click on a link: a tab behind (Shift: in front).
        fn on_open_urlfrom_tab(&self, _browser: Option<&mut Browser>, _frame: Option<&mut Frame>, target_url: Option<&CefString>, target_disposition: WindowOpenDisposition, _user_gesture: i32) -> i32 {
            if !self.tabs {
                return 0;
            }
            let Some(url) = target_url.map(|u| u.to_string()) else { return 0 };
            let background = disposition(&target_disposition) == NEW_BACKGROUND_TAB;
            report(&self.key, &self.generation, "web.newTab", json!({ "url": url, "background": background, "from": "click" }));
            1
        }
        fn on_render_process_terminated(&self, _browser: Option<&mut Browser>, _status: TerminationStatus, _error_code: i32, _error_string: Option<&CefString>) {
            report(&self.key, &self.generation, "web.processTerminated", json!({}));
        }
    }
}
