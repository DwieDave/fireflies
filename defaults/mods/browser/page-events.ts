// The web views' events (nextNativeViewEvent), proven where they come in
// (parseEvent), what a failed load says (loadFailure), and what each event
// does to its tab (onEvent).

import { Option, Array as Arr, Schema, String as Str } from "effect";
import { chromiumWords } from "./engine.ts";
import { MediaDataSchema, mediaUnsupported } from "./media.ts";
import type { Context } from "gpui-kit";
import { shared, setShared, panes, openOverlay } from "herdr";
import type { Tab } from "./tabs.ts";
import { hostOf } from "./tabs.ts";
import { decodeJsonOption, readShared, writeShared } from "@fireflies/kit";
import { openTab, closedByPage } from "./tab-ops.ts";
import { saveTabs, fetchIcon } from "./publish.ts";
import { focusPage } from "./address.ts";
import { toggleInspector, openInspector } from "./inspector.ts";
import { PLAYER, PIP_PANE, PIP_SNAP, snapOn, hidePane, unhide } from "./away.ts";
import type Browser from "./main.ts";

/** Left out, or null. */
const maybe = <A, I>(s: Schema.Codec<A, I>) => Schema.optionalKey(Schema.NullOr(s));

/** web.newTab: what would open a window; `popup`: a page's popup, the token of the
 *  view made for it then, which its tab's view takes (tabs.ts). */
export const NewTabSchema = Schema.Struct({ url: Schema.String, background: Schema.optionalKey(Schema.Boolean), popup: maybe(Schema.String) });

/** web.inspector, pip.enter, pip.popIn: the web view meant; pip.popIn's `then` read as `after`
 *  (a field named then would make the decoded object look like a promise). */
export const OfDataSchema = Schema.Struct({ of: Schema.String, after: Schema.optionalKey(Schema.Json) }).pipe(Schema.encodeKeys({ after: "then" }));

export type OfData = typeof OfDataSchema.Type;

export const isAfter = Schema.is(Schema.Literals(["pane", "park"]));

/** pip.popIn's `then`: the player goes on into a pane or a chip (null: it stays a window,
 *  as for any other value). */
export const thenOf = (d: OfData): "pane" | "park" | null => (isAfter(d.after) ? d.after : null);

/** load.* and web.location: the page's state (fields left out keep theirs). */
export const PageStateSchema = Schema.Struct({
  href: maybe(Schema.String),
  url: maybe(Schema.String),
  title: maybe(Schema.String),
  loading: Schema.optionalKey(Schema.Boolean),
  progress: Schema.optionalKey(Schema.Finite),
  canGoBack: Schema.optionalKey(Schema.Boolean),
  canGoForward: Schema.optionalKey(Schema.Boolean),
});

type PageState = typeof PageStateSchema.Type;

/** load.error: what failed, and where. */
export const LoadErrorSchema = Schema.Struct({ code: Schema.optionalKey(Schema.Finite), domain: maybe(Schema.String), failingUrl: maybe(Schema.String), href: maybe(Schema.String), message: maybe(Schema.String) });

export type LoadError = typeof LoadErrorSchema.Type;

/** An event named one of `names`, with `data`, from the view `id` (a tab's; none: the shown tab's). */
const event = <const L extends readonly [string, ...string[]], A, I>(names: L, data: Schema.Codec<A, I>) =>
  Schema.Struct({ event: Schema.Literals(names), data, id: maybe(Schema.String) });

/** The same, its data left out or read loosely. */
const eventOpt = <const L extends readonly [string, ...string[]], A, I>(names: L, data: Schema.Codec<A, I>) =>
  Schema.Struct({ event: Schema.Literals(names), data: Schema.optionalKey(data), id: maybe(Schema.String) });

/** One event of the web views (nextNativeViewEvent), a union on its name: the events read
 *  here with their data proven; any other is skipped where it comes in (parseEvent). */
export const WebEventSchema = Schema.Union([
  event(["web.newTab"], NewTabSchema),
  event(["web.inspector", "pip.enter", "pip.popIn"], OfDataSchema),
  event(["load.start", "load.commit", "load.finish", "web.location"], PageStateSchema),
  event(["load.error"], LoadErrorSchema),
  eventOpt(["web.video"], Schema.Struct({ present: Schema.optionalKey(Schema.Boolean) })),
  eventOpt(["web.icon"], Schema.Struct({ href: maybe(Schema.String) })),
  event(["web.mediaUnsupported"], MediaDataSchema),
  eventOpt(["pip.start"], Schema.Struct({ result: Schema.optionalKey(Schema.String), error: Schema.optionalKey(Schema.String) })),
  event(["pip.snapped"], Schema.Struct({ on: Schema.Boolean })),
  // A Chromium view waits for Chromium's start (the first in a run), then is made.
  eventOpt(["chromium.starting"], Schema.Struct({})),
  event(["chromium.started"], Schema.Struct({ ok: Schema.Boolean, error: maybe(Schema.String) })),
  // The page closed itself (window.close(), or its opener's popup.close()).
  eventOpt(["web.close"], Schema.Struct({})),
  eventOpt(["view.click", "view.escapeKey", "web.inspectKey", "web.reloadKey", "web.backButton", "web.forwardButton", "pip.leave", "pip.moved"], Schema.Struct({})),
]);

