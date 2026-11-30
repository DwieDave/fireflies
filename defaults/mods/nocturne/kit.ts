// Shared pieces: art paths, the dither fill, status words and pips.
// Every color comes from theme() (the moonfly theme), never a literal.

import { div, svg } from "gpui-kit";
import type { Color, Element, FocusHandle, MouseButtonEvent } from "gpui-kit";
import { settings, home, run, agents, focused, panes, shared, setShared, spaces } from "herdr";
import type { AgentInfo, OverlaySpec, PaneInfo, SpaceInfo, Status, Theme } from "herdr";
import type { Rect } from "@fireflies/menu-place";
import { overlayOf } from "@fireflies/menu-place";
import { isDock, toDock, newSlot, adoptShell } from "./dock.ts";
import { AT_LABEL, isPinned, sortAgents, paneRecords, storedRecords, panePinned, tabPinned, pinPaneRecord, pinTabRecord, paneKey, isPaneKey, jarItems, reorder, retime, PANES_KEY,
  TABS_KEY, tabRecords, tabPinnedWhole, pinWholeTab, retimeTabs, isTabKey, findTab } from "./pins.ts";
import type { JarItem, PaneRecord, SortedAgents, TabRecord } from "./pins.ts";
// The toolbar's ground and the dither fill: toolground.ts (the same file in
// ../nocturne and ../notifications).
import { fill as dither, heading } from "@fireflies/look";
import { Array as Arr, Option, String as Str, Schema, Effect, Record as Rec } from "effect";

export { TOOL_LOOK, toolGround, mix, toolHover } from "@fireflies/toolground";

// The dither fill: the look's (a 1-bit checker in nocturne, the color flat at half strength in a plain layout).
export { fill as dither } from "@fireflies/look";

import { edge } from "@fireflies/tones";
import { readNow, writeNow, terminalsNow } from "./draw.ts";
import { sharedKey, mapOf, hcOk } from "@fireflies/kit";
import type { JsonMap, Labels, Terminal } from "./schemas.ts";
import type { ExecError, ExitError, Hc } from "@fireflies/kit";
import { act, nowMs } from "./fx.ts";

export const ART = "mods/nocturne/art";

/** A command's first argument's value (`pane.split:right` style: the one a key spells after the colon). */
export const firstValue = <V>(args: { readonly [name: string]: V }): V | undefined => Rec.values(args)[0];

/** The first of `names` that says something (not null, undefined or ""). */
export const firstOf = (...names: readonly (string | null | undefined)[]): string | undefined =>
  Option.getOrUndefined(Arr.findFirst(names, (n): n is string => n != null && n !== ""));

export const FONT = "Departure Mono";

/** A tool button whose lit look isn't its drop-down: `lit` draws it lit, `open`
 *  (its drop-down is up) is what a press reports as `wasOpen` (the git mark's ▾:
 *  lit for the GitHub panel, open for its menu). */
export interface ToolState {
  readonly lit: boolean;
  readonly open: boolean;
}

/** The tab strip's icon button (tabs.ts tool): its id, lit or not (a boolean is
 *  both lit and open; ToolState tells them apart), a tooltip (null: none), what a
 *  press does (the press, and whether its drop-down was open then), its contents. */
export type ToolButton = (t: Theme, id: string, on: boolean | ToolState, tip: string | null, action: (e: MouseButtonEvent | undefined, wasOpen: boolean) => void, ...kids: Element[]) => Element;

/** Where a drop-down goes (window px). */
export interface DropAt {
  readonly x: number;
  readonly y: number;
}

/** Where a drop-down opened by a press on a tab-strip button goes: its top
 *  on the strip's horizon (the row is 36 px, the button 24 centered in it),
 *  its right edge on the button's, so it hangs under the button without
 *  covering it (a second press then lands on the button and closes it).
 *  `width`: the drop-down's, in layout px. Null when the press has no bounds. */
export function dropBelow(e: Pick<MouseButtonEvent, "position" | "local_position" | "bounds"> | null | undefined, width: number): DropAt | null {
  const b = e?.bounds;
  const l = e?.local_position;

  if (e == null || b == null || l == null) return null;

  const zoom = settings().zoom || 1;
  const left = e.position.x - l.x;
  const top = e.position.y - l.y;

  return { x: Math.round(Math.max(8, left + b.width - width * zoom)), y: Math.round(top + b.height + 6 * zoom) };
}

