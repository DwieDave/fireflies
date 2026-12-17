//! AppKit side: one native view per key, placed in the window's content view
//! just above GPUI's Metal view and moved to the rect its mod element painted.
//!
//! Everything here runs on the main thread (checked with `MainThreadMarker`).
//! State lives in thread-locals; AppKit callbacks never borrow the registry
//! while it is borrowed (events go through a separate sink).

use crate::{Cover, Event, Kind, Press, Rect, Source, Spec, Trust};
use block2::RcBlock;
use objc2::rc::{Retained, Weak};
use objc2::encode::{Encoding, RefEncode};
use objc2::runtime::{AnyClass, AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_app_kit::{
    NSAutoresizingMaskOptions, NSEvent, NSEventMask, NSEventModifierFlags, NSResponder, NSView,
    NSWindowOrderingMode,
};
use objc2_av_foundation::{AVPlayer, AVPlayerItemStatus};
use objc2_av_kit::AVPlayerView;
use objc2_core_media::CMTime;
use objc2_foundation::{
    NSError, NSNotification, NSNotificationCenter, NSNumber, NSPoint, NSRect, NSSize, NSString,
    NSURL, NSURLRequest,
};
use objc2_pdf_kit::{PDFDisplayMode, PDFDocument, PDFView, PDFViewPageChangedNotification};
use objc2_quick_look_ui::{QLPreviewItem, QLPreviewView, QLPreviewViewStyle};
use objc2_web_kit::{
    WKNavigation, WKNavigationAction, WKNavigationActionPolicy, WKNavigationDelegate, WKScriptMessage,
    WKScriptMessageHandler, WKUIDelegate, WKUserContentController, WKWebView,
    WKFullscreenState, WKWebViewConfiguration, WKWebsiteDataStore, WKWindowFeatures,
};
use serde_json::{Value, json};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::ffi::c_void;
use std::ptr::NonNull;

type Sink = Box<dyn Fn(Event)>;

thread_local! {
    static VIEWS: RefCell<HashMap<String, Entry>> = RefCell::new(HashMap::new());
    static SINK: RefCell<Option<Sink>> = const { RefCell::new(None) };
    static MONITOR: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
    static KEY_MONITOR: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
    static LOG: RefCell<Vec<Value>> = const { RefCell::new(Vec::new()) };
    /// Popups waiting for their tab (`park_popup`), by token.
    static PARKED: RefCell<HashMap<String, Parked>> = RefCell::new(HashMap::new());
}

/// A page's popup (`window.open`, a `target=_blank` link) in a tab: WebKit
/// keeps the page's window reference and the popup's `window.opener` only
/// for a web view made with the configuration it hands the UI delegate and
/// returned from `createWebViewWithConfiguration`, there and then. The tab
/// comes later (the mod hears `web.newTab { popup }` and draws it), so the
/// view waits here until the tab's view takes it (`ensure` with the token in
/// `popup`), or `crate::popup::WAIT` passes.
struct Parked {
    view: Retained<WKWebView>,
    delegate: Retained<WebDelegate>,
}

/// Receives every view event (on the main thread).
pub fn set_event_sink(sink: impl Fn(Event) + 'static) {
    SINK.with(|s| *s.borrow_mut() = Some(Box::new(sink)));
}

/// A Chromium view's browser, by its key (the DevTools bridge's target).
#[cfg(feature = "chromium")]
pub(crate) fn chromium_browser(key: &str) -> Option<cef::Browser> {
    VIEWS.with(|v| match v.try_borrow().ok()?.get(key).map(|e| &e.renderer) {
        Some(Renderer::Chromium(c)) => Some(c.browser.clone()),
        _ => None,
    })
}

/// For renderers outside this file (chromium.rs).
#[allow(dead_code)]
pub(crate) fn emit_event(key: &str, generation: u64, name: &'static str, data: Value) {
    emit(key, generation, name, data)
}

fn emit(key: &str, generation: u64, name: &'static str, data: Value) {
    let ev = Event {
        key: key.to_owned(),
        generation,
        name,
        data,
    };
    LOG.with(|l| {
        let mut l = l.borrow_mut();
        l.push(json!({ "key": ev.key, "generation": generation, "event": name }));
        let n = l.len();
        if n > 200 {
            l.drain(..n - 200);
        }
    });
    SINK.with(|s| {
        if let Some(f) = s.borrow().as_ref() {
            f(ev);
        }
    });
}

enum Renderer {
    #[cfg(feature = "chromium")]
    Chromium(crate::chromium::ChromiumView),
    Web {
        view: Retained<WKWebView>,
        delegate: Retained<WebDelegate>,
    },
    Pdf {
        view: Retained<PDFView>,
        observer: Option<Retained<ProtocolObject<dyn NSObjectProtocol>>>,
    },
    Media {
        view: Retained<AVPlayerView>,
        player: Option<Retained<AVPlayer>>,
    },
    QuickLook {
        view: Retained<QLPreviewView>,
    },
    /// Safari's Web Inspector for the web view `target`. WebKit opens it in a
    /// window of its own; its page (a WKWebView) is moved into this view's
    /// host and the emptied window is kept out of sight.
    Inspector {
        target: String,
        inspector: RefCell<Option<Retained<AnyObject>>>,
        window: RefCell<Option<Retained<AnyObject>>>,
        /// Undocked once (WebKit may have it docked into the page).
        detached: Cell<bool>,
    },
    /// A page's Picture in Picture video (crate::pip) is moved into `view`.
    Pip {
        view: Retained<NSView>,
    },
}

struct Entry {
    kind: Kind,
    spec_json: Value,
    spec: Spec,
    generation: u64,
    /// The container that is moved and hidden (a `HoleHost`); `inner` is the
    /// renderer's own view inside it, which takes the keyboard.
    view: Retained<NSView>,
    host: Retained<HoleHost>,
    inner: Retained<NSView>,
    renderer: Renderer,
    /// GPUI's view in the window that owns this one, and the content view both live in.
    gpui: Weak<NSView>,
    container: Weak<NSView>,
    /// Where the mod element was last painted (window points, top-left).
    painted: Option<Rect>,
    /// What we last applied, to skip redundant AppKit calls.
    applied: Option<(Rect, bool)>,
    /// The mod asked for it to be hidden (`setVisible false`).
    wanted_hidden: bool,
    /// Its copy was on screen at the last frame end.
    shown: bool,
    /// Hidden while a pane is dragged (overlays cut holes instead).
    suppressed: bool,
    /// Web: its Web Inspector was open at the last frame end.
    inspecting: bool,
}

/// Creates the view for `key` if needed, or reloads it when the spec changed.
/// `gpui_view` is the window's GPUI `NSView` (raw-window-handle's `ns_view`).
/// Returns the load generation.
pub fn ensure(key: &str, gpui_view: *mut c_void, props: &Value) -> Result<u64, String> {
    let mtm = MainThreadMarker::new().ok_or("native views must be created on the main thread")?;
    let changed = VIEWS.with(|v| {
        v.borrow()
            .get(key)
            .map(|e| (e.spec_json != *props, e.generation))
    });
    match changed {
        Some((false, g)) => return Ok(g),
        Some((true, _)) => {}
        None => {}
    }
    let spec = Spec::parse(props)?;
    // Only the zoom changed: zoom the page in place, without reloading it.
    let rezoom = VIEWS.with(|v| {
        let mut v = v.borrow_mut();
        let e = v.get_mut(key).filter(|e| without_zoom(&e.spec_json) == without_zoom(props))?;
        e.spec_json = props.clone();
        e.spec.zoom = spec.zoom;
        apply_zoom(&e.renderer, spec.zoom);
        Some(e.generation)
    });
    if let Some(g) = rezoom {
        return Ok(g);
    }
    // Same kind: load the new content into the existing view (keeps its place).
    let reuse = VIEWS.with(|v| v.borrow().get(key).is_some_and(|e| e.kind == spec.kind));
    if reuse {
        let generation = VIEWS.with(|v| {
            let mut v = v.borrow_mut();
            let e = v.get_mut(key).unwrap();
            e.generation += 1;
            e.spec_json = props.clone();
            e.spec = spec.clone();
            e.generation
        });
        let r = load_entry(mtm, key, generation);
        if let Err(err) = &r {
            emit(key, generation, "load.error", json!({ "message": err }));
        }
        return Ok(generation);
    }
    // A Chromium view (or the inspector of one) before Chromium has started:
    // the start runs on a later turn, after this frame shows the mod's
    // placeholder; the view is made when the mod draws again (crate::chromium::defer).
    #[cfg(feature = "chromium")]
    {
        let of_chromium = match (&spec.kind, &spec.source) {
            (Kind::Chromium, _) => true,
            (Kind::Inspector, Source::Inspect(of)) => VIEWS.with(|v| v.try_borrow().is_ok_and(|v| matches!(v.get(of).map(|e| &e.renderer), Some(Renderer::Chromium(_))))),
            _ => false,
        };
        if of_chromium && crate::chromium::defer(key) {
            dispose(key);
            return Ok(0);
        }
    }
    dispose(key);
    // A popup's tab: its view was made when the page opened it (`Parked`).
    let adopting = spec.popup.as_deref().is_some_and(crate::popup::waiting);
    // SAFETY: the pointer comes from raw-window-handle for a live GPUI window,
    // on the main thread; we only take a weak reference to it.
    let gpui: Retained<NSView> =
        unsafe { Retained::retain(gpui_view.cast::<NSView>()) }.ok_or("no GPUI view")?;
    let container = unsafe { gpui.superview() }.ok_or("GPUI view is not in a window")?;
    let generation = 1;
    let zero = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0));
    // The host goes into the window first, so a Chromium browser can be created inside it.
    let host = HoleHost::new(mtm, zero);
    // Picture in picture's video gives its left presses to Fireflies: the window drags by it.
    host.ivars().gives_left.set(spec.kind.gives_left_presses());
    host.ivars().dim_by_opacity.set(spec.kind == Kind::Chromium);
    let view: Retained<NSView> = Retained::into_super(host.clone());
    view.setHidden(true);
    container.addSubview_positioned_relativeTo(&view, NSWindowOrderingMode::Above, Some(&gpui));
    let (inner, renderer) = match make(mtm, key, &spec, zero, generation, &view) {
        Ok(r) => r,
        Err(e) => {
            view.removeFromSuperview();
            return Err(e);
        }
    };
    // A web view sits in a plain (unflipped) container: WebKit docks its
    // inspector into the web view's superview assuming y up, and the host is
    // flipped, which put a docked inspector on top instead of below.
    let parent: Retained<NSView> = if spec.kind == Kind::Web {
        let c = NSView::initWithFrame(NSView::alloc(mtm), view.bounds());
        c.setAutoresizingMask(
            NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
        );
        view.addSubview(&c);
        c
    } else {
        view.clone()
    };
    if unsafe { inner.superview() }.is_none_or(|s| !std::ptr::eq(Retained::as_ptr(&s), Retained::as_ptr(&parent))) {
        parent.addSubview(&inner);
    }
    inner.setFrame(parent.bounds());
    inner.setAutoresizingMask(
        NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
    );
    install_focus_monitor(mtm);
    let entry = Entry {
        kind: spec.kind,
        spec_json: props.clone(),
        spec: spec.clone(),
        generation,
        view,
        host,
        inner,
        renderer,
        gpui: Weak::from_retained(&gpui),
        container: Weak::from_retained(&container),
        painted: None,
        applied: None,
        wanted_hidden: false,
        shown: true,
        suppressed: false,
        inspecting: false,
    };
    apply_zoom(&entry.renderer, spec.zoom);
    VIEWS.with(|v| v.borrow_mut().insert(key.to_owned(), entry));
    // A popup's view loads what its page asked for already: not the address again.
    let r = if adopting { Ok(()) } else { load_entry(mtm, key, generation) };
    emit(
        key,
        generation,
        "view.created",
        json!({ "kind": spec.kind.name() }),
    );
    if let Err(err) = r {
        emit(key, generation, "load.error", json!({ "message": err }));
    }
    if adopting {
        adopted(key);
    }
    Ok(generation)
}

