// The web pane's tabs, as data: every function takes the list and gives a new
// one, so main.ts keeps no rules of its own about where a tab goes or which
// one shows. main.ts draws them and keeps one web view per tab.
//
//   tabs    { list: [tab], active: id, next: n }   n: the next tab's number
//   tab     { id, start, page, error, failed, video, zoom, live, opener, of }
//           id      the native view's id: "web" for the first, then "web-2", …
//           start   the address the view is created on (null: a blank tab,
//                   its address field open); later pages are navigations
//           page    { href, title, loading, progress, canGoBack, canGoForward }
//           failed  { url }: its last load failed (error says how); r retries url
//           live    its view exists: a restored tab gets one when first shown
//           opener  the tab whose link opened it (it goes after its siblings)
//           popup   a page's popup (window.open, target=_blank): the token of
//                   the view made when the page opened it, which its view takes
//                   (the page and the popup keep talking); never saved
//           popupOf the tab whose page opened it as a popup: shown again
//                   when the popup closes itself (web.close)

import { Array as Arr, Option, Schema, String as Str } from "effect";
import type { Engine } from "./engine.ts";
import type { PaneInfo } from "herdr";
import { decodeJsonOption, listOf, sharedKey } from "@fireflies/kit";

// ---- JSON: what a mod pane's props are, and the shelf's records carry

/** A JSON value (a mod pane's props: its mod wrote them, keys and all). Carried as it is
 *  (a pin keeps its pane's props to find the pane again), never read by key here. */
export type Json = Schema.Json;

/** A JSON object: its keys are data (see Json). */
export type JsonObject = Schema.JsonObject;

/** A JSON value, at every depth. */
export const isJson = Schema.is(Schema.Json);

const isJsonObject = Schema.is(Schema.JsonObject);

/** Left out, or null. */
const maybe = <A, I>(s: Schema.Codec<A, I>) => Schema.optionalKey(Schema.NullOr(s));

// ---- the tabs

/** What a tab's page is at: its address, title, and the bar's state. */
export interface Page {
  readonly href: string | null;
  readonly title: string | null;
  readonly loading: boolean;
  readonly progress: number;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
}

/** A tab (see the top). */
export interface Tab {
  readonly id: string;
  start: string | null;
  page: Page;
  error: string | null;
  failed: { readonly url: string | null } | null;
  video: boolean;
  zoom: number;
  live: boolean;
  opener: string | null;
  of: string | null;
  /** The engine its page runs on (engine.ts): kept across restarts. */
  engine: Engine;
  /** Chromium is starting for its view (chromium.starting until chromium.started): the placeholder says so. */
  starting: boolean;
  /** A page's popup: the token of its view, made when the page opened it (see the top). */
  popup: string | null;
  /** The tab whose page opened it as a popup (see the top). */
  popupOf: string | null;
}

/** A pane's tabs: the list in strip order, the shown one, the next tab's number. */
export interface Tabs {
  readonly list: readonly Tab[];
  readonly active: string;
  readonly next: number;
}

/** The native view id of tab number n. */
export const tabId = (n: number): string => (n <= 1 ? "web" : `web-${n}`);

/** makeTab's options. */
export interface TabOptions {
  readonly title?: string | null;
  readonly live?: boolean;
  readonly opener?: string | null;
  readonly engine?: Engine;
  readonly popup?: string | null;
}

/** A tab on `url` (null: blank). */
export function makeTab(id: string, url: string | null | undefined, zoom: number, { title = null, live = true, opener = null, engine = "webkit", popup = null }: TabOptions = {}): Tab {
  return { id, start: url ?? null, page: { href: url ?? null, title, loading: false, progress: 0, canGoBack: false, canGoForward: false },
    error: null, failed: null, video: false, zoom, live, opener, of: null, engine, starting: false,
    popup, popupOf: popup !== null && popup !== "" ? opener : null };
}

/** One tab on `url`, in `engine`. */
export function single(url: string | null | undefined, zoom: number, engine: Engine = "webkit"): Tabs {
  return { list: [makeTab(tabId(1), url, zoom, { engine })], active: tabId(1), next: 2 };
}

/** The shown tab (else the first; undefined only for an empty list, which close() never leaves). */
export const activeTab = (m: Tabs): Tab | undefined => Option.getOrUndefined(Arr.findFirst(m.list, (t) => t.id === m.active)) ?? m.list[0];

export const indexOf = (m: Tabs, id: string | null): number => Option.getOrElse(Arr.findFirstIndex(m.list, (t) => t.id === id), () => -1);