/** The label holding the name a person gave a pane's terminal (the pane menu's
 *  and a firefly's "Rename"). It lives on the terminal, so the name follows it
 *  to another pane or tab, and ends with it. */
export const NAME_LABEL = "nocturne.name";

// The draw's one listing and its shared reads: draw.ts (oneDraw).
export { oneDraw as oneListing, terminalsNow } from "./draw.ts";

/** A terminal (an address) as listed now, or undefined. */
const terminalAt = (terminal: string | null | undefined): Terminal | undefined => (terminal != null && terminal !== "" ? Option.getOrUndefined(Arr.findFirst(terminalsNow(), (x) => x.address === terminal)) : undefined);

/** The name a person gave this terminal (an address), or null. */
export function givenName(terminal: string | null | undefined): string | null {
  return terminalAt(terminal)?.labels?.[NAME_LABEL] || null;
}

/** Names a terminal; "" takes the name away, so it goes by its program's again. */
export const nameTerminal = (terminal: string, name: string): Effect.Effect<void, ExecError | ExitError, Hc> => label(terminal, NAME_LABEL, Str.trim(name));

/** Sets a label on a terminal (`hc label`; "" takes it away). */
export const label = (terminal: string, name: string, value: string): Effect.Effect<void, ExecError | ExitError, Hc> =>
  Effect.asVoid(hcOk(["label", terminal, `${name}=${value}`]));

/** A terminal's labels (an address), {} if it's gone. */
export const labelsOf = (terminal: string | null | undefined): Labels => terminalAt(terminal)?.labels ?? {};

/** Pinned to the jar at the top of the sky (pins.ts: Fireflies' herdr.pinned label). */
export const pinned = (terminal: string | null | undefined): boolean => isPinned(labelsOf(terminal));

/** Pins a terminal (an agent's, or a plain shell's) to the top of the sky, or
 *  unpins it: Fireflies' terminal.pin, and the time it joined the jar (its order there). */
export function pin(terminal: string | null | undefined, on = !pinned(terminal)): void {
  if (terminal == null || terminal === "") return;

  run("terminal.pin", { terminal, pinned: on });
  act(label(terminal, AT_LABEL, on ? String(nowMs()) : ""));
}

/** The sidebar's agent order (pins.ts sortAgents): { pinned, rest, all }. */
export function sortedAgents(): SortedAgents<AgentInfo> {
  // The labels by address, looked up once: the sort asks for them in every comparison.
  const labels = new Map(Arr.map(terminalsNow(), (x): readonly [string, Labels] => [x.address, x.labels ?? {}]));

  return sortAgents([...agents()], agentRank, (terminal) => (terminal != null && terminal !== "" ? labels.get(terminal) : undefined) ?? {});
}

/** The mod panes' pins (pins.ts PANES_KEY), as stored. */
export const paneRecordsNow = (): PaneRecord[] => paneRecords(shared);

/** The whole tabs' pins (pins.ts TABS_KEY), as stored. */
export const tabRecordsNow = (): TabRecord[] => tabRecords(shared);

/** Everything in the jar, in its order (pins.ts jarItems): agents, plain terminals, mod panes, whole tabs. */
export const jar = (): JarItem[] => jarItems({ agents: [...agents()], terminals: terminalsNow(), panes: panes(), records: paneRecordsNow(), spaces: spaces(), tabs: tabRecordsNow() });

/** Stores the whole tabs' pins. */
const storeTabs = (records: readonly TabRecord[]) => setShared(TABS_KEY, records);

/** A whole tab (its id) is in the jar. */
export const tabPinnedNow = (tab: string | null | undefined): boolean => Boolean(tab) && tabPinnedWhole(tabRecordsNow(), tab ?? "");

/** Pins a whole tab of a space to the jar's shelf, or unpins it (pins.ts TABS_KEY). */
export function pinTab(tab: string | null | undefined, on = !tabPinnedNow(tab)): void {
  if (tab == null || tab === "") return;

  const found = findTab(tab, spaces());

  if (on && found == null) return;

  storeTabs(pinWholeTab(tabRecordsNow(), tab, found?.space.id ?? null, on, nowMs()));
}

/** The shown tab (the focused space's), or null. */
export const shownTab = (): string | null => focused()?.tab ?? Option.getOrUndefined(Arr.findFirst(Option.getOrUndefined(Arr.findFirst(spaces(), (s) => s.active))?.tabs ?? [], (c) => c.active))?.id ?? null;