/// A popup's tab took its view: what it said before it had a tab, said again
/// (where it is, and whether it has loaded).
fn adopted(key: &str) {
    VIEWS.with(|v| {
        let v = v.borrow();
        let Some(e) = v.get(key) else { return };
        match &e.renderer {
            Renderer::Web { view, delegate } => {
                *delegate.ivars().location.borrow_mut() = None;
                delegate.location(view);
                if !unsafe { view.isLoading() } {
                    delegate.report("load.finish", web_state(view));
                }
            }
            #[cfg(feature = "chromium")]
            Renderer::Chromium(c) => c.adopted(),
            _ => {}
        }
    });
}

/// Opens an inspector's Web Inspector and moves its page in, retrying on a
/// timer: the target view may not exist yet, and WebKit makes its window
/// shortly after `show`.
fn start_inspector(key: &str) {
    let k = key.to_owned();
    let tries = Cell::new(0u32);
    let block = RcBlock::new(move |timer: NonNull<AnyObject>| {
        tries.set(tries.get() + 1);
        let done = inspector_step(&k);
        if !done && tries.get() > 50 {
            // Five seconds: the page it inspects is gone (e.g. a pane kept
            // across a restart: view keys don't survive one), or WebKit won't.
            let g = VIEWS.with(|v| v.try_borrow().ok().and_then(|v| v.get(&k).map(|e| e.generation)));
            if let Some(g) = g {
                emit(&k, g, "load.error", json!({ "message": "There's no page to inspect: open the inspector again from a browser." }));
            }
        }
        if done || tries.get() > 50 {
            let _: () = unsafe { msg_send![timer.as_ref(), invalidate] };
        }
    });
    let Some(cls) = AnyClass::get(c"NSTimer") else { return };
    let _: Retained<AnyObject> = unsafe {
        msg_send![cls, scheduledTimerWithTimeInterval: 0.1f64, repeats: true, block: &*block]
    };
}

/// One try; true when there's nothing more to do (moved in, or gone).
fn inspector_step(key: &str) -> bool {
    let mut adopted = None;
    let done = VIEWS.with(|v| {
        // A timer fires from the run loop; never fight another borrow.
        let Ok(mut v) = v.try_borrow_mut() else { return false };
        let target = match v.get(key).map(|e| &e.renderer) {
            Some(Renderer::Inspector { target, .. }) => target.clone(),
            _ => return true,
        };
        // Chromium's DevTools can't be made a child of this view: CEF's
        // ShowDevTools allows a parent only in Chrome style, which macOS
        // refuses for a native parent (a CHECK that ends the app).
        #[cfg(feature = "chromium")]
        if let Some(Renderer::Chromium(_)) = v.get(&target).map(|e| &e.renderer) {
            return true;
        }
        let web = match v.get(&target).map(|e| &e.renderer) {
            Some(Renderer::Web { view, .. }) => view.clone(),
            _ => return false,
        };
        let Some(e) = v.get_mut(key) else { return true };
        let Renderer::Inspector { inspector, window, detached, .. } = &e.renderer else { return true };
        if window.borrow().is_some() {
            return true;
        }
        unsafe {
            let i: Option<Retained<AnyObject>> = msg_send![&*web, _inspector];
            let Some(i) = i else { return false };
            let visible: bool = msg_send![&*i, isVisible];
            if !visible {
                let _: () = msg_send![&*i, show];
            }
            *inspector.borrow_mut() = Some(i.clone());
            // It may open docked into the page (WebKit remembers the last
            // choice, e.g. a right-click "Inspect Element"), and docking can
            // finish after an early detach. Take its page only from a window
            // of its own: while it's in Fireflies' window, it's docked: undock it.
            // (Taken while docked, WebKit keeps shrinking the page for it.)
            let page: Option<Retained<NSView>> = msg_send![&*i, inspectorWebView];
            let mine = e.view.window();
            let docked = page.as_ref().and_then(|p| p.window()).is_some_and(|w| mine.as_ref().is_some_and(|m| std::ptr::eq(&**m, &*w)));
            if docked || !detached.get() {
                detached.set(true);
                let _: () = msg_send![&*i, detach];
                return false;
            }
            let Some(page) = page else { return false };
            if page.window().is_none() {
                return false;
            }
            // The page fills its place again, whatever docking did to it.
            if let Some(sup) = web.superview() {
                web.setFrame(sup.bounds());
            }
            let w: Option<Retained<AnyObject>> = msg_send![&*page, window];
            page.removeFromSuperview();
            page.setFrame(e.view.bounds());
            page.setAutoresizingMask(
                NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
            );
            e.view.addSubview(&page);
            let mine: Option<Retained<AnyObject>> = msg_send![&*e.view, window];
            let w = w.filter(|w| mine.as_ref().is_none_or(|m| !std::ptr::eq(&**m, &**w)));
            if let Some(w) = &w {
                let none: Option<&AnyObject> = None;
                let _: () = msg_send![&**w, orderOut: none];
            }
            // Holds on to it: an empty window that stays hidden (frame_end).
            let held: Retained<AnyObject> = match w {
                Some(w) => w,
                None => msg_send![&*page, self],
            };
            *window.borrow_mut() = Some(held);
            e.inner.removeFromSuperview();
            e.inner = page;
            adopted = Some(e.generation);
        }
        true
    });
    if let Some(g) = adopted {
        emit(key, g, "load.finish", json!({}));
    }
    done
}

fn without_zoom(props: &Value) -> Value {
    let mut p = props.clone();
    if let Some(o) = p.as_object_mut() {
        o.remove("zoom");
    }
    p
}

/// A web view's page zoom (`zoom` prop); other kinds have their own zoom actions.
fn apply_zoom(r: &Renderer, zoom: f64) {
    #[cfg(feature = "chromium")]
    if let Renderer::Chromium(c) = r {
        c.set_zoom(zoom);
        return;
    }
    if let Renderer::Web { view, .. } = r
        && unsafe { view.pageZoom() } != zoom
    {
        unsafe { view.setPageZoom(zoom) };
    }
}

fn make(
    mtm: MainThreadMarker,
    key: &str,
    spec: &Spec,
    frame: NSRect,
    generation: u64,
    parent: &NSView,
) -> Result<(Retained<NSView>, Renderer), String> {
    let _ = parent;
    // An inspector of a Chromium page: a Chromium view on the DevTools frontend.
    #[cfg(feature = "chromium")]
    if let (Kind::Inspector, Source::Inspect(of)) = (spec.kind, &spec.source)
        && VIEWS.with(|v| v.try_borrow().is_ok_and(|v| matches!(v.get(of).map(|e| &e.renderer), Some(Renderer::Chromium(_)))))
    {
        let (view, c) = crate::chromium::create_inspector(mtm, key, parent, of, generation)?;
        return Ok((view, Renderer::Chromium(c)));
    }
    if spec.kind == Kind::Chromium {
        #[cfg(feature = "chromium")]
        {
            let Source::Url(url) = &spec.source else {
                return Err("Chromium views take a `url`".into());
            };
            if let Some(adopted) = spec.popup.as_deref().and_then(|t| crate::chromium::adopt(t, key, parent, generation)) {
                let (view, c) = adopted?;
                return Ok((view, Renderer::Chromium(c)));
            }
            let (view, c) = crate::chromium::create(mtm, key, parent, url, generation, spec.tabs)?;
            return Ok((view, Renderer::Chromium(c)));
        }
        #[cfg(not(feature = "chromium"))]
        return Err("this build has no Chromium".into());
    }
    unsafe {
        match spec.kind {
            Kind::Web => {
                if let Some(Parked { view, delegate }) = spec.popup.as_deref().and_then(take_parked) {
                    delegate.rekey(key, generation);
                    return Ok((Retained::into_super(view.clone()), Renderer::Web { view, delegate }));
                }
                let config = WKWebViewConfiguration::new(mtm);
                // Never the person's Safari/Chrome data: a throwaway store, or
                // (persist) this app's own one.
                let store = if spec.persist {
                    // This app's own persistent store (bundle dev.herdr.app.preview-dev):
                    // logins survive restarts; never Safari's or Chrome's data.
                    WKWebsiteDataStore::defaultDataStore(mtm)
                } else {
                    WKWebsiteDataStore::nonPersistentDataStore(mtm)
                };
                config.setWebsiteDataStore(&store);
                // Some sign-in pages refuse unknown embedded browsers; identify as Safari's engine.
                config.setApplicationNameForUserAgent(Some(&NSString::from_str(
                    "Version/26.0 Safari/605.1.15",
                )));
                config
                    .preferences()
                    .setJavaScriptCanOpenWindowsAutomatically(false);
                // A page may go fullscreen (a video's button, `requestFullscreen`):
                // WebKit moves the view into a fullscreen window of its own and back.
                fullscreen_on(&config);
                if let Source::File {
                    trust: Trust::Static,
                    ..
                } = spec.source
                {
                    config
                        .defaultWebpagePreferences()
                        .setAllowsContentJavaScript(false);
                }
                // Web Inspector: right-click "Inspect Element", and `web.inspect`.
                let yes = NSNumber::new_bool(true);
                let _: () = msg_send![&*config.preferences(), setValue: &*yes, forKey: &*NSString::from_str("developerExtrasEnabled")];
                let (view, delegate) = web_view(mtm, key, generation, frame, &config, spec.pip);
                Ok((
                    Retained::into_super(view.clone()),
                    Renderer::Web { view, delegate },
                ))
            }
            Kind::Pdf => {
                let view = PDFView::initWithFrame(PDFView::alloc(mtm), frame);
                view.setAutoScales(true);
                view.setDisplayMode(PDFDisplayMode::SinglePageContinuous);
                let k = key.to_owned();
                let weak = Weak::from_retained(&view);
                let block = RcBlock::new(move |_n: NonNull<NSNotification>| {
                    if let Some(v) = weak.load() {
                        let g = VIEWS
                            .with(|m| {
                                m.try_borrow()
                                    .ok()
                                    .and_then(|m| m.get(&k).map(|e| e.generation))
                            })
                            .unwrap_or(0);
                        emit(&k, g, "pdf.page", pdf_state(&v));
                    }
                });
                let observer = NSNotificationCenter::defaultCenter()
                    .addObserverForName_object_queue_usingBlock(
                        Some(PDFViewPageChangedNotification),
                        Some(&view),
                        None,
                        &block,
                    );
                Ok((
                    Retained::into_super(view.clone()),
                    Renderer::Pdf {
                        view,
                        observer: Some(observer),
                    },
                ))
            }
            Kind::Media => {
                let view = AVPlayerView::initWithFrame(AVPlayerView::alloc(mtm), frame);
                Ok((
                    Retained::into_super(view.clone()),
                    Renderer::Media { view, player: None },
                ))
            }
            Kind::Chromium => Err("unreachable: Chromium handled above".into()),
            Kind::Inspector => {
                let Source::Inspect(target) = &spec.source else {
                    return Err("an inspector needs `of`".into());
                };
                // A stand-in until WebKit's inspector page is moved in.
                let view = NSView::initWithFrame(NSView::alloc(mtm), frame);
                Ok((
                    view,
                    Renderer::Inspector {
                        target: target.clone(),
                        inspector: RefCell::new(None),
                        window: RefCell::new(None),
                        detached: Cell::new(false),
                    },
                ))
            }
            Kind::Pip => {
                // Holds the video while it shows here (crate::pip moves it in).
                let view = NSView::initWithFrame(NSView::alloc(mtm), frame);
                Ok((view.clone(), Renderer::Pip { view }))
            }
            Kind::QuickLook => {
                let view = QLPreviewView::initWithFrame_style(
                    QLPreviewView::alloc(mtm),
                    frame,
                    QLPreviewViewStyle::Normal,
                )
                .ok_or("Quick Look preview view unavailable")?;
                view.setShouldCloseWithWindow(false);
                Ok((
                    Retained::into_super(view.clone()),
                    Renderer::QuickLook { view },
                ))
            }
        }
    }
}

