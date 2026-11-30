// The editor on a phone (docs/touch-mods.md: read and small edits): the same
// pane (main.ts: its tabs, text, find, problems, card, commands) drawn as a
// sheet for a finger. The head names the file (unsaved, its folder, the
// language and the caret's line:col, the problems' counts; ‹ closes find, ⋯
// the commands); the tabs are chips (a tap on the shown one: its menu); the
// text in the code editor at 12.5 px (a Markdown file in its view: rendered,
// preview, split with the preview under); the bar at the foot holds find,
// format (Markdown), undo and save (solid when unsaved), find's own field
// and buttons while it's open, a conflict's two answers. Menus are held
// menus at the foot, questions and the hover card foot sheets
// (phone-sheets.ts); every key's command has a place (phone-acts.ts). Vim
// and every key stay for a hardware keyboard. The desktop never comes here:
// main.ts draws this only when phone().

import type { Context, Element, KeyEvent } from "gpui-kit";
import { div } from "gpui-kit";
import { Editor, Input, h_flex, v_flex } from "gpui-base";
import { home, settings, theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { actionBar, barButton, chipRow, density, field, heldMenu, sheetHead } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { basename, dirname, tilde } from "./logic.ts";
import { counts } from "./lsp-replies.ts";
import { tabLabels } from "./tabs.ts";
import { closeCard } from "./card.ts";
import { closeFind, goLine, search } from "./find.ts";
import { lookAct, lookView } from "./drawn-tabs.ts";
import { bodyView, exLine, keepMine, keysStrip, takeTheirs, whichView } from "./pane-lines.ts";
import { nowMs } from "./fx.ts";
import { zoom } from "./pane-kit.ts";
import { moreItems, mdItems, tabItems } from "./phone-acts.ts";
import type { Asked } from "./phone-sheets.ts";
import { askSheet, cardSheet, confirmSheet, problemItems } from "./phone-sheets.ts";
import type { default as EditorPane } from "./main.ts";

/** The code's size on a phone (the checklist's 12.5 px). */
export const CODE_PX = 12.5;

/** A menu the phone opened (⋯, the tab's, the problems, format): its id, its first line, its entries. */
export interface Held {
  readonly id: string;
  readonly title: string;
  readonly items: readonly HeldItem[];
}

/** What the phone keeps beside the pane's state: the held menu, its own question. */
export class Touch {
  held: Held | null = null;
  asked: Asked | null = null;
}

const touches = new WeakMap<EditorPane, Touch>();

/** The phone's state of pane `ed` (made on first use). */
export function touchOf(ed: EditorPane): Touch {
  const known = touches.get(ed);

  if (known !== undefined) return known;

  const made = new Touch();

  touches.set(ed, made);

  return made;
}

/** The shown file's name in the head (the scratchpad's word for a note). */
const nameOf = (ed: EditorPane): string => (ed.scratch ? "scratchpad" : Str.isEmpty(basename(ed.path)) ? "untitled" : basename(ed.path));

/** Opens a held menu (⋯, a tab's, the problems, format). */
export function hold(ed: EditorPane, id: string, title: string, items: readonly HeldItem[]): void {
  touchOf(ed).held = { id, title: Str.slice(0, 60)(title), items };
}

/** Opens one of ⋯'s sheets: the problems, or the shown tab's menu. */
function openSheet(ed: EditorPane, which: "problems" | "tab"): void {
  if (which === "problems") hold(ed, "ep-problems", `problems · ${ed.problems.length}`, problemItems(ed));
  else hold(ed, "ep-tabmenu", nameOf(ed), tabItems(ed));
}

/** Reads the file again; over unsaved changes it asks first (they'd go). */
function reload(ed: EditorPane, cx: Context): void {
  if (!ed.dirty) return ed.command("reload", cx);

  touchOf(ed).asked = { text: `Drop your changes to ${nameOf(ed)} and read it again from disk?`, yes: "drop and read", go: (later) => ed.command("reload", later) };
}

/** The head's ⋯: every command that belongs to no button. */
export function openMore(ed: EditorPane): void {
  hold(ed, "ep-more", nameOf(ed), moreItems(ed, (which) => openSheet(ed, which), (cx) => reload(ed, cx)));
}

/** The head's second line: unsaved or deleted, the folder, the language and line:col, the problems' counts. */
function subLine(ed: EditorPane): string {
  const at = ed.editor.cursor();
  const n = counts(ed.problems);

  return Arr.join(Arr.filter([
    ed.deleted ? "deleted: save writes it again" : ed.dirty && !ed.scratch ? "● unsaved" : "",
    tilde(dirname(ed.path), home()),
    ed.look ? "" : `${ed.lang ?? "text"} ${at.line + 1}:${at.col + 1}`,
    n.error > 0 ? `✕ ${n.error}` : "",
    n.warning > 0 ? `! ${n.warning}` : "",
  ], (s) => s !== ""), " · ");
}

/** The head: the file, its line, ‹ while find or a line is open (esc), ⋯ the commands. */
function head(ed: EditorPane, t: Theme, d: Density): Element {
  return sheetHead(t, d, {
    id: "ep-head", title: nameOf(ed), sub: subLine(ed),
    art: ed.scratch ? "scratchpad" : null, plain: ed.scratch ? "notebook-pen" : null,
    back: ed.mode === null ? null : (cx) => closeFind(ed, cx),
    more: () => openMore(ed),
  });
}

/** The tabs as chips (two or more): the shown one lit; a tap shows a tab, on the shown one its menu. */
function chips(ed: EditorPane, t: Theme, d: Density): Element[] {
  const docs = ed.allDocs();

  if (docs.length < 2) return [];

  const labels = tabLabels(Arr.map(docs, (x) => x.path));
  const shown = ed.shown();

  return [chipRow(t, d, "ep-tabs", Arr.map(docs, (doc, i) => {
    const l = labels[i];
    const name = l === undefined ? basename(doc.path) : l.hint === null ? l.name : `${l.name} · ${l.hint}`;

    return {
      id: `ep-tab-${i}`, label: doc.dirty && !doc.scratch ? `${name} ●` : name, on: doc === shown,
      go: (cx: Context) => (doc === shown ? openSheet(ed, "tab") : ed.select(doc, cx)),
    };
  }))];
}

/** The text: the code editor at the phone's size (a Markdown file in its view; a drawn tab its viewer). */
function body(ed: EditorPane, t: Theme, code: string): Element {
  if (ed.keysShown) return div().relative().flex_1().min_h(0).child(keysStrip(ed, t));

  if (ed.look) return lookView(ed, t);

  if (ed.state === "error" || ed.state === "loading" || (ed.markdown && ed.view !== "text")) return bodyView(ed, t, code);

  return div().id("ep-body").relative().flex_1().min_h(0).min_w(0).pl(8)
    .when(ed.state === "missing", (el) => el.child(div().absolute().top(6).right(14).text_color(t.dim).child("new file: save creates it")))
    .child(Editor.new(ed.editor).size_full().font_family(code).text_size(CODE_PX));
}

/** Find's rows in the bar: the field and its count, replace's field, then case, previous, next, done (replace and all). */
function findRows(ed: EditorPane, t: Theme, d: Density): Element[] {
  const input = (id: string, state: typeof ed.findInput) => (state === null ? [] : [field(t, d, id, Input.new(state).w_full().text_size(d.text).text_color(t.foreground))]);
  const f = ed.find;
  const said = f.count !== 0 ? `${(f.current ?? 0) + 1} / ${f.count}` : (ed.findInput?.value() ?? "") !== "" ? "none" : "";

  const flip = (cx: Context) => {
    ed.caseSensitive = !ed.caseSensitive;

    search(ed, cx);
  };

  return [
    h_flex().gap(10).items_center().child(div().flex_1().min_w(0).children(input("ep-find-field", ed.findInput))).child(div().flex_none().text_size(d.small).text_color(t.muted).child(said)),
    ...(ed.mode === "replace" ? [...input("ep-with-field", ed.replaceInput), h_flex().gap(10)
      .child(barButton(t, d, { id: "ep-replace-one", label: "replace", grow: 1, go: (cx) => ed.replace(false, cx) }))
      .child(barButton(t, d, { id: "ep-replace-all", label: "all", grow: 1, go: (cx) => ed.replace(true, cx) }))] : []),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "ep-case", label: ed.caseSensitive ? "Aa ✓" : "Aa", grow: 1, go: flip }))
      .child(barButton(t, d, { id: "ep-prev", label: "‹ prev", grow: 1, go: (cx) => ed.step(-1, cx) }))
      .child(barButton(t, d, { id: "ep-next", label: "next ›", grow: 1, go: (cx) => ed.step(1, cx) }))
      .child(barButton(t, d, { id: "ep-find-done", label: "done", solid: true, grow: 1, go: (cx) => closeFind(ed, cx) })),
  ];
}