/** open's options: behind the shown tab, the tab whose link opened it, its zoom. */
export interface OpenOptions {
  readonly background?: boolean;
  readonly opener?: string | null;
  readonly zoom?: number;
  /** Default: the opener's engine, else WebKit. */
  readonly engine?: Engine;
  /** A page's popup: its view's token (web.newTab's `popup`); `opener` is the tab of that page. */
  readonly popup?: string | null;
}

/** A new tab on `url` (null: blank). From a link (`opener`): after the shown
 *  tab and the tabs it opened already, as a browser does; else at the end.
 *  `background`: the shown tab stays. Returns `[tabs, tab]`. */
export function open(m: Tabs, url: string | null, { background = false, opener = null, zoom, engine, popup = null }: OpenOptions = {}): [Tabs, Tab] {
  const from = activeTab(m);
  const by = opener !== null && opener !== "" ? Option.getOrUndefined(Arr.findFirst(m.list, (t) => t.id === opener)) : undefined;
  const tab = makeTab(tabId(m.next), url, zoom ?? from?.zoom ?? 0.9, { opener, engine: engine ?? by?.engine ?? "webkit", popup });
  let at = m.list.length;

  if (opener !== null && opener !== "") {
    at = indexOf(m, opener) + 1;

    while (at < m.list.length && m.list[at]?.opener === opener) at++;
  }

  const list = [...m.list.slice(0, at), tab, ...m.list.slice(at)];

  return [{ list, active: background ? m.active : tab.id, next: m.next + 1 }, tab];
}

/** Closes tab `id`. The shown one: tab `back` shows (a popup that closed
 *  itself: the tab that opened it), else its right neighbor, else its left.
 *  The last tab: a blank one takes its place (the pane stays). Returns
 *  `[tabs, closed]`; closed is null when there was no such tab. */
export function close(m: Tabs, id: string, back: string | null = null): [Tabs, Tab | null] {
  const i = indexOf(m, id);
  const closed = m.list[i];

  if (closed === undefined) return [m, null];

  const list = Arr.map(Arr.filter(m.list, (t) => t.id !== id), (t) => (t.opener === id || t.popupOf === id ? { ...t, opener: t.opener === id ? null : t.opener, popupOf: t.popupOf === id ? null : t.popupOf } : t));

  const after = Option.getOrUndefined(Arr.findFirst(list, (t) => back !== null && t.id === back)) ?? list[i] ?? list[i - 1];

  if (after === undefined) {
    const fresh = makeTab(tabId(m.next), null, closed.zoom, { engine: closed.engine });

    return [{ list: [fresh], active: fresh.id, next: m.next + 1 }, closed];
  }

  const active = m.active !== id ? m.active : after.id;

  return [{ ...m, list, active }, closed];
}

/** Shows tab `id`; it gets its view now, if it had none. */
export function show(m: Tabs, id: string): Tabs {
  if (indexOf(m, id) < 0) return m;

  // Shown another tab, the tab shown before starts a fresh row of links
  // (a link opened from it later goes right after it again).
  const was = id === m.active ? null : m.active;

  return { ...m, active: id, list: Arr.map(m.list, (t) => ({ ...t, live: t.live || t.id === id, opener: (t.opener !== null && t.opener !== "") && t.opener === was ? null : t.opener })) };
}

/** The tab `by` steps from the shown one (wrapping); null for no tabs. */
export function step(m: Tabs, by: number): string | null {
  const n = m.list.length;
  const i = Math.max(0, indexOf(m, m.active));

  return m.list[(((i + by) % n) + n) % n]?.id ?? null;
}

/** The tab a number key names: 1–8 the nth, 9 the last (as a browser). Null: none. */
export function nth(m: Tabs, n: number): string | null {
  if (!(n >= 1 && n <= 9)) return null;

  return (n === 9 ? m.list.at(-1) : m.list[n - 1])?.id ?? null;
}

/** Tab `id` moved to place `index` (0-based: where it ends up, clamped). It
 *  was put there by hand, so it leaves its row of links (opener). */
export function move(m: Tabs, id: string, index: number): Tabs {
  const tab = m.list[indexOf(m, id)];

  if (tab === undefined) return m;

  const to = Math.max(0, Math.min(m.list.length - 1, index || 0));

  if (to === indexOf(m, id)) return m;

  const rest = Arr.filter(m.list, (t) => t.id !== id);

  return { ...m, list: [...rest.slice(0, to), { ...tab, opener: null }, ...rest.slice(to)] };
}

// ---- dragging a tab along the strip (as the app's own strip, nocturne/tabdrag.ts)

