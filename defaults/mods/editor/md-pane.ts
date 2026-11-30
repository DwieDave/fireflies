// The editor pane's Markdown: the rendered view's hooks and drawing, the
// Markdown commands (mdedit.ts) and their list, the scratchpad's autosave.

import type EditorPane from "./main.ts";
import { syntaxColors } from "./logic.ts";
import type { Sel } from "./md-text.ts";
import { editBetween } from "./md-text.ts";
import { active as mdActive, commandInfo, COMMANDS as MD_COMMANDS, LEVELS as MD_LEVELS, run as mdCommand, tickLine } from "./mdedit.ts";
import type { RenderedHost } from "./rendered.ts";
import { noteName } from "@fireflies/scratch";
import { CARET } from "./vim.ts";
import { h_flex, v_flex } from "gpui-base";
import type { Context, Element, KeyEvent } from "gpui-kit";
import { div, svg } from "gpui-kit";
import type { Theme } from "herdr";
import { settings, theme } from "herdr";
import type { Doc } from "./pane-kit.ts";
import { GUTTER_INSET, HINTS, selectionColor, zoom } from "./pane-kit.ts";
import { boxed, dithered, fill, frameBox, hairline, icon } from "@fireflies/look";
import type { Pt, Rect } from "@fireflies/menu-place";
import { placeMenu } from "@fireflies/menu-place";
import { imageOf, loadImageSrcs, pasteImageBlock, pickImage, previewLink } from "./preview-pane.ts";
import { edge } from "@fireflies/tones";
import { Array as Arr, Effect, Option, Predicate, Record as Rec, Result, String as Str } from "effect";
import { Files } from "@fireflies/kit";
import type { FileError, StaleFile } from "@fireflies/kit";
import { nowMs } from "./fx.ts";

/** The Markdown command a letter runs (the list's own key), or an image entry's. */
const commandForKey = (ch: string): string | undefined => Option.getOrUndefined(Option.orElse(
  Arr.findFirst(Rec.keys(MD_COMMANDS), (n) => commandInfo(n)?.[1] === ch),
  () => Option.map(Arr.findFirst([...MD_IMAGE], ([, entry]) => entry[1] === ch), ([n]) => n),
));

/** A Markdown command's entry in the list: [title, its letter after cmd-., what it writes]. */
export type MdEntry = readonly [title: string, key: string, mark: string];

/** The image commands in the list (main.ts, not mdedit.ts: they ask the clipboard or a picker):
 *  name -> [title, its letter after cmd-., what it writes]. */
export const MD_IMAGE: ReadonlyMap<string, MdEntry> = new Map<string, MdEntry>([
  ["image", ["Image from a file", "p", "![](…)"]],
  ["image-paste", ["Paste an image", "v", "assets/"]],
]);

/** A command of the list by name: mdedit's, or one of the image ones. */
export const mdEntry = (name: string): MdEntry | undefined => commandInfo(name) ?? MD_IMAGE.get(name);

/** The Markdown commands that, from a caret in the rendered view, take the caret's whole block. */
export const WHOLE_BLOCK = new Set(["bullets", "numbers", "task", "tick", "quote", "fence"]);

/** The keyboard to the shown tab's text: the rendered view's block, else the code editor. */
export function focusText(ed: EditorPane): void {
  const d = ed.cur;

  if (d === null) return;

  if (d.look) ed.lookHandle?.focus();
  else if (d.markdown && d.view === "rendered" && d.rendered !== null) d.rendered.focus();
  else d.editor.focus();
}

/** What a tab's rendered view (rendered.ts) asks of the pane. */
export function renderedHost(ed: EditorPane): RenderedHost {
  return {
    font: settings().font_family || "JetBrains Mono",
    colors: ed.colors ?? syntaxColors(theme()),
    selection: selectionColor(theme()),
    zoom,
    dither: (color) => fill(color, 1),
    // Nocturne's moon on an empty page; a plain layout has no picture there.
    moon: (t) => {
      const moon = icon("moon-8", null);

      return moon !== null ? svg(moon).w(44).h(44).text_color(t.muted) : div();
    },
    onKey: (e, cx) => blockKey(ed, e, cx),
    link: (url, cx) => previewLink(ed, url, cx),
    notify: (cx) => cx?.notify(),
    mdRun: (name, cx) => runMdCommand(ed, name, cx),
    image: (src) => imageOf(ed, src),
    loadImages: (srcs, cx) => loadImageSrcs(ed, srcs, cx),
    pasteImage: () => ed.fx?.run(pasteImageBlock(ed)),
    mdMenu: (cx) => openMdMenu(ed, cx),
    vim: () => ed.vimOn(),
  };
}

