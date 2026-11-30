// Right-click menus in Nocturne's look (popup.ts), with Fireflies' items:
//   tab    the tab strip's tabs (tabs.ts opens it, props { role: "menu", tab: "tab", target }):
//          rename, new tab, pin the whole tab to the jar's shelf (or unpin it, move
//          its tile), "Move to space…" (tab.move {space}: the tab whole), close
//   jartab a whole tab's tile on the shelf (shelf.ts opens it, props { tab: "jartab",
//          target: { id } }): show it, unpin, move the tile, move the tab to a space, close it
//   tospace the spaces a tab can move to, alone (props { tab: "tospace", target: { id } }):
//          the strip's s, the palette, nocturne.tab-to-space
//   pane   a terminal's menu: the layout's `terminal_menu` is "nocturne", and
//          Fireflies opens it with props { tab: "pane", target: { pane, terminal } };
//          renaming happens inline in the pane's header, asked for through shared(NAME_PANE)
//   fly    a sidebar firefly's (sky.ts opens it, props { tab: "fly", target: { id, address } }):
//          renaming happens inline in the sidebar, asked for through shared(NAME_AGENT);
//          moving and closing act on the agent's pane, not its whole tab
//   dock   the jar shelf's "+" tile's (shelf.ts opens it, props { tab: "dock" }): the
//          focused pane, a new web pane, shell or files pane into the dock (dock.ts)
//   space  a sidebar space's (spaces.ts opens it, props { tab: "space", target: { id } }):
//          rename, folder and delete happen inline in the sidebar, asked for through
//          shared(EDIT_SPACE); "New worktree…" opens the worktree dialog on the space's folder
//
// A pane's menu can also move it (pane.move): to any other tab on its machine,
// or a tab of its own; past MOVE_FLAT places they gather under one "Move to…"
// row whose levels (popup.ts) list this space's tabs, then the other spaces
// (moveItems).

import { svg, div } from "gpui-kit";
import type { Color, Context, Element, FocusHandle } from "gpui-kit";
import type { Props } from "gpui-shell";
import { theme, props, run, keys, spaces, panes, openOverlay, closeOverlay } from "herdr";
import type { PaneInfo, SpaceInfo, TabInfo, Theme } from "herdr";
import { keysView, keysKey, keysHeight } from "@fireflies/keyhelp";
import { Popup, icon, popupHeight } from "./popup.ts";
import type { MenuItem, PopupItem } from "./popup.ts";
import { openEqualize } from "./equalize.ts";
import { openWorktrees } from "./git.ts";
import { keyedSpec, panePinnedNow, pinPane, movePin, jar, pinKey, dockPane, dockable, dockWeb, dockShell, dockFiles, focusedPane, tracked, tabPinnedNow, pinTab, shownTab, shownWebTab, webTabPinnedNow, pinWebTab } from "./kit.ts";
import type { DropAt, PinTarget } from "./kit.ts";
import { isDock } from "./dock.ts";
import { onShelf, tabKey } from "./pins.ts";
import { tabMove, SPACE_ROWS_KEY } from "./tabmove.ts";
import { HelpLineSchema } from "./nav.ts";
import type { HelpLine } from "./nav.ts";
import { edge } from "@fireflies/tones";
import { Array as Arr, Option, String as Str, Schema } from "effect";
import { sharedKey } from "@fireflies/kit";
import { readNow, writeNow, terminalsNow } from "./draw.ts";
import { nowMs } from "./fx.ts";
import { firstValue } from "./kit.ts";
import { dithered, frameBox, icon as lookIcon } from "@fireflies/look";

/** A menu row's command arguments (the commands these rows run). */
type MenuArgs = { terminal?: string; pane?: string | null; id?: string; space?: string | null; direction?: "right" | "down"; to?: "menu" | "program"; tab?: string };

/** The keys bound to a command (pane.split:right style too), as keys.json spells them. */
function shortcut(name: string, args: MenuArgs): string {
  const value = firstValue(args);

  return Option.getOrUndefined(Arr.findFirst(keys(), (b) => b.section === "global" && (b.action === name || b.action === `${name}:${String(value)}`)))?.keys ?? "";
}

function item(t: Theme, id: string, glyph: string, name: string, command: string, args: MenuArgs, color?: Color): MenuItem {
  return { id, mark: icon(t, glyph, color), name, hint: shortcut(command, args), go: () => run(command, args) };
}

