// The shelf at the jar's foot (sky.ts, meadow.ts): pinned panes that aren't
// agents as tiles, their names (a web pane's by its page, webName) and
// favicons (webIcon), where each is, the "+" tile and its menu of what can go
// into the dock (any pane: the focused one, a new web pane, shell or files pane).

import { div, svg, image } from "gpui-kit";
import type { Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { focused, panes } from "herdr";
import type { PaneInfo, Theme } from "herdr";
import { cursorMark, dither, givenName, goToPin, cornerTicks, LOGO, shownWebTab, statusColor } from "./kit.ts";
import { fileIcon, iconColor, iconSvg } from "@fireflies/viewer/file-icons";
import { openMenu, tabTileMenu } from "./menu.ts";
import { tabLead } from "./pins.ts";
import type { JarItem } from "./pins.ts";
import { markPath, modKind, paneName, paneMenu } from "./header.ts";
import { stop, SHELF_PAD, TILE, TILE_GAP, BOARD, BOARD_GAP, paneOf } from "./sky-plan.ts";
import { pinActs } from "./sky-keys.ts";
import type Sky from "./sky.ts";
import { edge } from "@fireflies/tones";
import { Array as Arr, String as Str, Schema, Predicate } from "effect";
import { sharedKey, mapOf } from "@fireflies/kit";
import { jsonMapOf, titlesKey } from "./schemas.ts";
import { readNow } from "./draw.ts";
import { firstOf } from "./kit.ts";

/** A web pane's props, as far as its name goes: its slot and the address it opened on. */
export const WebPropsSchema = Schema.Struct({ slot: Schema.optionalKey(Schema.String), url: Schema.optionalKey(Schema.String) });

export const isWebProps = Schema.is(WebPropsSchema);

/** The browser's page titles, by slot; its tabs' titles, by slot and tab. */
export const TITLES = sharedKey("browser.titles", mapOf(Schema.String));
export const TAB_TITLES = sharedKey("browser.tab-titles", mapOf(Schema.JsonObject));

/** A web pane's name on the shelf: its page's title, if browser
 *  notes it by slot in shared `browser.titles` (as the viewers do
 *  theirs), else the host it opened on (props.url), else "Web". One of its
 *  tabs (`tab`, a tab pin): that tab's title (`browser.tab-titles`). */
export function webName(p: { readonly props?: unknown } | null | undefined, tab: string | null = null): string {
  const pr = isWebProps(p?.props) ? p.props : {};
  const slot = pr.slot;
  const tabs = slot === undefined || tab == null || tab === "" ? undefined : readNow(TAB_TITLES, new Map()).get(slot);
  const title = slot === undefined ? null : tab != null && tab !== "" ? (tabs != null ? jsonMapOf(tabs).get(tab) : undefined) : readNow(TITLES, new Map()).get(slot);

  if (title != null && title !== "" && title !== 0) return String(title);

  try {
    return new URL(String(pr.url)).host || "Web";
  } catch {
    return "Web";
  }
}

/** The browser's favicons (browser/favicons.ts): the shown tab's by slot; every tab's by slot, then by tab. */
export const PAGE_ICONS = sharedKey("browser.icons", mapOf(Schema.String));
export const TAB_ICONS = sharedKey("browser.tab-icons", mapOf(Schema.JsonObject));

/** A web pane's favicon on the shelf, as image() takes it (a file in the browser's
 *  cache folder): its shown tab's, or one tab's (`tab`, a tab pin). Null: none known
 *  yet (the tile wears the web pane's mark). */
export function webIcon(p: { readonly props?: unknown } | null | undefined, tab: string | null = null): string | null {
  const slot = isWebProps(p?.props) ? p.props.slot : undefined;

  if (slot === undefined) return null;

  const tabs = tab != null && tab !== "" ? readNow(TAB_ICONS, new Map()).get(slot) : undefined;
  const icon = tab != null && tab !== "" ? (tabs != null ? jsonMapOf(tabs).get(tab) : undefined) : readNow(PAGE_ICONS, new Map()).get(slot);

  return Predicate.isString(icon) && Str.startsWith("cache/browser-icons/")(icon) ? icon : null;
}

/** The viewers whose tile wears their file's type mark (file-icons.ts): each
 *  notes its shown file's name by slot in shared `<mod>.titles` (editor adds
 *  " ●" while unsaved, its scratchpad "Scratchpad · "), else props.path. */
const FILE_VIEWERS: ReadonlySet<string> = new Set(["editor", "markdown", "preview"]);

/** A viewer's props, as far as its file goes. */
const FilePropsSchema = Schema.Struct({ slot: Schema.optionalKey(Schema.String), path: Schema.optionalKey(Schema.String) });

const isFileProps = Schema.is(FilePropsSchema);

/** The file a viewer pane shows (its name will do: the mark goes by its
 *  extension), or null: not a viewer. */
export function shownFile(p: PaneInfo | null | undefined): string | null {
  if (p?.mod == null || p?.mod === "" || !FILE_VIEWERS.has(p.mod)) return null;

  const pr = isFileProps(p.props) ? p.props : {};
  const title = pr.slot != null && pr.slot !== "" ? readNow(titlesKey(p.mod ?? ""), new Map()).get(pr.slot) : undefined;

  if (title !== undefined && Str.startsWith("Scratchpad · ")(title)) return "scratchpad.md";

  return firstOf(title === undefined ? undefined : Str.replace(/ ●$/, "")(title), pr.path) ?? (p.mod === "markdown" ? "note.md" : null);
}

/** What a tile wears, `size` px, `bright` (lit, focused, under the pointer or
 *  the cursor) or dimmed:
 *    web page      its favicon (webIcon), else the web mark
 *    editor, Markdown, preview   its file's type mark in its tint (file-icons.ts)
 *    files pane    the folder mark
 *    terminal      its program's logo (an agent's art logo in its status colour,
 *                  else the program's own icon, else header.ts markPath)
 *    other mods    their mark (header.ts markPath)
 *    a whole tab   its lead pane's (pins.ts tabLead: its agent's, else its first pane's),
 *                  as the tab strip marks the tab */
export function tileMark(t: Theme, it: JarItem, size: number, bright: boolean): Element {
  const p = it.kind === "tab" ? tabLead(it.tabInfo.id, panes()) : paneOf(it);
  const id = `pin-icon-${it.key}`;
  const icon = p?.mod === "browser" ? webIcon(p, it.kind === "pane" ? (it.tab ?? null) : null) : null;

  if (icon != null && icon !== "") return image(icon).id(id).size(size).flex_none().opacity(bright ? 1 : 0.75);

  const file = shownFile(p);

  if (file != null && file !== "") {
    const kind = fileIcon(file);

    return svg(iconSvg(kind, "nocturne")).id(id).size(size).flex_none().text_color(iconColor(kind, t)).opacity(bright ? 1 : 0.75);
  }

  const color = bright ? t.foreground : t.muted;

  if (p?.mod === "file-tree") return svg("mods/workspace-chrome/folder.svg").id(id).size(size).flex_none().text_color(color);

  const prog = p?.program;
  const tint = p?.status != null ? statusColor(t, p.status) : color;

  if (prog != null && !LOGO.has(prog.key) && prog.icon != null && prog.icon !== "") {
    return (prog.tint ? svg(prog.icon).text_color(tint) : image(prog.icon).opacity(bright ? 1 : 0.75)).id(id).size(size).flex_none();
  }

  // A terminal shown in no pane (a layout block's) goes by the listing's program.
  const marked = p ?? (it.kind === "terminal" ? { program: it.terminal.program } : null);

  return svg(markPath(marked)).id(id).size(size).flex_none().text_color(tint);
}

/** A web tab's pin whose pane shows another tab now (kit.ts shownWebTab). A
 *  browser that doesn't say which tab it shows: not known, so not hidden. */
export function tabHidden(it: JarItem): boolean {
  if (it.kind !== "pane" || it.tab == null || it.tab === "") return false;

  const shown = shownWebTab(it.pane);

  return shown !== null && shown !== it.tab;
}

/** On screen now: its tab is the shown one of the shown space, not parked;
 *  a web tab's pin also needs its pane to show that tab (tabHidden). */
export function pinLit(sky: Sky, it: JarItem): boolean {
  if (it.kind === "tab") return sky.shownTabs.has(it.tabInfo.id);

  const p = paneOf(it);

  return Boolean(p) && p?.parked !== true && sky.shownTabs.has(p?.tab ?? "") && !tabHidden(it);
}

/** It holds the focus: the focused pane (a web tab's pin: while its pane shows
 *  that tab), or the focused terminal. */
export function pinFocus(it: JarItem): boolean {
  const f = focused();

  if (it.kind === "tab") return Boolean(f?.tab) && f?.tab === it.tabInfo.id;

  return it.kind === "pane" ? Boolean(f?.pane) && f?.pane === it.pane.pane && !tabHidden(it) : Boolean(f?.terminal) && f?.terminal === it.key;
}

/** What a tile is called: the pane's name (header.ts paneName), a terminal's given name. */
export function pinName(it: JarItem): string {
  if (it.kind === "tab") return tabName(it);

  const p = paneOf(it);

  if (p?.mod === "browser") return webName(p, it.kind === "pane" ? (it.tab ?? null) : null);

  if (p != null) return paneName(p);

  return givenName(it.key) ?? (it.kind === "terminal" ? it.terminal.name : null) ?? "shell";
}

type TabItem = Extract<JarItem, { kind: "tab" }>;

/** A whole tab's name: the one it was given, else its lead pane's (as the strip names it), else "tab <n>". */
export function tabName(it: TabItem): string {
  const c = it.tabInfo;

  if (c.named) return c.name;

  const lead = tabLead(c.id, panes());

  return (lead && paneName(lead)) || `tab ${c.index}`;
}

/** What a whole tab's tile says of it: "tab", its space, its panes, settled. */
export function tabWhere(it: TabItem): string {
  const c = it.tabInfo;
  const n = c.panes + c.parked;

  return Arr.join(Arr.flatMap(["tab", it.space.name, `${n} ${n === 1 ? "pane" : "panes"}`, c.settled ? "settled" : null], (x) => (x != null && x !== "" ? [x] : [])), " · ");
}

/** Where and what a tile is: its kind ("web", "editor", "shell"), its space when
 *  that's not the shown one, "parked". The kind goes when the name says it already. */
export function pinWhere(sky: Sky, it: JarItem): string {
  if (it.kind === "tab") return tabWhere(it);

  const p = paneOf(it);
  const program = p?.program;
  const kind = it.kind === "pane" ? modKind(p) : (program?.name != null && program?.name !== "" && !program.shell ? program.name : "shell");
  const space = p != null ? sky.tabSpace.get(p.tab) : null;

  return Arr.join(Arr.flatMap([kind != null && kind !== "" && Str.toLowerCase(kind) !== Str.toLowerCase(pinName(it)) ? kind : null,
    space != null && space.id !== sky.shownSpace ? space.name : null, p?.parked === true ? "parked" : null], (x) => (x != null && x !== "" ? [x] : [])), " · ");
}

/**
 * A pinned pane's tile, `size` px: its mark (tileMark: a web page's favicon, a
 * file's type mark, the folder, a program's logo) on the dark
 * plate in a square frame. Lit (on screen now) the frame brightens and the
 * tile is moonlit; under the pointer a grey plate; the focused one wears the
 * corner ticks, the keyboard's cursor a blue ring. A click goes to it, a
 * right-click opens its pane's menu.
 */
export function pinTile(sky: Sky, t: Theme, it: JarItem, size = TILE): Element {
  const on = sky.nav(`pin:${it.key}`, "flies", pinActs(it));

  if (on) sky.tileOn = it.key;

  const lit = pinLit(sky, it);
  const focus = pinFocus(it);
  const hot = sky.tileHover === it.key;
  const small = size < TILE;
  const glyph = small ? 12 : 14;
  const plate = glyph + 2;
  // A whole tab's tile stands its body under an ear (tabEar): the body is `ear` px shorter.
  const ear = it.kind === "tab" ? (small ? 3 : 4) : 0;
  const at = (size - plate) / 2;
  const where = pinWhere(sky, it);
  const p = paneOf(it);
  const bright = lit || on || focus || hot;

  return div().id(`pin-${it.key}`).relative().size(size).flex_none().flex().items_center().justify_center().pt(ear)
    .tooltip(`${pinName(it)}${where !== "" ? ` · ${where}` : ""}`)
    .on_hover((h, cx) => {
      if (h ? sky.tileHover !== it.key : sky.tileHover === it.key) {
        sky.tileHover = h ? it.key : null;
        cx.notify();
      }
    })
    .on_mouse_down("left", stop)
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();

      if (it.kind === "tab") tabTileMenu(it.tabInfo.id);
      else if (p != null) paneMenu(p);
    })
    .on_click(() => goToPin(it))
    .when(lit, (el) => el.child(div().absolute().top(ear + 1).left(1).w(size - 2).h(size - ear - 2).opacity(0.35).child(dither(t.ansi4, 1))))
    .when(hot, (el) => el.child(div().absolute().top(ear).left(0).w(size).h(size - ear).bg(`${edge(t)}88`)))
    .child(div().absolute().top(ear).left(0).w(size).h(size - ear).border(1).border_color(lit ? t.muted : edge(t)))
    .when(ear > 0, (el) => el.child(tabEar(t, lit, ear, small)))
    .child(div().absolute().top(at + ear / 2).left(at).size(plate).bg(t.background))
    // What the pane is (tileMark): a favicon, a file's type mark, the folder, a program's logo.
    .child(tileMark(t, it, glyph, bright))
    .when(focus, (el) => el.children(cornerTicks(t, small ? 2 : 3)))
    .when(on, (el) => el.child(cursorMark(div().absolute().top(-2).left(-2).size(size + 4).border(1).border_color(t.accent))));
}