/** nocturne.pin-tab: pins the shown tab to the jar's shelf, or unpins it. */
export function pinShownTab(): void {
  pinTab(shownTab());
}

/** A pane as a pin's target: a PaneInfo, or a menu's target. A mod pane has
 *  no terminal; a terminal shown in a layout block has no pane. */
export interface PinTarget {
  readonly pane: string | null;
  readonly terminal: string | null;
}

/** A pane's key in the jar: its terminal's address, or "pane:<id>" for a mod pane. */
export const pinKey = (p: PinTarget | null | undefined): string | null => p?.terminal ?? (p?.pane != null && p?.pane !== "" ? paneKey(p.pane) : null);

/** A pane is in the jar. */
export function panePinnedNow(p: PinTarget | null | undefined): boolean {
  if (p?.terminal != null && p?.terminal !== "") return pinned(p.terminal);

  return Boolean(p?.pane) && panePinned(paneRecordsNow(), p?.pane ?? "");
}

/** The PaneInfo of a pane id, if it's there. */
const paneInfo = (pane: string | null | undefined): PaneInfo | undefined => (pane != null && pane !== "" ? Option.getOrUndefined(Arr.findFirst(panes(), (x) => x.pane === pane)) : undefined);

/** Stores the mod panes' pins. */
const storeRecords = (records: readonly PaneRecord[]) => setShared(PANES_KEY, storedRecords(records));

/** Pins any pane to the top of the sky, or unpins it: a terminal through its
 *  labels (pin), a mod pane in PANES_KEY. */
export function pinPane(p: PinTarget | null | undefined, on = !panePinnedNow(p)): void {
  if (p?.terminal != null && p?.terminal !== "") {
    pin(p.terminal, on);

    return;
  }

  const info = paneInfo(p?.pane);

  if (info == null) return;

  storeRecords(pinPaneRecord(paneRecordsNow(), info, on, nowMs()));
}

/** The web tab each web pane shows (browser/publish.ts), by slot: { [slot]: tab id }. */
export const SHOWN_TABS = sharedKey("browser.shown-tabs", mapOf(Schema.String));

/** The web tab a web pane shows now (SHOWN_TABS, by its props' slot), or null:
 *  no slot, or its browser doesn't say. */
export function shownWebTab(p: { readonly props?: unknown } | null | undefined): string | null {
  const slot = isWebProps(p?.props) ? p.props.slot : undefined;

  return slot === undefined ? null : (readNow(SHOWN_TABS, new Map()).get(slot) ?? null);
}

/** Tab `tab` of web pane `p` has a tile of its own. */
export const webTabPinnedNow = (p: PaneInfo, tab: string): boolean => tabPinned(paneRecordsNow(), p.pane, tab);

/** Pins tab `tab` of web pane `p` to the shelf on its own (a record with `tab`,
 *  as the browser's tab menu writes it), or unpins it. */
export function pinWebTab(p: PaneInfo, tab: string, on = !webTabPinnedNow(p, tab)): void {
  storeRecords(pinTabRecord(paneRecordsNow(), p, tab, on, nowMs()));
}

/** Moves a pin (its jar key: a terminal's address or "pane:<id>") one step up
 *  (-1) or down (+1) in the jar, past pins of any kind. */
export function movePin(key: string | null | undefined, dir: number): void {
  if (key == null || key === "") return;

  const times = reorder(jar(), key, dir, nowMs());

  if (times.length === 0) return;

  act(Effect.forEach(Arr.filter(times, ([k]) => !isPaneKey(k) && !isTabKey(k)), ([k, at]) => label(k, AT_LABEL, String(at)), { concurrency: 1, discard: true }));

  if (Arr.some(times, ([k]) => isPaneKey(k))) storeRecords(retime(paneRecordsNow(), times));

  if (Arr.some(times, ([k]) => isTabKey(k))) storeTabs(retimeTabs(tabRecordsNow(), times));
}

/** The focused pane's terminal (keys and the palette pin it). */
export const focusedTerminal = (): string | null => focused()?.terminal ?? null;

/** The focused pane as a pin target. Null: none. */
export function focusedPane(): PinTarget | null {
  const f = focused();

  if (f == null) return null;

  const p = paneInfo(f.pane);

  if (p != null) return { pane: p.pane, terminal: p.terminal ?? null };

  return f.terminal != null && f.terminal !== "" ? { pane: null, terminal: f.terminal } : null;
}