/// A web view on `config` with its delegate: the page scripts (`pip`), the
/// location it reports, its navigation and new windows.
fn web_view(
    mtm: MainThreadMarker,
    key: &str,
    generation: u64,
    frame: NSRect,
    config: &WKWebViewConfiguration,
    pip: bool,
) -> (Retained<WKWebView>, Retained<WebDelegate>) {
    let delegate = WebDelegate::new(mtm, key, generation);
    unsafe {
        if pip {
            crate::pip::configure(mtm, config, ProtocolObject::from_ref(&*delegate));
            crate::page::configure(mtm, config, ProtocolObject::from_ref(&*delegate));
        }
        // Its link menu says "in New Tab" when the mod keeps tabs (crate::tabs).
        let view = crate::tabs::new_web_view(mtm, frame, config);
        let _: () = msg_send![&*view, setInspectable: true];
        // A trackpad's two-finger swipe goes back and forward, as in Safari
        // (off while its video is out in a player: crate::pip).
        view.setAllowsBackForwardNavigationGestures(true);
        observe_location(&view, &delegate, true);
        view.setNavigationDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        view.setUIDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        (view, delegate)
    }
}

/// The popup `opener`'s page asked for: a web view on the configuration
/// WebKit handed over (its data store and process pool: the opener's
/// cookies, storage and BroadcastChannel), parked under a new token until
/// its tab takes it (`Parked`). Its own user content controller: the one in
/// `config` is the opener's, whose script handlers (`pip`) answer to the
/// opener's key and go when the opener's tab closes.
fn park_popup(mtm: MainThreadMarker, opener: &str, config: &WKWebViewConfiguration) -> (String, Retained<WKWebView>) {
    let token = crate::popup::token();
    let pip = VIEWS.with(|v| v.try_borrow().ok().and_then(|v| v.get(opener).map(|e| e.spec.pip))).unwrap_or(false);
    unsafe { config.setUserContentController(&WKUserContentController::new(mtm)) };
    let zero = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(0.0, 0.0));
    let (view, delegate) = web_view(mtm, &token, 0, zero, config, pip);
    PARKED.with(|p| p.borrow_mut().insert(token.clone(), Parked { view: view.clone(), delegate }));
    let t = token.clone();
    crate::popup::after(crate::popup::WAIT, move || drop_parked(&t));
    (token, view)
}

/// Whether a popup's view waits under `token`.
pub(crate) fn parked(token: &str) -> bool {
    PARKED.with(|p| p.try_borrow().is_ok_and(|p| p.contains_key(token)))
}

fn take_parked(token: &str) -> Option<Parked> {
    PARKED.with(|p| p.borrow_mut().remove(token))
}

/// A parked popup no tab took (or that closed itself first) goes: its page
/// sees it closed.
fn drop_parked(token: &str) {
    let Some(Parked { view, delegate }) = take_parked(token) else { return };
    unsafe {
        observe_location(&view, &delegate, false);
        crate::pip::unconfigure(&view.configuration().userContentController());
        view.stopLoading();
        view.setNavigationDelegate(None);
        view.setUIDelegate(None);
    }
}

fn file_url(path: &std::path::Path) -> Retained<NSURL> {
    // fileURLWithPath percent-encodes for us: spaces, `#`, `%`, quotes, CJK.
    NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()))
}

fn load(
    mtm: MainThreadMarker,
    key: &str,
    r: &Renderer,
    spec: &Spec,
    generation: u64,
) -> Result<Option<Retained<AVPlayer>>, String> {
    unsafe {
        match (r, &spec.source) {
            #[cfg(feature = "chromium")]
            (Renderer::Chromium(c), Source::Url(u)) => {
                c.load(u, generation);
                Ok(None)
            }
            (Renderer::Web { view, delegate }, src) => {
                delegate.ivars().generation.set(generation);
                match src {
                    Source::Url(u) => {
                        let url =
                            NSURL::URLWithString(&NSString::from_str(u)).ok_or("invalid URL")?;
                        view.loadRequest(&NSURLRequest::requestWithURL(&url));
                    }
                    Source::File {
                        path, read_root, ..
                    } => {
                        view.loadFileURL_allowingReadAccessToURL(
                            &file_url(path),
                            &file_url(read_root),
                        );
                    }
                    Source::Inspect(_) | Source::Pip(_) => return Err("a web view takes a `url` or `path`".into()),
                }
                Ok(None)
            }
            (Renderer::Pdf { view, .. }, Source::File { path, .. }) => {
                let doc = PDFDocument::initWithURL(PDFDocument::alloc(), &file_url(path))
                    .ok_or("not a readable PDF")?;
                if doc.isLocked() {
                    view.setDocument(Some(&doc));
                    emit(key, generation, "pdf.locked", json!({}));
                    return Ok(None);
                }
                view.setDocument(Some(&doc));
                emit(key, generation, "load.finish", pdf_state(view));
                Ok(None)
            }
            (Renderer::Media { view, .. }, Source::File { path, .. }) => {
                let player = AVPlayer::playerWithURL(&file_url(path), mtm);
                // Never autoplay; the person presses play.
                player.pause();
                view.setPlayer(Some(&player));
                emit(key, generation, "load.finish", json!({}));
                Ok(Some(player))
            }
            (Renderer::Inspector { .. }, Source::Inspect(_)) => {
                start_inspector(key);
                Ok(None)
            }
            // A Chromium inspector loaded its frontend when it was made.
            #[cfg(feature = "chromium")]
            (Renderer::Chromium(_), Source::Inspect(_)) => Ok(None),
            (Renderer::Pip { view }, Source::Pip(of)) => {
                crate::pip::attach(key, generation, of, view);
                Ok(None)
            }
            (Renderer::QuickLook { view }, Source::File { path, .. }) => {
                let url = file_url(path);
                view.setPreviewItem(Some(ProtocolObject::<dyn QLPreviewItem>::from_ref(&*url)));
                emit(key, generation, "load.finish", json!({}));
                Ok(None)
            }
            _ => Err("this kind needs a local file".into()),
        }
    }
}

/// Loads an entry's current spec. The registry is borrowed only while AppKit
/// is told what to load, and a new media player is stored after that borrow
/// ends (nested borrows would panic, and a panic here aborts the app).
fn load_entry(mtm: MainThreadMarker, key: &str, generation: u64) -> Result<(), String> {
    let player = VIEWS.with(|v| {
        let v = v.borrow();
        let e = v.get(key).ok_or("view is gone")?;
        load(mtm, key, &e.renderer, &e.spec, generation)
    })?;
    if let Some(player) = player {
        VIEWS.with(|v| {
            if let Some(e) = v.borrow_mut().get_mut(key)
                && let Renderer::Media { player: p, .. } = &mut e.renderer
                && let Some(old) = p.replace(player)
            {
                unsafe {
                    old.pause();
                    old.replaceCurrentItemWithPlayerItem(None);
                }
            }
        });
    }
    Ok(())
}

fn pdf_state(view: &PDFView) -> Value {
    unsafe {
        let doc = view.document();
        let count = doc.as_ref().map_or(0, |d| d.pageCount());
        let page = match (doc.as_ref(), view.currentPage()) {
            (Some(d), Some(p)) => d.indexForPage(&p) as i64 + 1,
            _ => 0,
        };
        json!({ "page": page, "pageCount": count, "scale": view.scaleFactor(), "autoScales": view.autoScales(), "locked": doc.as_ref().is_some_and(|d| d.isLocked()) })
    }
}

fn secs(t: CMTime) -> Option<f64> {
    let s = unsafe { t.seconds() };
    s.is_finite().then_some(s)
}

fn media_state(player: Option<&AVPlayer>) -> Value {
    let Some(p) = player else {
        return json!({ "loaded": false });
    };
    unsafe {
        let item = p.currentItem();
        let status = item.as_ref().map(|i| i.status());
        json!({
            "loaded": item.is_some(),
            "status": match status { Some(AVPlayerItemStatus::ReadyToPlay) => "ready", Some(AVPlayerItemStatus::Failed) => "failed", Some(_) => "unknown", None => "none" },
            "error": item.as_ref().and_then(|i| i.error()).map(|e: Retained<NSError>| e.localizedDescription().to_string()),
            "rate": p.rate(),
            "time": secs(p.currentTime()),
            "duration": item.as_ref().and_then(|i| secs(i.duration())),
            "muted": p.isMuted(),
            "volume": p.volume(),
        })
    }
}

/// `load.error`: the page's state, and the error: `message` (WebKit's words),
/// `domain` and `code` (to tell a real failure from a load that was only cut
/// short: NSURLErrorDomain -999 when another navigation replaced it,
/// WebKitErrorDomain 102 for a download or a cancelled policy), and
/// `failingUrl`, the address that failed (not the page still shown).
fn load_error(web: &WKWebView, error: &NSError) -> Value {
    let mut s = web_state(web);
    s["message"] = json!(error.localizedDescription().to_string());
    s["code"] = json!(error.code());
    s["domain"] = json!(error.domain().to_string());
    let failing: Option<Retained<AnyObject>> = unsafe {
        let info = error.userInfo();
        msg_send![&*info, objectForKey: &*NSString::from_str("NSErrorFailingURLStringKey")]
    };
    s["failingUrl"] = json!(failing.and_then(|f| f.downcast_ref::<NSString>().map(|n| n.to_string())));
    s
}

