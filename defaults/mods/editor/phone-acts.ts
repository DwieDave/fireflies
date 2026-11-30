// What a finger reaches on a phone (docs/touch-mods.md): every command a key
// reaches in the editor (keys.json's mod:editor, the leader's map, the editor's
// own undo and redo, a drawn tab's keys, the tab menu's, the Markdown
// commands, the scratchpad's more menu, the close question) is in one of the
// places a phone has. The action bar holds the screen's main acts (find,
// format, undo, save; find's own while it's open); the head's ⋯ what belongs to
// no row (the views, go to a line, the server's answers, wrap, vim, read
// again, copy the path); its sheets the tab's menu, the problems and the
// Markdown commands; the chips step the tabs; and what a finger does without
// a control is said in words. scripts/editor-touch.test.ts walks the tables:
// no command is left without a place.

import type { Context } from "gpui-kit";
import type { HeldItem } from "@fireflies/look";
import { Array as Arr, Record as Rec, String as Str } from "effect";
import { COMMANDS, LEVELS } from "./mdedit.ts";
import { MD_IMAGE, mdEntry, runMdCommand } from "./md-pane.ts";
import type { LookAct, MenuAct } from "./tabs.ts";
import { tabMenuItems } from "./tabs.ts";
import { tabMenuAct } from "./tab-menu.ts";
import { counts } from "./lsp-replies.ts";
import { lookAct } from "./drawn-tabs.ts";
import { setWrap } from "./pane-vim.ts";
import type { EditorView } from "@fireflies/editor-route";
import type { default as EditorPane } from "./main.ts";

/** Where a command is on a phone: the bar (its button's id), ⋯ (its entry's id), a sheet (the sheet's
 *  id and its entry's), the chips, or a finger's own way (its words). */
export type Place =
  | { readonly where: "bar"; readonly id: string }
  | { readonly where: "more"; readonly id: string }
  | { readonly where: "sheet"; readonly sheet: string; readonly id: string }
  | { readonly where: "chips" }
  | { readonly where: "finger"; readonly how: string };

const bar = (id: string): Place => ({ where: "bar", id });
const more = (id: string): Place => ({ where: "more", id: `ep-x-${id}` });
const sheet = (s: string, id: string): Place => ({ where: "sheet", sheet: s, id });
const chips: Place = { where: "chips" };
const finger = (how: string): Place => ({ where: "finger", how });

const PANES = finger("panes are the desktop's");

/** The Markdown commands by name (mdedit's, the headings, the pictures): the format sheet's entries. */
export const MD_NAMES: readonly string[] = [...Arr.map(LEVELS.slice(0, 4), (l) => `heading-${l}`), ...Rec.keys(COMMANDS), ...MD_IMAGE.keys()];

/** Each command (by its name in pane-commands.ts and the leader's map), and where a finger finds it. */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["save", bar("ep-save")], ["find", bar("ep-find")], ["undo", bar("ep-undo")], ["md-menu", bar("ep-format")],
  ["replace", more("replace")], ["line", more("line")], ["problems", more("problems")],
  ["next-problem", sheet("ep-problems", "ep-pr-0")], ["prev-problem", sheet("ep-problems", "ep-pr-0")],
  ["hover", more("hover")], ["hover-more", sheet("ep-card", "ep-card-more")], ["hover-less", sheet("ep-card", "ep-card-less")],
  ["definition", more("definition")], ["references", more("references")], ["format", more("format")], ["redo", more("redo")],
  ["reload", more("reload")], ["vim", more("vim")], ["wrap", more("wrap")], ["copy-path", more("copy-path")],
  ["preview", more("view-preview")], ["preview-rendered", more("view-rendered")], ["preview-split", more("view-split")],
  ["preview-only", more("view-preview")], ["preview-text", more("view-text")], ["more", finger("⋯ holds a scratchpad's more menu")],
  ["tab-menu", more("tab")], ["close-tab", sheet("ep-tabmenu", "ep-tab-close")], ["close-others", sheet("ep-tabmenu", "ep-tab-close-others")],
  ["move-tab-left", sheet("ep-tabmenu", "ep-tab-move-left")], ["move-tab-right", sheet("ep-tabmenu", "ep-tab-move-right")],
  ["next-tab", chips], ["prev-tab", chips], ["tabs", chips],
  ["pop-out", PANES], ["pop-out-tab", PANES], ["pop-in", PANES], ["look-pane", PANES],
  ["look-text", bar("ep-as-text")], ["look-system", more("system")], ["look-close", bar("ep-close")], ["look-scroll", finger("scroll the drawn file")],
  ["keys", finger("no keys to list by finger")], ["quit", finger("the app's sheet: swipe down")],
  ["picker", finger("the app's files and finder sheets")], ["grep", finger("the app's files and finder sheets")], ["files-pane", finger("the app's files and finder sheets")],
  ["code-action", finger("not built yet (the desktop says so too)")], ["rename", finger("not built yet (the desktop says so too)")],
  ["ask-save", sheet("ep-ask", "ep-ask-save")], ["ask-discard", sheet("ep-ask", "ep-ask-discard")], ["ask-keep", sheet("ep-ask", "ep-ask-keep")],
  ["conflict-reload", bar("ep-theirs")], ["conflict-keep", bar("ep-mine")],
  ...Arr.map(MD_NAMES, (n): [string, Place] => [`md-${n}`, sheet("ep-md", `ep-md-${n}`)]),
]);

