// The files pane on a phone (docs/touch-mods.md): the same pane (main.ts:
// its tree, reads and acts) drawn as a sheet for a finger. The concept
// (~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept) has no
// files screen; this one is drawn in its spirit: the head names the folder
// (‹ one back, ⋯ the root's menu with the filters), rows of 56 px indented by
// depth, a tap folds a folder or opens a file, a hold opens the row's menu
// (the right-click menu's entries, and mark); the filter and + file / +
// folder in the bar at the foot, a new name typed there, the delete question
// a sheet. No preview split on a phone (its file opens full-screen instead).
// The desktop never comes here: main.ts draws this only when phone().

import type { Color, Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import { actionBar, barButton, density, field, footSheet, heldMenu, hintLine, pressRoot, pressable, sheetHead, touchRow } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { Presses } from "@fireflies/menu-place";
import type { Menu } from "./state.ts";
import { tilde } from "./state.ts";
import type { Row } from "./logic.ts";
import { absOf, commitDraft, isCut, removeAsked, startDraft } from "./file-ops.ts";
import { markToggle } from "./drag.ts";
import { openMenu, rootRow } from "./menu.ts";
import { settleSelection } from "./list-view.ts";
import { publish } from "./opening.ts";
import type { default as Files } from "./main.ts";

/** Each copy's press in progress (one finger at a time). */
const pressesOf = new WeakMap<Files, Presses<Context>>();

function presses(v: Files): Presses<Context> {
  const known = pressesOf.get(v);

  if (known !== undefined) return known;

  const made = new Presses<Context>();

  pressesOf.set(v, made);

  return made;
}

/** A row's git mark's tone: added green, modified yellow, deleted red. */
function markTone(t: Theme, mark: string): Color {
  if (mark === "A" || mark === "?" || mark === "U") return t.done;

  if (mark === "D") return t.blocked;

  return mark === "M" || mark === "R" ? t.working : t.muted;
}

/** One row of the tree (or of a search's hits): a tap folds a folder or opens a file, a hold opens its menu. */
function treeRow(v: Files, t: Theme, d: Density, r: Row): Element {
  const id = `fp-${r.path}`;
  const git = r.dir ? null : r.hit === true ? r.git : v.marks.get(absOf(v, r.path)) ?? null;
  // A file without a git mark keeps the mark's column (empty), so its name lines up with its sibling folders'.
  const mark = r.dir ? (v.folders.has(r.path) || r.head === true ? "▾" : "▸") : git ?? "";
  const faint = r.ignored === true || isCut(v, absOf(v, r.path));

  return pressable(touchRow(t, d, {
    id, mark, markColor: r.dir ? t.muted : markTone(t, git ?? ""), title: r.name, titleColor: faint ? t.dim : null,
    indent: r.depth * 16, lit: r.path === v.sel || v.marked.has(r.path),
  }), presses(v), id, {
    tap: (cx) => {
      if (r.dir) {
        v.act("toggle", r, cx);

        return;
      }

      v.sel = r.path;
      v.openFile(r.path);
    },
    hold: (_at, cx) => openMenu(v, r, cx, null),
  });
}

/** The root's own entries before its menu's: the filters, back and forward, refresh. */
function rootExtras(v: Files, close: () => void): HeldItem[] {
  const item = (id: string, label: string, go: (cx: Context) => void): HeldItem => ({ id: `fp-x-${id}`, label, go: (cx) => { close(); go(cx); } });

  return [
    item("hidden", v.filters.hidden ? "Hide dotfiles" : "Show dotfiles", (cx) => v.setFilter("hidden", cx)),
    item("ignored", v.filters.ignored ? "Hide ignored files" : "Show ignored files", (cx) => v.setFilter("ignored", cx)),
    item("forward", "Forward", (cx) => v.forward(cx)),
    item("refresh", "Refresh", () => v.refresh()),
  ];
}

/** The open menu (a hold's, ⋯'s) as a hold's menu: its entries without keys and the preview split's; a row's gets Mark first. */
function menuSheet(v: Files, t: Theme, d: Density, m: Menu): Element {
  const close = () => { v.menu = null; };
  const root = m.row.path === "";

  const own = Arr.map(Arr.filter(m.items, (it) => it.act !== "look"), (it, i): HeldItem => ({
    id: `fp-mi-${i}`, label: it.label, danger: it.act === "delete" || it.act === "delete-set", go: (cx) => v.act(it.act, m.row, cx),
  }));

  const mark: HeldItem = { id: "fp-mi-mark", label: v.marked.has(m.row.path) ? "Unmark" : "Mark", go: () => markToggle(v, m.row.path) };
  const items = root ? [...rootExtras(v, close), ...own] : [mark, ...own];

  return heldMenu(t, d, { id: "fp-menu", title: root ? tilde(v.root) : m.row.name, items, close }, v.size);
}

/** The delete question as a sheet: what goes where, keep it or delete. */
function askSheet(v: Files, t: Theme, d: Density): Element | null {
  const a = v.ask;

  if (a === null) return null;

  const what = a.set !== undefined ? `${a.set.length} items` : `“${a.name}”`;
  const where = a.trash !== "" ? "to the Trash" : "permanently";

  return footSheet(t, d, "fp-ask", [
    div().text_size(d.title).text_color(a.trash !== "" ? t.foreground : t.blocked).child(`Delete ${what} ${where}?`),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "fp-ask-no", label: "keep it", grow: 1, go: () => { v.ask = null; } }))
      .child(barButton(t, d, { id: "fp-ask-yes", label: a.trash !== "" ? "move to the Trash" : "delete", danger: true, grow: 1, go: () => {
        v.ask = null;
        removeAsked(v, a);
      } })),
  ], () => { v.ask = null; });
}