/** How far (window px) a press moves before it's a drag rather than a click. */
export const DRAG_START = 4;

/** A gap in the strip: before tab `id` or after it; `id` null: the strip's end. */
export interface Gap {
  readonly id: string | null;
  readonly after: boolean;
}

/** The gap the pointer is over: before tab `id`, or after it (its right
 *  half); `id` null: the strip's end. `x`, `width`: the pointer's place in the tab. */
export const gapAt = (id: string | null, x: number, width: number): Gap => ({ id, after: id !== null && x >= width / 2 });

/** Where `dragged` ends up (move's index) dropped into `gap`, or null when the
 *  drop leaves it where it is (over itself, or its own gaps). A gap after a
 *  tab and the gap before the next one are the same place. */
export function dropIndex(m: Tabs, dragged: string, gap: Gap | null): number | null {
  const i = indexOf(m, dragged);

  if (gap === null || i < 0) return null;

  const rest = Arr.filter(Arr.map(m.list, (t) => t.id), (x) => x !== dragged);
  let at;

  if (gap.id === null) at = rest.length;
  else {
    const j = rest.indexOf(gap.id);

    if (j < 0) return null;

    at = j + (gap.after ? 1 : 0);
  }

  return at === i ? null : at;
}

/** The tab the drop marker stands before for a drop at `index` (dropIndex's):
 *  its left edge; null: the strip's end. Undefined: no marker. */
export function stakeBefore(m: Tabs, dragged: string, index: number | null): string | null | undefined {
  if (index === null) return undefined;

  const rest = Arr.filter(Arr.map(m.list, (t) => t.id), (x) => x !== dragged);

  return rest[index] ?? null;
}

/** One tab in the saved "tabs" (localStorage): only a Chromium tab says its engine (WebKit's is the default).
 *  An older save's tab may lack any but its id. */
const SavedTabSchema = Schema.Struct({ id: Schema.String, href: maybe(Schema.String), title: maybe(Schema.String), zoom: maybe(Schema.Finite), engine: maybe(Schema.String) });

type SavedTab = typeof SavedTabSchema.Type;

/** The saved tabs as save() writes them; read entry by entry (a tab in another shape is left out). */
const SavedSchema = Schema.Struct({ active: Schema.optionalKey(Schema.String), next: Schema.optionalKey(Schema.Finite), tabs: Schema.optionalKey(listOf(SavedTabSchema)) });

const savedJson = Schema.encodeOption(Schema.fromJsonString(SavedSchema));

const readSaved = decodeJsonOption(SavedSchema);

function savedTab(t: Tab): SavedTab {
  const base = { id: t.id, href: t.page.href ?? t.start ?? null, title: t.page.title ?? null, zoom: t.zoom };

  return t.engine === "chromium" ? { ...base, engine: t.engine } : base;
}

/** What survives a restart: each tab's address, title and zoom ("" only for a tab set
 *  JSON can't hold, a zoom that isn't finite: nothing is kept then). */
export function save(m: Tabs): string {
  return Option.getOrElse(savedJson({ active: m.active, next: m.next, tabs: Arr.map(m.list, savedTab) }), () => "");
}

/** The saved tabs, or null. Only the shown tab gets its view at once; the
 *  others load when first shown. */
export function restore(text: string, zoom: number): Tabs | null {
  const s = Option.getOrUndefined(readSaved(text));
  const saved = s?.tabs ?? [];
  const first = saved[0];

  if (s === undefined || first === undefined) return null;

  const active = Arr.some(saved, (t) => t.id === s.active) ? s.active ?? first.id : first.id;
  const list = Arr.map(saved, (t) => makeTab(t.id, t.href ?? null, t.zoom || zoom, { title: t.title ?? null, live: t.id === active, engine: t.engine === "chromium" ? "chromium" : "webkit" }));
  const top = Math.max(1, ...Arr.map(saved, (t) => Number(/^web-(\d+)$/.exec(t.id)?.[1] ?? 1)));

  return { list, active, next: Math.max(s.next || 0, top + 1) };
}

