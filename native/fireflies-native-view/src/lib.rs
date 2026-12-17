//! Native content views hosted inside a Fireflies window (interface `native-view/0`).
//!
//! This crate knows nothing about GPUI. The host glue (patches/herdr-app) gives
//! it, per view: a key, the window's GPUI `NSView`, a JSON spec and, each frame,
//! the rectangle the mod element was painted at (window points, top-left
//! origin). Everything platform-neutral — spec validation, URL normalization,
//! the action whitelist and coordinate math — lives here so it can be tested
//! without a window.

use serde_json::{Value, json};
use std::path::{Path, PathBuf};

#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(target_os = "macos")]
mod pip;
#[cfg(target_os = "macos")]
mod page;
#[cfg(all(target_os = "macos", feature = "chromium"))]
pub mod chromium;
pub mod cef_install;
// Where Chromium's framework and helpers live, and whether its sandbox can run (no CEF).
pub mod cef_layout;
// Chromium's DevTools in a pane: the frontend's WebSocket to the page (no CEF).
pub mod devtools;
#[cfg(target_os = "macos")]
mod tabs;
// A page's popup in a tab that keeps its opener (both engines).
#[cfg(target_os = "macos")]
mod popup;
// Picture in picture's live resize, its decisions pure (tested everywhere, used on macOS).
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
mod resize;
// Snapping a window to an area's corners and edge middles (picture in
// picture: the app's movable windows and the window out of Fireflies).
pub mod snap;



/// The interface version mods check before using any of this.
pub const INTERFACE: &str = "native-view/0";

/// A Fireflies overlay drawn above a native view, in window points (top-left).
/// The view stays visible and this part of it is cut away, so the overlay
/// (drawn by Fireflies underneath) shows through and gets the clicks there.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Cover {
    pub rect: Rect,
    pub radius: f64,
}

/// A rectangle in window points, origin at the top-left (GPUI's convention).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub const ZERO: Rect = Rect {
        x: 0.0,
        y: 0.0,
        w: 0.0,
        h: 0.0,
    };

    pub fn intersect(&self, o: &Rect) -> Rect {
        let x0 = self.x.max(o.x);
        let y0 = self.y.max(o.y);
        let x1 = (self.x + self.w).min(o.x + o.w);
        let y1 = (self.y + self.h).min(o.y + o.h);
        if x1 <= x0 || y1 <= y0 {
            Rect::ZERO
        } else {
            Rect {
                x: x0,
                y: y0,
                w: x1 - x0,
                h: y1 - y0,
            }
        }
    }

    pub fn is_empty(&self) -> bool {
        self.w < 1.0 || self.h < 1.0
    }

    pub fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w && y < self.y + self.h
    }

    /// The same rectangle in a bottom-left-origin space of the given height
    /// (an unflipped AppKit view): returns (x, y, w, h).
    pub fn flipped(&self, height: f64) -> (f64, f64, f64, f64) {
        (self.x, height - self.y - self.h, self.w, self.h)
    }
}

/// What a view shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Web,
    Pdf,
    Media,
    QuickLook,
    /// Safari's Web Inspector for another web view (`of`: that view's key,
    /// from its `web.inspect`), shown in this view's place.
    Inspector,
    /// A Chromium (CEF) browser; only in builds with the `chromium` feature.
    Chromium,
    /// The video a web view (`of`: its key) put in Picture in Picture, taken
    /// out of macOS's own window and shown in this view's place.
    Pip,
}

/// A mouse event as a view's hit test sees it: whose button.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Press {
    /// The left button going down, dragging or coming up (not with Control:
    /// that's a right-click on a Mac).
    Left,
    /// The right button, or Control with the left: the view's context menu.
    Right,
    /// Any other button, the wheel, a move, or no event at all.
    Other,
}

impl Press {
    /// The press an AppKit event is (`NSEventType`'s raw value, Control held).
    pub fn of_event(event_type: u64, control: bool) -> Press {
        match event_type {
            // LeftMouseDown, LeftMouseUp, LeftMouseDragged
            1 | 2 | 6 if control => Press::Right,
            1 | 2 | 6 => Press::Left,
            // RightMouseDown, RightMouseUp, RightMouseDragged
            3 | 4 | 7 => Press::Right,
            _ => Press::Other,
        }
    }
}

/// Whether a view takes a mouse event (`press`) at a point: not in a hole cut
/// for an overlay above it (`in_hole`), not under a backdrop (`dimmed`: a
/// dialog's, a window's scrim), and not a left press its kind gives to
/// Fireflies (`gives_left`, Kind::gives_left_presses). Where it doesn't, the
/// event goes to Fireflies' drawing below.
pub fn takes_press(dimmed: bool, in_hole: bool, gives_left: bool, press: Press) -> bool {
    !dimmed && !in_hole && !(gives_left && press == Press::Left)
}