/** shared() key: { address, at } asks the sidebar to start naming that agent (its terminal: kit.ts NAME_LABEL). */
export const NAME_AGENT = "nocturne.name-agent";
export const NAME_AGENT_KEY = sharedKey(NAME_AGENT, Schema.Struct({ address: Schema.String, at: Schema.Finite }));

/** shared() key: { terminal, at } asks that pane's header to start naming it. */
export const NAME_PANE = "nocturne.name-pane";
const NAME_PANE_KEY = sharedKey(NAME_PANE, Schema.Struct({ terminal: Schema.String, at: Schema.Finite }));

/** What the sidebar edits inline for a space. */
export type SpaceEdit = "rename" | "folder" | "delete";

/** shared() key: { id, kind: "rename" | "folder" | "delete", at } asks the sidebar to edit that space inline. */
export const EDIT_SPACE = "nocturne.edit-space";
export const EDIT_SPACE_KEY = sharedKey(EDIT_SPACE, Schema.Struct({ id: Schema.String, kind: Schema.Literals(["rename", "folder", "delete"]), at: Schema.Finite }));

/** Up to this many places to move to in all, the "Move to" rows stay flat in
 *  the menu; past it they gather under one "Move to…" row (moveItems). */
export const MOVE_FLAT = 3;

/** Where a pane can move (moveTargets). */
export interface MoveTargets {
  readonly pane: PaneInfo;
  readonly here: TabInfo[];
  readonly spaces: { readonly space: SpaceInfo; readonly tabs: TabInfo[] }[];
  readonly fresh: boolean;
  readonly count: number;
}

/**
 * Where a pane can move (pane.move: any pane, the only one of its tab too, a
 * parked one too): `here`, the other tabs of its space; `spaces`, the other
 * spaces on its machine with their tabs ({ space, tabs }, those with none
 * left out); `fresh`, a tab of its own (not for a pane alone in its tab);
 * `count`, every place in all. Settled tabs aren't places. Null: no such pane.
 */
export function moveTargets(pane: string | null | undefined, ps: readonly PaneInfo[] = panes(), all: readonly SpaceInfo[] = spaces()): MoveTargets | null {
  const p = Option.getOrUndefined(Arr.findFirst(ps, (x) => x.pane === pane));

  if (p == null) return null;

  const space = Option.getOrUndefined(Arr.findFirst(all, (s) => Arr.some(s.tabs, (c) => c.id === p.tab)));
  const here = Arr.filter(space?.tabs ?? [], (c) => c.id !== p.tab && !c.settled);

  const others = Arr.flatMap(Arr.filter(all, (s) => s.id !== space?.id && (s.machine ?? null) === (space?.machine ?? null)), (s: SpaceInfo) => {
    const tabs = Arr.filter(s.tabs, (c) => !c.settled);

    return tabs.length !== 0 ? [{ space: s, tabs }] : [];
  });

  const fresh = Arr.filter(ps, (x) => x.tab === p.tab).length > 1;

  return { pane: p, here, spaces: others, fresh, count: here.length + Arr.reduce(others, 0, (n, x) => n + x.tabs.length) + (fresh ? 1 : 0) };
}

const tabName = (c: TabInfo) => (c.named ? c.name : `tab ${c.index}`);

/** A tab's row in a "Move to" level: its number shown, and as its key when 1 to 9 (a number moves there at once). */
function tabRow(c: TabInfo, mark: Element, name: string, go: () => void): MenuItem {
  const row = { id: `move-${c.id}`, mark, name, hint: String(c.index), go };

  return c.index >= 1 && c.index <= 9 ? { ...row, key: String(c.index) } : row;
}

/**
 * "Move to …" rows for a pane, as few levels as it needs:
 *   - MOVE_FLAT places or fewer: flat, as they are ("Move to <tab>", "Move to
 *     <space> / <tab>", "Move to a new tab");
 *   - more: one "Move to…" row. Its level lists this space's tabs (numbers
 *     shown and keyed), "a new tab", then a row per other space: one with a
 *     single tab moves there at once, one with more opens a level of its tabs.
 */