/** A drawn tab's key's act as a command of PLACES. */
export const LOOK_COMMAND: Readonly<Record<LookAct, string>> = {
  "prev-tab": "prev-tab", "next-tab": "next-tab", "move-tab-right": "move-tab-right", "move-tab-left": "move-tab-left",
  down: "look-scroll", up: "look-scroll", text: "look-text", pane: "look-pane", system: "look-system", copy: "copy-path", close: "look-close", keys: "keys",
};

/** The tab menu's act as a command of PLACES. */
export const MENU_COMMAND: Readonly<Record<MenuAct, string>> = {
  "pop-out": "pop-out", "pop-out-tab": "pop-out-tab", "pop-in": "pop-in", "move-left": "move-tab-left", "move-right": "move-tab-right",
  "copy-path": "copy-path", close: "close-tab", "close-others": "close-others",
};

/** The acts a phone leaves out of the tab menu (panes are the desktop's). */
const DESKTOP_ACTS: ReadonlySet<MenuAct> = new Set<MenuAct>(["pop-out", "pop-out-tab", "pop-in"]);

/** The shown tab's menu as a sheet's entries: the desktop's, without the panes. */
export function tabItems(ed: EditorPane): HeldItem[] {
  const d = ed.shown();
  const items = tabMenuItems({ count: ed.docs.length, index: ed.docs.indexOf(d), scratch: d.scratch });

  return Arr.map(Arr.filter(items, (it) => !DESKTOP_ACTS.has(it.act)), (it): HeldItem => ({
    id: `ep-tab-${it.act}`, label: it.label, danger: it.act === "close" && d.dirty, go: (cx) => tabMenuAct(ed, it.act, cx),
  }));
}

const VIEW_WORDS: readonly (readonly [EditorView, string])[] = [["rendered", "rendered"], ["split", "split with the preview"], ["preview", "preview only"], ["text", "text only"]];

/** The views of a Markdown tab, the shown one said. */
function viewItems(ed: EditorPane): HeldItem[] {
  if (!ed.markdown || ed.look) return [];

  return Arr.map(VIEW_WORDS, ([view, label]): HeldItem => ({
    id: `ep-x-view-${view}`, label: `view: ${label}`, sub: ed.view === view ? "shown" : null, go: (cx) => ed.setView(view, cx),
  }));
}

/** What the head's ⋯ holds: the problems, the tab's menu, the views, find and replace, a line, the
 *  server's answers, redo, wrap, vim, read again, the system's app (a drawn tab), copy the path.
 *  `open`: the sheets it leads to (problems, the tab's menu); `reload`: read again (asks over edits). */
export function moreItems(ed: EditorPane, open: (sheet: "problems" | "tab", cx: Context) => void, reload: (cx: Context) => void): HeldItem[] {
  const item = (id: string, label: string, go: (cx: Context) => void, sub: string | null = null): HeldItem => ({ id: `ep-x-${id}`, label, sub, go });
  const c = (name: string) => (cx: Context) => ed.command(name, cx);
  const v = (name: string) => (cx: Context) => ed.vimCommand(name, cx);
  const n = counts(ed.problems);
  const many = (k: number, word: string): string => (k === 0 ? "" : `${k} ${word}${k === 1 ? "" : "s"}`);
  const said = Arr.join(Arr.filter([many(n.error, "error"), many(n.warning, "warning")], (s) => s !== ""), ", ");
  const text = !ed.look;

  return [
    ...(ed.problems.length > 0 ? [item("problems", "problems", (cx) => open("problems", cx), said === "" ? `${ed.problems.length}` : said)] : []),
    item("tab", "this tab: move, copy its path, close", (cx) => open("tab", cx)),
    ...viewItems(ed),
    ...(ed.kind === "either" ? [item("drawn", ed.look ? "as text" : "drawn", c("preview"))] : []),
    ...(text ? [
      item("replace", "find and replace", c("replace")), item("line", "go to a line", c("line")),
      item("hover", "what's under the caret", c("hover")), item("definition", "go to the definition", c("definition")),
      item("references", "references", v("references")), item("format", "format the file", v("format")),
      item("redo", "redo", () => ed.editor.redo()),
      item("wrap", "word wrap", (cx) => setWrap(ed, null, cx), ed.softWrap ? "on" : "off"),
      item("vim", "vim keys (a keyboard's)", c("vim"), ed.vimOn() ? "on" : "off"),
      item("reload", "read again from disk", reload, ed.dirty ? "asks: your changes go" : null),
    ] : [item("system", "open in the system's app", (cx) => lookAct(ed, "system", cx))]),
    item("copy-path", "copy its path", c("copy-path")),
  ];
}

/** The Markdown commands as the format sheet's entries (their words, what they write). */
export function mdItems(ed: EditorPane): HeldItem[] {
  return Arr.map(MD_NAMES, (name): HeldItem => {
    const level = /^heading-(\d)$/.exec(name)?.[1] ?? null;
    const info = mdEntry(name);
    const label = level !== null ? (level === "0" ? "text" : `heading ${level}`) : info?.[0] ?? name;
    const mark = level !== null ? (level === "0" ? "¶" : Str.repeat(Number(level))("#")) : info?.[2] ?? null;

    return { id: `ep-md-${name}`, label: Str.toLowerCase(label), sub: mark, go: (cx) => runMdCommand(ed, name, cx) };
  });
}
