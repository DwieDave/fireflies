// The editor pane's tabs (main.ts): a tab made for a file, shown, opened,
// stepped and moved; popped out into a pane of its own and back; closed
// (asking about unsaved changes); what the pane keeps and tells others.

import type EditorPane from "./main.ts";
import type { EditorView } from "@fireflies/editor-route";
import { editorPaths, isScratchpad, LAST_KEY, OPEN_KEY, PATHS_KEY } from "@fireflies/editor-route";
import { readShared, writeShared, writeSharedMap } from "./guard.ts";
import { basename, languageSettings, syntaxColors, uri } from "./logic.ts";
import { MarkdownDoc } from "@fireflies/markdown";
import { Rendered } from "./rendered.ts";
import { AutosaveFx, isNote } from "@fireflies/scratch";
import type { Handover } from "./tabs.ts";
import { afterClose, drawnAfter, handover, HANDOVER_KEY, handoverFor, keptTabs, keptTabsText, moved, placeTab, startsDrawn, stepTab, tabKind, unsavedNote } from "./tabs.ts";
import { CARET } from "./vim.ts";
import { EditorState } from "gpui-base";
import type { Context } from "gpui-kit";
import { appHome, languageOf, panes, run, setShared, settings, setUnsaved, shared, theme } from "herdr";
// Read off the module when used: test stand-ins for herdr needn't know it.
import * as herdr from "herdr";
import type { Answer, Doc, Go } from "./pane-kit.ts";
import { MOD, paneProps, selectionColor, serverId, whereArgs } from "./pane-kit.ts";
import { mountViewer, setDrawn, syncViewer } from "./drawn-tabs.ts";
import { autosaveWrite, focusText, renderedHost } from "./md-pane.ts";
import { pasteImageBlock } from "./preview-pane.ts";
import { Array as Arr, Clock, Effect, Option, Random, String as Str } from "effect";
import { lspNotify, lspRelease } from "./lsp-client.ts";
import { saveDoc, stopRuns } from "./file-io.ts";
import { afterThis, nowMs, runtime } from "./fx.ts";

/** A frame: a scroll the preview drove is drawn once it's laid out. */
const FRAME = "16 millis";

/** A new editor pane's slot (its shared records' key). */
export const newSlot = (): string => runtime.now(Effect.map(Effect.all([Clock.currentTimeMillis, Random.nextIntBetween(0, 36 ** 6)], { concurrency: 1 }), ([at, salt]) => `ed-${at.toString(36)}-${Str.padStart(6, "0")(salt.toString(36))}`));

/** A file's record: its own code editor (text, undo, caret, scroll,
 *  folds), what's on disk, unsaved changes, its server document, problems
 *  and Markdown preview. Read when first shown (`state` "unloaded" till then). */
export function newDoc(ed: EditorPane, path: string, { look = false, view = null, hand = null }: { readonly look?: boolean; readonly view?: EditorView | null; readonly hand?: Handover | null } = {}): Doc {
  const lang = languageOf(path) ?? "text";
  const opts = languageSettings(settings().editor, lang);
  const t = theme();
  const markdown = lang === "markdown";
  const kind = tabKind(path);
  // Word wrap in this tab: the language's soft_wrap until cmd-k z / space u w
  // / :set wrap / the bar's chip switch it (this tab only, not written to settings).
  const softWrap = Boolean(opts.soft_wrap);

  const editor = EditorState.new({
    language: lang,
    value: "",
    font_family: settings().font_family || "JetBrains Mono",
    font_size: 13,
    line_numbers: true,
    folding: true,
    soft_wrap: softWrap,
    syntax: ed.colors ?? syntaxColors(t),
    // The theme's selection is moonfly's border tone, hard to see on its
    // background: moonfly blue at 40% stands out and keeps text readable.
    selection: selectionColor(t),
  });

  const d: Doc = {
    path,
    firstPath: path,
    lang,
    opts,
    openedAt: nowMs(),
    deleted: false,
    saved: null,
    state: "unloaded",
    error: null,
    dirty: false,
    conflict: false,
    problems: [],
    server: null,
    version: 1,
    sent: null,
    progress: new Map(),
    hovers: new Map(),
    text: "",
    find: { count: 0, current: null },
    searchMark: null,
    markdown,
    preview: new MarkdownDoc("pv"),
    images: new Map(),
    // Markdown takes the view asked for, else the pane's (rendered, split, preview, text: its last pick).
    view: markdown && view !== null ? view : ed.defaultView,
    driver: "editor",
    previewDrove: 0,
    previewDue: false,
    previewStale: false,
    flushDue: false,
    lastWork: 0,
    watched: false,
    kind,
    look: startsDrawn(path, { look, view }),
    softWrap,
    editor,
    rendered: null,
    scratch: isNote(path, appHome()),
    autosave: null,
    saveState: "saved",
    writing: null,
    hand: null,
    go: null,
    gone: false,
  };

  wireDoc(ed, d, hand);

  return d;
}