/** A key in the rendered view's block, before it: what the code editor would
 *  take first (the close question, the card, the app's keys, cmd-., vim over
 *  the whole text); the block then follows the caret. */
export function blockKey(ed: EditorPane, e: KeyEvent, cx: Context): boolean {
  const d = ed.cur;
  const taken = ed.vimKey(e, cx);

  if (d?.rendered !== null && d?.rendered !== undefined) {
    if (taken) d.rendered.pull(cx);

    d.rendered.block.set_cursor_shape(ed.vimOn() ? CARET[ed.vim.mode] : "bar");
  }

  return taken;
}

/** Opens the Markdown commands' list: by a key (cmd-., vim: space .) under the caret (the lit
 *  block in the rendered view), by the bar's chip under the chip. */
export function openMdMenu(ed: EditorPane, cx: Context, chip = false): void {
  if (!ed.markdown) return ed.say("the Markdown commands are for Markdown files");

  ed.mdMenu = { at: nowMs(), chip };
  cx.notify();
}

/** A key while the list is open: a command's letter (a digit: that heading level) runs it; anything else closes it. */
export function mdMenuKey(ed: EditorPane, e: KeyEvent, cx: Context): boolean {
  const k = e.key;
  const m = e.modifiers;

  if (["shift", "control", "alt", "platform", "function", "capslock"].includes(k)) return true;

  ed.mdMenu = null;

  const ch = Predicate.isString(e.key_char) && e.key_char.length === 1 ? e.key_char : m.shift && k.length === 1 ? Str.toUpperCase(k) : k;

  if (!m.platform && !m.control) {
    const name = MD_LEVELS.includes(ch) ? `heading-${ch}` : commandForKey(ch);

    if (name !== undefined && name !== "") runMdCommand(ed, name, cx);
  }

  cx.notify();

  return true;
}

/** Runs a Markdown command (mdedit.ts) on the shown tab's text and selection, as one undoable edit. */
export function runMdCommand(ed: EditorPane, name: string, cx: Context): void {
  ed.mdMenu = null;

  const d = ed.cur;

  if (d?.markdown !== true) return ed.say("the Markdown commands are for Markdown files");

  if (name === "image") return pickImage(ed, cx);

  if (name === "image-paste") {
    ed.fx?.run(pasteImageBlock(ed));

    return;
  }

  if (d.state !== "ready" && d.state !== "missing") return;

  const rendered = d.view === "rendered" ? d.rendered : null;
  const text = d.editor.value();
  let sel: Sel = rendered !== null ? rendered.selection() : d.editor.selection();
  // In the rendered view a caret stands for its whole block where a command
  // works line by line (a quote, a list, a code block); headings stay the caret's line.
  const caret = sel.start.line === sel.end.line && sel.start.col === sel.end.col ? sel.start : null;
  const whole = rendered && caret && WHOLE_BLOCK.has(name);

  if (rendered !== null && whole === true) sel = { start: { line: rendered.range.from, col: 0 }, end: { line: rendered.range.to, col: Str.replace(/\r$/, "")(Str.split(text, "\n")[rendered.range.to] ?? "").length } };

  let r = mdCommand(name, text, sel);

  if (r !== null && whole === true && caret !== null) {
    // The caret back where it was, moved with its line.
    const line = caret.line + (r.sel.start.line - sel.start.line);
    const was = Str.split(text, "\n")[caret.line] ?? "";
    const now = Str.split(r.text, "\n")[line] ?? "";
    const at = { line, col: Math.max(0, Math.min(now.length, caret.col + now.length - was.length)) };

    r = { text: r.text, sel: { start: at, end: at } };
  }

  const title = mdEntry(name)?.[0] ?? Str.replace("heading-", "heading ")(name);

  if (r === null) {
    ed.say(`${Str.toLowerCase(title)}: nothing to change here`);
    cx.notify();

    return;
  }

  const e = editBetween(text, r.text);

  if (e !== null) d.editor.edit([e]);

  const { start, end } = r.sel;

  if (start.line === end.line && start.col === end.col) d.editor.set_cursor(start.line, start.col);
  else d.editor.set_cursor(start.line, start.col, end);

  // The rendered view follows the file's caret and selection (its block, edited in place).
  if (rendered !== null) {
    rendered.pull(cx);
    rendered.focus();
  }

  ed.changed(cx, d);
}