/** nocturne.pin: pins the focused pane (any kind), or unpins it. */
export function pinFocused(): void {
  const p = focusedPane();

  if (p != null) pinPane(p);
}

/** nocturne.pin-up / pin-down: moves the focused pane's pin in the jar. */
export function moveFocused(dir: number): void {
  movePin(pinKey(focusedPane()), dir);
}

// A web tab to show once its pane is on screen: { slot, tab, at } (goToPin).
// Commands reach only the copies on screen, and a pane in another tab or space
// comes there only after pane.focus: the web pane takes this up when it shows.
export const WEB_SHOW = "browser.show";

/** The browser's record of a tab to show (WEB_SHOW): the browser reads it. */
const WEB_SHOW_KEY = sharedKey(WEB_SHOW, Schema.Struct({ slot: Schema.NullOr(Schema.String), tab: Schema.String, at: Schema.Finite }));

/** browser.show's argument as JSON: the web pane's slot and the tab to show. */
const encodeShow = Schema.encodeOption(Schema.fromJsonString(Schema.Struct({ slot: Schema.NullOr(Schema.String), tab: Schema.String })));

/** A web pane's props, as far as a tab pin reads them: its slot. */
const WebPropsSchema = Schema.Struct({ slot: Schema.optionalKey(Schema.String) });

const isWebProps = Schema.is(WebPropsSchema);

/** Goes to a pin of any kind (a jar item, pins.ts jarItems): in whatever tab
 *  and space it is; a parked pane comes back (pane.focus). A web tab's pin
 *  (`it.tab`): its pane, then that tab (browser.show). A whole tab: tab.select. */
export function goToPin(it: JarItem): void {
  // A whole tab: shown, its space too (a settled one comes back), the
  // keyboard to the pane focused in it last.
  if (it.kind === "tab") {
    run("tab.select", { id: it.tabInfo.id });

    return;
  }

  if (it.kind === "pane" && it.tab != null && it.tab !== "") {
    const props = it.pane.props;
    const want = { slot: (isWebProps(props) ? props.slot : undefined) ?? null, tab: it.tab };

    writeNow(WEB_SHOW_KEY, { ...want, at: nowMs() });
    run("pane.focus", { pane: it.pane.pane });
    Option.map(encodeShow(want), (arg) => run(`browser.show:${arg}`));

    return;
  }

  if (it.kind === "pane" || (it.kind === "terminal" && it.pane != null)) {
    run("pane.focus", { pane: it.pane?.pane });

    return;
  }

  run("agent.focus", { terminal: it.key });
}

/** Takes a jar item out of the jar (a web tab's pin: that tab's alone). */
export function unpin(it: JarItem): void {
  if (it.kind === "tab") pinTab(it.tabInfo.id, false);
  else if (it.kind === "pane" && it.tab != null && it.tab !== "") storeRecords(pinTabRecord(paneRecordsNow(), it.pane, it.tab, false, nowMs()));
  else if (it.kind === "pane") pinPane({ pane: it.pane.pane, terminal: null }, false);
  else pin(it.key, false);
}

/** A pane can go into the dock: a local one (the dock is this computer's space,
 *  and a pane can't move to another machine's core) that isn't there already.
 *  Any kind: a terminal (an agent's too), an editor, a files pane, a web page. */
export function dockable(p: PaneInfo | null | undefined): p is PaneInfo {
  return p != null && !Str.includes("/")(p.pane) && !isDock(Option.getOrUndefined(Arr.findFirst(spaces(), (s) => Arr.some(s.tabs, (c) => c.id === p?.tab))));
}

/** Moves a pane into the dock (dock.ts: a tab of its own in the space tied to
 *  no folder) and pins it, so its tile (a firefly for an agent) goes to it from
 *  anywhere. It keeps its state: a terminal runs on in the core, a mod pane
 *  keeps its props (and so its slot and store). */
export function dockPane(p: PinTarget | null | undefined): void {
  const info = paneInfo(p?.pane);

  if (!dockable(info)) return;

  if (toDock({ kind: "move", pane: info.pane }) && !panePinnedNow(info)) pinPane(info, true);
}

/** nocturne.dock: the focused pane into the dock (dockPane), if it can go (dockable). */
export function dockFocused(): void {
  dockPane(focusedPane());
}