/** A new tab's editor set up: what a handed-over tab had, its indent and wrap, its keys and
 *  events (vim, changes, a pasted picture, hover, blur, scroll), the rendered view of a
 *  Markdown file, a scratchpad's autosave. */
function wireDoc(ed: EditorPane, d: Doc, hand: Handover | null): void {
  const editor = d.editor;
  const opts = d.opts;

  // Handed over from another editor: its view and drawn state now, its text, caret and scroll once read (load).
  if (hand !== null) {
    if (d.markdown && hand.view !== null) d.view = hand.view;

    if (d.kind === "either") d.look = hand.look;

    d.hand = hand;
  }

  editor.set_tab_size(opts.tab_size, opts.insert_spaces === false);

  if (d.hand !== null && d.hand.wrap !== d.softWrap) {
    d.softWrap = d.hand.wrap;
    editor.set_soft_wrap(d.softWrap);
  }

  editor.on("key", (e, cx) => ed.vimKey(e, cx));
  editor.set_cursor_shape(ed.vimOn() ? CARET.normal : "bar");
  editor.on("change", (_e, cx) => ed.changed(cx, d));
  // A paste the editor found no text in (a screenshot): a Markdown file takes it as an image block.
  editor.on("paste_other", () => {
    if (d.markdown && d === ed.cur) ed.fx?.run(pasteImageBlock(ed));
  });
  editor.on("hover", (e, cx) => {
    if (d === ed.cur) ed.hovered(e, cx);
  });
  // The editor losing the keyboard closes the card (and watchFocus, while
  // one is open: the editor's blur doesn't reach mods every time).
  editor.on("blur", (_e, cx) => ed.closeCard(cx));

  // Markdown: the rendered view's block editor (rendered.ts); a scratchpad
  // note (scratch.ts) opens rendered and saves itself as it's typed.
  if (d.markdown) d.rendered = new Rendered(d, renderedHost(ed));

  if (d.scratch) {
    d.view = "rendered";
    d.saveState = "saved";
    d.autosave = new AutosaveFx({
      write: autosaveWrite(ed, d),
      onState: (st) => {
        d.saveState = st;
        ed.acx?.notify();
      },
    });
  }

  editor.on("scroll", (_e, cx) => {
    if (d !== ed.cur) return;

    // The card stays at its word: drawn again where the word went (and once
    // more a frame later, when the scrolled text has been laid out).
    if (ed.card !== null) {
      cx.notify();
      ed.fx?.run(Effect.sleep(FRAME), { key: "redraw-frame" });
    }

    if (nowMs() - d.previewDrove < 150) return;

    d.driver = "editor";

    if (d.markdown && d.view === "split") cx.notify();
  });
}

/** Shows tab `d`: the card, find line and vim's pending keys go; read the
 *  first time; `go` { line, col } (one-based) puts the caret there. */
