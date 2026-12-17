//! A page's popup in a tab (`window.open`, a `target=_blank` link), for both
//! engines: the view is made when the page asks for it, inside the page's
//! browsing context group, and waits under a token until the tab the mod
//! opens for it (`web.newTab { popup }`) takes it (`Spec::popup`). So the
//! page's window reference works (`popup.closed`, `popup.location`,
//! `popup.close()`), the popup has its `window.opener` (`postMessage`), and
//! `window.close()` closes the tab (`web.close`): what a login popup
//! (Google, Microsoft, GitHub, Auth0, Firebase) needs to hand its result back.
//!
//! WebKit: `crate::macos::Parked`. Chromium: `crate::chromium::Parked`.

use std::cell::Cell;

/// How long a popup's view waits for its tab before it goes (its page then
/// sees it closed). The mod draws the tab on its next frame.
pub(crate) const WAIT: f64 = 30.0;

thread_local! {
    static NEXT: Cell<u64> = const { Cell::new(1) };
}

/// A new popup's token: also its view's key until its tab takes it (no mod
/// copy has such a key, so what it says before then goes nowhere).
pub(crate) fn token() -> String {
    let n = NEXT.with(|c| c.replace(c.get() + 1));
    format!("popup:{n}")
}

/// Whether a popup's view waits under `token`, in either engine.
pub(crate) fn waiting(token: &str) -> bool {
    #[cfg(feature = "chromium")]
    if crate::chromium::parked(token) {
        return true;
    }
    crate::macos::parked(token)
}

/// Runs `f` once on the main run loop, `seconds` from now.
pub(crate) fn after(seconds: f64, f: impl Fn() + 'static) {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::msg_send;
    use objc2_foundation::NSTimer;
    let block = block2::RcBlock::new(move |_t: std::ptr::NonNull<NSTimer>| f());
    let timer = unsafe { NSTimer::timerWithTimeInterval_repeats_block(seconds, false, &block) };
    unsafe {
        let run_loop: Retained<AnyObject> = msg_send![objc2::class!(NSRunLoop), mainRunLoop];
        let common = objc2_foundation::NSString::from_str("kCFRunLoopCommonModes");
        let _: () = msg_send![&*run_loop, addTimer: &*timer, forMode: &*common];
    }
}