impl Kind {
    /// Whether a left press on a view of this kind (with its drag and release)
    /// goes to Fireflies instead of the view. Picture in picture's video: its
    /// window is dragged by it as by its bar (Fireflies' window drag: a press
    /// that moves 4 px is a drag, else a click, which focuses the player). Its
    /// right-click menu and the wheel stay the page's.
    pub fn gives_left_presses(self) -> bool {
        matches!(self, Kind::Pip)
    }

    /// Whether Escape hands the keyboard back from a view of this kind to the
    /// app: ⌘Esc (`cmd`) from any, plain Esc (`bare`) from views that have no
    /// use for it. Pages, the inspector and picture in picture keep plain Esc.
    pub fn escape_leaves(self, cmd: bool, bare: bool) -> bool {
        cmd || (bare && matches!(self, Kind::Pdf | Kind::Media | Kind::QuickLook))
    }

    pub fn parse(s: &str) -> Result<Kind, String> {
        match s {
            "web" => Ok(Kind::Web),
            "pdf" => Ok(Kind::Pdf),
            "media" => Ok(Kind::Media),
            "quicklook" => Ok(Kind::QuickLook),
            "inspector" => Ok(Kind::Inspector),
            "chromium" => Ok(Kind::Chromium),
            "pip" => Ok(Kind::Pip),
            other => Err(format!(
                "unknown native view kind `{other}` (web, pdf, media, quicklook, inspector, chromium, pip)"
            )),
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Kind::Web => "web",
            Kind::Pdf => "pdf",
            Kind::Media => "media",
            Kind::QuickLook => "quicklook",
            Kind::Inspector => "inspector",
            Kind::Chromium => "chromium",
            Kind::Pip => "pip",
        }
    }

    /// The only actions a mod may perform on a view of this kind. No action
    /// runs a shell, evaluates script text or reads arbitrary files.
    pub fn actions(self) -> &'static [&'static str] {
        const COMMON: [&str; 6] = ["focus", "blur", "setVisible", "setHoles", "state", "dispose"];
        match self {
            Kind::Web => &[
                "focus",
                "blur",
                "setVisible",
                "setHoles",
                "state",
                "dispose",
                "browser.navigate",
                "browser.back",
                "browser.forward",
                "browser.reload",
                "browser.stop",
                "browser.scroll",
                "web.inspect",
                "web.pip",
            ],
            Kind::Pdf => &[
                "focus",
                "blur",
                "setVisible",
                "setHoles",
                "state",
                "dispose",
                "pdf.goToPage",
                "pdf.next",
                "pdf.previous",
                "pdf.zoomIn",
                "pdf.zoomOut",
                "pdf.fitWidth",
                "pdf.actualSize",
            ],
            Kind::Media => &[
                "focus",
                "blur",
                "setVisible",
                "setHoles",
                "state",
                "dispose",
                "media.play",
                "media.pause",
                "media.seek",
                "media.setMuted",
                "media.setVolume",
            ],
            Kind::QuickLook | Kind::Inspector => &COMMON,
            Kind::Pip => &[
                "focus",
                "blur",
                "setVisible",
                "setHoles",
                "state",
                "dispose",
                "pip.toggle",
                "pip.seek",
                "pip.mute",
                "pip.sync",
                "pip.back",
                "pip.close",
                "pip.popOut",
            ],
            Kind::Chromium => &[
                "focus",
                "blur",
                "setVisible",
                "setHoles",
                "state",
                "dispose",
                "browser.navigate",
                "browser.back",
                "browser.forward",
                "browser.reload",
                "browser.stop",
                "browser.scroll",
                "browser.zoomIn",
                "browser.zoomOut",
                "browser.zoomReset",
                "web.inspect",
            ],
        }
    }

    pub fn allows(self, action: &str) -> bool {
        self.actions().contains(&action)
    }
}

/// How much a local HTML file is trusted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trust {
    /// Static preview: no page scripts. (Network blocking: see SUPPORT_MATRIX.)
    Static,
    /// The person enabled scripts for this file.
    Interactive,
}

/// Where a view's content comes from.
#[derive(Clone, Debug, PartialEq)]
pub enum Source {
    /// A normalized http(s) URL.
    Url(String),
    /// A canonical local file, and (for HTML) the folder it may read from.
    File {
        path: PathBuf,
        read_root: PathBuf,
        trust: Trust,
    },
    /// The key of the web view an inspector inspects.
    Inspect(String),
    /// The key of the web view whose Picture in Picture video a `pip` view shows.
    Pip(String),
}