export function moveItems(t: Theme, pane: string | null | undefined): PopupItem[] {
  const m = moveTargets(pane);

  if (m == null || m.count === 0) return [];

  const go = (tab: string | null) => () => run("pane.move", tab != null && tab !== "" ? { pane: m.pane.pane, tab } : { pane: m.pane.pane });
  const mark = (n: string) => icon(t, n);

  if (m.count <= MOVE_FLAT) {
    return [
      { rule: true },
      ...Arr.map(m.here, (c): PopupItem => ({ id: `move-${c.id}`, mark: mark("panel-right"), name: `Move to ${tabName(c)}`, hint: String(c.index), go: go(c.id) })),
      ...Arr.flatMap(m.spaces, ({ space: s, tabs }) => Arr.map(tabs, (c): PopupItem => ({ id: `move-${c.id}`, mark: mark("layers"), name: `Move to ${s.name} / ${tabName(c)}`, hint: "", go: go(c.id) }))),
      ...(m.fresh ? [{ id: "move-new", mark: mark("plus"), name: "Move to a new tab", hint: "", go: go(null) }] : []),
    ];
  }

  // The levels are worked out when shown, so they follow tabs coming and going.
  const tabsOf = (sid: string) => (): PopupItem[] => {
    const x = Option.getOrUndefined(Arr.findFirst(moveTargets(pane)?.spaces ?? [], (y) => y.space.id === sid));

    return Arr.map(x?.tabs ?? [], (c) => tabRow(c, mark("panel-right"), tabName(c), go(c.id)));
  };

  const level = (): PopupItem[] => {
    const now = moveTargets(pane);

    if (now == null) return [];

    return [
      ...Arr.map(now.here, (c) => tabRow(c, mark("panel-right"), tabName(c), go(c.id))),
      ...(now.fresh ? [{ id: "move-new", mark: mark("plus"), name: "a new tab", hint: "", go: go(null) }] : []),
      ...(now.spaces.length !== 0 && (now.here.length !== 0 || now.fresh) ? [{ rule: true } as const] : []),
      ...Arr.map(now.spaces, ({ space: s, tabs }): PopupItem => {
        const only = tabs.length === 1 ? tabs[0] : undefined;

        return only != null
          ? { id: `move-space-${s.id}`, mark: mark("layers"), name: s.name, hint: tabName(only), go: go(only.id) }
          : { id: `move-space-${s.id}`, mark: mark("layers"), name: s.name, hint: `${tabs.length} tabs`, title: `Move to ${s.name}`, sub: tabsOf(s.id) };
      }),
    ];
  };

  return [{ rule: true }, { id: "move", mark: mark("panel-right"), name: "Move to…", hint: "", title: "Move to", sub: level }];
}

/** The layout:nocturne key for a Nocturne command ("nocturne.pin"), as keys.json spells it. */
function layoutKey(action: string): string {
  return Option.getOrUndefined(Arr.findFirst(keys(), (b) => b.section === "layout:nocturne" && b.action === action))?.keys ?? "";
}

/** The shelf's "+" tile (shelf.ts newTile): what can go into the dock (dock.ts),
 *  pinned to the shelf. The focused pane first, when it can go (kit.ts dockable);
 *  the shown tab, pinned whole where it is (kit.ts pinTab), unless it is already. */
function dockItems(t: Theme): PopupItem[] {
  const f = focusedPane();
  const p = f?.pane != null && f?.pane !== "" ? Option.getOrUndefined(Arr.findFirst(panes(), (x) => x.pane === f.pane)) : undefined;

  const tab = shownTab();
  // The shown tab, whole, as a tile here (it stays in its space).
  const tabRow = tab != null && tab !== "" && !tabPinnedNow(tab) ? [{ id: "dock-tab", mark: icon(t, "pin"), name: "Pin the shown tab here", hint: layoutKey("nocturne.pin-tab"), go: () => pinTab(tab, true) }] : [];
  const first = [...(dockable(p) ? [{ id: "dock-this", mark: icon(t, "archive"), name: "Move the focused pane here", hint: "", go: () => dockPane(p) }] : []), ...tabRow];

  return [
    ...(first.length !== 0 ? [...first, { rule: true } as const] : []),
    { id: "dock-web", mark: icon(t, "monitor"), name: "New web pane", hint: "", go: () => dockWeb() },
    { id: "dock-shell", mark: icon(t, "terminal"), name: "New shell", hint: "", go: () => dockShell() },
    { id: "dock-files", mark: icon(t, "files"), name: "New files pane", hint: "", go: () => dockFiles() },
  ];
}