export function select(ed: EditorPane, d: Doc, cx: Context, go: Go | null = null, first = false): void {
  if (d !== ed.cur || first) {
    if (!first) {
      ed.closeCard(cx);

      if (ed.mode === "find" || ed.mode === "replace") ed.editor.find_close();

      ed.mode = null;
      ed.asking = null;
      ed.keysShown = false;
      // A tab's menu belongs to the tab it opened on: another one shown closes it.
      ed.tabMenu = null;
    }

    ed.cur = d;
    ed.vimSettled(ed.vimOn());
  }

  ed.vim.indent = d.opts.insert_spaces === false ? "\t" : Str.repeat(d.opts.tab_size)(" ");

  if (d.look) mountViewer(ed, cx);

  syncViewer(ed);

  if (d.look) {
    // Drawn: the viewer reads it; its folder's changes draw it again (load).
    if (!d.watched && (ed.on === null || ed.on === "") && d.path !== "") {
      d.watched = true;
      ed.watch(cx, d);
    }
  } else if (d.state === "unloaded") {
    d.state = "loading";
    ed.load(cx, go, false, d);

    if ((ed.on === null || ed.on === "") && d.path !== "") ed.watch(cx, d);
  } else if (go !== null && d.state !== "loading") ed.goto(go.line - 1, (go.col ?? 1) - 1, cx);
  else if (go !== null) d.go = go;

  ed.title();
  keepTabs(ed);

  if (!first || d.look) {
    if (d.look) ed.fx?.run(Effect.andThen(afterThis, Effect.sync(() => ed.lookHandle?.focus())), { key: "focus", redraw: false });
    else if (d.markdown && d.view === "preview") ed.fx?.run(Effect.andThen(afterThis, Effect.sync(() => ed.previewHandle?.focus())), { key: "focus", redraw: false });
    else if (d.markdown && d.view === "rendered" && d.state !== "loading") {
      d.rendered?.open(cx);
      focusText(ed);
    } else focusText(ed);
  }

  cx.notify();
}

/** Opens `path` here as a tab (the one showing it, if open) and shows it;
 *  `line` / `col` one-based; `view` a Markdown file's view, or "preview" /
 *  "text" for a table, patch or SVG (drawn or as text); `look`: opened to be
 *  looked at (a new tab of a picture or table starts drawn). */
export function openFile(ed: EditorPane, path: string, cx: Context, { line = null, col = null, view = null, look = false }: { readonly line?: number | null; readonly col?: number | null; readonly view?: EditorView | null; readonly look?: boolean } = {}): void {
  if (path === "") return;

  // A scratchpad's pane is the note's own: other files open in an editor beside it.
  if (ed.docs.length > 0 && Arr.every(ed.docs, (d) => d.scratch) && !isNote(path, appHome())) {
    const me = ownPane(ed);

    const where = whereArgs(me?.pane, null);

    run("editor.open", (line !== null && line !== 0) ? { path, line, col: col ?? 1, ...where } : { path, ...where });

    return;
  }

  const at = placeTab(
    Arr.map(ed.docs, (d) => d.path),
    ed.docs.indexOf(ed.shown()),
    path,
  );

  if (at.added) ed.docs.splice(at.index, 0, newDoc(ed, path, { look, view, hand: handoverFor(readShared(shared, HANDOVER_KEY, null), ed.slot, path, nowMs()) }));

  const d = ed.docs[at.index];

  if (d === undefined) return;

  if (!at.added) {
    if (view !== null && d.markdown) d.view = view;

    const drawn = drawnAfter(path, { view });

    if (drawn !== null && drawn !== d.look) setDrawn(ed, d, drawn, cx, false);
  }

  select(ed, d, cx, line !== null && line !== undefined && line !== 0 && !d.look ? { line, col: col ?? 1 } : null);
  publish(ed);
}

/** Tab `d` into a new editor pane of its own: beside this one (`where`
 *  "beside"), or in a new tab of the window ("tab"); what it had goes with
 *  it (handover) and it leaves this strip without asking (its unsaved text
 *  went too). The last tab popping out closes this pane. */
export function popOut(ed: EditorPane, cx: Context, d: Doc | null = ed.cur, where: "beside" | "tab" = "beside"): void {
  if (d === null) return;

  if (d.scratch) return ed.say("the scratchpad is a pane of its own");

  const me = ownPane(ed);
  const slot = newSlot();

  writeShared(setShared, HANDOVER_KEY, handover(d, slot, nowMs()));

  const paneProps = (ed.on !== null && ed.on !== "") ? { path: d.path, slot, popped: true, on: ed.on } : { path: d.path, slot, popped: true };

  if (where === "tab" || me === null) run("tab.new", { mod: MOD, props: paneProps, name: basename(d.path) });
  else run("pane.split", { direction: "auto", pane: me.pane, mod: MOD, props: paneProps });

  leave(ed, cx, d);
}

