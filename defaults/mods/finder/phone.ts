// The finder (files / grep) on a phone (docs/touch-mods.md): the same picker
// (main.ts: its folder, searches, rows and opening) drawn as a sheet for a
// finger. The concept (~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept)
// draws no picker; its URL-bar rule puts what's typed at the foot, by the
// thumb and the keyboard: the head names the mode over the folder and the
// count (‹ closes, as esc; ⋯ in grep: regex, fuzzy lines), the modes as chips,
// the results as rows of 56 (a file: its git mark, its name over its folder;
// grep: each file's name over its lines, each line with its number), a tap
// opens a row as enter does; the query in the bar at the foot. No preview
// beside the list: a phone is too narrow. Every key's place: PLACES below.
// The desktop never comes here: main.ts draws this only when phone().

import type { Color, Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { settings, theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr } from "effect";
import { actionBar, chipRow, density, field, heldMenu, hintLine, sheetHead, touchRow } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import type { HeadRow, LineRow, Mark, Mode } from "./logic.ts";
import { marks, nameRanges, otherMode, split } from "./logic.ts";
import type { FileRow } from "./parts.ts";
import { gitColor, tilde, zoom } from "./parts.ts";
import type { default as Picker } from "./main.ts";

/** Where a key's act is on a phone: the head (its control's id), a chip, ⋯ (the entry's id), or a finger's own way (its words). */
export type Place = { readonly where: "head" | "chip" | "more"; readonly id: string } | { readonly where: "finger"; readonly how: string };

/** Each key the picker takes (main.ts' onKey, and enter in the box), and where a finger finds it (scripts/finder-touch.test.ts walks them). */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["down", { where: "finger", how: "scroll the list" }], ["up", { where: "finger", how: "scroll the list" }],
  ["ctrl-n", { where: "finger", how: "scroll the list" }], ["ctrl-p", { where: "finger", how: "scroll the list" }],
  ["pagedown", { where: "finger", how: "scroll the list" }], ["pageup", { where: "finger", how: "scroll the list" }],
  ["enter", { where: "finger", how: "tap a row" }], ["tab", { where: "chip", id: "fd-mode-grep" }], ["shift-tab", { where: "chip", id: "fd-mode-files" }],
  ["ctrl-r", { where: "more", id: "fd-x-regex" }], ["ctrl-t", { where: "more", id: "fd-x-fuzzy" }], ["escape", { where: "head", id: "fd-head-back" }],
]);

/** What the phone keeps beside the picker's state: ⋯ opened. */
const held = new WeakSet<Picker>();

/** ⋯ (grep): regex, fuzzy lines; each says whether it's on. */
export function moreItems(p: Picker): HeldItem[] {
  return [
    { id: "fd-x-regex", label: "regex", sub: p.regex ? "on: the query is a pattern" : "off", mark: p.regex ? "✓" : null, go: () => p.toggleRegex() },
    { id: "fd-x-fuzzy", label: "fuzzy lines", sub: p.fuzzy ? "on: lines near the query" : "off", mark: p.fuzzy ? "✓" : null, go: () => p.fuzzyLines() },
  ];
}

/** Marked pieces in a line: the matched ones in the accent. */
const pieces = (t: Theme, parts: readonly Mark[], base: Color): Element[] =>
  Arr.map(parts, ([piece, on]) => div().text_color(on ? t.accent : base).child(piece));

/** A file found: its git mark, its name (the matches lit) over its folder. */
function fileRow(p: Picker, t: Theme, d: Density, r: FileRow, i: number): Element {
  const { name, dir } = split(r.path);
  const g = r.file.git;

  return touchRow(t, d, {
    id: `fd-file-${i}`, mark: g ?? "", markColor: g === null || g === "" ? t.dim : gitColor(t, g),
    title: h_flex().min_w(0).overflow_hidden().children(pieces(t, marks(name, nameRanges(r.path, r.file.ranges)), t.foreground)),
    sub: dir === "" ? null : dir, lit: i === p.at,
  });
}

/** grep: a file's name over its lines, how many on the right. */
function headRow(t: Theme, d: Density, r: HeadRow, i: number): Element {
  const { name, dir } = split(r.path);

  return h_flex().id(`fd-head-${i}`).w_full().h(d.hit).flex_none().items_end().gap(10).px(d.gutter).pb(6).text_size(d.small).text_color(t.muted)
    .child(div().flex_none().text_color(t.foreground).child(name))
    .child(div().flex_1().min_w(0).truncate().child(dir))
    .child(div().flex_none().child(String(r.count)));
}