/** "Pin to the top" / "Unpin" for any pane (`p`: { pane, terminal }: an
 *  agent's, a plain terminal's, a web page's, an editor's...), and moving it
 *  in the jar (pins.ts) while there's a neighbor of its kind to swap with: a
 *  firefly up and down, a tile on the shelf left and right. */
export function pinItems(t: Theme, p: PinTarget): PopupItem[] {
  const key = pinKey(p);

  if (key == null || key === "") return [];

  if (!panePinnedNow(p)) return [{ id: "pin", mark: icon(t, "pin"), name: "Pin to the top", hint: layoutKey("nocturne.pin"), go: () => pinPane(p, true) }];

  const all = jar();
  const it = Option.getOrUndefined(Arr.findFirst(all, (x) => x.key === key));
  const group = it != null ? Arr.filter(all, (x) => onShelf(x) === onShelf(it)) : [];
  const i = it != null ? group.indexOf(it) : -1;
  const shelf = Boolean(it && onShelf(it));
  // chevron-up is nocturne's own art (a line icon in a plain layout); the others are Fireflies' shipped icons.
  const glyph = (name: string) => svg(Str.startsWith("chevron-up")(name) ? lookIcon("chevron-up", "chevron-up") : `mods/workspace-chrome/${name}.svg`).size(14).flex_none().text_color(t.accent);

  return [
    { id: "unpin", mark: icon(t, "pin-off"), name: "Unpin", hint: layoutKey("nocturne.pin"), go: () => pinPane(p, false) },
    ...(i > 0 ? [{ id: "pin-up", mark: glyph(shelf ? "chevron-left" : "chevron-up"), name: shelf ? "Move left" : "Move up in the jar", hint: layoutKey("nocturne.pin-up"), go: () => movePin(key, -1) }] : []),
    ...(i >= 0 && i < group.length - 1 ? [{ id: "pin-down", mark: glyph(shelf ? "chevron-right" : "chevron-down"), name: shelf ? "Move right" : "Move down in the jar", hint: layoutKey("nocturne.pin-down"), go: () => movePin(key, 1) }] : []),
  ];
}

/** For a web pane: "Pin this web tab to the shelf" / "Unpin this web tab", the
 *  tab it shows (kit.ts shownWebTab; one tab or many) as a tile of its own, as
 *  the tab's own menu in the pane pins it. None while the browser doesn't say. */
function webTabPinItems(t: Theme, p: PaneInfo | undefined): PopupItem[] {
  const tab = p?.mod === "browser" ? shownWebTab(p) : null;

  if (p == null || tab == null || tab === "") return [];

  const on = webTabPinnedNow(p, tab);
  const hint = Option.getOrUndefined(Arr.findFirst(keys(), (b) => b.action === "browser.pin_tab"))?.keys ?? "";

  return [{ id: "pin-web-tab", mark: icon(t, on ? "pin-off" : "pin"), name: on ? "Unpin this web tab" : "Pin this web tab to the shelf", hint, go: () => pinWebTab(p, tab, !on) }];
}

/** Moving a jar item (its key) left or right among the shelf's tiles, while
 *  there's a neighbor that way: "Move left" / "Move right". */
function shelfMoves(t: Theme, key: string): PopupItem[] {
  const all = jar();
  const it = Option.getOrUndefined(Arr.findFirst(all, (x) => x.key === key));
  const group = it != null ? Arr.filter(all, (x) => onShelf(x) === onShelf(it)) : [];
  const i = it != null ? group.indexOf(it) : -1;
  const glyph = (name: string) => svg(`mods/workspace-chrome/${name}.svg`).size(14).flex_none().text_color(t.accent);

  return [
    ...(i > 0 ? [{ id: "pin-up", mark: glyph("chevron-left"), name: "Move left", hint: layoutKey("nocturne.pin-up"), go: () => movePin(key, -1) }] : []),
    ...(i >= 0 && i < group.length - 1 ? [{ id: "pin-down", mark: glyph("chevron-right"), name: "Move right", hint: layoutKey("nocturne.pin-down"), go: () => movePin(key, 1) }] : []),
  ];
}

/** "Pin tab to the jar" for a whole tab of a space (its tile on the shelf: kit.ts
 *  pinTab), or, pinned, "Unpin from the jar" and moving its tile left / right. */
