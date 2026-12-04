// The editor pane's commands (keys.json mod:editor, the palette): each
// name to what it does in the pane.

import type EditorPane from "./main.ts";
import type { EditorView } from "@fireflies/editor-route";
import { EditorViewSchema } from "@fireflies/editor-route";
import { dirname } from "./logic.ts";
import { join } from "@fireflies/markdown/paths";
import type { Context } from "gpui-kit";
import { cardShown, closeCard, hoverLevel, showCard } from "./card.ts";
import { toggleDrawn } from "./drawn-tabs.ts";
import { loadDoc, save } from "./file-io.ts";
import { openFind, problem } from "./find.ts";
import { definition } from "./lsp-client.ts";
import { openMdMenu, runMdCommand } from "./md-pane.ts";
import { keepMine, takeTheirs, toggleKeys } from "./pane-lines.ts";
import { closeTab, popIn, popOut, stepMove, stepShownTab } from "./pane-tabs.ts";
import { setWrap, toggleVim } from "./pane-vim.ts";
import { setView } from "./preview-pane.ts";
import { openTabMenu } from "./tab-menu.ts";
import { copyDocPath, toggleMore } from "./scratch-bar.ts";
import { Option, Schema, String as Str } from "effect";
import { decodeJsonOption } from "@fireflies/kit";

// The Markdown preview: how it shows, in the order the switch goes.
export const VIEWS: readonly EditorView[] = ["rendered", "split", "preview", "text"];

/** An `editor.open:{…}` command's argument. */
export const OpenArgSchema = Schema.Struct({
  path: Schema.optionalKey(Schema.String),
  line: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  col: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  view: Schema.optionalKey(Schema.NullOr(EditorViewSchema)),
});

const readOpenArg = decodeJsonOption(OpenArgSchema);

export function command(ed: EditorPane, c: string, cx: Context): void {
  if (c === "focus") return ed.view === "rendered" && (ed.cur?.rendered !== null && ed.cur?.rendered !== undefined) ? ed.cur.rendered.focus() : ed.editor.focus();

  if (c === "save") {
    void save(ed, cx);

    return;
  }

  if (c === "find") return openFind(ed, false);

  // A file changed on disk while edited (the bar's conflict line; on a phone the confirm a stale save asks):
  // keep mine and write it over theirs, or reload theirs.
  if (c === "keep-mine") {
    ed.conflict = false;

    return keepMine(ed, cx, () => save(ed, cx));
  }

  if (c === "reload-theirs") {
    ed.conflict = false;

    return takeTheirs(ed, cx);
  }

  // A scratchpad's more menu (scratch-bar.ts): copy its path, the view, wrap, vim.
  if (c === "more") return ed.scratch ? toggleMore(ed, cx) : ed.say("the more menu is a scratchpad's");

  // The shown file's path to the clipboard (a scratchpad's note, any file).
  if (c === "copy-path") return copyDocPath(ed, ed.shown(), cx);

  if (c === "replace") return openFind(ed, true);

  if (c === "line") {
    ed.mode = "line";
    ed.lineInput?.set_value("");

    return ed.lineInput?.focus();
  }

  if (c === "next-problem") return problem(ed, 1, cx);

  if (c === "prev-problem") return problem(ed, -1, cx);

  if (c === "problems") {
    ed.drawer = !ed.drawer;

    return;
  }

  if (c === "definition") {
    void definition(ed, cx);

    return;
  }

  // cmd-i (vim: K) opens the card at the caret, and closes an open one.
  // (A pointer's card still waiting isn't on screen: cmd-i opens the caret's then.)
  if (c === "hover") {
    if (ed.card !== null && cardShown(ed, ed.card)) return closeCard(ed, cx);

    const at = ed.editor.cursor();

    return showCard(ed, at.line, at.col, true, cx);
  }

  if (c === "hover-more") return hoverLevel(ed, 1, cx);

  if (c === "hover-less") return hoverLevel(ed, -1, cx);

  if (c === "reload") {
    ed.dirty = false;

    return loadDoc(ed, cx, null, false);
  }

  if (c === "vim") return toggleVim(ed, cx);

  if (c === "wrap") return setWrap(ed, null, cx);

  if (c === "keys") return toggleKeys(ed, !ed.keysShown);

  if (c === "preview" && ed.kind === "either") return toggleDrawn(ed, cx);

  if (c === "preview") return setView(ed, VIEWS[(VIEWS.indexOf(ed.view) + 1) % VIEWS.length] ?? "split", cx);

  if (c === "preview-split") return setView(ed, "split", cx);

  if (c === "preview-only") return setView(ed, "preview", cx);

  if (c === "preview-text") return setView(ed, "text", cx);

  if (c === "preview-rendered") return setView(ed, "rendered", cx);

  if (c === "md-menu") return openMdMenu(ed, cx);

  if (Str.startsWith("md-")(c)) return runMdCommand(ed, Str.slice(3)(c), cx);

  if (c === "next-tab") return stepShownTab(ed, 1, cx);

  if (c === "prev-tab") return stepShownTab(ed, -1, cx);

  if (c === "close-tab") return closeTab(ed, cx);

  if (c === "move-tab-left") return stepMove(ed, -1, cx);

  if (c === "move-tab-right") return stepMove(ed, 1, cx);

  if (c === "pop-out") return popOut(ed, cx);

  if (c === "pop-out-tab") return popOut(ed, cx, ed.cur, "tab");

  if (c === "pop-in") return popIn(ed, cx);

  if (c === "tab-menu") return openTabMenu(ed, cx);

  // `editor.open:{"path","line"?,"col"?,"view"?}`: a file as a tab of the focused editor.
  if (Str.startsWith("open:")(c)) {
    const arg = Option.getOrUndefined(readOpenArg(Str.slice(5)(c)));

    if (arg === undefined) return ed.say('open: needs {"path": …}', true);

    const path = arg.path ?? "";

    if (path === "") return;

    return ed.openFile(Str.startsWith("/")(path) ? path : join(dirname(ed.path), path), cx, { line: arg.line ?? null, col: arg.col ?? null, view: arg.view ?? null });
  }
}