/**
 * A whole tab's ear: a tab as the strip draws one, standing on the tile's
 * top edge, set in from its left corner (a folder's tab sits flush on its
 * corner and opens into it; this one stands on a closed edge, as the strip's
 * tabs stand on its horizon). Shown (lit), it fills with the accent checker
 * the strip puts under the shown tab. `h` px tall (the body sits that far
 * down), on the full tile or the rail's small one.
 */
export function tabEar(t: Theme, lit: boolean, h: number, small: boolean): Element {
  const w = small ? 8 : 12;

  // h px tall, open below: the tile's top edge runs on under it.
  return div().absolute().top(0).left(small ? 3 : 4).w(w).h(h)
    .border_t(1).border_l(1).border_r(1).border_color(lit ? t.muted : edge(t))
    .when(lit, (el) => el.child(div().absolute().top(1).left(1).w(w - 4).h(h - 2).child(dither(t.accent, 1))));
}

/** The dock's menu (menu.ts dockItems): what can go into the dock, pinned
 *  here. At the pointer, or `centered` (from the keyboard). */
export function dockMenu(centered = false): void {
  openMenu({ tab: "dock" }, { width: 240, centered });
}

/** The shelf's last tile, "+": what can go into the dock (dock.ts), pinned
 *  here (dockMenu: the focused pane, a new web pane, shell or files pane).
 *  Dimmer than the tiles, a dotted frame: a place, not a pane. */