fn web_state(view: &WKWebView) -> Value {
    unsafe {
        json!({
            "url": view.URL().and_then(|u| u.absoluteString()).map(|s| crate::redact_url(&s.to_string())),
            // The whole URL, for the mod's own address bar (url above drops
            // the query and fragment, for logs).
            "href": view.URL().and_then(|u| u.absoluteString()).map(|s| s.to_string()),
            "title": view.title().map(|s| s.to_string()),
            "loading": view.isLoading(),
            "progress": view.estimatedProgress(),
            "canGoBack": view.canGoBack(),
            "canGoForward": view.canGoForward(),
        })
    }
}

/// Lets the page's elements go fullscreen (`WKPreferences.elementFullscreenEnabled`,
/// macOS 12.3; off by default, and `document.fullscreenEnabled` says false).
fn fullscreen_on(config: &WKWebViewConfiguration) {
    unsafe {
        let prefs = config.preferences();
        let can: bool = msg_send![&*prefs, respondsToSelector: objc2::sel!(setElementFullscreenEnabled:)];
        if can {
            prefs.setElementFullscreenEnabled(true);
        }
    }
}

/// Whether the page may go fullscreen, and where it is (`none`, `entering`,
/// `in`, `exiting`; WKWebView.fullscreenState, macOS 13), for `native.debug`.
fn fullscreen_state(view: &WKWebView) -> Value {
    unsafe {
        let prefs = view.configuration().preferences();
        let enabled: bool = msg_send![&*prefs, respondsToSelector: objc2::sel!(isElementFullscreenEnabled)];
        let enabled = enabled && prefs.isElementFullscreenEnabled();
        let has_state: bool = msg_send![view, respondsToSelector: objc2::sel!(fullscreenState)];
        let state = has_state.then(|| crate::fullscreen_name(view.fullscreenState().0 as i64));
        json!({ "enabled": enabled, "state": state })
    }
}

/// Whether the page has an element fullscreen (or is going in or out).
pub(crate) fn in_fullscreen(view: &WKWebView) -> bool {
    unsafe {
        let has_state: bool = msg_send![view, respondsToSelector: objc2::sel!(fullscreenState)];
        has_state && view.fullscreenState() != WKFullscreenState::NotInFullscreen
    }
}

/// Records where the mod element was painted this frame.
pub fn painted(key: &str, rect: Rect) {
    VIEWS.with(|v| {
        if let Some(e) = v.borrow_mut().get_mut(key) {
            e.painted = Some(rect);
        }
    });
}

/// Applies frames and visibility at the end of a window's frame.
/// `alive(key)`: its mod copy still exists (else the view is disposed).
/// `shown(key)`: its copy is on screen now. `suppressed`: native views step
/// aside (state kept), e.g. while a pane is dragged. `covers(key)`: the Fireflies
/// overlays drawn above that view, and whether a dialog dims it: the view
/// stays and those parts are cut away so the overlays show through.
pub fn frame_end(
    gpui_view: *mut c_void,
    alive: &dyn Fn(&str) -> bool,
    shown: &dyn Fn(&str) -> bool,
    suppressed: bool,
    covers: &dyn Fn(&str) -> (Vec<Cover>, bool),
) {
    let Some(_mtm) = MainThreadMarker::new() else {
        return;
    };
    let dead: Vec<String> = VIEWS.with(|v| {
        v.borrow()
            .iter()
            .filter(|(k, e)| {
                e.gpui.load().is_some_and(|g| {
                    Retained::as_ptr(&g).cast::<c_void>() == gpui_view.cast_const()
                }) && !alive(k)
            })
            .map(|(k, _)| k.clone())
            .collect()
    });
    let mut moved = !dead.is_empty();
    for k in dead {
        dispose(&k);
    }
    let mut paused = Vec::new();
    let mut inspect = Vec::new();
    VIEWS.with(|v| {
        let mut v = v.borrow_mut();
        // Pages with an inspector pane; another page whose inspector opens
        // (right-click "Inspect Element") tells its mod, which opens one.
        let panes: Vec<String> = v
            .values()
            .filter_map(|e| match &e.renderer {
                Renderer::Inspector { target, .. } => Some(target.clone()),
                _ => None,
            })
            .collect();
        for (k, e) in v.iter_mut() {
            if let Renderer::Web { view, .. } = &e.renderer {
                let i: Option<Retained<AnyObject>> = unsafe { msg_send![&**view, _inspector] };
                let open = i.is_some_and(|i| unsafe { msg_send![&*i, isVisible] });
                if open && !e.inspecting && !panes.contains(k) {
                    inspect.push((k.clone(), e.generation));
                }
                e.inspecting = open;
            }
            let Some(gpui) = e.gpui.load() else { continue };
            if Retained::as_ptr(&gpui).cast::<c_void>() != gpui_view.cast_const() {
                continue;
            }
            // WebKit brings its inspector window forward again now and then
            // (another "Inspect Element"): it's empty, keep it out of sight.
            if let Renderer::Inspector { window, .. } = &e.renderer
                && let Some(w) = window.borrow().as_ref()
                && AnyClass::get(c"NSWindow").is_some_and(|c| unsafe { msg_send![&**w, isKindOfClass: c] })
            {
                let on: bool = unsafe { msg_send![&**w, isVisible] };
                if on {
                    let none: Option<&AnyObject> = None;
                    let _: () = unsafe { msg_send![&**w, orderOut: none] };
                }
            }
            let now_shown = shown(k);
            if e.shown
                && !now_shown
                && let Renderer::Media {
                    player: Some(p), ..
                } = &e.renderer
            {
                // Switching away pauses (brief §10.6); coming back doesn't resume.
                unsafe { p.pause() };
                paused.push((k.clone(), e.generation));
            }
            e.shown = now_shown;
            e.suppressed = suppressed;
            let rect = e.painted.unwrap_or(Rect::ZERO);
            let visible = now_shown && !suppressed && !e.wanted_hidden && !rect.is_empty();
            if visible {
                let (over, dim) = covers(k);
                let cut = over
                    .iter()
                    .filter_map(|c| {
                        let r = c.rect.intersect(&rect);
                        (!r.is_empty()).then(|| Hole {
                            x: Some(r.x - rect.x),
                            right: None,
                            y: r.y - rect.y,
                            w: r.w,
                            h: r.h,
                            radius: c.radius,
                        })
                    })
                    .collect();
                e.host.set_cover(cut, dim);
            }
            if e.applied == Some((rect, visible)) {
                continue;
            }
            e.applied = Some((rect, visible));
            moved = true;
            if visible && let Some(container) = e.container.load() {
                let b = gpui.bounds();
                let (x, y, w, h) = if gpui.isFlipped() {
                    (rect.x, rect.y, rect.w, rect.h)
                } else {
                    rect.flipped(b.size.height)
                };
                let local = NSRect::new(NSPoint::new(x, y), NSSize::new(w, h));
                let frame = gpui.convertRect_toView(local, Some(&container));
                e.view.setFrame(frame);
                // A picture-in-picture host being resized keeps its page's layout until it settles (resize.rs).
                if let Renderer::Pip { view } = &e.renderer {
                    crate::pip::host_framed(k, view);
                }
            }
            e.view.setHidden(!visible);
        }
    });
    for (k, g) in paused {
        emit(&k, g, "media.paused", json!({ "reason": "hidden" }));
    }
    for (k, g) in inspect {
        emit(&k, g, "web.inspector", json!({ "of": k }));
    }
    // GPUI's cursor rect leaves out the views above it (the page sets its own
    // cursor there): recompute it where they now are.
    if moved {
        // SAFETY: the pointer is the live GPUI view this frame was drawn in, on the main thread.
        if let Some(gpui) = unsafe { gpui_view.cast::<NSView>().as_ref() } {
            let window: Option<Retained<AnyObject>> = unsafe { msg_send![gpui, window] };
            if let Some(window) = window {
                let _: () = unsafe { msg_send![&*window, invalidateCursorRectsForView: gpui] };
            }
        }
    }
}