/** A file:// address's path (decoded), or null for any other address. */
export function filePath(url: string | null | undefined): string | null {
  const path = /^file:\/\/(?:localhost)?(\/[^?#]*)/i.exec(url ?? "")?.[1];

  if (path === undefined) return null;

  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** Where a tab's view loads from (see source()). */
export type Source = { readonly url: string } | { readonly path: string; readonly trust: "interactive" };

/** Where a tab's view loads from: an http(s) address as `url`; a file://
 *  one (an HTML file from the files pane) as the file itself, with its
 *  folder readable (css, scripts, images beside it) and its scripts on. The
 *  native view takes no file:// `url`. */
export function source(url: string): Source {
  const path = filePath(url);

  return path !== null && path !== "" ? { path, trust: "interactive" } : { url };
}

/** An address's host without its www., or null (not a scheme://host address). */
export const hostOf = (href: string | null | undefined): string | null => {
  const host = /^[a-z]+:\/\/([^/?#]+)/i.exec(href ?? "")?.[1];

  return host === undefined ? null : Str.replace(/^www\./, "")(host);
};

/** A tab's name in the strip: its page's title, else its host (a file: its
 *  name), else "new tab". */
export function label(tab: Tab): string {
  const title = Str.trim(tab.page.title ?? "");

  if (title !== "") return title;

  const href = tab.page.href ?? tab.start ?? "";
  const file = filePath(href);

  if (file !== null && file !== "") return Arr.filter(Str.split(file, "/"), Boolean).at(-1) ?? file;

  const host = /^[a-z]+:\/\/([^/?#]+)/i.exec(href)?.[1];

  return host === undefined ? "new tab" : Str.replace(/^www\./, "")(host);
}

/** A slot as a command's JSON names it: a string (a number reads as one), or none. */
const SlotValue = Schema.Union([Schema.String, Schema.Finite, Schema.Null]);

const slotText = (slot: string | number | null | undefined): string | null => (slot === null || slot === undefined ? null : String(slot));

/** A page for a pane: its address, and the pane's slot (null: whichever pane takes the rest). */
export interface OpenArgs {
  readonly url: string;
  readonly slot: string | null;
  /** The engine the page opens in (default: the pane's). */
  readonly engine?: Engine;
}

const readOpen = decodeJsonOption(Schema.Struct({ url: Schema.String, slot: Schema.optionalKey(SlotValue), engine: Schema.optionalKey(Schema.String) }));

/** A `browser.open:<value>` value: JSON `{ url, slot?, engine? }`, or a bare URL. */
export function openArgs(value: string): OpenArgs | null {
  const v = Str.trim(value);

  if (v === "") return null;

  if (Str.startsWith("{")(v)) {
    const o = Option.getOrUndefined(readOpen(v));

    if (o === undefined || Str.trim(o.url) === "") return null;

    const url = Str.trim(o.url), slot = slotText(o.slot);

    return o.engine === "chromium" || o.engine === "webkit" ? { url, slot, engine: o.engine } : { url, slot };
  }

  return { url: v, slot: null };
}

// ---- one tab pinned to the shelf (nocturne's pins.ts reads these records)
//
// Nocturne keeps the shelf's pins in shared PINS: [{ pane, mod, props, at, tab? }].
// A record with `tab` pins that one tab of a web pane: the shelf names it by the
// tab's title (TAB_TITLES), and going to it focuses the pane and shows the tab
// (command show:{ slot, tab }, or SHOW when the pane comes on screen later).
// A web pane finds its records by its props' slot (its pane id may change
// across a restart; nocturne's tidy() keeps `pane` current).

export const PINS = "nocturne.pinned-panes";

/** A record of PINS, as nocturne writes it (pins.ts: its fields as nocturne
 *  reads them, so a record nocturne keeps is kept here too), and any field of its own
 *  it carries (written back as it was). */
const PinRecordSchema = Schema.StructWithRest(Schema.Struct({
  pane: Schema.String, mod: maybe(Schema.String), props: Schema.optionalKey(Schema.Json),
  at: Schema.optionalKey(Schema.Union([Schema.Finite, Schema.String, Schema.Null])), tab: Schema.optionalKey(Schema.String),
}), [Schema.Record(Schema.String, Schema.Json)]);

export type PinRecord = typeof PinRecordSchema.Type;

/** PINS, read entry by entry (a record in another shape is left out, as nocturne leaves it out), written whole. */
export const PINS_LIST = sharedKey(PINS, listOf(PinRecordSchema));

/** PINS, written (the same key). */
export const PINS_KEY = PINS_LIST;

/** Props with a slot (a pane's own, kept apart from other panes'). */
const isSlotted = Schema.is(Schema.Struct({ slot: Schema.Union([Schema.String, Schema.Finite]) }));

/** A pin's props' slot, as text (a number reads as one), or null. */
const propSlot = (props: Json | undefined): string | null => (isSlotted(props) ? String(props.slot) : null);

const ofSlot = (r: PinRecord, slot: string | null) => r.mod === "browser" && propSlot(r.props) !== null && propSlot(r.props) === slot;

/** Tab `tab` of the pane with this slot is pinned to the shelf. */
export const tabPinned = (records: readonly PinRecord[], slot: string, tab: string): boolean => Arr.some(records, (r) => ofSlot(r, slot) && r.tab === tab);

/** A browser pane as a pin names it: its id and its props (with its slot). */
export interface PinnedPane {
  readonly pane: string;
  readonly props: Json;
}

/** The records with tab `tab` of `pane` pinned (at `now`) or not. */
export function pinTab(records: readonly PinRecord[], pane: PinnedPane, tab: string, on: boolean, now: number): PinRecord[] {
  const slot = propSlot(pane.props);
  const rest = Arr.filter(records, (r) => !(ofSlot(r, slot) && r.tab === tab));

  return on ? [...rest, { pane: pane.pane, mod: "browser", props: pane.props, at: now, tab }] : rest;
}

/** The records without the pins of tab `tab` of the pane with this slot (it
 *  closed), or null when it had none. */
export function dropTabPins(records: readonly PinRecord[], slot: string, tab: string): PinRecord[] | null {
  const rest = Arr.filter(records, (r) => !(ofSlot(r, slot) && r.tab === tab));

  return rest.length === records.length ? null : rest;
}

/** A web pane's props, the fields read here: its slot, or the page it inspects. */
const isWebProps = Schema.is(Schema.Struct({ slot: Schema.optionalKey(SlotValue), inspect: Schema.optionalKey(SlotValue) }));

/** A browser pane's slot (from its props, as text), or null. */
export const paneSlot = (p: PaneInfo): string | null => (isWebProps(p.props) ? slotText(p.props.slot) : null);

/** The web view an inspector pane inspects (from its props, as text), or null: not an inspector. */
export const paneInspects = (p: PaneInfo): string | null => (isWebProps(p.props) ? slotText(p.props.inspect) : null);

/** A pane's props as JSON (a pin keeps them), or null. */
export const paneProps = (p: PaneInfo): Json | null => (isJsonObject(p.props) ? p.props : null);

/** A tab for a pane: the tab, and the pane's slot. */
export interface ShowArgs {
  readonly slot: string | null;
  readonly tab: string;
}

const readShow = decodeJsonOption(Schema.Struct({ tab: Schema.String, slot: Schema.optionalKey(SlotValue) }));

/** A `show:` value (JSON `{ slot, tab }`), or null. */
export function showArgs(value: string): ShowArgs | null {
  const o = Option.getOrUndefined(readShow(value));

  return o?.tab !== undefined && o?.tab !== "" ? { slot: slotText(o.slot), tab: o.tab } : null;
}

/** Each tab's name for the shelf, by tab id; blank tabs have none. */
export const tabTitles = (m: Tabs): ReadonlyMap<string, string> => new Map(Arr.flatMap(m.list, (t) => ((t.page.href !== null && t.page.href !== "") || (t.page.title !== null && t.page.title !== "") || (t.start !== null && t.start !== "") ? [[t.id, label(t)] as const] : [])));

// ---- the tab's menu (a right-click on it, m in the bar): its rows in sections

/** What a menu row does. */
export type MenuAct = "pin" | "left" | "right" | "close";

export interface MenuRow {
  readonly act: MenuAct;
  readonly name: string;
  readonly enabled: boolean;
}

/** What the menu's rows depend on. */
export interface MenuState {
  readonly pinned?: boolean;
  readonly canPin?: boolean;
  readonly index?: number;
  readonly count?: number;
}

/** The menu's sections for a tab: `{ pinned, canPin, index, count }` →
 *  [[{ act, name, enabled }], …]. */
export function menuRows({ pinned = false, canPin = true, index = 0, count = 1 }: MenuState = {}): MenuRow[][] {
  return [
    [{ act: "pin", name: pinned ? "Unpin this tab from the shelf" : "Pin this tab to the shelf", enabled: canPin }],
    [{ act: "left", name: "Move the tab left", enabled: index > 0 }, { act: "right", name: "Move the tab right", enabled: index < count - 1 }],
    [{ act: "close", name: "Close the tab", enabled: true }],
  ];
}

/** The next enabled row from `at` going `by` (wrapping), or `at`. */
export function menuStep(rows: readonly MenuRow[], at: number, by: number): number {
  const n = rows.length;

  for (let k = 1; k <= n; k++) {
    const i = (((at + by * k) % n) + n) % n;

    if (rows[i]?.enabled === true) return i;
  }

  return at;
}