export function tabPinItems(t: Theme, tab: string): PopupItem[] {
  if (!tabPinnedNow(tab)) return [{ id: "pin-tab", mark: icon(t, "pin"), name: "Pin tab to the jar", hint: layoutKey("nocturne.pin-tab"), go: () => pinTab(tab, true) }];

  return [
    { id: "unpin-tab", mark: icon(t, "pin-off"), name: "Unpin from the jar", hint: layoutKey("nocturne.pin-tab"), go: () => pinTab(tab, false) },
    ...shelfMoves(t, tabKey(tab)),
  ];
}

/** The spaces tab `tab` can move to (tabmove.ts: its machine's other spaces, the
 *  sidebar's order, worktree spaces indented under their repo's), as rows that
 *  move it there whole (tab.move {id, space}), 1 to 9 keyed. A space's last tab
 *  says first that its space closes. */
export function toSpaceRows(t: Theme, tab: string): PopupItem[] {
  const m = tabMove(tab, spaces(), readNow(SPACE_ROWS_KEY, []));

  if (m == null || m.to.length === 0) return [];

  return [
    ...(m.last ? [{ note: `${m.from.name} closes: this is its last tab` }] : []),
    ...Arr.map(m.to, ({ space: s, depth }, i): PopupItem => {
      const row = { id: `to-space-${s.id}`, mark: icon(t, depth !== 0 ? "git-branch" : "layers"), name: depth !== 0 ? `  ${s.name}` : s.name, hint: String(i + 1), go: () => run("tab.move", { id: tab, space: s.id }) };

      return i < 9 ? { ...row, key: String(i + 1) } : row;
    }),
  ];
}

/** "Move to space…": one row whose level lists the spaces (toSpaceRows). None
 *  when there's no other space on its machine. */
export function tabMoveItems(t: Theme, tab: string): PopupItem[] {
  if (toSpaceRows(t, tab).length === 0) return [];

  return [{ id: "to-space", mark: icon(t, "layers"), name: "Move to space…", hint: layoutKey("nocturne.tab-to-space"), title: "Move to space", sub: () => toSpaceRows(t, tab) }];
}

/** A whole tab's tile's menu (shelf.ts), at the pointer or `centered` (keys). */
export function tabTileMenu(tab: string, centered = false): void {
  openMenu({ tab: "jartab", target: { id: tab } }, { centered });
}

/** nocturne.tab-to-space: the spaces a tab (default: the shown one) can move to, alone. */
export function openToSpace(tab: string | null = shownTab()): void {
  if (tab == null || tab === "" || (tabMove(tab, spaces())?.to.length ?? 0) === 0) return;

  openMenu({ tab: "tospace", target: { id: tab } }, { centered: true, width: 260 });
}

/** A new worktree for a space's repo: the git window's Worktrees tab asks
 *  for the branch, checks it out in its own folder and opens it as a new
 *  space (indented under the repo's). */
export function newWorktree(id: string | undefined): void {
  if (id == null || id === "" || !Arr.some(spaces(), (x) => x.id === id)) return;

  openWorktrees({ space: id, action: "new" });
}

/** What a menu's rows are for: which menu, and what it was opened on. */
const MenuTargetSchema = Schema.Struct({ id: Schema.optionalKey(Schema.String), address: Schema.optionalKey(Schema.String), space: Schema.optionalKey(Schema.NullOr(Schema.String)), pane: Schema.optionalKey(Schema.NullOr(Schema.String)), terminal: Schema.optionalKey(Schema.NullOr(Schema.String)) });

/** A menu's props: which (tab, pane, fly, space, git), on what (`target`), and its overlay. */
const MenuPropsSchema = Schema.Struct({ tab: Schema.optionalKey(Schema.Literals(["tab", "pane", "fly", "space", "git", "dock", "jartab", "tospace"])), target: Schema.optionalKey(MenuTargetSchema), overlay: Schema.optionalKey(Schema.String), role: Schema.optionalKey(Schema.String) });

const isMenuProps = Schema.is(MenuPropsSchema);

export type MenuProps = typeof MenuPropsSchema.Type;

/** How a menu opens (openMenu). */
export interface MenuOpening {
  readonly width?: number;
  readonly centered?: boolean;
  readonly at?: DropAt | null;
}

/** Opens a menu for these props (role "menu"). From the keyboard (`centered`)
 *  it hangs from the cursor's thing while a sidebar or strip key runs (kit.ts
 *  keyedSpec), else in the middle as a dialog; `at` places it (kit.ts
 *  dropBelow), else it opens at the pointer (flipped near the window's edges). */