/// Runs one whitelisted action. Unknown actions are refused, never guessed.
pub fn call(key: &str, action: &str, args: &Value) -> Result<Value, String> {
    let mtm = MainThreadMarker::new().ok_or("main thread only")?;
    let kind = VIEWS.with(|v| v.borrow().get(key).map(|e| e.kind));
    let kind = kind.ok_or_else(|| format!("no native view `{key}`"))?;
    if !kind.allows(action) {
        return Err(format!(
            "`{action}` is not an action of {} views",
            kind.name()
        ));
    }
    match action {
        // The mod no longer shows this element: release the view now.
        "dispose" => {
            dispose(key);
            return Ok(Value::Null);
        }
        "setVisible" => {
            let on = args
                .get("visible")
                .and_then(Value::as_bool)
                .ok_or("setVisible needs { visible: bool }")?;
            VIEWS.with(|v| {
                if let Some(e) = v.borrow_mut().get_mut(key) {
                    e.wanted_hidden = !on;
                    // Apply now: a call may come without a frame following it.
                    let can_show =
                        e.shown && !e.suppressed && e.painted.is_some_and(|r| !r.is_empty());
                    e.view.setHidden(!(on && can_show));
                    e.applied = None;
                }
            });
            return Ok(Value::Null);
        }
        // Cut-outs where the mod draws over the view (a menu card): the view
        // isn't drawn there and clicks there go to Fireflies.
        "setHoles" => {
            let holes = parse_holes(args)?;
            VIEWS.with(|v| {
                if let Some(e) = v.borrow().get(key) {
                    e.host.set_holes(holes);
                }
            });
            return Ok(Value::Null);
        }
        _ => {}
    }
    let mut reload: Option<Spec> = None;
    let out = VIEWS.with(|v| -> Result<Value, String> {
        let v = v.borrow();
        let e = &v[key];
        unsafe {
            match (action, &e.renderer) {
                #[cfg(feature = "chromium")]
                ("browser.navigate", Renderer::Chromium(_)) => {
                    let url = args
                        .get("url")
                        .and_then(Value::as_str)
                        .ok_or("browser.navigate needs { url }")?;
                    reload = Some(Spec { source: Source::Url(crate::normalize_chromium_url(url)?), ..e.spec.clone() });
                    Ok(Value::Null)
                }
                #[cfg(feature = "chromium")]
                ("focus", Renderer::Chromium(c)) => {
                    if let Some(w) = e.view.window() {
                        w.makeFirstResponder(Some(&e.inner));
                    }
                    c.action("focus", args)
                }
                #[cfg(feature = "chromium")]
                ("web.inspect", Renderer::Chromium(_)) => Ok(json!({ "of": key })),
                #[cfg(feature = "chromium")]
                (a, Renderer::Chromium(c)) if a.starts_with("browser.") => c.action(a, args),
                (a, Renderer::Pip { .. }) if a.starts_with("pip.") => crate::pip::action(mtm, key, a, args),
                ("focus", _) => {
                    let w = e.view.window().ok_or("not in a window")?;
                    w.makeFirstResponder(Some(&e.inner));
                    Ok(Value::Null)
                }
                ("blur", _) => {
                    let w = e.view.window().ok_or("not in a window")?;
                    if let Some(g) = e.gpui.load() {
                        w.makeFirstResponder(Some(&g));
                    }
                    Ok(Value::Null)
                }
                ("state", r) => Ok(entry_state(key, e, r)),
                ("browser.navigate", Renderer::Web { .. }) => {
                    let url = args
                        .get("url")
                        .and_then(Value::as_str)
                        .ok_or("browser.navigate needs { url }")?;
                    reload = Some(e.spec.navigated(url)?);
                    Ok(Value::Null)
                }
                // The key an `inspector` view takes as `of`; it opens the inspector.
                ("web.inspect", Renderer::Web { .. }) => Ok(json!({ "of": key })),
                ("web.pip", Renderer::Web { view, .. }) => {
                    if !e.spec.pip {
                        return Err("this page was opened without `pip: true`".into());
                    }
                    crate::pip::start(mtm, key, e.generation, view)
                }
                ("browser.back", Renderer::Web { view, .. }) => Ok(json!(view.goBack().is_some())),
                ("browser.forward", Renderer::Web { view, .. }) => {
                    Ok(json!(view.goForward().is_some()))
                }
                ("browser.reload", Renderer::Web { view, .. }) => {
                    Ok(json!(view.reload().is_some()))
                }
                ("browser.scroll", Renderer::Web { view, .. }) => {
                    let script = crate::scroll_script(args)?;
                    view.evaluateJavaScript_completionHandler(&NSString::from_str(&script), None);
                    Ok(Value::Null)
                }
                ("browser.stop", Renderer::Web { view, .. }) => {
                    view.stopLoading();
                    Ok(Value::Null)
                }
                ("pdf.next", Renderer::Pdf { view, .. }) => {
                    view.goToNextPage(None);
                    Ok(pdf_state(view))
                }
                ("pdf.previous", Renderer::Pdf { view, .. }) => {
                    view.goToPreviousPage(None);
                    Ok(pdf_state(view))
                }
                ("pdf.goToPage", Renderer::Pdf { view, .. }) => {
                    let n = args
                        .get("page")
                        .and_then(Value::as_u64)
                        .ok_or("pdf.goToPage needs { page } (1-based)")?;
                    let doc = view.document().ok_or("no document")?;
                    if n == 0 || n as usize > doc.pageCount() {
                        return Err(format!("page {n} is outside 1–{}", doc.pageCount()));
                    }
                    let page = doc.pageAtIndex(n as usize - 1).ok_or("no such page")?;
                    view.goToPage(&page);
                    Ok(pdf_state(view))
                }
                ("pdf.zoomIn", Renderer::Pdf { view, .. }) => {
                    view.zoomIn(None);
                    Ok(pdf_state(view))
                }
                ("pdf.zoomOut", Renderer::Pdf { view, .. }) => {
                    view.zoomOut(None);
                    Ok(pdf_state(view))
                }
                ("pdf.fitWidth", Renderer::Pdf { view, .. }) => {
                    view.setAutoScales(true);
                    Ok(pdf_state(view))
                }
                // The preview's `1`: the page at its own size (100%).
                ("pdf.actualSize", Renderer::Pdf { view, .. }) => {
                    view.setAutoScales(false);
                    view.setScaleFactor(1.0);
                    Ok(pdf_state(view))
                }
                (
                    "media.play",
                    Renderer::Media {
                        player: Some(p), ..
                    },
                ) => {
                    p.play();
                    Ok(media_state(Some(p)))
                }
                (
                    "media.pause",
                    Renderer::Media {
                        player: Some(p), ..
                    },
                ) => {
                    p.pause();
                    Ok(media_state(Some(p)))
                }
                (
                    "media.seek",
                    Renderer::Media {
                        player: Some(p), ..
                    },
                ) => {
                    let t = args
                        .get("time")
                        .and_then(Value::as_f64)
                        .ok_or("media.seek needs { time } in seconds")?;
                    p.seekToTime(CMTime::with_seconds(t.max(0.0), 600));
                    Ok(media_state(Some(p)))
                }
                (
                    "media.setMuted",
                    Renderer::Media {
                        player: Some(p), ..
                    },
                ) => {
                    p.setMuted(
                        args.get("muted")
                            .and_then(Value::as_bool)
                            .ok_or("needs { muted }")?,
                    );
                    Ok(media_state(Some(p)))
                }
                (
                    "media.setVolume",
                    Renderer::Media {
                        player: Some(p), ..
                    },
                ) => {
                    let vol = args
                        .get("volume")
                        .and_then(Value::as_f64)
                        .ok_or("needs { volume } 0–1")?;
                    p.setVolume(vol.clamp(0.0, 1.0) as f32);
                    Ok(media_state(Some(p)))
                }
                (a, _) => Err(format!("`{a}` is unavailable right now")),
            }
        }
    })?;
    if let Some(spec) = reload {
        // Navigation through the address bar is a new load (new generation) of
        // the same view. `spec_json` keeps the mod's props, so the mod's next
        // render doesn't see a change and reload its own URL over this one.
        let generation = VIEWS.with(|v| {
            let mut v = v.borrow_mut();
            let e = v.get_mut(key).ok_or("view is gone")?;
            e.generation += 1;
            e.spec = spec;
            Ok::<u64, String>(e.generation)
        })?;
        load_entry(mtm, key, generation)?;
        return Ok(json!({ "generation": generation }));
    }
    Ok(out)
}

fn entry_state(key: &str, e: &Entry, r: &Renderer) -> Value {
    let content = match r {
        #[cfg(feature = "chromium")]
        Renderer::Chromium(c) => c.state(),
        Renderer::Web { view, .. } => {
            let mut s = web_state(view);
            s["video"] = json!(crate::page::has_video(key));
            s["fullscreen"] = fullscreen_state(view);
            s
        }
        Renderer::Pdf { view, .. } => pdf_state(view),
        Renderer::Media { player, .. } => media_state(player.as_deref()),
        Renderer::QuickLook { view } => {
            json!({ "hasItem": unsafe { view.previewItem() }.is_some() })
        }
        Renderer::Inspector { target, window, .. } => {
            json!({ "of": target, "adopted": window.borrow().is_some() })
        }
        Renderer::Pip { .. } => crate::pip::state(key),
    };
    let f = e.view.frame();
    let i = e.inner.frame();
    let inner_frame = [i.origin.x, i.origin.y, i.size.width, i.size.height];
    let first = e
        .view
        .window()
        .and_then(|w| w.firstResponder())
        .is_some_and(|fr| responder_inside(&fr, &e.view));
    json!({
        "kind": e.kind.name(),
        "generation": e.generation,
        "source": e.spec.redacted(),
        "painted": e.painted.map(|r| json!([r.x, r.y, r.w, r.h])),
        "frame": [f.origin.x, f.origin.y, f.size.width, f.size.height],
        // The content view's own frame in its holder (a docked inspector shrinks a page's).
        "innerFrame": inner_frame,
        "hidden": e.view.isHidden(),
        "inWindow": e.view.window().is_some(),
        "shown": e.shown,
        "suppressed": e.suppressed,
        "wantedHidden": e.wanted_hidden,
        "holes": e.host.ivars().holes.borrow().len(),
        "holeClicksReachHerdr": hole_clicks_reach_herdr(e),
        // Where a left / right press in the middle of the view goes: "view" or
        // "fireflies" (picture in picture's video: a left press drags its window).
        "pressAtCenter": press_at_center(e),
        "masked": layer_masked(&e.view),
        "shadow": e.host.ivars().shadow.borrow().as_ref().is_some_and(|sh| { let hidden: bool = unsafe { msg_send![&**sh, isHidden] }; !hidden }),
        "firstResponderInside": first,
        "content": content,
    })
}

fn layer_masked(view: &NSView) -> bool {
    let layer: Option<Retained<AnyObject>> = unsafe { msg_send![view, layer] };
    layer.is_some_and(|l| {
        let mask: Option<Retained<AnyObject>> = unsafe { msg_send![&*l, mask] };
        mask.is_some()
    })
}

/// For the self-check: where a left and a right press in the view's middle go
/// (HoleHost::takes, the rule its hit test follows).
fn press_at_center(e: &Entry) -> Value {
    let b = e.host.bounds();
    let mid = NSPoint::new(b.origin.x + b.size.width / 2.0, b.origin.y + b.size.height / 2.0);
    let to = |p: Press| if e.host.takes(mid, p) { "view" } else { "fireflies" };
    json!({ "left": to(Press::Left), "right": to(Press::Right) })
}

/// For the self-check: a click at each hole's centre, hit-tested by the window
/// like a real one, lands outside this view (on Fireflies). `None` without holes.
fn hole_clicks_reach_herdr(e: &Entry) -> Option<bool> {
    let holes = e.host.ivars().holes.borrow().clone();
    if holes.is_empty() || e.view.isHidden() {
        return None;
    }
    let window = e.view.window()?;
    let content = window.contentView()?;
    let frame_view = unsafe { content.superview() };
    let width = e.view.bounds().size.width;
    Some(holes.iter().all(|h| {
        let r = h.rect(width);
        let c = NSPoint::new(r.origin.x + r.size.width / 2.0, r.origin.y + r.size.height / 2.0);
        let in_window = e.view.convertPoint_toView(c, None);
        let p = match &frame_view { Some(f) => f.convertPoint_fromView(in_window, None), None => in_window };
        content.hitTest(p).is_none_or(|v| !v.isDescendantOf(&e.view))
    }))
}

fn responder_inside(fr: &NSResponder, root: &NSView) -> bool {
    // A responder is "inside" when it is the view or one of its descendants.
    let Some(view) = fr.downcast_ref::<NSView>() else {
        return false;
    };
    view.isDescendantOf(root)
}

/// Removes a view and releases what it holds; late callbacks find nothing.
pub fn dispose(key: &str) {
    let Some(e) = VIEWS.with(|v| v.borrow_mut().remove(key)) else {
        return;
    };
    unsafe {
        match &e.renderer {
            #[cfg(feature = "chromium")]
            Renderer::Chromium(c) => c.close(),
            Renderer::Web { view, delegate } => {
                observe_location(view, delegate, false);
                crate::pip::unconfigure(&view.configuration().userContentController());
                crate::pip::web_gone(key);
                crate::page::web_gone(key);
                crate::tabs::web_gone(key);
                view.stopLoading();
                view.setNavigationDelegate(None);
                view.setUIDelegate(None);
            }
            Renderer::Pdf { view, observer } => {
                if let Some(o) = observer {
                    NSNotificationCenter::defaultCenter().removeObserver(o.as_ref());
                }
                view.setDocument(None);
            }
            Renderer::Media { view, player } => {
                if let Some(p) = player {
                    p.pause();
                    p.replaceCurrentItemWithPlayerItem(None);
                }
                view.setPlayer(None);
            }
            Renderer::QuickLook { view } => view.close(),
            Renderer::Pip { .. } => crate::pip::detach(key),
            Renderer::Inspector { inspector, .. } => {
                // Closes WebKit's inspector, and with it its (hidden) window.
                if let Some(i) = inspector.borrow().as_ref() {
                    let _: () = msg_send![&**i, close];
                }
            }
        }
    }
    e.view.removeFromSuperview();
    emit(key, e.generation, "view.disposed", json!({}));
}