/** A new mod pane in the dock, pinned to the shelf: its pin is written by its
 *  props (a fresh slot), so it's found once the pane is there (pins.ts findPane). */
function dockMod(mod: string, props: JsonMap, slot: string): void {
  storeRecords([...paneRecordsNow(), { pane: `new:${slot}`, mod, props, at: nowMs() }]);
}

/** nocturne.dock-web: a new web pane in the dock, pinned to the shelf. */
export function dockWeb(url?: string): void {
  const slot = newSlot();

  if (!toDock(url != null && url !== "" ? { kind: "web", slot, url } : { kind: "web", slot })) return;

  dockMod("browser", new Map(url != null && url !== "" ? [["slot", slot], ["url", url]] : [["slot", slot]]), slot);
}

/** nocturne.dock-files: a new files pane at ~ in the dock, pinned to the shelf. */
export function dockFiles(): void {
  const slot = newSlot();
  const path = home();

  if (toDock({ kind: "files", slot, path })) dockMod("file-tree", new Map([["path", path], ["slot", slot]]), slot);
}

/** nocturne.dock-shell: a new shell in the dock (it starts in ~), pinned to the
 *  shelf once its terminal is there (pinDockShell). */
export function dockShell(): void {
  toDock({ kind: "shell" });
}

/** After a draw (sky.ts): a shell asked for in the dock is pinned once it's there. */
export function pinDockShell(): void {
  const terminal = adoptShell(new Set(Arr.flatMap(terminalsNow(), (x) => (x.state == null || x.state === "" || x.state === "live" ? [x.address] : []))));

  if (terminal != null && terminal !== "") pin(terminal, true);
}

/** Program keys with a dithered logo in art/logo-*.svg (keys are programs' own: data). */
export const LOGO: ReadonlyMap<string, string> = new Map([["claude", "claude"], ["claude-code", "claude"], ["opencode", "opencode"], ["pi", "pi"], ["codex", "codex"]]);

/** Where a space is now: its first terminal's live folder, else where it was made. */
export function place(s: SpaceInfo, all: readonly PaneInfo[]): string | null {
  const tabs = new Set(Arr.map(s.tabs, (c) => c.id));

  return Option.getOrUndefined(Arr.findFirst(all, (p) => tabs.has(p.tab) && p.cwd != null && p.cwd !== ""))?.cwd || s.folder || null;
}

/** A space's folder: the one it's attached to (space.new folder, space.folder),
 *  else where it is now (place). Its repo, GitHub and lazygit go by this. Home
 *  holds no repo: a space attached there goes by where it is now too. */
export function spaceFolder(s: SpaceInfo | null | undefined, all: readonly PaneInfo[]): string | null {
  // The dock (dock.ts) is tied to no folder: no repo there, wherever its shells are.
  if (s == null || isDock(s)) return null;

  const mine = s.attached && s.folder && !(s.machine == null && Str.replace(/\/+$/, "")(s.folder) === home());

  return (mine && s.folder) || place(s, all);
}

export const WORD = { working: "working", blocked: "needs you", done: "done", idle: "resting" } as const satisfies { readonly [S in Status]: string };

/** Status order: what needs the person first, then what's busy, then what's at rest. */
export const RANK = { blocked: 0, working: 1, done: 2, idle: 3 } as const satisfies { readonly [S in Status]: number };

/** At rest: done or resting. Both sidebars set these on the ground by the
 *  hills, below the awake ones (needs you, working, running a command). */
export const atRest = (a: { readonly status: Status | null }): boolean => a.status === "idle" || a.status === "done";

/** An agent's place in every list: needs you, working, running a command it
 *  started (working, but waiting on a shell), done, resting. */
export const agentRank = (a: Pick<AgentInfo, "status" | "command">): number => (a.status === "working" ? (a.command ? 1.5 : 1) : RANK[a.status]);

/** An agent's colour by its status, as the sidebar's fireflies wear it: the
 *  status's own theme colour, resting ones muted. */
export const statusColor = (t: Theme, status: Status): Color => (status === "idle" ? t.muted : t[status]);

/** A small dithered diamond in the status color; working breathes, blocked blinks. */
export function pip(t: Theme, status: Status | null | undefined, size = 6): Element {
  if (status == null || status === "idle") return div().size(size).flex_none();

  const el = svg(`${ART}/pip.svg`).size(size).flex_none().text_color(t[status]);

  if (status === "working") return el.loop("opacity", { from: 0.3, to: 1, period: 1600 });

  if (status === "blocked") return el.loop("opacity", { from: 0.15, to: 1, period: 700, easing: "linear" });

  return el;
}