/** The shown tab into another editor of this window's tab, as a tab there
 *  (the one that last had the keyboard, else the first): what it had goes
 *  with it; this pane closes when it was its last tab. */
export function popIn(ed: EditorPane, cx: Context, d: Doc | null = ed.cur): void {
  if (d === null || d.scratch) return;

  const target = otherEditor(ed);

  if (target === null) return ed.say("no other editor in this tab");

  writeShared(setShared, HANDOVER_KEY, handover(d, target.slot, nowMs()));
  writeShared(setShared, OPEN_KEY, { slot: target.slot, path: d.path, n: (readShared(shared, OPEN_KEY, null)?.n ?? 0) + 1, at: nowMs() });
  run("pane.focus", { pane: target.pane });
  leave(ed, cx, d);
}

/** Another editor in this pane's window tab (not a scratchpad's), for popIn: its pane and slot. */
export function otherEditor(ed: EditorPane): { readonly pane: string; readonly slot: string } | null {
  const me = ownPane(ed);

  if (me === null) return null;

  const eds = Arr.flatMap(panes(), (p) => {
    const pp = paneProps(p);

    const slot = pp.slot ?? "";

    return p.mod === MOD && p.tab === me.tab && p.pane !== me.pane && !p.parked && slot !== "" && (pp.on ?? null) === ed.on && !isScratchpad(p) ? [{ pane: p.pane, slot }] : [];
  });

  const last = readShared(shared, LAST_KEY, null);

  return Option.getOrElse(Arr.findFirst(eds, (p) => p.slot === last), () => eds[0] ?? null);
}

/** Tab `d` goes from here without asking: it lives on elsewhere. */
export function leave(ed: EditorPane, cx: Context, d: Doc): void {
  d.dirty = false;
  closeTab(ed, cx, d, true);
}

/** The next (1) or previous (-1) tab. */
export function stepShownTab(ed: EditorPane, dir: number, cx: Context): void {
  if (ed.docs.length < 2) return ed.say("one tab");

  const next = ed.docs[stepTab(ed.docs.length, ed.docs.indexOf(ed.shown()), dir)];

  if (next !== undefined) select(ed, next, cx);
}

/** Moves tab `from` to index `to` (a drag's drop, ]B / [B, :tabm): the
 *  order is kept for a restart and told to the routing (shared PATHS). */
export function moveTab(ed: EditorPane, from: number, toIndex: number | null, cx: Context | null = null): void {
  const n = ed.docs.length;

  if (from < 0 || from >= n || toIndex === null) return;

  const to = Math.max(0, Math.min(n - 1, toIndex));

  if (to === from) return;

  ed.docs = moved(ed.docs, from, to);
  keepTabs(ed);
  publish(ed);
  cx?.notify();
}

/** The shown tab one place right (1) or left (-1); `:tabm`'s "N", "+N",
 *  "-N" or "$" (the end) as `spec`. */
export function stepMove(ed: EditorPane, dir: number, cx: Context, spec: string | null = null): void {
  const n = ed.docs.length;
  const i = ed.docs.indexOf(ed.shown());

  if (n < 2) return ed.say("one tab");

  const to = spec === null ? i + dir : spec === "$" ? n - 1 : /^[+-]/.test(spec) ? i + Number(spec) : Number(spec);

  if (!(to >= 0 && to < n)) return ed.say(dir < 0 || Str.startsWith("-")((spec ?? "")) ? "the first tab" : "the last tab");

  moveTab(ed, i, to, cx);
}

/** Closes tab `d` (the shown one by default): with unsaved changes it
 *  asks first (the question's line: save, discard, keep), unless
 *  `confirmed`. The last tab closes the pane. */
export function closeTab(ed: EditorPane, cx: Context, d: Doc | null = ed.cur, confirmed = false): void {
  if (d === null) return;

  if (d.dirty && !confirmed) {
    if (d !== ed.cur) select(ed, d, cx);

    ed.asking = { doc: d, at: "save" };
    cx.notify();

    return;
  }

  ed.asking = null;

  if (d.autosave !== null) ed.fx?.run(d.autosave.flush);

  if (ed.docs.length <= 1) {
    d.dirty = false;
    noteUnsaved(ed);

    const me = ownPane(ed);

    run("pane.close", { ...whereArgs(me?.pane, null), confirmed: true });

    return;
  }

  const i = ed.docs.indexOf(d);
  const next = afterClose(ed.docs.length, ed.docs.indexOf(ed.shown()), i);

  releaseDoc(ed, d);
  ed.docs.splice(i, 1);

  const show = (next === null ? undefined : ed.docs[next]) ?? ed.docs[0];

  if (show !== undefined && (show !== ed.cur || d === ed.cur)) select(ed, show, cx);

  noteUnsaved(ed);
  ed.title();
  keepTabs(ed);
  publish(ed);
  cx.notify();
}