/// Disposes every view whose key matches.
pub fn dispose_where(pred: impl Fn(&str) -> bool) {
    let keys: Vec<String> =
        VIEWS.with(|v| v.borrow().keys().filter(|k| pred(k)).cloned().collect());
    for k in keys {
        dispose(&k);
    }
}

/// A web view's key, and whether its mod keeps tabs (`tabs: true`).
pub(crate) fn web_view_key(web: &WKWebView) -> Option<(String, bool)> {
    VIEWS.with(|v| {
        let v = v.try_borrow().ok()?;
        v.iter().find_map(|(k, e)| match &e.renderer {
            Renderer::Web { view, .. } if std::ptr::eq(Retained::as_ptr(view), web) => Some((k.clone(), e.spec.tabs)),
            _ => None,
        })
    })
}

/// The key and load generation of a web view, for an event of its own.
pub(crate) fn web_view_load(web: &WKWebView) -> Option<(String, u64)> {
    VIEWS.with(|v| {
        let v = v.try_borrow().ok()?;
        v.iter().find_map(|(k, e)| match &e.renderer {
            Renderer::Web { view, .. } if std::ptr::eq(Retained::as_ptr(view), web) => Some((k.clone(), e.generation)),
            _ => None,
        })
    })
}

/// Whether the web view `key`'s mod keeps tabs.
fn tabs_of(key: &str) -> bool {
    VIEWS.with(|v| v.try_borrow().ok().and_then(|v| v.get(key).map(|e| e.spec.tabs)).unwrap_or(false))
}

/// Everything the test harness wants to see, for `herdr-app do native.debug`.
pub fn debug() -> Value {
    let views: serde_json::Map<String, Value> = VIEWS.with(|v| {
        v.borrow()
            .iter()
            .map(|(k, e)| (k.clone(), entry_state(k, e, &e.renderer)))
            .collect()
    });
    #[cfg(feature = "chromium")]
    let chromium = json!({ "present": crate::chromium::present(), "started": crate::chromium::started(), "appProtocol": crate::chromium::app_protocol(), "home": crate::chromium::home(), "place": crate::chromium::place().map(|p| json!({ "bundle": p.bundle, "frameworks": p.frameworks, "bundled": p.bundled })), "sandbox": crate::chromium::sandbox_state(), "startup": crate::chromium::startup_timings(), "install": crate::cef_install::status() });
    #[cfg(not(feature = "chromium"))]
    let chromium = Value::Null;
    json!({ "interface": crate::INTERFACE, "views": views, "count": views.len(), "monitor": MONITOR.with(|m| m.borrow().is_some()), "events": LOG.with(|l| l.borrow().clone()), "chromium": chromium })
}

/// Returns the keyboard to GPUI after Fireflies selects a different pane. AppKit
/// can otherwise leave a web view as first responder after GPUI focus moves.
pub fn release_keyboard(gpui_view: *mut c_void) {
    let Some(_mtm) = MainThreadMarker::new() else { return };
    let Some(gpui) = (unsafe { gpui_view.cast::<NSView>().as_ref() }) else { return };
    let Some(window) = gpui.window() else { return };
    let Some(first) = window.firstResponder() else { return };
    let native = VIEWS.with(|views| {
        views.try_borrow().is_ok_and(|views| {
            views.values().any(|entry| {
                entry.view.window().is_some_and(|w| std::ptr::eq(Retained::as_ptr(&w), Retained::as_ptr(&window)))
                    && responder_inside(&first, &entry.view)
            })
        })
    });
    if native {
        window.makeFirstResponder(Some(gpui));
    }
}

/// A click outside every native view hands the keyboard back to GPUI, so a
/// terminal clicked after a web page gets the keys again.
fn install_focus_monitor(_mtm: MainThreadMarker) {
    if MONITOR.with(|m| m.borrow().is_some()) {
        return;
    }
    let block = RcBlock::new(move |ev: NonNull<NSEvent>| -> *mut NSEvent {
        let event = unsafe { ev.as_ref() };
        if let Some(window) = event.window(_mtm) {
            let p = event.locationInWindow();
            let mut inside = false;
            let mut clicked: Vec<(String, u64)> = Vec::new();
            let mut pressed: Vec<(String, u64)> = Vec::new();
            let mut gpui_for_window: Option<Retained<NSView>> = None;
            VIEWS.with(|v| {
                if let Ok(v) = v.try_borrow() {
                    for (k, e) in v.iter() {
                        if e.view
                            .window()
                            .is_some_and(|w| std::ptr::eq(Retained::as_ptr(&w), &*window))
                        {
                            if gpui_for_window.is_none() {
                                gpui_for_window = e.gpui.load();
                            }
                            if !e.view.isHidden() {
                                let f = e.view.convertRect_toView(e.view.bounds(), None);
                                if p.x >= f.origin.x
                                    && p.y >= f.origin.y
                                    && p.x < f.origin.x + f.size.width
                                    && p.y < f.origin.y + f.size.height
                                {
                                    let local = e.view.convertPoint_fromView(p, None);
                                    if e.host.in_hole(local) {
                                        continue;
                                    }
                                    inside = true;
                                    pressed.push((k.clone(), e.generation));
                                    if !e.host.ivars().holes.borrow().is_empty() {
                                        clicked.push((k.clone(), e.generation));
                                    }
                                }
                            }
                        }
                    }
                }
            });
            if !inside
                && let Some(g) = gpui_for_window
                && let Some(fr) = window.firstResponder()
                && !std::ptr::eq(Retained::as_ptr(&fr).cast::<NSView>(), Retained::as_ptr(&g))
                && fr.downcast_ref::<NSView>().is_some_and(|fv| {
                    !fv.isDescendantOf(&g)
                        && VIEWS.with(|v| {
                            v.try_borrow()
                                .is_ok_and(|v| v.values().any(|e| fv.isDescendantOf(&e.view)))
                        })
                })
            {
                window.makeFirstResponder(Some(&g));
            }
            // Outside the card, on the page: the mod closes its menu, like a popover.
            for (k, g) in clicked {
                emit(&k, g, "view.click", json!({}));
            }
            // Any press on a view: the host focuses the pane it sits in (the
            // view takes the click, so the host's own mouse handlers never see it).
            for (k, g) in pressed {
                emit(&k, g, "view.press", json!({}));
            }
        }
        ev.as_ptr()
    });
    let mask =
        NSEventMask::LeftMouseDown | NSEventMask::RightMouseDown | NSEventMask::OtherMouseDown;
    let monitor = unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &block) };
    MONITOR.with(|m| *m.borrow_mut() = monitor);
    install_key_monitor();
}

/// The browser chords in a web view that has the keyboard: the page would
/// take them before Fireflies' keys see them, so its mod hears an event instead:
/// ⌥⌘I `web.inspectKey`, ⌘R `web.reloadKey`.
/// The way out of any native view: ⌘Esc, and plain Esc in views that don't use
/// it (PDF, media, Quick Look; a page keeps plain Esc for itself). The keyboard
/// goes back to GPUI and the mod hears `view.escapeKey`, to focus its own pane.
fn install_key_monitor() {
    if KEY_MONITOR.with(|m| m.borrow().is_some()) {
        return;
    }
    let block = RcBlock::new(move |ev: NonNull<NSEvent>| -> *mut NSEvent {
        let event = unsafe { ev.as_ref() };
        let flags = event.modifierFlags();
        let cmd = flags.contains(NSEventModifierFlags::Command)
            && !flags.contains(NSEventModifierFlags::Control)
            && !flags.contains(NSEventModifierFlags::Shift);
        let alt = flags.contains(NSEventModifierFlags::Option);
        if event.keyCode() == ESCAPE_KEY_CODE
            && let Some(window) = unsafe { event.window(MainThreadMarker::new_unchecked()) }
            && let Some(fr) = window.firstResponder()
        {
            let bare = !flags.intersects(
                NSEventModifierFlags::Command
                    | NSEventModifierFlags::Control
                    | NSEventModifierFlags::Option
                    | NSEventModifierFlags::Shift,
            );
            let hit = VIEWS.with(|v| {
                v.try_borrow().ok().and_then(|v| {
                    v.iter()
                        .find(|(_, e)| responder_inside(&fr, &e.view))
                        .filter(|(_, e)| e.kind.escape_leaves(cmd && !alt, bare))
                        .map(|(k, e)| (k.clone(), e.generation, e.gpui.load()))
                })
            });
            if let Some((k, g, gpui)) = hit {
                if let Some(gpui) = gpui {
                    window.makeFirstResponder(Some(&gpui));
                }
                emit(&k, g, "view.escapeKey", json!({}));
                return std::ptr::null_mut();
            }
            return ev.as_ptr();
        }
        let key = event.charactersIgnoringModifiers().map(|c| c.to_string().to_ascii_lowercase());
        let name = match (cmd, alt, key.as_deref()) {
            (true, true, Some("i")) => "web.inspectKey",
            (true, false, Some("r")) => "web.reloadKey",
            _ => return ev.as_ptr(),
        };
        let Some(fr) = unsafe { event.window(MainThreadMarker::new_unchecked()) }.and_then(|w| w.firstResponder()) else {
            return ev.as_ptr();
        };
        let hit = VIEWS.with(|v| {
            v.try_borrow().ok().and_then(|v| {
                v.iter()
                    .find(|(_, e)| matches!(e.kind, Kind::Web | Kind::Chromium) && responder_inside(&fr, &e.view))
                    .map(|(k, e)| (k.clone(), e.generation))
            })
        });
        match hit {
            Some((k, g)) => {
                emit(&k, g, name, json!({ "of": k }));
                std::ptr::null_mut()
            }
            None => ev.as_ptr(),
        }
    });
    let monitor = unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::KeyDown, &block) };
    KEY_MONITOR.with(|m| *m.borrow_mut() = monitor);
}

/// Escape's virtual key code (kVK_Escape).
const ESCAPE_KEY_CODE: u16 = 53;

pub struct WebIvars {
    /// Its view's key; a popup's token until its tab takes it (`rekey`).
    key: RefCell<String>,
    generation: Cell<u64>,
    /// The address, history state and title `web.location` last reported.
    location: RefCell<Option<(Option<String>, bool, bool, Option<String>)>>,
}

/// What the address bar follows: the URL changes on every navigation,
/// including the ones the navigation delegate never hears of (pushState,
/// replaceState, fragment changes, back/forward within a page); and the
/// title, which a page changes whenever it likes (a tab shows it).
const LOCATION_KEYS: [&str; 4] = ["URL", "canGoBack", "canGoForward", "title"];