export function openMenu(menu: MenuProps, { width = 220, centered = false, at = null }: MenuOpening = {}): string {
  const p = { role: "menu", ...menu };
  const kind = centered ? "dialog" : "popup";
  const height = menuHeight(p);

  return openOverlay(keyedSpec(at != null && !centered ? { mod: "nocturne", kind, frame: "none", width, height, at, props: p } : { mod: "nocturne", kind, frame: "none", width, height, props: p }));
}

// The git mark's menu (its ▾, a right-click on it, the strip's keys): the open
// one's overlay id, so a second press closes it rather than opening it again.
const GIT_MENU_KEY = sharedKey("nocturne.git-menu", Schema.NullOr(Schema.String));

/** The git mark's menu is open. */
export const gitMenuOpen = (): boolean => Boolean(readNow(GIT_MENU_KEY, null));

/** Opens the git mark's menu, or closes it when it's open. `wasOpen`: it was
 *  open when the ▾ was pressed (tabs.ts tool): that press closed it already (a
 *  popup closes on any press beside it), or closes it now; either way it stays
 *  closed, as "+ new" does (newmenu.ts openNewMenu). */
export function toggleGitMenu({ centered = false, at = null, wasOpen = false }: { readonly centered?: boolean; readonly at?: DropAt | null; readonly wasOpen?: boolean } = {}): void {
  const open = readNow(GIT_MENU_KEY, null);

  if (open != null && open !== "") {
    writeNow(GIT_MENU_KEY, null);
    closeOverlay(open);

    return;
  }

  if (wasOpen) return;

  writeNow(GIT_MENU_KEY, openMenu({ tab: "git" }, { centered, at }));
}

// The chrome's keys overview (role "keyshelp"): a dialog, since the sidebar,
// the folded rail and the tab strip have no body to draw it over.
const KEYS_W = 460;

/** The keys a chrome block takes (nav.ts SIDEBAR_HELP, STRIP_HELP): keyhelp.ts's overview, in a dialog. */
export function openKeys(title: string, lines: readonly HelpLine[]): string {
  return openOverlay({ mod: "nocturne", kind: "dialog", frame: "none", width: KEYS_W, height: keysHeight(lines, KEYS_W), props: { role: "keyshelp", title, lines } });
}

/** The keys dialog's props (openKeys). */
const KeysPropsSchema = Schema.Struct({ title: Schema.optionalKey(Schema.String), lines: Schema.optionalKey(Schema.Array(HelpLineSchema)), overlay: Schema.optionalKey(Schema.String) });

const isKeysProps = Schema.is(KeysPropsSchema);

/** The dialog openKeys opens: ? esc q close it. */
export class KeysDialog {
  handle: FocusHandle | null = null;

  init(_p: Props | undefined, cx: Context): void {
    const handle = cx.focus_handle();

    this.handle = handle;
    handle.focus();
    cx.timer.after(120, () => handle.focus());
  }

  render(): Element {
    const t = theme();
    const raw = props();
    const p = isKeysProps(raw) ? raw : {};

    const close = () => {
      if (p.overlay != null && p.overlay !== "") closeOverlay(p.overlay);
    };

    const box = div().id("keys-dialog").relative().size_full();

    // Nocturne's square edge-toned frame, or upstream's rounded popover.
    return tracked(dithered() ? box.bg(t.background).border(1).border_color(edge(t)) : frameBox(t, box), this.handle)
      .on_key_down((e, cx) => {
        if (keysKey(e, true) != null) {
          cx.stop_propagation();
          close();
        }
      })
      .child(keysView(t, { id: "chrome-keys", title: p.title ?? "", list: p.lines ?? [], narrow: true, close }));
  }
}

/** A tab-strip git ▾ row: a command and its key. */
function gitRow(t: Theme, id: string, mark: Element, name: string, hint: string, command: string): MenuItem {
  return { id, mark, name, hint, go: () => run(command) };
}