/// A validated request for one view.
#[derive(Clone, Debug, PartialEq)]
pub struct Spec {
    pub kind: Kind,
    pub source: Source,
    /// Web only: keep cookies and logins in this app's own persistent WebKit
    /// store (separate from Safari/Chrome). Default: a throwaway store.
    pub persist: bool,
    /// Web only: WKWebView's page zoom (1 = 100%). Changing only this keeps the page.
    pub zoom: f64,
    /// Web only: the page may put a video in Picture in Picture (`pip` views
    /// take it over). Default off: WebKit refuses Picture in Picture.
    pub pip: bool,
    /// Web only: the mod keeps tabs. New windows (`target=_blank`,
    /// `window.open`), a middle or Cmd click on a link and the link menu's
    /// "Open Link in New Tab" become `web.newTab { url, background, from }`
    /// for it to open; without it, a new window loads in place (as before).
    pub tabs: bool,
    /// Web and Chromium: the tab of a page's popup (`window.open`, a
    /// `target=_blank` link): the token its `web.newTab` carried. The view
    /// made then for the page, in its browsing context group (the page's
    /// window reference and the popup's `window.opener` hold), is taken
    /// instead of a new one, and the address is not loaded again. A token
    /// no view waits for any more: a new view on the address, as without it.
    pub popup: Option<String>,
}

impl Spec {
    /// Validates the props a mod passed: `{ kind, url }` or `{ kind, path, trust?, root? }`.
    pub fn parse(v: &Value) -> Result<Spec, String> {
        let persist = v.get("persist").and_then(Value::as_bool).unwrap_or(false);
        let pip = v.get("pip").and_then(Value::as_bool).unwrap_or(false);
        let tabs = v.get("tabs").and_then(Value::as_bool).unwrap_or(false);
        let popup = v.get("popup").and_then(Value::as_str).filter(|t| !t.is_empty()).map(str::to_owned);
        let zoom = match v.get("zoom") {
            None | Some(Value::Null) => 1.0,
            Some(z) => z
                .as_f64()
                .filter(|z| z.is_finite() && *z > 0.0)
                .ok_or("`zoom` must be a positive number")?
                .clamp(0.25, 5.0),
        };
        let kind = Kind::parse(
            v.get("kind")
                .and_then(Value::as_str)
                .ok_or("missing `kind`")?,
        )?;
        if kind == Kind::Inspector {
            let of = v
                .get("of")
                .and_then(Value::as_str)
                .filter(|k| !k.is_empty())
                .ok_or("an inspector needs `of`: the key `web.inspect` returned")?;
            return Ok(Spec {
                kind,
                source: Source::Inspect(of.to_owned()),
                persist,
                zoom,
                pip,
                tabs,
                popup: None,
            });
        }
        if kind == Kind::Pip {
            let of = v
                .get("of")
                .and_then(Value::as_str)
                .filter(|k| !k.is_empty())
                .ok_or("a pip view needs `of`: the key `web.pip` returned")?;
            return Ok(Spec { kind, source: Source::Pip(of.to_owned()), persist, zoom, pip, tabs, popup: None });
        }
        if let Some(url) = v.get("url").and_then(Value::as_str) {
            if kind != Kind::Web && kind != Kind::Chromium {
                return Err("`url` is only for web views; local content uses `path`".into());
            }
            // A popup opened on nothing (`window.open("")`, its page sets
            // its address later) waits on about:blank.
            let url = if popup.is_some() && url == "about:blank" {
                url.to_owned()
            } else if kind == Kind::Chromium {
                normalize_chromium_url(url)?
            } else {
                normalize_url(url)?
            };
            return Ok(Spec {
                kind,
                source: Source::Url(url),
                persist,
                zoom,
                pip,
                tabs,
                popup,
            });
        }
        let raw = v
            .get("path")
            .and_then(Value::as_str)
            .ok_or("missing `path` or `url`")?;
        let path = canonical_file(raw)?;
        let trust = match v.get("trust").and_then(Value::as_str) {
            None | Some("static") => Trust::Static,
            Some("interactive") => Trust::Interactive,
            Some(o) => return Err(format!("unknown trust `{o}`")),
        };
        // Sibling resources (CSS, images) may be read from `root`, which must
        // contain the file; default: the file's own folder.
        let parent = path
            .parent()
            .map(Path::to_path_buf)
            .ok_or("file has no folder")?;
        let read_root = match v.get("root").and_then(Value::as_str) {
            None => parent,
            Some(r) => {
                let r = std::fs::canonicalize(r).map_err(|e| format!("root: {e}"))?;
                if !path.starts_with(&r) {
                    return Err("`root` must contain the file".into());
                }
                r
            }
        };
        Ok(Spec {
            kind,
            source: Source::File {
                path,
                read_root,
                trust,
            },
            persist,
            zoom,
            pip,
            tabs,
            popup: None,
        })
    }