/** A task box clicked in the rendered view: [ ] <-> [x], one undoable edit. */
export function tickRendered(ed: EditorPane, line: number, cx: Context): void {
  const d = ed.shown();
  const text = d.editor.value();
  const r = tickLine(text, line);

  if (r === null) return;

  const e = editBetween(text, r.text);

  if (e !== null) d.editor.edit([e]);

  ed.changed(cx, d);
}

/** A scratchpad's write: only over what was read (another pane on the same note
 *  may have written it); a note changed elsewhere asks as a file does. A write that
 *  fails fails the save (its state says "not saved"; the next change tries again). */
export const autosaveWrite = (ed: EditorPane, d: Doc): Effect.Effect<void, FileError | StaleFile, Files> => Effect.gen(function* () {
  const text = d.editor.value();
  const files = yield* Files;

  d.writing = text;

  const wrote = yield* Effect.result(files.write(d.path, text, d.saved));

  if (Result.isFailure(wrote)) {
    d.writing = null;

    // Changed on disk since it was read: the same text (another pane wrote what's typed here) is saved; else a conflict.
    if (Predicate.isTagged(wrote.failure, "StaleFile")) {
      // Unreadable now: a conflict, as a changed one is.
      const read = yield* Effect.orElseSucceed(files.read(d.path), () => Option.none<string>());
      const disk = Option.getOrNull(read);

      if (disk === text) {
        d.saved = text;

        return;
      }

      d.conflict = true;
    }

    return yield* wrote.failure;
  }

  d.saved = text;
  d.writing = null;
  d.state = "ready";
  d.deleted = false;
});

/** The rendered view of the shown tab. */
export function renderedView(ed: EditorPane, t: Theme): Element {
  const d = ed.shown();
  const rendered = d.rendered;

  if (rendered === null) return div();

  const empty =
    d.scratch && Str.trim(d.editor.value()) === ""
      ? { title: `A page for ${noteName(d.path)}`, detail: "Kept under the app's folder, out of the repository; every worktree of it opens this one.", hint: `type, or ${ed.vimOn() ? "space ." : "cmd-."} for the Markdown commands` }
      : null;

  return rendered.view({
    t,
    focused: rendered.focused(),
    empty,
    maxWidth: 760,
    unzoom: (v) => v / zoom(),
    onTask: (line, cx) => tickRendered(ed, line, cx),
    kindInBar: d.scratch,
  });
}

/** The Markdown commands' list, which-key style, by the lit block (rendered) or the bar. */
export function mdMenuView(ed: EditorPane, t: Theme): Element {
  const d = ed.shown();
  const sel = d.view === "rendered" && d.rendered !== null ? d.rendered.selection() : d.editor.selection();
  const on = mdActive(d.editor.value(), sel);
  const names: readonly string[] = Rec.keys(MD_COMMANDS);
  const row = (n: string): Element => mdRow(ed, t, n, on);
  const group = (name: string): Element => div().text_size(10.5).text_color(t.dim).mt(4).child(name);
  const place = mdMenuPlace(ed, d);

  return frameBox(t, v_flex().id("editor-md-menu").absolute().left(place.x).top(place.y).w(MENU_W).bg(t.background))
    .shadow_lg()
    .child(
      h_flex()
        .relative()
        .h(24)
        .px(12)
        .gap(10)
        .items_center()
        .child(div().text_color(t.accent).child(`${ed.vimOn() ? "space ." : "cmd-."}  ${ed.scratch ? "format" : "markdown"}`))
        .child(hairline(t).min_w(40))
        .child(div().text_color(t.dim).child("esc")),
    )
    .child(
      h_flex()
        .px(12)
        .pb(10)
        .gap(22)
        .items_start()
        .child(
          v_flex()
            .flex_1()
            .gap(2)
            .child(group("inline"))
            .children(Arr.map(names.slice(0, 4), row))
            .child(group("heading"))
            .children(Arr.map(names.slice(4, 6), row))
            // 0-6: a digit each, clickable (0: back to text).
            .child(
              h_flex()
                .gap(4)
                .items_center()
                .child(div().pr(4).text_color(t.foreground).child("level"))
                .children(Arr.map(MD_LEVELS, (n) => levelChip(ed, t, n))),
            ),
        )
        .child(
          v_flex()
            .flex_1()
            .gap(2)
            .child(group("blocks"))
            .children(Arr.map(names.slice(6), row))
            .child(group("image"))
            .children(Arr.map([...MD_IMAGE.keys()], row)),
        ),
    );
}