/// Starts (`on`) or stops key-value observing the web view's location.
fn observe_location(view: &WKWebView, delegate: &WebDelegate, on: bool) {
    for k in LOCATION_KEYS {
        let k = NSString::from_str(k);
        unsafe {
            if on {
                let none = std::ptr::null_mut::<c_void>();
                let _: () = msg_send![view, addObserver: delegate, forKeyPath: &*k, options: 0usize, context: none];
            } else {
                let _: () = msg_send![view, removeObserver: delegate, forKeyPath: &*k];
            }
        }
    }
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements; no Drop impl.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = WebIvars]
    struct WebDelegate;

    unsafe impl NSObjectProtocol for WebDelegate {}

    unsafe impl WKNavigationDelegate for WebDelegate {
        #[unsafe(method(webView:didStartProvisionalNavigation:))]
        fn did_start(&self, web: &WKWebView, _nav: Option<&WKNavigation>) {
            self.report("load.start", web_state(web));
        }

        #[unsafe(method(webView:didCommitNavigation:))]
        fn did_commit(&self, web: &WKWebView, _nav: Option<&WKNavigation>) {
            // A new page: the old one's video and frames are gone.
            crate::pip::navigated(&self.key());
            crate::page::navigated(&self.key(), self.ivars().generation.get());
            self.report("load.commit", web_state(web));
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn did_finish(&self, web: &WKWebView, _nav: Option<&WKNavigation>) {
            self.report("load.finish", web_state(web));
        }

        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn did_fail(&self, web: &WKWebView, _nav: Option<&WKNavigation>, error: &NSError) {
            self.report("load.error", load_error(web, error));
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn did_fail_provisional(
            &self,
            web: &WKWebView,
            _nav: Option<&WKNavigation>,
            error: &NSError,
        ) {
            self.report("load.error", load_error(web, error));
        }

        // A middle or Cmd click on a link opens a tab, when the mod keeps them (crate::tabs).
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn decide_policy(
            &self,
            _web: &WKWebView,
            action: &WKNavigationAction,
            handler: &block2::DynBlock<dyn Fn(WKNavigationActionPolicy)>,
        ) {
            let key = self.key();
            let tab = crate::tabs::click(&key, self.ivars().generation.get(), tabs_of(&key), action);
            handler.call((if tab { WKNavigationActionPolicy::Cancel } else { WKNavigationActionPolicy::Allow },));
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        fn did_terminate(&self, _web: &WKWebView) {
            // The page's process is gone, and with it the video in the player.
            crate::pip::navigated(&self.key());
            crate::page::navigated(&self.key(), self.ivars().generation.get());
            self.report("web.processTerminated", json!({}));
        }
    }

    // Key-value observing of the web view (`observe_location`).
    impl WebDelegate {
        #[unsafe(method(observeValueForKeyPath:ofObject:change:context:))]
        fn observe_value(
            &self,
            _path: Option<&NSString>,
            object: Option<&AnyObject>,
            _change: Option<&AnyObject>,
            _context: *mut c_void,
        ) {
            if let Some(web) = object.and_then(|o| o.downcast_ref::<WKWebView>()) {
                self.location(web);
            }
        }
    }

    unsafe impl WKScriptMessageHandler for WebDelegate {
        // The Picture in Picture page scripts (crate::pip).
        #[unsafe(method(userContentController:didReceiveScriptMessage:))]
        fn did_receive(&self, _controller: &WKUserContentController, message: &WKScriptMessage) {
            unsafe {
                let name = message.name().to_string();
                let body = message.body();
                let Some(body) = body.downcast_ref::<NSString>() else { return };
                let (key, generation) = (self.key(), self.ivars().generation.get());
                if name == crate::page::HANDLER {
                    crate::page::on_message(&key, generation, &body.to_string());
                    return;
                }
                crate::pip::on_message(&key, generation, &name, &body.to_string(), message.frameInfo());
            }
        }
    }

    unsafe impl WKUIDelegate for WebDelegate {
        // target=_blank and window.open. For a mod that keeps tabs, a tab: a
        // popup's view, made here with the configuration WebKit hands over
        // and returned, so the page and its popup keep talking (`Parked`);
        // the link menu's "Open Link in New Tab", a plain tab behind. Without
        // tabs, this same view rather than a new window. Only user-initiated
        // ones reach here, since javaScriptCanOpenWindowsAutomatically is off.
        #[unsafe(method(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:))]
        fn create_web_view(
            &self,
            web: &WKWebView,
            config: &WKWebViewConfiguration,
            action: &WKNavigationAction,
            _features: &WKWindowFeatures,
        ) -> *mut WKWebView {
            let (key, generation) = (self.key(), self.ivars().generation.get());
            match crate::tabs::new_window(&key, generation, tabs_of(&key), action) {
                crate::tabs::NewWindow::Opened => std::ptr::null_mut(),
                crate::tabs::NewWindow::Popup(url) => {
                    let (token, view) = park_popup(self.mtm(), &key, config);
                    crate::tabs::popup_tab(&key, generation, &url, &token);
                    // PARKED holds it: WebKit takes its own reference.
                    Retained::as_ptr(&view) as *mut WKWebView
                }
                crate::tabs::NewWindow::InPlace => {
                    unsafe {
                        if action.targetFrame().is_none() {
                            web.loadRequest(&action.request());
                            self.report("web.newWindowInPlace", json!({}));
                        }
                    }
                    std::ptr::null_mut()
                }
            }
        }

        // window.close() in a popup, or its page's popup.close(): its tab
        // goes (`web.close`; the mod shows the tab that opened it). A popup
        // still waiting for its tab just goes.
        #[unsafe(method(webViewDidClose:))]
        fn did_close(&self, _web: &WKWebView) {
            let key = self.key();
            if parked(&key) {
                // Not while WebKit is in the middle of telling us.
                crate::popup::after(0.0, move || drop_parked(&key));
                return;
            }
            self.report("web.close", json!({}));
        }
    }
);

impl WebDelegate {
    fn new(mtm: MainThreadMarker, key: &str, generation: u64) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(WebIvars {
            key: RefCell::new(key.to_owned()),
            generation: Cell::new(generation),
            location: RefCell::new(None),
        });
        unsafe { msg_send![super(this), init] }
    }

    fn key(&self) -> String {
        self.ivars().key.borrow().clone()
    }

    /// A popup's view taken by its tab: from now on its events are the tab's.
    fn rekey(&self, key: &str, generation: u64) {
        *self.ivars().key.borrow_mut() = key.to_owned();
        self.ivars().generation.set(generation);
    }

    /// `web.location`: the page's address or history changed (also within a page).
    fn location(&self, web: &WKWebView) {
        let now = unsafe {
            (
                web.URL().and_then(|u| u.absoluteString()).map(|s| s.to_string()),
                web.canGoBack(),
                web.canGoForward(),
                web.title().map(|s| s.to_string()),
            )
        };
        if self.ivars().location.borrow().as_ref() == Some(&now) {
            return;
        }
        *self.ivars().location.borrow_mut() = Some(now);
        self.report("web.location", web_state(web));
    }

    fn report(&self, name: &'static str, data: Value) {
        emit(&self.key(), self.ivars().generation.get(), name, data);
    }
}

/// One cut-out, in the view's top-left coordinates. `right` anchors it to the
/// right edge, so it stays put when the view changes width.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Hole {
    x: Option<f64>,
    right: Option<f64>,
    y: f64,
    w: f64,
    h: f64,
    radius: f64,
}

impl Hole {
    fn rect(&self, width: f64) -> NSRect {
        let x = match (self.x, self.right) {
            (Some(x), _) => x,
            (None, Some(r)) => width - r - self.w,
            (None, None) => 0.0,
        };
        NSRect::new(NSPoint::new(x, self.y), NSSize::new(self.w, self.h))
    }
}

/// `{ holes: [{ x | right, y, w, h, radius? }] }`, at most 8; `[]` clears.
pub(crate) fn parse_holes(args: &Value) -> Result<Vec<Hole>, String> {
    let list = args.get("holes").and_then(Value::as_array).ok_or("setHoles needs { holes: [...] }")?;
    if list.len() > 8 {
        return Err("at most 8 holes".into());
    }
    let num = |h: &Value, k: &str| -> Result<Option<f64>, String> {
        match h.get(k) {
            None | Some(Value::Null) => Ok(None),
            Some(v) => v
                .as_f64()
                .filter(|n| n.is_finite() && *n >= 0.0 && *n < 100_000.0)
                .map(Some)
                .ok_or_else(|| format!("hole `{k}` must be a number ≥ 0")),
        }
    };
    list.iter()
        .map(|h| {
            Ok(Hole {
                x: num(h, "x")?,
                right: num(h, "right")?,
                y: num(h, "y")?.unwrap_or(0.0),
                w: num(h, "w")?.ok_or("hole needs `w`")?,
                h: num(h, "h")?.ok_or("hole needs `h`")?,
                radius: num(h, "radius")?.unwrap_or(0.0),
            })
        })
        .collect()
}

#[repr(C)]
pub struct CGPath {
    _private: [u8; 0],
}

// SAFETY: CGPathRef is a pointer to the opaque struct CGPath.
unsafe impl RefEncode for CGPath {
    const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("CGPath", &[]));
}

#[repr(C)]
pub struct CGColor {
    _private: [u8; 0],
}

// SAFETY: CGColorRef is a pointer to the opaque struct CGColor.
unsafe impl RefEncode for CGColor {
    const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("CGColor", &[]));
}

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGColorCreateGenericGray(gray: f64, alpha: f64) -> *mut CGColor;
    fn CGColorRelease(color: *mut CGColor);
    fn CGPathCreateMutable() -> *mut CGPath;
    fn CGPathAddRect(path: *mut CGPath, m: *const c_void, rect: NSRect);
    fn CGPathAddRoundedRect(path: *mut CGPath, m: *const c_void, rect: NSRect, w: f64, h: f64);
    fn CGPathRelease(path: *mut CGPath);
    fn CGPathAddPath(path: *mut CGPath, m: *const c_void, other: *const CGPath);
}

/// `CGPathCreateCopyBySubtractingPath` (macOS 13+), looked up at run time.
type CgSubtract = unsafe extern "C" fn(*const CGPath, *const CGPath, bool) -> *const CGPath;

fn cg_subtract() -> Option<CgSubtract> {
    unsafe extern "C" {
        fn dlsym(handle: *mut c_void, symbol: *const std::ffi::c_char) -> *mut c_void;
    }
    // RTLD_DEFAULT is (void *)-2 on Apple platforms.
    let f = unsafe { dlsym(-2isize as *mut c_void, c"CGPathCreateCopyBySubtractingPath".as_ptr()) };
    // SAFETY: the symbol has this signature (CoreGraphics, CGPath.h).
    (!f.is_null()).then(|| unsafe { std::mem::transmute::<*mut c_void, CgSubtract>(f) })
}

pub struct HostIvars {
    holes: RefCell<Vec<Hole>>,
    /// Holes for Fireflies overlays above the view (frame_end), beside the mod's own.
    cover: RefCell<Vec<Hole>>,
    /// A dialog's backdrop over the view: a dimming layer on the page.
    dimmed: Cell<bool>,
    /// Left presses go to Fireflies, not the view (Kind::gives_left_presses).
    gives_left: Cell<bool>,
    /// Dim by the host layer's opacity, not a layer above the content
    /// (Chromium: its page draws above a sibling layer whatever its order or
    /// zPosition; the host's own opacity, like its mask, reaches it).
    dim_by_opacity: Cell<bool>,
    dim: RefCell<Option<Retained<AnyObject>>>,
    /// Soft shadow around the holes, drawn on the page (the hole itself is
    /// masked away, so the shadow only shows outside the card).
    shadow: RefCell<Option<Retained<AnyObject>>>,
}