    /// The same web view on another address (the address bar): only the
    /// source changes; its zoom and Picture in Picture stay.
    pub fn navigated(&self, url: &str) -> Result<Spec, String> {
        Ok(Spec { source: Source::Url(normalize_url(url)?), ..self.clone() })
    }

    /// A short description for logs: never a full URL query or file content.
    pub fn redacted(&self) -> String {
        match &self.source {
            Source::Url(u) => redact_url(u),
            Source::Inspect(_) => "inspector".into(),
            Source::Pip(_) => "pip".into(),
            Source::File { path, .. } => path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default(),
        }
    }
}

/// An absolute path to an existing regular file, with symlinks and `..`
/// resolved. Relative paths are refused: they would be resolved against
/// whatever folder the app happens to run in.
pub fn canonical_file(raw: &str) -> Result<PathBuf, String> {
    let p = Path::new(raw);
    if !p.is_absolute() {
        return Err(format!("path must be absolute: {raw}"));
    }
    let c = std::fs::canonicalize(p).map_err(|e| format!("cannot open {}: {e}", p.display()))?;
    let meta = std::fs::metadata(&c).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err(format!("not a file: {}", c.display()));
    }
    Ok(c)
}

/// Turns what a person types in an address bar into a URL, without ever
/// turning it into a search. Loopback hosts default to http; everything else
/// to https. Only http and https are accepted.
pub fn normalize_url(input: &str) -> Result<String, String> {
    let s = input.trim();
    if s.is_empty() {
        return Err("empty address".into());
    }
    if s.chars().any(char::is_whitespace) {
        return Err("an address cannot contain spaces (search is not supported)".into());
    }
    if let Some((scheme, rest)) = s.split_once("://") {
        let scheme = scheme.to_ascii_lowercase();
        if scheme != "http" && scheme != "https" {
            return Err(format!("`{scheme}:` addresses are not opened here"));
        }
        if rest.is_empty() {
            return Err("missing host".into());
        }
        return Ok(format!("{scheme}://{rest}"));
    }
    // `mailto:x`, `javascript:...`, `file:/...`, `data:...` — a scheme with no
    // `//`. A bare `localhost:3000` also has a colon, so only refuse when what
    // precedes it is not a host.
    if let Some((head, _)) = s.split_once(':')
        && !head.is_empty()
        && !head.starts_with('[')
        && !looks_like_host(head)
    {
        return Err(format!("`{head}:` addresses are not opened here"));
    }
    let host = host_of(s);
    if host.is_empty() {
        return Err("missing host".into());
    }
    let scheme = if is_loopback(&host) { "http" } else { "https" };
    if !is_loopback(&host) && !host.contains('.') {
        return Err(format!("`{s}` is not an address (search is not supported)"));
    }
    Ok(format!("{scheme}://{s}"))
}

/// Chromium's own pages a person may open in the browser panel. Empty: the
/// embedded (Alloy-style) browser blocks them all. Anything else goes through
/// [`normalize_url`].
pub const CHROMIUM_PAGES: &[&str] = &[]; // Alloy style blocks every chrome:// page

/// `browser.scroll {by, dir, axis?}`'s script: the page scrolled as its own keys would (the
/// arrows, page up / down, home / end) while the page hasn't the keyboard. `by`: "line" (40 px),
/// "page" (85 % of the scroller's height or width) or "end" (to the top / bottom, left / right);
/// `dir`: 1 down / right, -1 up / left; `axis`: "y" (the default) or "x". It scrolls what's
/// scrollable under the page's middle, else the page. The text is fixed: only those checked words
/// go in, never anything a mod sends.
pub fn scroll_script(args: &Value) -> Result<String, String> {
    let dir = match args.get("dir").and_then(Value::as_i64) {
        Some(1) => "1",
        Some(-1) => "-1",
        _ => return Err("browser.scroll needs { dir: 1 | -1 }".into()),
    };
    let by = match args.get("by").and_then(Value::as_str).unwrap_or("line") {
        b @ ("line" | "page" | "end") => b,
        _ => return Err("browser.scroll: by is \"line\", \"page\" or \"end\"".into()),
    };
    let y = match args.get("axis").and_then(Value::as_str).unwrap_or("y") {
        "y" => "true",
        "x" => "false",
        _ => return Err("browser.scroll: axis is \"y\" or \"x\"".into()),
    };
    Ok(SCROLL_SCRIPT
        .replace("__Y__", y)
        .replace("__BY__", by)
        .replace("__DIR__", dir))
}