/** The bar's rows: a conflict's answers first; then a line to go to, find's, a drawn tab's, or find · format · undo · save. */
function barRows(ed: EditorPane, t: Theme, d: Density): Element[] {
  const conflict = ed.conflict ? [
    div().text_size(d.small).text_color(t.ansi3).child("Changed on disk while you edited it."),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "ep-theirs", label: "reload theirs", danger: true, grow: 1, go: (cx) => takeTheirs(ed, cx) }))
      .child(barButton(t, d, { id: "ep-mine", label: "keep mine", grow: 1, go: (cx) => { ed.conflict = false; keepMine(ed, cx); } })),
  ] : [];

  if (ed.mode === "line") {
    return [...conflict, ...(ed.lineInput === null ? [] : [field(t, d, "ep-line-field", Input.new(ed.lineInput).w_full().text_size(d.text).text_color(t.foreground))]), h_flex().gap(10)
      .child(barButton(t, d, { id: "ep-line-no", label: "cancel", grow: 1, go: (cx) => closeFind(ed, cx) }))
      .child(barButton(t, d, { id: "ep-line-go", label: "go", solid: true, grow: 1, go: (cx) => goLine(ed, cx) }))];
  }

  if (ed.mode !== null) return [...conflict, ...findRows(ed, t, d)];

  if (ed.look) {
    return [...conflict, h_flex().gap(10)
      .children(ed.kind === "either" ? [barButton(t, d, { id: "ep-as-text", label: "as text", grow: 1, go: (cx) => lookAct(ed, "text", cx) })] : [])
      .child(barButton(t, d, { id: "ep-close", label: "close", grow: 1, go: (cx) => lookAct(ed, "close", cx) }))];
  }

  const unsaved = ed.dirty || ed.deleted || ed.state === "missing";
  const format = ed.markdown && ed.view !== "preview";

  return [...conflict, h_flex().gap(10)
    .child(barButton(t, d, { id: "ep-find", label: "find", grow: 1, go: (cx) => ed.command("find", cx) }))
    .children(format ? [barButton(t, d, { id: "ep-format", label: "format", grow: 1, go: () => hold(ed, "ep-md", "format", mdItems(ed)) })] : [])
    .child(barButton(t, d, { id: "ep-undo", label: "undo", grow: 1, go: () => ed.editor.undo() }))
    .children(ed.scratch ? [] : [barButton(t, d, { id: "ep-save", label: "save", solid: unsaved, grow: 1, go: (cx) => ed.save(cx) })])];
}