/** The list's size (layout px; its height about what its rows take). */
const MENU_W = 400;
const MENU_H = 270;

/** What a key's list stands at (pane px): the lit block in the rendered view, else the caret as
 *  the editor last drew it; null when it's out of sight. */
function mdAnchor(ed: EditorPane, d: Doc): Rect | null {
  const width = ed.size.width / zoom();

  if (d.view === "rendered" && d.rendered !== null) return { x: GUTTER_INSET, y: ed.textTop() + d.rendered.litTop, w: width - 2 * GUTTER_INSET, h: d.rendered.litHeight() };

  const b = ed.editor.bounds(ed.editor.cursor());

  if (b?.view === undefined) return null;

  const z = zoom();
  const y = (b.y - b.view.y) / z;

  if (y < 0 || y > b.view.height / z) return null;

  return { x: (b.x - b.view.x) / z + GUTTER_INSET, y: y + ed.textTop(), w: Math.max(1, b.width / z), h: b.height / z };
}

/** Where the list sits: opened by a key, under the caret or the lit block (above it near the
 *  foot, clear of the hints: menu-place.ts); by the chip (or the caret out of sight), under the
 *  bar at the right, where the chip is. */
function mdMenuPlace(ed: EditorPane, d: Doc): Pt {
  const z = zoom();
  const room = { width: ed.size.width / z, height: ed.size.height / z - HINTS };
  const at = ed.mdMenu?.chip === true ? null : mdAnchor(ed, d);

  return at !== null ? placeMenu({ width: MENU_W, height: MENU_H }, room, at) : { x: Math.max(8, room.width - 16 - MENU_W), y: ed.textTop() + 8 };
}

/** A command's row: its letter, its title (lit when it's on at the caret), the mark it writes; a click runs it. */
function mdRow(ed: EditorPane, t: Theme, n: string, on: ReadonlySet<string>): Element {
  const [title, key, mark] = mdEntry(n) ?? [n, "", ""];
  const lit = on.has(n) || (Str.startsWith("heading")(n) && Arr.some([...on], (x) => /^heading-\d/.test(x)));

  // A click runs it too (the pointer's way; the letter is the keyboard's).
  return h_flex()
    .id(`md-menu-${n}`)
    .gap(10)
    .px(4)
    .ml(-4)
    .cursor_pointer()
    .hover((s) => s.bg(dithered() ? edge(t) : t.hover))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      runMdCommand(ed, n, cx);
      cx.notify();
    })
    .child(div().w(18).flex_none().text_color(t.accent).child(key))
    .child(
      div()
        .flex_1()
        .text_color(lit ? t.ansi5 : t.foreground)
        .child(Str.replace(/^Heading level /, "level ")(title)),
    )
    .child(div().flex_none().pl(12).text_color(t.dim).child(mark));
}

/** A heading level's digit (0: back to text); a click makes the caret's line that level. */
function levelChip(ed: EditorPane, t: Theme, n: string): Element {
  return (
    boxed(t, div().id(`md-menu-level-${n}`).w(16).h(16).flex().items_center().justify_center())
      .text_color(t.accent)
      .cursor_pointer()
      .hover((s) => s.border_color(t.accent))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        runMdCommand(ed, `heading-${n}`, cx);
        cx.notify();
      })
      .child(n)
  );
}