define_class!(
    /// Holds one native view. Where the mod draws a card over it, a hole lets
    /// Fireflies' drawing (below) show and receive the clicks.
    // SAFETY: NSView subclass; overrides keep NSView's contracts (super is called).
    #[unsafe(super(NSView, NSResponder, NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = HostIvars]
    pub struct HoleHost;

    unsafe impl NSObjectProtocol for HoleHost {}

    impl HoleHost {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }

        #[unsafe(method(hitTest:))]
        fn hit_test(&self, point: NSPoint) -> *mut NSView {
            // `point` is in the superview's coordinates.
            if let Some(sup) = unsafe { self.superview() } {
                let local = self.convertPoint_fromView(point, Some(&sup));
                if !self.takes(local, current_press(self.mtm())) {
                    return std::ptr::null_mut();
                }
            }
            unsafe { msg_send![super(self), hitTest: point] }
        }

        #[unsafe(method(setFrameSize:))]
        fn set_frame_size(&self, size: NSSize) {
            let _: () = unsafe { msg_send![super(self), setFrameSize: size] };
            self.update_mask();
        }
    }
);

/// The mouse event AppKit is handing out now (hit tests run inside its
/// dispatch), as a Press; none: Other.
pub(crate) fn current_press(mtm: MainThreadMarker) -> Press {
    let app = objc2_app_kit::NSApplication::sharedApplication(mtm);
    app.currentEvent().map_or(Press::Other, |e| {
        Press::of_event(e.r#type().0 as u64, e.modifierFlags().contains(NSEventModifierFlags::Control))
    })
}

impl HoleHost {
    /// Whether this view takes `press` at `local` (crate::takes_press): picture
    /// in picture's video gives a left press to Fireflies, so the window under
    /// it is dragged by it (or, without a move, clicked: the player takes the keyboard).
    fn takes(&self, local: NSPoint, press: Press) -> bool {
        crate::takes_press(self.ivars().dimmed.get(), self.in_hole(local), self.ivars().gives_left.get(), press)
    }

    fn new(mtm: MainThreadMarker, frame: NSRect) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(HostIvars {
            holes: RefCell::new(Vec::new()),
            cover: RefCell::new(Vec::new()),
            dimmed: Cell::new(false),
            gives_left: Cell::new(false),
            dim_by_opacity: Cell::new(false),
            dim: RefCell::new(None),
            shadow: RefCell::new(None),
        });
        let this: Retained<Self> = unsafe { msg_send![super(this), initWithFrame: frame] };
        this.setWantsLayer(true);
        this
    }

    fn in_hole(&self, p: NSPoint) -> bool {
        let width = self.bounds().size.width;
        self.all_holes().iter().any(|h| {
            let r = h.rect(width);
            p.x >= r.origin.x && p.y >= r.origin.y && p.x < r.origin.x + r.size.width && p.y < r.origin.y + r.size.height
        })
    }

    fn set_holes(&self, holes: Vec<Hole>) {
        if *self.ivars().holes.borrow() == holes {
            return;
        }
        *self.ivars().holes.borrow_mut() = holes;
        self.update_mask();
    }

    /// The mod's holes and the overlays' together.
    fn all_holes(&self) -> Vec<Hole> {
        let mut all = self.ivars().holes.borrow().clone();
        all.extend(self.ivars().cover.borrow().iter().cloned());
        all
    }

    fn set_cover(&self, cover: Vec<Hole>, dim: bool) {
        if *self.ivars().cover.borrow() == cover && self.ivars().dimmed.get() == dim {
            return;
        }
        *self.ivars().cover.borrow_mut() = cover;
        self.ivars().dimmed.set(dim);
        self.update_mask();
    }

    /// A dialog's backdrop, continued over the page (Fireflies draws it below).
    fn update_dim(&self, layer: &AnyObject) {
        if self.ivars().dim_by_opacity.get() {
            // Fireflies' backdrop is drawn below the view: the page at 65%
            // over it reads as the same 35% black.
            let o: f32 = if self.ivars().dimmed.get() { 0.65 } else { 1.0 };
            let _: () = unsafe { msg_send![layer, setOpacity: o] };
            return;
        }
        let dim = self.ivars().dimmed.get();
        let mut slot = self.ivars().dim.borrow_mut();
        if slot.is_none() {
            if !dim {
                return;
            }
            let Some(cls) = AnyClass::get(c"CALayer") else { return };
            let d: Retained<AnyObject> = unsafe { msg_send![cls, layer] };
            unsafe {
                // The same black at 35% as the backdrop in Fireflies' window.
                let color = CGColorCreateGenericGray(0.0, 0.35);
                let _: () = msg_send![&*d, setBackgroundColor: color.cast_const()];
                CGColorRelease(color);
                let _: () = msg_send![&*d, setZPosition: 999.0f64];
                let _: () = msg_send![layer, addSublayer: &*d];
            }
            *slot = Some(d);
        }
        let d = slot.as_ref().unwrap();
        let b = self.bounds();
        unsafe {
            let _: () = msg_send![&**d, setFrame: b];
            let _: () = msg_send![&**d, setHidden: !dim];
        }
    }

    /// A shape mask: the whole view minus the union of the holes.
    fn update_mask(&self) {
        let holes = self.all_holes();
        let layer: Option<Retained<AnyObject>> = unsafe { msg_send![self, layer] };
        let Some(layer) = layer else { return };
        self.update_dim(&layer);
        if holes.is_empty() {
            let none: Option<&AnyObject> = None;
            let _: () = unsafe { msg_send![&*layer, setMask: none] };
            if let Some(sh) = self.ivars().shadow.borrow().as_ref() {
                let _: () = unsafe { msg_send![&**sh, setHidden: true] };
            }
            return;
        }
        let Some(cls) = AnyClass::get(c"CAShapeLayer") else { return };
        let b = self.bounds();
        // The view is flipped (top-left); its layer may or may not be.
        let layer_flipped: bool = unsafe { msg_send![&*layer, isGeometryFlipped] };
        unsafe {
            // The holes, as one region: overlapping ones (a palette over a
            // dialog) stay cut. Even-odd over bounds + holes drew the page
            // again where two holes overlapped.
            let cut = CGPathCreateMutable();
            for h in holes.iter() {
                let mut r = h.rect(b.size.width);
                if !layer_flipped {
                    r.origin.y = b.size.height - r.origin.y - r.size.height;
                }
                let rad = h.radius.min(r.size.width / 2.0).min(r.size.height / 2.0);
                CGPathAddRoundedRect(cut, std::ptr::null(), r, rad, rad);
            }
            let whole = CGPathCreateMutable();
            CGPathAddRect(whole, std::ptr::null(), b);
            // macOS 13+: the bounds minus the holes' union (non-zero fill).
            let subtracted = cg_subtract().map(|f| f(whole.cast_const(), cut.cast_const(), false));
            let shape: Retained<AnyObject> = msg_send![cls, layer];
            let _: () = msg_send![&*shape, setFrame: b];
            match subtracted.filter(|p| !p.is_null()) {
                Some(p) => {
                    let _: () = msg_send![&*shape, setPath: p];
                    CGPathRelease(p.cast_mut());
                }
                None => {
                    // Older systems: bounds and holes, even-odd (overlaps show through).
                    CGPathAddPath(whole, std::ptr::null(), cut.cast_const());
                    let _: () = msg_send![&*shape, setPath: whole.cast_const()];
                    let rule = NSString::from_str("even-odd");
                    let _: () = msg_send![&*shape, setFillRule: &*rule];
                }
            }
            let _: () = msg_send![&*layer, setMask: &*shape];
            CGPathRelease(cut);
            CGPathRelease(whole);
            self.update_shadow(&layer, &holes, b, layer_flipped);
        }
    }

    unsafe fn update_shadow(&self, layer: &AnyObject, holes: &[Hole], b: NSRect, layer_flipped: bool) {
        let Some(cls) = AnyClass::get(c"CALayer") else { return };
        let mut slot = self.ivars().shadow.borrow_mut();
        if slot.is_none() {
            let sh: Retained<AnyObject> = unsafe { msg_send![cls, layer] };
            unsafe {
                let color = CGColorCreateGenericGray(0.0, 1.0);
                let _: () = msg_send![&*sh, setShadowColor: color.cast_const()];
                CGColorRelease(color);
                let _: () = msg_send![&*sh, setShadowOpacity: 0.18f32];
                let _: () = msg_send![&*sh, setShadowRadius: 14.0f64];
                let _: () = msg_send![&*sh, setZPosition: 1000.0f64];
                let _: () = msg_send![layer, addSublayer: &*sh];
            }
            *slot = Some(sh);
        }
        let sh = slot.as_ref().unwrap();
        unsafe {
            let path = CGPathCreateMutable();
            for h in holes {
                let mut r = h.rect(b.size.width);
                if !layer_flipped {
                    r.origin.y = b.size.height - r.origin.y - r.size.height;
                }
                let rad = h.radius.min(r.size.width / 2.0).min(r.size.height / 2.0);
                CGPathAddRoundedRect(path, std::ptr::null(), r, rad, rad);
            }
            // Down the screen: +y when the layer is flipped, -y when it isn't.
            let _: () = msg_send![&**sh, setShadowOffset: NSSize::new(0.0, if layer_flipped { 6.0 } else { -6.0 })];
            let _: () = msg_send![&**sh, setFrame: b];
            let _: () = msg_send![&**sh, setShadowPath: path.cast_const()];
            let _: () = msg_send![&**sh, setHidden: false];
            CGPathRelease(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn holes_parse_and_follow_the_right_edge() {
        let h = parse_holes(&json!({ "holes": [{ "right": 10, "y": 6, "w": 300, "h": 200, "radius": 12 }] })).unwrap();
        let r = h[0].rect(800.0);
        assert_eq!((r.origin.x, r.origin.y, r.size.width, r.size.height), (490.0, 6.0, 300.0, 200.0));
        assert!(parse_holes(&json!({ "holes": [] })).unwrap().is_empty());
        assert!(parse_holes(&json!({ "holes": [{ "w": -1, "h": 2 }] })).is_err());
        assert!(parse_holes(&json!({ "holes": [{ "w": 1 }] })).is_err());
        assert!(parse_holes(&json!({})).is_err());
    }

    #[test]
    fn a_page_under_a_backdrop_takes_no_click() {
        // A view takes a click unless it's in a hole cut for an overlay above it, or under a
        // backdrop (a dialog's, a window's scrim): there it goes to Fireflies, which closes
        // what the backdrop is under, and the page can't take the keyboard behind it.
        let takes_click = |dimmed, in_hole| crate::takes_press(dimmed, in_hole, false, Press::Left);
        assert!(takes_click(false, false));
        assert!(!takes_click(false, true), "a hole: the overlay's");
        assert!(!takes_click(true, false), "dimmed: the backdrop's, so the page can't take the keyboard");
    }
}