export type WebEvent = typeof WebEventSchema.Type;

const readEvent = decodeJsonOption(WebEventSchema);

/** A web view's event (nextNativeViewEvent's text), or undefined: not one read here. */
export const parseEvent = (text: string): WebEvent | undefined => Option.getOrUndefined(readEvent(text));

/** A failed load in words, and the address to retry. */
export interface Failure {
  readonly message: string;
  readonly url: string | null;
}

/** A load.error in words a person reads, or null when nothing failed: a load
 *  cut short (NSURLErrorDomain -999: the next navigation replaced it, a
 *  redirect, a click while loading; WebKitErrorDomain 102: a download, or a
 *  tab opened instead; 204: a plug-in took it). `url`: the address to retry
 *  (the one that failed, not the page still shown). */
export function loadFailure(d: LoadError): Failure | null {
  const code = d.code ?? Number.NaN, domain = d.domain ?? null;
  const url = d.failingUrl || null;
  const web = domain === "WebKitErrorDomain" || (domain === null && code === 102);

  if ((domain === "NSURLErrorDomain" || domain === null) && code === -999) return null;

  // A Chromium view's net::Error (its ERR_ABORTED never comes: chromium.rs drops it).
  if (domain === "chromium") {
    const host = hostOf(url ?? d.href) ?? "The site";
    const said = Str.trim(d.message ?? "");

    return { message: chromiumWords(code, host) ?? (said !== "" ? said : `The page didn't load (error ${code}).`), url };
  }

  if (web && (code === 102 || code === 204)) return null;

  const host = hostOf(url ?? d.href) ?? "The site";

  const words = domain === "NSURLErrorDomain" || domain === null ? new Map<number, string>([
    [-1009, "You're offline."],
    [-1020, "No network may be used for this."],
    [-1003, `Can't find ${host}: no such site, or no name server.`],
    [-1004, `${host} doesn't answer.`],
    [-1001, `${host} took too long to answer.`],
    [-1005, "The connection went down."],
    [-1007, `${host} redirects in a loop.`],
    [-1011, `${host} answered something unreadable.`],
    [-1202, `${host}'s certificate isn't trusted.`],
    [-1201, `${host}'s certificate has expired or isn't valid yet.`],
    [-1200, `A secure connection to ${host} failed.`],
    [-1206, `${host} wants a client certificate.`],
    [-1022, `${host} has to be opened over https.`],
    [-1002, "This kind of address can't open here."],
    [-1100, "There's no such file."],
    [-1102, "That file can't be read."],
  ]).get(code) ?? null : web && (code === 100 || code === 101) ? "This page can't be shown here: ↗ opens it in the system's browser." : null;

  const said = Str.trim((d.message ?? ""));
  // WebKit's generic "The operation couldn't be completed. (… error N.)" says nothing.
  const vague = said === "" || /couldn.t be completed|NSURLErrorDomain|WebKitErrorDomain/i.test(said);
  const message = words ?? (vague ? `The page didn't load${Number.isFinite(code) ? ` (error ${code})` : ""}.` : said);

  return { message, url };
}

/** A load's step or a new address: the tab's page as the view says it now
 *  (fields left out keep theirs); a new page clears the last one's error, a
 *  finished one is kept for the next start. */
function pageMoved(view: Browser, tab: Tab, event: "load.start" | "load.commit" | "load.finish" | "web.location", s: PageState) {
  const was = tab.page;

  tab.page = {
    href: s.href ?? s.url ?? was.href,
    title: s.title === undefined ? was.title : s.title,
    loading: s.loading ?? was.loading,
    progress: s.progress ?? was.progress,
    canGoBack: s.canGoBack ?? was.canGoBack,
    canGoForward: s.canGoForward ?? was.canGoForward,
  };

  // The next page: the last one's error line goes.
  if (event === "load.start" || event === "load.commit") {
    tab.error = null;
    tab.failed = null;
  }

  if ((event === "load.finish" || event === "web.location") && (tab.page.href !== null && tab.page.href !== "")) saveTabs(view);
}

/** A load that failed: it stops, and says what in words with the address to retry
 *  (one cut short, by another page, a download or a tab instead, says nothing). */
function loadFailed(tab: Tab, d: LoadError) {
  tab.page = { ...tab.page, loading: false };

  const f = loadFailure(d);

  if (f !== null) {
    tab.error = f.message;
    tab.failed = { url: f.url };
  }
}

/** Chromium starts for this tab's view (the run's first): the placeholder says so until
 *  it has; a start that failed says why in the error line. */