const SCROLL_SCRIPT: &str = r#"(() => {
  const y = __Y__, by = "__BY__", dir = __DIR__, root = document.scrollingElement || document.documentElement;
  const can = (e) => {
    const o = getComputedStyle(e)[y ? "overflowY" : "overflowX"];
    return /auto|scroll|overlay/.test(o) && (y ? e.scrollHeight > e.clientHeight : e.scrollWidth > e.clientWidth);
  };
  let e = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  while (e && e !== document.body && e !== document.documentElement && !can(e)) e = e.parentElement;
  if (!e || e === document.body || e === document.documentElement) e = root;
  const room = y ? (e === root ? innerHeight : e.clientHeight) : (e === root ? innerWidth : e.clientWidth);
  const step = by === "line" ? 40 : by === "page" ? room * 0.85 : (y ? e.scrollHeight : e.scrollWidth);
  e.scrollBy(y ? { top: dir * step, behavior: "instant" } : { left: dir * step, behavior: "instant" });
})()"#;

pub fn normalize_chromium_url(input: &str) -> Result<String, String> {
    let s = input.trim();
    if let Some(rest) = s.strip_prefix("chrome://") {
        let page = rest.split(['/', '?', '#']).next().unwrap_or("");
        if CHROMIUM_PAGES.contains(&page) {
            return Ok(format!("chrome://{rest}"));
        }
        return Err(format!("`chrome://{page}` is not opened here"));
    }
    normalize_url(s)
}

fn looks_like_host(head: &str) -> bool {
    head == "localhost" || head.contains('.') || head.parse::<std::net::Ipv4Addr>().is_ok()
}

fn host_of(s: &str) -> String {
    let authority = s.split(['/', '?', '#']).next().unwrap_or("");
    if let Some(rest) = authority.strip_prefix('[') {
        return rest.split(']').next().unwrap_or("").to_ascii_lowercase();
    }
    authority
        .rsplit_once(':')
        .map_or(authority, |(h, port)| {
            if port.chars().all(|c| c.is_ascii_digit()) {
                h
            } else {
                authority
            }
        })
        .to_ascii_lowercase()
}

fn is_loopback(host: &str) -> bool {
    host == "localhost" || host.ends_with(".localhost") || host == "::1" || host.starts_with("127.")
}

/// Scheme, host and path only: query strings and fragments can carry tokens.
pub fn redact_url(u: &str) -> String {
    u.split(['?', '#']).next().unwrap_or("").to_owned()
}

/// Whether Chromium views can be made now: a build with Chromium, on macOS,
/// with the CEF framework installed (enabled in Settings).
pub fn chromium_present() -> bool {
    #[cfg(all(target_os = "macos", feature = "chromium"))]
    return crate::chromium::present();
    #[allow(unreachable_code)]
    false
}

/// What the host can do, for `nativeViewCapabilities()`.
pub fn capabilities() -> Value {
    let mut all = vec![Kind::Web, Kind::Pdf, Kind::Media, Kind::QuickLook, Kind::Inspector, Kind::Pip];
    if chromium_present() {
        all.push(Kind::Chromium);
    }
    let kinds: Vec<Value> = all
        .iter()
        .map(|k| json!({ "kind": k.name(), "actions": k.actions() }))
        .collect();
    // Chromium: whether this build has it, and its download (Settings follows it).
    let mut chromium = cef_install::status();
    chromium["built"] = json!(cfg!(feature = "chromium"));
    // Whether it runs sandboxed (null until it starts; crate::cef_layout).
    #[cfg(all(target_os = "macos", feature = "chromium"))]
    {
        chromium["sandbox"] = crate::chromium::sandbox_state();
    }
    json!({ "interface": INTERFACE, "platform": std::env::consts::OS, "available": cfg!(target_os = "macos"), "kinds": kinds, "chromium": chromium })
}

/// A link click that opens a tab instead of going there (a `tabs: true` web
/// view): a middle click, or a Cmd click. `button` is WKNavigationAction's
/// `buttonNumber`, a button mask on macOS (left 1, right 2, middle 4); 2 is
/// taken as middle too, as a zero-based number would have it (a right click
/// never follows a link). Returns whether the tab opens in the background:
/// yes, unless Shift is held too (as Safari does).
pub fn click_opens_tab(link: bool, button: i64, cmd: bool, shift: bool) -> Option<bool> {
    let middle = button == 4 || button == 2;
    (link && (middle || cmd)).then_some(!shift)
}

/// A mouse's side buttons over a web view (NSEvent `buttonNumber`, zero-based:
/// 3 back, 4 forward): the event its mod gets, to go back or forward in the
/// page's history. None: another button, left to the page.
pub fn nav_button(button: i64) -> Option<&'static str> {
    match button {
        3 => Some("web.backButton"),
        4 => Some("web.forwardButton"),
        _ => None,
    }
}

/// WKFullscreenState in words, for `native.debug`.
pub fn fullscreen_name(state: i64) -> &'static str {
    match state {
        1 => "entering",
        2 => "in",
        3 => "exiting",
        _ => "none",
    }
}