/** What the pane said lately (saved, reloaded, an error), as the desktop's bar says it: four seconds. */
function saidLine(ed: EditorPane, t: Theme, d: Density): Element[] {
  const msg = ed.message !== null && nowMs() - ed.message.at < 4000 ? ed.message : null;

  return msg === null ? [] : [div().id("ep-said").flex_none().px(d.gutter).py(6).text_size(d.small).text_color(msg.bad ? t.ansi1 : t.ansi2).truncate().child(msg.text)];
}

/** Esc from a hardware keyboard: the held menu, the card, then find (the desktop's frame's order). */
function escape(ed: EditorPane, e: KeyEvent, cx: Context): void {
  if (e.key !== "escape") return;

  const touch = touchOf(ed);

  if (touch.held !== null || touch.asked !== null) {
    touch.held = null;
    touch.asked = null;
  } else if (ed.card !== null) closeCard(ed, cx);
  else if (ed.mode !== null) closeFind(ed, cx);
  else return;

  cx.stop_propagation();
  cx.notify();
}

/** What lies over the sheet: the close question, the phone's own, the card, a held menu. */
function over(ed: EditorPane, t: Theme, d: Density): Element | null {
  const touch = touchOf(ed);
  const room = { width: ed.size.width / zoom(), height: ed.size.height / zoom() };
  const asked = touch.asked;
  const held = touch.held;

  if (ed.asking !== null) return askSheet(ed, t, d);

  if (asked !== null) return confirmSheet(t, d, asked, () => { touch.asked = null; });

  if (held !== null) return heldMenu(t, d, { id: held.id, title: held.title, items: held.items, close: () => { touch.held = null; } }, room);

  return cardSheet(ed, t, d, room.height);
}

/** The whole sheet: head, chips, a keyboard's ex line, the text, what was said, the bar; a sheet or menu over it. */
export function phoneEditor(ed: EditorPane): Element {
  const t = theme();
  const d = density();
  const code = settings().font_family || "JetBrains Mono";
  const vimKeys = ed.vimOn();

  const root = v_flex().id("editor-phone").relative().size_full().bg(t.background).text_color(t.foreground).text_size(CODE_PX)
    .on_size_change((size, cx) => {
      ed.size = size;
      cx.notify();
    })
    .on_key_down((e, cx) => escape(ed, e, cx))
    .child(head(ed, t, d))
    .children(chips(ed, t, d))
    .children(vimKeys && ed.vim.ex !== null ? [exLine(ed, t, code)] : [])
    .child(body(ed, t, code))
    .children(saidLine(ed, t, d))
    .child(actionBar(t, d, "ep-bar", barRows(ed, t, d)))
    .children(vimKeys && Arr.isReadonlyArrayNonEmpty(ed.which ?? []) ? [whichView(ed, t)] : []);

  const top = over(ed, t, d);

  return top === null ? root : root.child(top);
}