/** grep: a line in its colors, the matches lit, its number at the end. */
function lineRow(p: Picker, t: Theme, d: Density, r: LineRow, i: number, code: string): Element {
  const runs = p.lineRuns(r);

  return touchRow(t, d, {
    id: `fd-line-${i}`, lit: i === p.at, trail: String(r.match.line), trailColor: t.dim,
    title: h_flex().min_w(0).overflow_hidden().font_family(code).text_size(d.small + 1)
      .children(Arr.map(runs, ([piece, color, hit], j) => div().id(`fd-l-${i}-${j}`).flex_none()
        .text_color(hit ? t.background : color ?? t.foreground).when(hit, (el) => el.bg(t.accent)).child(piece))),
  });
}

/** The rows, only those on screen drawn (as the desktop's list), a tap opens one. */
function list(p: Picker, t: Theme, d: Density, code: string): Element {
  const rows = p.rows;
  const gen = p.gen;
  const sizes = Arr.map(rows, (r) => (r.head ? d.hit : d.row));

  const drawn = v_virtual_list("fd-rows", rows.length, sizes, (i) => `${gen}:${i}`,
    (range) => Arr.map(rows.slice(range.start, range.end), (r, k) => {
      const i = range.start + k;

      if ("file" in r) return fileRow(p, t, d, r, i);

      return r.head ? headRow(t, d, r, i) : lineRow(p, t, d, r, i, code);
    }))
    .on_item_click((key) => p.clicked(key))
    .size_full();

  return p.scroll === null ? drawn : drawn.track_scroll(p.scroll);
}

/** The head: the mode over the folder and the count; ‹ closes; ⋯ grep's switches. */
function head(p: Picker, d: Density, typed: string): Element {
  const t = theme();
  const files = p.mode === "files";
  const root = p.root;
  const count = p.count(typed);
  const sub = Arr.join(Arr.filter([root === null || root === "" ? "" : tilde(root), count], (x) => x !== ""), " · ");

  return sheetHead(t, d, {
    id: "fd-head", title: files ? "find a file" : p.regex ? "grep (regex)" : p.fuzzy ? "grep (fuzzy lines)" : "grep", sub: sub === "" ? null : sub,
    art: null, plain: null, back: () => p.dismiss(), more: files ? null : () => { held.add(p); },
  });
}

/** The modes as chips: the shown one lit, the other switches (tab). */
function modes(p: Picker, d: Density): Element {
  const chip = (m: Mode) => ({ id: `fd-mode-${m}`, label: m, on: p.mode === m, go: () => p.setMode(m) });

  return chipRow(theme(), d, "fd-modes", [chip("files"), chip(otherMode("files"))]);
}

/** The whole sheet: the head, the chips, what the search says, the rows, the query at the foot; ⋯ over it. */
export function phoneFinder(p: Picker, context: string, switchAction: string): Element {
  const t = theme();
  const d = density();
  const font = settings().font_family;
  const code = font === "" ? "JetBrains Mono" : font;
  const typed = p.value();
  const note = p.note;
  const empty = p.rows.length === 0 && note === null ? p.emptyNote(typed) : "";

  const root = v_flex().id("finder-phone").relative().size_full().overflow_hidden().bg(t.background).text_color(t.foreground)
    .key_context(context)
    .on_action(switchAction, (_e, cx) => {
      p.switchMode();
      cx.notify();
    })
    .on_size_change((size, cx) => {
      p.size = { width: size.width / zoom(), height: size.height / zoom() };
      cx.notify();
    })
    .on_key_down((e, cx) => p.onKey(e, cx))
    .child(head(p, d, typed))
    .child(modes(p, d))
    .children(note === null ? [] : [div().px(d.gutter).py(6).text_size(d.small).text_color(t.ansi3).child(note)])
    .child(div().id("fd-list").relative().flex_1().min_h(0)
      .children(p.rows.length > 0 ? [list(p, t, d, code)] : empty === "" ? [] : [div().px(d.gutter).py(14).text_size(d.text).text_color(t.dim).child(empty)]))
    .children(p.rows.length > 0 ? [hintLine(t, d, p.mode === "files" ? "tap a file: it opens in the editor" : "tap a line: the editor opens there")] : [])
    .child(actionBar(t, d, "fd-bar", p.input === null ? [] : [field(t, d, "fd-query", Input.new(p.input).w_full().text_size(d.text).text_color(t.foreground)
      .when(p.mode === "grep", (el) => el.font_family(code)))]));

  return held.has(p) && p.mode === "grep"
    ? root.child(heldMenu(t, d, { id: "fd-held", title: "grep", items: moreItems(p), close: (_cx: Context) => { held.delete(p); } }, p.size))
    : root;
}