/// The link menu's "… in New Window" items open a tab in a `tabs: true` web
/// view: their title says so. None: not such an item (or another language).
pub fn tab_menu_title(title: &str) -> Option<String> {
    title.ends_with(" in New Window").then(|| format!("{} in New Tab", title.trim_end_matches(" in New Window")))
}

/// One event a view reports to its mod. `generation` counts loads of the view,
/// so a late event from an earlier load can be told apart and dropped.
#[derive(Clone, Debug)]
pub struct Event {
    pub key: String,
    pub generation: u64,
    pub name: &'static str,
    pub data: Value,
}

impl Event {
    pub fn to_json(&self) -> Value {
        let id = self
            .key
            .split_once(':')
            .map_or(self.key.as_str(), |(_, id)| id);
        json!({ "id": id, "generation": self.generation, "event": self.name, "data": self.data })
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn last_view_scroll_script_takes_only_its_words() {
        let s = scroll_script(&json!({ "by": "page", "dir": -1 })).unwrap();
        assert!(s.contains("const y = true, by = \"page\", dir = -1,"));
        let s = scroll_script(&json!({ "by": "end", "dir": 1, "axis": "x" })).unwrap();
        assert!(s.contains("const y = false, by = \"end\", dir = 1,"));
        assert!(scroll_script(&json!({ "dir": 1 })).unwrap().contains("by = \"line\""));
        assert!(scroll_script(&json!({ "by": "page" })).is_err());
        assert!(scroll_script(&json!({ "by": "x\"; alert(1); \"", "dir": 1 })).is_err());
        assert!(scroll_script(&json!({ "by": "line", "dir": 2 })).is_err());
        assert!(scroll_script(&json!({ "dir": 1, "axis": "z" })).is_err());
        assert!(Kind::Web.allows("browser.scroll") && Kind::Chromium.allows("browser.scroll"));
        assert!(!Kind::Pdf.allows("browser.scroll"));
    }

    use super::*;

    #[test]
    fn escape_gives_the_keyboard_back() {
        for kind in [Kind::Web, Kind::Pdf, Kind::Media, Kind::QuickLook, Kind::Inspector, Kind::Chromium, Kind::Pip] {
            assert!(kind.escape_leaves(true, false), "{kind:?}: cmd-esc");
            assert!(!kind.escape_leaves(false, false), "{kind:?}: esc with another modifier");
        }
        let bare: Vec<Kind> = [Kind::Web, Kind::Pdf, Kind::Media, Kind::QuickLook, Kind::Inspector, Kind::Chromium, Kind::Pip]
            .into_iter()
            .filter(|k| k.escape_leaves(false, true))
            .collect();
        assert_eq!(bare, [Kind::Pdf, Kind::Media, Kind::QuickLook]);
    }

    #[test]
    fn urls_never_become_searches() {
        assert_eq!(
            normalize_url("localhost:3000").unwrap(),
            "http://localhost:3000"
        );
        assert_eq!(
            normalize_url("127.0.0.1:5173/app").unwrap(),
            "http://127.0.0.1:5173/app"
        );
        assert_eq!(normalize_url("[::1]:8080").unwrap(), "http://[::1]:8080");
        assert_eq!(normalize_url("example.com").unwrap(), "https://example.com");
        assert_eq!(
            normalize_url("HTTP://example.com/a?b").unwrap(),
            "http://example.com/a?b"
        );
        assert_eq!(
            normalize_url("app.localhost:4000").unwrap(),
            "http://app.localhost:4000"
        );
        assert!(normalize_url("how to cook rice").is_err());
        assert!(normalize_url("rice").is_err());
        assert!(normalize_url("").is_err());
    }

    #[test]
    fn chromium_pages_are_an_allowlist() {
        assert!(normalize_chromium_url("chrome://extensions").is_err());
        assert!(normalize_chromium_url("chrome://net-internals").is_err());
        assert_eq!(
            normalize_chromium_url("example.com").unwrap(),
            "https://example.com"
        );
    }

    #[test]
    fn dangerous_schemes_are_refused() {
        for bad in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "data:text/html,hi",
            "mailto:a@b.c",
            "ftp://x.y",
            "vscode://x",
            "about:blank",
        ] {
            assert!(normalize_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn redaction_drops_query_and_fragment() {
        assert_eq!(
            redact_url("https://x.y/p?token=s3cret#frag"),
            "https://x.y/p"
        );
    }

    #[test]
    fn rect_math() {
        let a = Rect {
            x: 10.0,
            y: 20.0,
            w: 100.0,
            h: 50.0,
        };
        let clip = Rect {
            x: 0.0,
            y: 0.0,
            w: 60.0,
            h: 40.0,
        };
        assert_eq!(
            a.intersect(&clip),
            Rect {
                x: 10.0,
                y: 20.0,
                w: 50.0,
                h: 20.0
            }
        );
        assert!(
            a.intersect(&Rect {
                x: 500.0,
                y: 0.0,
                w: 1.0,
                h: 1.0
            })
            .is_empty()
        );
        // In an 800pt-high unflipped view the top edge at y=20 becomes 800-20-50.
        assert_eq!(a.flipped(800.0), (10.0, 730.0, 100.0, 50.0));
        assert!(a.contains(10.0, 20.0) && !a.contains(110.0, 20.0));
    }

    #[test]
    fn side_buttons_go_back_and_forward() {
        assert_eq!(nav_button(3), Some("web.backButton"));
        assert_eq!(nav_button(4), Some("web.forwardButton"));
        // Left, right and middle stay the page's (a middle click opens a tab).
        for b in [0, 1, 2, 5] {
            assert_eq!(nav_button(b), None, "{b}");
        }
    }

    #[test]
    fn fullscreen_states_have_names() {
        assert_eq!([0, 1, 2, 3].map(fullscreen_name), ["none", "entering", "in", "exiting"]);
    }

    #[test]
    fn actions_are_whitelisted_per_kind() {
        assert!(Kind::Web.allows("browser.back"));
        assert!(!Kind::Web.allows("media.play"));
        assert!(!Kind::Pdf.allows("exec"));
        assert!(!Kind::QuickLook.allows("browser.navigate"));
    }

    #[test]
    fn specs_validate_paths() {
        let dir = std::env::temp_dir().join(format!("hup-spec-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        let f = dir.join("sub/中文 #1 'q' %.html");
        std::fs::write(&f, "<p>x</p>").unwrap();
        let s = Spec::parse(&json!({ "kind": "web", "path": f.to_str().unwrap() })).unwrap();
        match &s.source {
            Source::File {
                path,
                read_root,
                trust,
            } => {
                assert_eq!(path, &std::fs::canonicalize(&f).unwrap());
                assert_eq!(read_root, &std::fs::canonicalize(dir.join("sub")).unwrap());
                assert_eq!(*trust, Trust::Static);
            }
            _ => panic!(),
        }
        assert!(Spec::parse(&json!({ "kind": "pdf", "path": "relative.pdf" })).is_err());
        assert!(
            Spec::parse(&json!({ "kind": "pdf", "path": dir.to_str().unwrap() })).is_err(),
            "a folder is not a file"
        );
        assert!(Spec::parse(&json!({ "kind": "pdf", "url": "https://x.y" })).is_err());
        assert!(Spec::parse(&json!({ "kind": "web", "path": f.to_str().unwrap(), "root": dir.join("sub/..").join("elsewhere").to_str().unwrap() })).is_err());
        let traversal = format!("{}/sub/../sub/中文 #1 'q' %.html", dir.display());
        assert!(Spec::parse(&json!({ "kind": "web", "path": traversal })).is_ok());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn events_carry_id_and_generation() {
        let e = Event {
            key: "7:left".into(),
            generation: 3,
            name: "load.finish",
            data: json!({}),
        };
        assert_eq!(e.to_json()["id"], "left");
        assert_eq!(e.to_json()["generation"], 3);
    }

    #[test]
    fn pip_views_take_a_web_key() {
        let s = Spec::parse(&json!({ "kind": "pip", "of": "7:web" })).unwrap();
        assert_eq!(s.source, Source::Pip("7:web".into()));
        assert_eq!(s.redacted(), "pip");
        assert!(Spec::parse(&json!({ "kind": "pip" })).is_err());
        assert!(Spec::parse(&json!({ "kind": "pip", "of": "" })).is_err());
        assert!(Kind::Pip.allows("pip.back") && Kind::Pip.allows("pip.popOut") && Kind::Pip.allows("pip.seek"));
        assert!(!Kind::Pip.allows("browser.navigate"));
        assert!(Kind::Web.allows("web.pip"));
        assert!(capabilities()["kinds"].as_array().unwrap().iter().any(|k| k["kind"] == "pip"));
    }

    #[test]
    fn a_popups_tab_names_its_token_and_may_wait_on_about_blank() {
        let s = Spec::parse(&json!({ "kind": "web", "url": "https://idp.example/auth", "tabs": true, "popup": "popup:3" })).unwrap();
        assert_eq!(s.popup.as_deref(), Some("popup:3"));
        // window.open(""): the page gives it an address later.
        let blank = Spec::parse(&json!({ "kind": "chromium", "url": "about:blank", "popup": "popup:4" })).unwrap();
        assert_eq!(blank.source, Source::Url("about:blank".into()));
        // Without a token about:blank stays refused, and an empty token is none.
        assert!(Spec::parse(&json!({ "kind": "web", "url": "about:blank" })).is_err());
        assert_eq!(Spec::parse(&json!({ "kind": "web", "url": "https://a.b", "popup": "" })).unwrap().popup, None);
        // A navigation keeps it (the same view; it is not taken again).
        assert_eq!(s.navigated("c.d").unwrap().popup.as_deref(), Some("popup:3"));
    }

    #[test]
    fn navigation_keeps_the_views_settings() {
        let s = Spec::parse(&json!({ "kind": "web", "url": "https://a.b", "pip": true, "zoom": 1.5 })).unwrap();
        let n = s.navigated("c.d").unwrap();
        assert_eq!(n.source, Source::Url("https://c.d".into()));
        assert!(n.pip);
        assert_eq!(n.zoom, 1.5);
        assert!(s.navigated("javascript:alert(1)").is_err());
    }

    #[test]
    fn web_tabs_prop_defaults_off_and_survives_navigation() {
        assert!(!Spec::parse(&json!({ "kind": "web", "url": "https://x.y" })).unwrap().tabs);
        let s = Spec::parse(&json!({ "kind": "web", "url": "https://x.y", "tabs": true })).unwrap();
        assert!(s.tabs);
        assert!(s.navigated("c.d").unwrap().tabs);
    }

    #[test]
    fn the_pip_video_gives_its_left_presses_to_fireflies_and_keeps_the_rest() {
        // AppKit's event types: left down / up / dragged, right ones, the wheel, a move.
        let left = [1, 2, 6].map(|t| Press::of_event(t, false));
        assert_eq!(left, [Press::Left; 3]);
        // Control-click is a right-click on a Mac: the page's menu, not a drag.
        assert_eq!([1, 2, 6].map(|t| Press::of_event(t, true)), [Press::Right; 3]);
        assert_eq!([3, 4, 7].map(|t| Press::of_event(t, false)), [Press::Right; 3]);
        assert_eq!([22, 5, 25, 0].map(|t| Press::of_event(t, false)), [Press::Other; 4]);
        // Only picture in picture gives its left presses away.
        for k in [Kind::Web, Kind::Pdf, Kind::Media, Kind::QuickLook, Kind::Inspector, Kind::Chromium] {
            assert!(!k.gives_left_presses(), "{}", k.name());
        }
        assert!(Kind::Pip.gives_left_presses());
        // The video: a left press (a click or the start of a drag) is Fireflies';
        // the rest the view's, as any view's.
        let pip = Kind::Pip.gives_left_presses();
        assert!(!takes_press(false, false, pip, Press::Left));
        assert!(takes_press(false, false, pip, Press::Right));
        assert!(takes_press(false, false, pip, Press::Other));
        // A page keeps its left presses.
        assert!(takes_press(false, false, false, Press::Left));
        // Holes and backdrops: nothing for any view, as before.
        for press in [Press::Left, Press::Right, Press::Other] {
            assert!(!takes_press(true, false, false, press));
            assert!(!takes_press(false, true, false, press));
            assert!(!takes_press(false, true, pip, press));
        }
    }

    #[test]
    fn middle_and_cmd_clicks_on_links_open_tabs() {
        // Middle (mask 4, or 2 counted from zero): a background tab; shift brings it to the front.
        assert_eq!(click_opens_tab(true, 4, false, false), Some(true));
        assert_eq!(click_opens_tab(true, 2, false, false), Some(true));
        assert_eq!(click_opens_tab(true, 4, false, true), Some(false));
        // Cmd with the left button (1, or 0 counted from zero).
        assert_eq!(click_opens_tab(true, 1, true, false), Some(true));
        assert_eq!(click_opens_tab(true, 0, true, true), Some(false));
        // A plain left click, or no link: the page goes there itself.
        assert_eq!(click_opens_tab(true, 1, false, false), None);
        assert_eq!(click_opens_tab(true, 0, false, true), None);
        assert_eq!(click_opens_tab(false, 4, true, false), None);
    }

    #[test]
    fn new_window_menu_items_say_tab() {
        assert_eq!(tab_menu_title("Open Link in New Window").as_deref(), Some("Open Link in New Tab"));
        assert_eq!(tab_menu_title("Open Image in New Window").as_deref(), Some("Open Image in New Tab"));
        assert_eq!(tab_menu_title("Download Linked File"), None);
        assert_eq!(tab_menu_title("Link in neuem Fenster öffnen"), None);
    }

    #[test]
    fn web_pip_prop_defaults_off() {
        assert!(!Spec::parse(&json!({ "kind": "web", "url": "https://x.y" })).unwrap().pip);
        assert!(Spec::parse(&json!({ "kind": "web", "url": "https://x.y", "pip": true })).unwrap().pip);
    }

}