/** The question on closing an edited tab: save and close, discard, or keep it open. */
export function answerClose(ed: EditorPane, choice: Answer, cx: Context): void {
  const a = ed.asking;

  if (a === null) return;

  ed.asking = null;

  if (choice === "keep") {
    ed.editor.focus();
    cx.notify();

    return;
  }

  if (choice === "discard") return closeTab(ed, cx, a.doc, true);

  // Save, then close if it was written.
  ed.fx?.run(Effect.andThen(saveDoc(ed, a.doc), Effect.sync(() => {
    if (!a.doc.dirty && ed.acx !== null) closeTab(ed, ed.acx, a.doc, true);
  })));
}

/** A tab going: its server document closes, the server is let go when no
 *  other tab uses it, its folder watch ends. */
export function releaseDoc(ed: EditorPane, d: Doc): void {
  d.gone = true;
  stopRuns(ed, d);

  const id = serverId(d.server);

  if (id === null) return;

  lspNotify(id, "textDocument/didClose", { textDocument: { uri: uri(d.path) } });

  if (!Arr.some(ed.allDocs(), (x) => x !== d && serverId(x.server) === id)) {
    lspRelease(id);
    ed.listening.delete(id);
  }
}

/** This copy's own pane (found by its slot). */
export function ownPane(ed: EditorPane): { readonly pane: string; readonly tab: string } | null {
  return Option.getOrNull(Arr.findFirst(panes(), (p) => p.mod === MOD && paneProps(p).slot === ed.slot));
}

/** Whether the app has this pane focused, so the keyboard is meant for it. A copy out of sight
 *  (a pane pinned to the shelf, loaded parked; another editor on the same note) never takes
 *  the keyboard from the pane being typed in. Its own pane not found: true (as before). */
export function focusedHere(ed: EditorPane): boolean {
  const me = ownPane(ed);

  if (me === null) return true;

  let f: ReturnType<typeof herdr.focused> = null;

  try {
    f = herdr.focused();
  } catch {
    return true;
  }

  return f === null || f.pane === null ? true : f.pane === me.pane;
}

/** The tabs as kept for a restart (localStorage). */
export function keepTabs(ed: EditorPane): void {
  if (ed.docs.length === 0) return;

  try {
    Option.map(keptTabsText(keptTabs(Arr.map(ed.docs, (d) => d.path), ed.docs.indexOf(ed.shown()))), (text) => localStorage.setItem("tabs", text));
  } catch {
    /* a nicety */
  }
}

/** Every file here, for the files pane, the picker and the app's
 *  editor.open to find the editor holding one (shared PATHS by slot). */
export function publish(ed: EditorPane): void {
  const slot = ed.slot;

  if ((slot === null || slot === "")) return;

  const live = new Set(Arr.flatMap(panes(), (p) => {
    const s = paneProps(p).slot;

    return p.mod === MOD && s !== undefined && s !== "" ? [s] : [];
  }));

  const was = editorPaths(shared);
  const mine = Arr.map(ed.allDocs(), (d) => d.path);

  const known = was.get(slot);
  const same = known !== undefined && Arr.isArray(known) && known.length === mine.length && Arr.every(mine, (p, i) => known[i] === p);

  if (same && Arr.every([...was.keys()], (k) => live.has(k) || k === slot)) return;

  const next = new Map(Arr.filter([...was], ([k]) => live.has(k)));

  next.set(slot, mine);
  writeSharedMap(setShared, PATHS_KEY, next);
}

/** What closing the pane asks: every tab with unsaved changes, once. */
export function noteUnsaved(ed: EditorPane): void {
  setUnsaved(unsavedNote(ed.allDocs()));
}