/** The rows for these props. */
export function menuItems(t: Theme, p: MenuProps | null | undefined): PopupItem[] {
  const tg = p?.target ?? {};

  if (p?.tab === "fly") {
    // Closing an agent closes its pane, not the tab around it; a pane alone
    // in its tab takes the tab with it, and the row says so. A sub-agent
    // without a pane of its own has none to close.
    const ps = panes();
    const mine = Option.getOrUndefined(Arr.findFirst(ps, (x) => x.terminal === tg.address));
    const alone = Boolean(mine) && Arr.filter(ps, (x) => x.tab === mine?.tab).length === 1;
    const address = tg.address ?? "";

    return [
      item(t, "focus", "terminal", "Focus", "agent.focus", { terminal: address }),
      { id: "rename", mark: icon(t, "square-pen"), name: "Rename", hint: "", go: () => writeNow(NAME_AGENT_KEY, { address, at: nowMs() }) },
      ...pinItems(t, { pane: null, terminal: address }),
      ...(mine != null ? moveItems(t, mine.pane) : []),
      ...(mine != null ? [{ rule: true } as const, item(t, "close", "x", alone ? "Close pane & tab" : "Close pane", "pane.close", { pane: mine.pane }, t.blocked)] : []),
    ];
  }

  if (p?.tab === "space") {
    const id = tg.id ?? "";
    const edit = (kind: SpaceEdit) => () => writeNow(EDIT_SPACE_KEY, { id, kind, at: nowMs() });

    // The dock (dock.ts) stays tied to no folder and isn't deleted by a slip:
    // no folder, worktree or delete rows (`herdr-app do space.close` still closes it).
    if (isDock(Option.getOrUndefined(Arr.findFirst(spaces(), (s) => s.id === id)))) {
      return [
        item(t, "select", "layers", "Show", "space.select", { id }),
        item(t, "new", "plus", "New tab here", "tab.new", { space: id }),
        { id: "rename", mark: icon(t, "square-pen"), name: "Rename", hint: "", go: edit("rename") },
      ];
    }

    return [
      item(t, "select", "layers", "Show", "space.select", { id }),
      item(t, "new", "plus", "New tab here", "tab.new", { space: id }),
      { id: "rename", mark: icon(t, "square-pen"), name: "Rename", hint: "", go: edit("rename") },
      { id: "folder", mark: icon(t, "folder"), name: "Change folder…", hint: "", go: edit("folder") },
      { id: "worktree", mark: icon(t, "git-branch"), name: "New worktree…", hint: "", go: () => newWorktree(id) },
      { rule: true },
      { id: "delete", mark: icon(t, "x", t.blocked), name: "Delete", hint: "", go: edit("delete") },
    ];
  }

  if (p?.tab === "dock") return dockItems(t);

  if (p?.tab === "git") {
    // The tab strip's git ▾: the git window, its review, its worktrees, the GitHub and Databases windows.
    const bound = (cmd: string) => Option.getOrUndefined(Arr.findFirst(keys(), (b) => b.action === cmd))?.keys ?? "";

    return [
      gitRow(t, "git", icon(t, "git-compare"), "Git", bound("nocturne.git") || bound("nocturne.lazygit"), "nocturne.git"),
      gitRow(t, "diff", icon(t, "eye"), "Diff", bound("nocturne.diff"), "nocturne.diff"),
      gitRow(t, "worktrees", icon(t, "git-branch"), "Worktrees", bound("nocturne.worktrees"), "nocturne.worktrees"),
      gitRow(t, "github", svg(lookIcon("github", "git-pull-request")).size(14).flex_none().text_color(t.accent), "GitHub", bound("nocturne.github"), "nocturne.github"),
      gitRow(t, "databases", svg(lookIcon("database", "database")).size(14).flex_none().text_color(t.accent), "Databases", bound("nocturne.databases"), "nocturne.databases"),
    ];
  }

  if (p?.tab === "tab") {
    const id = tg.id ?? "";

    return [
      item(t, "rename", "square-pen", "Rename", "tab.rename", { id }),
      item(t, "new", "plus", "New tab", "tab.new", { space: tg.space ?? null }),
      { rule: true },
      ...tabPinItems(t, id),
      ...tabMoveItems(t, id),
      { rule: true },
      item(t, "close", "x", "Close", "tab.close", { id }, t.blocked),
    ];
  }

  if (p?.tab === "jartab") {
    const id = tg.id ?? "";

    return [
      item(t, "show", "layers", "Show tab", "tab.select", { id }),
      ...tabPinItems(t, id),
      ...tabMoveItems(t, id),
      { rule: true },
      item(t, "close", "x", "Close tab", "tab.close", { id }, t.blocked),
    ];
  }

  if (p?.tab === "tospace") {
    const id = tg.id ?? "";
    const c = Option.getOrUndefined(Arr.findFirst(Arr.flatMap(spaces(), (s) => s.tabs), (x) => x.id === id));

    return [{ section: `Move ${c != null ? (c.named ? c.name : `tab ${c.index}`) : "the tab"} to` }, ...toSpaceRows(t, id)];
  }

  return paneItems(t, tg);
}

