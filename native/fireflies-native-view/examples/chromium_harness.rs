//! The smallest Chromium run, for checks by eye (not Fireflies, no core): one
//! window with one Chromium page made through this crate's own path, as the
//! app makes it each frame (`ensure`, `painted`, `frame_end`: the deferred
//! start, the sandbox choice, the fade-in). It prints its events with their
//! times, then Chromium's `native.debug` part (where it sits, the sandbox,
//! the start's steps), and quits by itself after `--seconds`.
//!
//! Run it from an app bundle with Chromium inside (the bundled layout), opened
//! as an app of its own (`open -n -W`), never started from a terminal that
//! an agent runs in: the chrome-sandbox report has the commands.
//!
//! `--url <address>` (https://example.com), `--seconds <n>` (12, from the
//! view), `--after <n>` (0: seconds before the view is made; the framework's
//! preload runs from the start, as the app's does from its own),
//! `--home <folder>` (Chromium's profile and log; a fresh one under /tmp).

#[cfg(target_os = "macos")]
fn main() {
    use fireflies_native_view::{Rect, cef_install, macos};
    use objc2::{MainThreadMarker, MainThreadOnly};
    use objc2::rc::Retained;
    use objc2_app_kit::{NSApplication, NSApplicationActivationPolicy, NSAutoresizingMaskOptions, NSBackingStoreType, NSView, NSWindow, NSWindowStyleMask};
    use objc2_foundation::{NSPoint, NSRect, NSSize, NSString, NSTimer};
    use serde_json::json;
    use std::time::Instant;

    let args: Vec<String> = std::env::args().collect();
    let arg = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    let url = arg("--url").unwrap_or_else(|| "https://example.com".into());
    let seconds: f64 = arg("--seconds").and_then(|s| s.parse().ok()).unwrap_or(12.0);
    let after: f64 = arg("--after").and_then(|s| s.parse().ok()).unwrap_or(0.0);
    let home = arg("--home").map(std::path::PathBuf::from).unwrap_or_else(|| std::env::temp_dir().join(format!("ff-chromium-harness-{}", std::process::id())));
    cef_install::set_home(home.clone());
    println!("harness: {url} for {seconds} s after {after} s, home {}", home.display());

    let mtm = MainThreadMarker::new().expect("main thread");
    let app = NSApplication::sharedApplication(mtm);
    // A window without a Dock icon or taking the keyboard from anyone.
    app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    let (w, h) = (900.0, 640.0);
    let window = unsafe {
        NSWindow::initWithContentRect_styleMask_backing_defer(
            NSWindow::alloc(mtm),
            NSRect::new(NSPoint::new(160.0, 160.0), NSSize::new(w, h)),
            NSWindowStyleMask::Titled | NSWindowStyleMask::Closable,
            NSBackingStoreType::Buffered,
            false,
        )
    };
    unsafe { window.setReleasedWhenClosed(false) };
    window.setTitle(&NSString::from_str("Fireflies Chromium harness"));
    let content = window.contentView().expect("content view");
    // Stands in for GPUI's view: the native view goes above it, in its superview.
    let stand_in = NSView::initWithFrame(NSView::alloc(mtm), content.bounds());
    stand_in.setAutoresizingMask(NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable);
    content.addSubview(&stand_in);
    window.orderFrontRegardless();

    // As the app does when its mods start (src/native_view.rs).
    fireflies_native_view::chromium::preload();
    let t0 = Instant::now();
    macos::set_event_sink(move |ev| println!("{:>8.1} ms  {} {}", t0.elapsed().as_secs_f64() * 1000.0, ev.name, ev.data));
    let ptr = Retained::as_ptr(&stand_in) as *mut std::ffi::c_void;
    let props = json!({ "kind": "chromium", "url": url });
    let said = std::cell::Cell::new(false);
    let done = std::cell::Cell::new(false);
    let block = block2::RcBlock::new(move |_t: std::ptr::NonNull<NSTimer>| {
        if done.get() || t0.elapsed().as_secs_f64() < after {
            return;
        }
        if let Err(e) = macos::ensure("1:web", ptr, &props)
            && !said.replace(true)
        {
            println!("{:>8.1} ms  error {e}", t0.elapsed().as_secs_f64() * 1000.0);
        }
        macos::painted("1:web", Rect { x: 0.0, y: 0.0, w, h });
        macos::frame_end(ptr, &|_| true, &|_| true, false, &|_| (Vec::new(), false));
        if t0.elapsed().as_secs_f64() >= after + seconds {
            done.set(true);
            println!("chromium: {}", serde_json::to_string_pretty(&macos::debug()["chromium"]).unwrap_or_default());
            macos::dispose("1:web");
            let app = NSApplication::sharedApplication(MainThreadMarker::new().expect("main thread"));
            app.terminate(None);
        }
    });
    let _timer = unsafe { NSTimer::scheduledTimerWithTimeInterval_repeats_block(1.0 / 30.0, true, &block) };
    app.run();
}

#[cfg(not(target_os = "macos"))]
fn main() {}