/** Uppercase eyebrow label. */
/** A section's name: nocturne's caps in the muted tone, or upstream's words, dim (the look's heading). */
export function eyebrow(t: Theme, text: string): Element {
  return heading(t, text);
}

/** A stable small number from a string, for per-agent drift. */
export function hash(s: string): number {
  let h = 2166136261;

  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ Option.getOrElse(Str.charCodeAt(i)(s), () => 0), 16777619);

  return h >>> 0;
}

/** `el` tracking `handle` once there is one (a view makes it in init). */
export const tracked = <E extends Element>(el: E, handle: FocusHandle | null): E => (handle != null ? el.track_focus(handle) : el);

// ---- the keyboard cursor (nav.ts): one look across the chrome

// Where the cursor's thing is drawn (window px), as the band or ring on it last
// reported it (on_bounds_change), shared since the block that draws it (the
// pane header) may not be the one whose keys move it (the strip): what a menu
// its key opens hangs from (menu-place.ts). byKey runs a cursor's key; while
// it runs, an overlay that would open in the middle (or at the pointer) hangs
// from the cursor's thing instead (keyedSpec), as a right click's opens at the
// pointer.
const CURSOR_BOX = sharedKey("nocturne.cursor-box", Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite, w: Schema.Finite, h: Schema.Finite })));

let keyed = false;

/** The cursor's band or ring (or a box over the cursor's thing), reporting where it's drawn. */
export const cursorMark = (el: Element): Element => el.id("nav-cursor").on_bounds_change((b) => {
  writeNow(CURSOR_BOX, { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) });
});

/** Runs a key of the cursor's thing (a sidebar's or the strip's verb). */
export function byKey<T>(go: () => T): T {
  keyed = true;

  try {
    return go();
  } finally {
    keyed = false;
  }
}

/** The cursor's thing (window px) while its key runs; null otherwise. */
export function keyedAt(): Rect | null {
  return keyed ? readNow(CURSOR_BOX, null) : null;
}

/** An overlay opened while a cursor's key runs: a dialog (the middle) or a popup at the pointer
 *  hangs from the cursor's thing instead (under it, above it near the foot); else as asked. */
export function keyedSpec(spec: OverlaySpec): OverlaySpec {
  const box = keyedAt();

  if (box == null || (spec.kind !== "dialog" && (spec.kind !== "popup" || spec.at != null))) return spec;

  return { ...spec, ...overlayOf({ rect: box }) };
}

/** On a row (a space, a firefly, a usage window): the popup's current-row
 *  look, a dithered band with a blue edge. `el` must be relative. */
export function navRow<E extends Element>(t: Theme, el: E, on: boolean): E {
  return on ? el.child(dither(edge(t), 1)).child(div().absolute().left(0).top(0).bottom(0).w(2).bg(t.accent)).child(cursorMark(div().absolute().inset_0())) : el;
}

/** On a button or a chip: a square blue ring around it. `el` must be relative. */
export function navRing<E extends Element>(t: Theme, el: E, on: boolean): E {
  return on ? el.child(cursorMark(div().absolute().top(0).left(0).size_full().border(1).border_color(t.accent))) : el;
}

// The open sky's firefly square: the dots of art/glow.svg span 8..34 of its
// 40 px; the ticks sit 2 px off them.
export const GLOW_SQUARE = { at: 8, size: 26 } as const;
export const TICK_OUT = 2;

/** The blue corner ticks: a 4 px corner in the accent at a thing's top left
 *  and one at its bottom right, `out` px outside its box (0: on its corners).
 *  What's shown wears them: the shown space (its row in the open sidebar, its
 *  initials on the rail) and the focused agent (its firefly's square in the
 *  open sky, its cell on the rail). */
export function cornerTicks(t: Theme, out = 3): Element[] {
  const tick = (pos: "top" | "bottom") => div().absolute().size(4).border_color(t.accent)
    .when(pos === "top", (el) => el.left(-out).top(-out).border_t(1).border_l(1))
    .when(pos === "bottom", (el) => el.right(-out).bottom(-out).border_b(1).border_r(1));

  return [tick("top"), tick("bottom")];
}