/** A pane's menu ("pane": { pane, terminal }): rename, pin, dock, split, zoom,
 *  even out, park, right-clicks, send back, move, close. */
function paneItems(t: Theme, tg: typeof MenuTargetSchema.Type): PopupItem[] {
  const all = terminalsNow();
  const term = Option.getOrUndefined(Arr.findFirst(all, (x) => x.address === tg.terminal));
  const parent = term?.parent != null && term?.parent !== "" ? Option.getOrUndefined(Arr.findFirst(all, (x) => x.address === term.parent)) : undefined;
  // Once right-clicks go to the program, Shift+right-click still opens this menu.
  const toProgram = term?.labels?.["herdr.right-click"] === "program";
  // Parking needs another pane left in place.
  const ps = panes();
  const mine = Option.getOrUndefined(Arr.findFirst(ps, (x) => x.pane === tg.pane));
  const parkable = Boolean(mine) && mine?.parked !== true && Arr.filter(ps, (x) => x.tab === mine?.tab && !x.parked).length > 1;
  const pane = tg.pane ?? null;

  return [
    ...(term != null ? [{ id: "rename", mark: icon(t, "square-pen"), name: "Rename", hint: "", go: () => writeNow(NAME_PANE_KEY, { terminal: term.address, at: nowMs() }) }] : []),
    // Any pane can be pinned to the top of the sky: an agent's, a shell's, a web page, an editor.
    ...pinItems(t, { pane, terminal: term != null ? term.address : null }),
    // A web pane's shown tab, on its own (its other tabs: their menu in the pane's strip).
    ...webTabPinItems(t, mine),
    // Or kept in the dock (dock.ts: the space tied to no folder), pinned to the shelf.
    ...(dockable(mine) ? [{ id: "dock", mark: icon(t, "archive"), name: "Move to the dock", hint: "", go: () => dockPane(mine) }] : []),
    item(t, "split-right", "panel-right", "Split right", "pane.split", { direction: "right", pane }),
    item(t, "split-down", "panel-bottom", "Split down", "pane.split", { direction: "down", pane }),
    item(t, "zoom", "square", "Zoom", "pane.zoom", { pane }),
    ...(Arr.filter(ps, (x) => x.tab === Option.getOrUndefined(Arr.findFirst(ps, (y) => y.pane === pane))?.tab).length > 1
      ? [{ id: "equalize", mark: svg("mods/equalize-panes/equalize.svg").size(14).flex_none().text_color(t.accent), name: "Even out panes…", hint: "", go: () => openEqualize(pane) }] : []),
    ...(parkable ? [item(t, "park-pane", "archive", "Park pane", "pane.park", { pane })] : []),
    ...(term != null ? [toProgram
      ? item(t, "rc", "terminal", "Use Nocturne's right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" })
      : item(t, "rc", "terminal", "Send right-clicks to the program", "terminal.right_click", { terminal: term.address, to: "program" })] : []),
    ...(parent != null && term != null ? [item(t, "park", "archive", `Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address })] : []),
    ...moveItems(t, pane),
    { rule: true },
    item(t, "close", "x", "Close pane", "pane.close", { pane }, t.blocked),
  ];
}

/** The menu's props now, proven (else none). */
const menuProps = (): MenuProps => {
  const p = props();

  return isMenuProps(p) ? p : {};
};

export default class Menu {
  popup = new Popup();

  init(_props: Props | undefined, cx: Context): void {
    this.popup = new Popup();
    this.popup.init(cx);
  }

  render(): Element {
    const t = theme();

    return this.popup.render(t, menuItems(t, menuProps()));
  }

  /** Closed (a pick, esc, a press beside it): the git menu's key goes with it. */
  closing(): void {
    const p = props();
    const id = isOverlayId(p) ? p.overlay : null;

    if (id !== null && readNow(GIT_MENU_KEY, null) === id) writeNow(GIT_MENU_KEY, null);
  }
}

/** A popup's props carry its overlay id. */
const OverlayIdSchema = Schema.Struct({ overlay: Schema.String });

const isOverlayId = Schema.is(OverlayIdSchema);

/** The tab menu's height. */
export function menuHeight(p: MenuProps): number {
  return popupHeight(menuItems(theme(), p));
}