export function newTile(sky: Sky, t: Theme, size = TILE): Element {
  const on = sky.nav("shelf-new", "flies", { go: () => dockMenu(true), menu: () => dockMenu(true) });

  if (on) sky.tileOn = "shelf-new";

  const hot = sky.tileHover === "shelf-new";

  return div().id("shelf-new").relative().size(size).flex_none().flex().items_center().justify_center()
    .tooltip("Into the dock: this pane, a web page, a shell, files; or pin this tab")
    .on_hover((h, cx) => {
      if (h ? sky.tileHover !== "shelf-new" : sky.tileHover === "shelf-new") {
        sky.tileHover = h ? "shelf-new" : null;
        cx.notify();
      }
    })
    .on_mouse_down("left", stop)
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      dockMenu();
    })
    .on_click(() => dockMenu())
    .when(hot, (el) => el.child(div().absolute().top(0).left(0).size_full().bg(`${edge(t)}88`)))
    .child(div().absolute().top(0).left(0).size_full().opacity(0.5).child(dither(edge(t), 1)))
    .child(div().absolute().top(1).left(1).size(size - 2).bg(t.background))
    .child(svg("mods/workspace-chrome/plus.svg").size(12).flex_none().text_color(hot || on ? t.foreground : t.dim))
    .when(on, (el) => el.child(cursorMark(div().absolute().top(-2).left(-2).size(size + 4).border(1).border_color(t.accent))));
}

/** The shelf at the jar's foot, `w` wide: a dithered board and the tiles in
 *  rows in the order pinned, the "+" tile last. Each tile names itself in its
 *  tooltip; the shelf has no caption line. */
export function shelfView(sky: Sky, t: Theme, kept: readonly JarItem[], w: number): Element {
  sky.tileOn = null;

  const tiles = [...Arr.map(kept, (it) => pinTile(sky, t, it)), newTile(sky, t)];

  return v_flex().id("shelf").w(w)
    .child(div().relative().h(BOARD).mx(4).mb(BOARD_GAP).opacity(0.7).child(dither(t.muted, 1)))
    .child(h_flex().flex_wrap().px(SHELF_PAD).gap(TILE_GAP).children(tiles));
}