function chromiumStart(tab: Tab, e: Extract<WebEvent, { event: "chromium.starting" | "chromium.started" }>) {
  tab.starting = e.event === "chromium.starting";

  if (e.event === "chromium.started" && !e.data.ok) tab.error = `Chromium didn't start: ${e.data.error ?? "no reason given"}`;
}

/** web.newTab, a new window, a middle or Cmd click, the link menu (native view
 *  `tabs: true`): a tab. A page's popup (window.open, target=_blank) comes with its
 *  view's token: the tab keeps talking to the page that opened it (a login's
 *  hand-back). web.close: the page closed itself, and its tab goes (closedByPage). */
function tabEvent(view: Browser, tab: Tab, e: Extract<WebEvent, { event: "web.newTab" | "web.close" }>, cx: Context) {
  if (e.event === "web.close") {
    closedByPage(view, tab.id, cx);

    return;
  }

  if (e.data.url === "") return;

  openTab(view, e.data.url, { background: Boolean(e.data.background), opener: tab.id, popup: e.data.popup ?? null }, cx);

  if (e.data.background !== true) view.later(300, () => focusPage(view));
}

/** What a web view's event does to its tab, the bar and the pane. */
export function onEvent(view: Browser, e: WebEvent, cx: Context) {
  // Each tab's view says its id; a closed tab's last words go nowhere.
  const tab = e.id === null || e.id === undefined ? view.tab : Option.getOrUndefined(Arr.findFirst(view.tabs.list, (t) => t.id === e.id));

  if (tab === undefined) return;

  switch (e.event) {
    case "chromium.starting":
    case "chromium.started":
      chromiumStart(tab, e);

      return;
    // A Chromium page wants media Chromium can't play here (media.ts).
    case "web.mediaUnsupported":
      mediaUnsupported(view, tab, e.data, cx);

      return;
    case "web.newTab":
    case "web.close":
      tabEvent(view, tab, e, cx);

      return;
    case "view.click":
      view.claim();

      return;
    // cmd+esc in the page: the keyboard is the bar's again.
    case "view.escapeKey":
      view.claim();
      view.handle?.focus();

      return;
    // Right-click "Inspect Element": WebKit opened the inspector; give it its pane.
    case "web.inspector":
      openInspector(view, e.data.of);

      return;
    // ⌥⌘I while the page has the keyboard (it never reaches Fireflies' keys).
    case "web.inspectKey":
      toggleInspector(view);

      return;
    // ⌘R while the page has the keyboard: reload (or stop, while it loads).
    case "web.reloadKey":
      view.command("reload");

      return;
    // A mouse's side buttons over the page: back / forward, as the bar's arrows
    // (only the shown tab's page is under the pointer; its video out in a
    // player keeps the page where it is: the view doesn't send them then).
    case "web.backButton":
    case "web.forwardButton":
      if (tab === view.tab) view.command(e.event === "web.backButton" ? "back" : "forward");

      return;
    // web.location: the address changed without a load too (links in
    // single-page apps, pushState, #fragments, back/forward within a page).
    case "load.start":
    case "load.commit":
    case "load.finish":
    case "web.location":
      pageMoved(view, tab, e.event, e.data);

      return;

    // The page's icon link (none: null): fetched for its origin unless cached.
    case "web.icon":
      fetchIcon(view, tab, e.data?.href ?? null);

      return;
    // ⧉ shows while the page has a <video> (it comes and goes with the page).
    case "web.video":
      tab.video = Boolean(e.data?.present);

      return;
    // A load cut short (another page, a download, a tab instead) isn't one.
    case "load.error":
      loadFailed(tab, e.data);

      return;

    // The page's video goes to the player (⧉), or comes back into Fireflies from
    // its popped-out window: the player shows it. Meanwhile the page is away.
    // From the window out of Fireflies' ◧ / ⤓, `then`: the player goes on into a pane or a chip.
    case "pip.enter":
    case "pip.popIn": {
      const after = thenOf(e.data);

      openOverlay({ ...PLAYER, snap: snapOn(), props: after !== null ? { of: e.data.of, after } : { of: e.data.of } });

      if (e.event === "pip.enter") {
        view.away = true;
        view.pipOf = e.data.of;
        hidePane(view);
      }

      return;
    }

    case "pip.leave":
      view.away = false;
      unhide(view, true);

      return;
    // The video went into a pane (not a parked chip): the page shows again.
    case "pip.moved":
      view.later(400, () => {
        const n = readShared(shared, PIP_PANE, null);

        if (n?.of === view.pipOf && !n.park && Arr.some(panes(), (x) => x.pane === n.pane)) unhide(view, false);
      });

      return;
    // The window out of Fireflies' snapping toggle: the player's mode, kept for every player.
    case "pip.snapped":
      writeShared(setShared, PIP_SNAP, e.data.on);

      return;
    case "pip.start":
      if (e.data?.result === "none") view.error = "No video on this page.";

      if (e.data?.error !== undefined && e.data?.error !== "") view.error = `Picture in picture: ${e.data.error}`;
  }
}
