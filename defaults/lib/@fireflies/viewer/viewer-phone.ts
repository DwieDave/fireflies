// The preview pane on a phone (docs/touch-mods.md): the same viewer (its
// reads, its kinds, its zoom and pan) drawn as a sheet for a finger. Only the
// pane: a viewer embedded in another mod (the files pane's split, the
// editor's drawn tabs) keeps its own draw. The concept
// (~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept) draws no
// preview; this one is drawn in its spirit: the head names the file over its
// kind, its facts and its place in the folder (⋯: open in its app, edit as
// text, the folder in files, copy the path, turn, the background, a patch's
// files, a PDF's first and last page, read again); a database's tables as
// chips; the file at the phone's width, pinched to zoom and dragged to pan
// where the gesture arena gives them (a double tap: fit or 100%); the bar at
// the foot: fit and 100% for a picture, a PDF's pages, the folder's files.
// The kinds the Mac shows in its own views (a PDF there, audio, video, fonts)
// stay the desktop's until the iOS app has views of its own: the sheet says
// so. Every key's place: placeOf below.
// The desktop never comes here: viewer.ts draws this only when phone().

import { Array as Arr, String as Str } from "effect";
import { div } from "gpui-kit";
import type { Context, Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import type { Theme } from "herdr";
import { actionBar, barButton, chipRow, density, heldMenu, sheetHead } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { noun, tag } from "./kinds.ts";
import { percent } from "./image.ts";
import { basename } from "./viewer-state.ts";
import { goTo } from "./viewer-load.ts";
import { actual, copyPath, current, editable, fit, openInSystem, pageGo, ready, reveal, turn } from "./viewer-pan.ts";
import { openInDatabases, rowKey } from "./viewer-table.ts";
import { emptyView, factsOf } from "./viewer-bars.ts";
import { frameOf, innerView } from "./viewer-views.ts";
import type { default as Viewer } from "./viewer.ts";

/** Where a key's act is on a phone: the bar or the head's chips (the control's id), ⋯ (the entry's id), a
 *  finger's own way (its words), or the desktop's (a kind the phone doesn't show). */
export type Place = { readonly where: "bar" | "chip" | "more"; readonly id: string } | { readonly where: "finger" | "desktop"; readonly how: string };

/** No key held. */
const PLAIN = { shift: false, control: false, alt: false, platform: false, function: false };

/** The pane's ⋯ opened. */
const menus = new WeakSet<Viewer>();

/** A picture (or a PDF page drawn as one). */
const pictured = (v: Viewer): boolean => v.how?.how === "image" || v.how?.how === "raster";

/** A PDF drawn a page at a time, with pages to step through. */
const paged = (v: Viewer): boolean => v.how?.how === "raster" && v.how.firstOnly !== true && v.pages > 1;

/** Shown in the Mac's own view: the desktop's. */
const native = (v: Viewer): boolean => v.how?.how === "native";

/** The ⋯ menu: what the desktop's bar and keys do beyond the bar's (each where it applies). */
export function moreItems(v: Viewer): HeldItem[] {
  const shown = Str.isNonEmpty(v.path);
  const item = (on: boolean, id: string, label: string, go: (cx: Context) => void, sub: string | null = null): HeldItem[] => (on ? [{ id, label, sub, go }] : []);

  return [
    ...item(shown && v.on === null, "pv-x-open", "open in its app", () => openInSystem(v), "on the computer"),
    ...item(shown && editable(v), "pv-x-edit", "edit as text", () => v.edit()),
    ...item(shown, "pv-x-files", "the folder in files", () => reveal(v)),
    ...item(shown, "pv-x-copy", v.copied > 0 ? "copied" : "copy the path", (cx) => copyPath(v, cx)),
    ...item(pictured(v), "pv-x-turn", "turn right", (cx) => turn(v, 1, cx)),
    ...item(pictured(v), "pv-x-turn-back", "turn left", (cx) => turn(v, -1, cx)),
    ...item(v.how?.how === "image", "pv-x-bg", v.checker ? "a dark background" : "the checker background", () => { v.checker = !v.checker; }),
    ...item(paged(v), "pv-x-first", "the first page", (cx) => pageGo(v, 1, cx)),
    ...item(paged(v), "pv-x-last", "the last page", (cx) => pageGo(v, v.pages, cx)),
    ...item(v.patch !== null && v.how?.how === "diff", "pv-x-file-next", "the patch's next file", (cx) => rowKey(v, "}", PLAIN, cx)),
    ...item(v.patch !== null && v.how?.how === "diff", "pv-x-file-prev", "the patch's previous file", (cx) => rowKey(v, "{", PLAIN, cx)),
    ...item(v.kind === "sqlite" && v.dbMod, "pv-x-db", "open in Databases", () => openInDatabases(v.path, "the preview")),
    { id: "pv-x-reload", label: "read again", go: (cx) => v.command("reload", cx) },
  ];
}

/** Where each of the desktop's keys (keys.ts keyList, the first column) is for the way `v` shows its file. */
export function placeOf(v: Viewer, key: string): Place | undefined {
  const bar = (id: string): Place => ({ where: "bar", id });
  const more = (id: string): Place => ({ where: "more", id });
  const finger = (how: string): Place => ({ where: "finger", how });

  if (native(v) && !["n p  ] [", "o", "y", "f", "e", "tab ⇧tab", "?"].includes(key)) return { where: "desktop", how: "the Mac's own view" };

  const common = new Map<string, Place>([
    // Another machine's file has no app here to open it in (the desktop draws no open for it either).
    ["n p  ] [", bar("pv-next")], ["o", v.on === null ? more("pv-x-open") : finger("another machine's: none")], ["y", more("pv-x-copy")],
    ["f", more("pv-x-files")], ["e", more("pv-x-edit")],
    ["tab ⇧tab", finger("tap the control")], ["esc", finger("no keys to list")], ["?", finger("no keys to list")],
  ]);

  const picture = new Map<string, Place>([
    ["+ -", finger("pinch")], ["0", bar("pv-fit")], ["1", bar("pv-actual")], ["h j k l  ← ↑ ↓ →", finger("drag the picture")],
    ["space ⌫  pgdn pgup", paged(v) ? bar("pv-page-next") : bar("pv-next")], ["g G", more("pv-x-first")], ["r R", more("pv-x-turn")],
    // A PDF's page is drawn on white: no background to change.
    ["b", v.how?.how === "image" ? more("pv-x-bg") : finger("a page is on white")],
  ]);

  const rows = new Map<string, Place>([
    ["j k  ↑ ↓", finger("scroll")], ["J K  pgdn pgup", finger("scroll")], ["g G  home end", finger("scroll")], ["h l  ← →", finger("scroll sideways")],
    ["} {", more("pv-x-file-next")], ["t T", { where: "chip", id: "pv-table-1" }],
  ]);

  return common.get(key) ?? (pictured(v) ? picture : rows).get(key);
}

/** The head: the file over its kind, facts and place in the folder; ⋯. */
function head(v: Viewer, t: Theme, d: Density): Element {
  const name = Str.isEmpty(v.path) ? "Preview" : basename(v.path);
  const index = v.names.indexOf(basename(v.path));
  const place = v.names.length > 1 && index >= 0 ? `${index + 1} of ${v.names.length}` : "";
  const sub = Arr.join(Arr.filter([Str.isEmpty(v.path) ? "" : tag(v.kind, v.path), factsOf(v, 393), v.on ?? "", place], Str.isNonEmpty), " · ");

  return sheetHead(t, d, { id: "pv-head", title: name, sub: Str.isEmpty(sub) ? null : sub, more: () => { menus.add(v); } });
}

/** A database's tables as chips (t / T), and what's left out of a table or a patch. */
function strip(v: Viewer, t: Theme, d: Density): Element[] {
  const tables = v.db?.tables ?? [];
  const at = v.db?.at ?? 0;
  const note = v.how?.how === "image" || v.error !== null || v.busy !== null ? null : v.note;

  const chips = tables.length === 0 ? [] : [chipRow(t, d, "pv-tables", Arr.map(tables, (x, i) => ({
    id: `pv-table-${i}`, label: x.type === "view" ? `${x.name} (view)` : x.name, on: i === at, go: (cx: Context) => { if (i !== at) v.pickTable(i, cx); },
  })))];

  return [...chips, ...(note === null || Str.isEmpty(note) ? [] : [div().px(d.gutter).pb(6).text_size(d.small).text_color(t.ansi3).child(note)])];
}

/** The bar's lines: a picture's fit and 100% (its scale between), a PDF's pages, the folder's files. */
function barLines(v: Viewer, t: Theme, d: Density): Element[] {
  const line = (kids: readonly Element[]) => h_flex().gap(10).items_center().children(kids);
  const word = (text: string) => div().flex_none().px(4).text_size(d.small).text_color(t.muted).child(text);
  const out: Element[] = [];
  const view = current(v);

  if (pictured(v) && ready(v) && view !== null) {
    out.push(line([
      barButton(t, d, { id: "pv-fit", label: "fit", solid: !view.fit, grow: 1, go: (cx) => fit(v, cx) }),
      word(percent(view.scale)),
      barButton(t, d, { id: "pv-actual", label: "100%", grow: 1, go: (cx) => actual(v, cx) }),
    ]));
  }

  if (paged(v)) {
    out.push(line([
      barButton(t, d, { id: "pv-page-prev", label: "‹ page", off: v.page <= 1, grow: 1, go: (cx) => pageGo(v, "prev", cx) }),
      word(`p ${v.page}/${v.pages}`),
      barButton(t, d, { id: "pv-page-next", label: "page ›", off: v.page >= v.pages, grow: 1, go: (cx) => pageGo(v, "next", cx) }),
    ]));
  }

  if (v.names.length > 1) {
    const index = v.names.indexOf(basename(v.path));

    out.push(line([
      barButton(t, d, { id: "pv-prev", label: "‹", grow: 1, go: (cx) => goTo(v, -1, cx) }),
      word(index >= 0 ? `${index + 1}/${v.names.length}` : String(v.names.length)),
      barButton(t, d, { id: "pv-next", label: "›", grow: 1, go: (cx) => goTo(v, 1, cx) }),
    ]));
  }

  return out;
}

/** The file's place: as the desktop draws it, or (a kind the Mac's own view shows) why not here. */
function body(v: Viewer, t: Theme): Element {
  if (!native(v) || v.error !== null || v.busy !== null) return frameOf(v, innerView(v, t, false));

  return v_flex().id("preview-view").flex_1().min_h(0)
    .child(emptyView(v, t, "Shown on the desktop", `A ${noun(v.kind)} is drawn by the Mac's own view: none on a phone yet.`));
}

/** The whole sheet: the head, the tables, the file, the bar; ⋯ over it. */
export function phoneViewer(v: Viewer): Element {
  const t = theme();
  const d = density();

  v.focusedNow = false;
  v.chips = [];

  const lines = barLines(v, t, d);

  const root = v_flex().id("preview-phone").relative().size_full().overflow_hidden().bg(t.background).text_color(t.foreground)
    .on_key_down((e, cx) => v.key(e, cx))
    .child(head(v, t, d))
    .children(strip(v, t, d))
    .child(v.keysShown ? v.keysStrip(t) : body(v, t))
    // No bar: the home indicator's strip stays clear under the file.
    .child(lines.length === 0 ? div().flex_none().h(d.insets.bottom) : actionBar(t, d, "pv-bar", lines));

  const room = { width: v.port.width || 393, height: v.port.height || 852 };
  const shown = menus.has(v) ? root.child(heldMenu(t, d, { id: "pv-held", title: Str.isEmpty(v.path) ? "preview" : basename(v.path), items: moreItems(v), close: () => { menus.delete(v); } }, room)) : root;

  return v.handle === null ? shown : shown.track_focus(v.handle);
}