/** The bar: a new name being typed (create, rename), else the filter with + file and + folder. */
function bar(v: Files, t: Theme, d: Density, rows: readonly Row[]): Element[] {
  const draft = v.draft;
  const input = draft === null ? v.input : v.nameInput;
  const typed = input === null ? [] : [field(t, d, draft === null ? "fp-filter" : "fp-name", Input.new(input).w_full().text_size(d.text).text_color(t.foreground))];

  if (draft !== null) {
    const rename = draft.kind === "rename";
    const what = rename ? `rename “${draft.name}”: a path moves it` : `new ${draft.kind} in ${draft.dir !== "" ? `${draft.dir}/` : tilde(v.root)}`;

    return [
      div().text_size(d.small).text_color(t.muted).child(what),
      ...typed,
      h_flex().gap(10)
        .child(barButton(t, d, { id: "fp-name-no", label: "cancel", grow: 1, go: (cx) => v.endDraft(cx) }))
        .child(barButton(t, d, { id: "fp-name-ok", label: rename ? "rename" : "create", solid: true, grow: 1, go: (cx) => commitDraft(v, cx) })),
    ];
  }

  const at = Option.getOrNull(Arr.findFirst(rows, (r) => r.path === v.sel));

  return [
    ...typed,
    h_flex().gap(10)
      .child(barButton(t, d, { id: "fp-new-file", label: "+ file", grow: 1, go: (cx) => startDraft(v, "file", at, cx) }))
      .child(barButton(t, d, { id: "fp-new-folder", label: "+ folder", grow: 1, go: (cx) => startDraft(v, "folder", at, cx) })),
  ];
}

/** The whole sheet: head, the tree, what an act said, the bar; the menu or the delete question over it. */
export function phoneFiles(v: Files): Element {
  const t = theme();
  const d = density();
  const rows = Arr.filter(v.shown(), (r) => r.draft !== true);

  publish(v);
  settleSelection(v, rows);

  const name = Option.getOrElse(Arr.last(Str.split(v.root, "/")), () => v.root);

  const head = sheetHead(t, d, {
    id: "fp-head", title: Str.isEmpty(name) ? "/" : name, art: "fold-open", plain: "folder",
    sub: `${v.on ?? "this computer"} · ${tilde(v.root)}${v.branch === null ? "" : ` · ${v.branch}`}`,
    back: v.root === "/" ? null : (cx) => v.back(cx),
    more: (cx) => openMenu(v, rootRow(v), cx, null),
  });

  const said = v.msg?.text ?? (v.copied !== 0 ? v.copiedText : null) ?? v.error;

  const list = v_flex().id("fp-list").flex_1().min_h(0).overflow_y_scroll()
    .children(Arr.map(rows, (r) => treeRow(v, t, d, r)))
    .child(hintLine(t, d, "tap: fold or open · hold: its menu"));

  const root = pressRoot(v_flex().id("file-tree-phone").relative().size_full().bg(t.background).text_color(t.foreground), presses(v))
    .on_key_down((e, cx) => v.key(e, cx))
    .on_size_change((size, cx) => {
      if (Math.abs(size.width - v.size.width) > 1 || Math.abs(size.height - v.size.height) > 1) {
        v.size = { width: size.width, height: size.height };
        cx.notify();
      }
    })
    .child(head)
    .child(list)
    .children(said === null || said === undefined || Str.isEmpty(said) ? [] : [div().px(d.gutter).py(6).text_size(d.small).text_color(v.msg?.error === true || v.error !== null ? t.blocked : t.muted).child(said)])
    .child(actionBar(t, d, "fp-bar", bar(v, t, d, rows)));

  const over = v.menu !== null ? menuSheet(v, t, d, v.menu) : askSheet(v, t, d);
  const shown = over === null ? root : root.child(over);

  return v.handle === null ? shown : shown.track_focus(v.handle);
}
