//! The popup cases of tests/popup.rs on Chromium: a login popup keeps its
//! opener (`postMessage`, `popup.location`, BroadcastChannel), a noopener
//! tab has none, a popup without a gesture is blocked, `window.close()`
//! closes the tab. Through this crate's own path (`macos::ensure` per frame,
//! the deferred start), with no window: the views sit in a plain view.
//!
//! CEF runs only from an app bundle with its helpers, so this runs as the
//! chromium-harness does: bundled into an app on the boot drive, opened as
//! an app of its own (`open -n -W`), never as a child of an agent's
//! terminal. It quits by itself; its exit code says whether every case passed.
//!
//! `--home <folder>`: Chromium's profile and log (a fresh one under /tmp).

#[cfg(target_os = "macos")]
#[path = "../tests/popup/common.rs"]
mod common;

#[cfg(target_os = "macos")]
fn click(_h: &common::Harness, key: &str, _host: usize, script: &str) {
    if let Err(e) = fireflies_native_view::chromium::evaluate_as_click(key, script) {
        println!("click: {e}");
    }
}

#[cfg(target_os = "macos")]
fn main() {
    use fireflies_native_view::cef_install;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSApplicationActivationPolicy};

    let args: Vec<String> = std::env::args().collect();
    let home = args.iter().position(|a| a == "--home").and_then(|i| args.get(i + 1)).map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join(format!("ff-chromium-popup-{}", std::process::id())));
    // Whatever happens, it ends: no case waits this long.
    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_secs(180));
        println!("chromium-popup: still running after 180 s, stopped");
        std::process::exit(2);
    });
    cef_install::set_home(home.clone());
    println!("chromium-popup: home {}", home.display());
    let mtm = MainThreadMarker::new().expect("main thread");
    let app = NSApplication::sharedApplication(mtm);
    // No Dock icon, no window, nobody's keyboard.
    app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    fireflies_native_view::chromium::preload();
    common::run(common::Engine { kind: "chromium", click });
    println!("chromium: {}", serde_json::to_string(&fireflies_native_view::macos::debug()["chromium"]).unwrap_or_default());
}

#[cfg(not(target_os = "macos"))]
fn main() {}
