// The editor pane's file (main.ts): its title, loading and watching it,
// the files pane's renames, moves and deletes, a change typed, saving and
// formatting, the bar's short note.

import type EditorPane from "./main.ts";
import { fileChanges, follow as followFiles } from "@fireflies/markdown/follow";
import { basename, dirname, languageId, languageSettings, tilde, uri } from "./logic.ts";
import { noteName } from "@fireflies/scratch";
import { tabKind } from "./tabs.ts";
import type { Context } from "gpui-kit";
import { appHome, home, languageOf, openOverlay, props, setShared, settings, shared } from "herdr";
import { phone } from "@fireflies/look";
import type { Doc, Go } from "./pane-kit.ts";
import { readPaneProps, serverId, TITLES_KEY } from "./pane-kit.ts";
import { closeCard } from "./card.ts";
import { syncViewer } from "./drawn-tabs.ts";
import { didChange, docKey, lspNotify, lspRelease } from "./lsp-client.ts";
import { focusText } from "./md-pane.ts";
import { focusedHere, keepTabs, noteUnsaved, publish, select } from "./pane-tabs.ts";
import { refreshPreview } from "./preview-pane.ts";
import type { Pos } from "./keep-place.ts";
import { lineAfter, placeAfter, topAfter } from "./keep-place.ts";
import { Array as Arr, Clock, Effect, Option, Predicate, Random, Result, Schema, Stream, String as Str } from "effect";
import { Exec, Files, readShared, redraw, writeShared } from "@fireflies/kit";
import { nowMs } from "./fx.ts";
import type { EditorServices } from "./fx.ts";

// A file on another machine, or in a folder too big to watch, is read again this often.
const POLL = "4 seconds";

/** The first frame on a new text scrolls to the caret: the line is put back once that frame is drawn. */
const KEEP_TOP = "60 millis";

/** Where the files pane moved the props' file (localStorage `moved`; tabs.ts isMovedNote reads it). */
const MovedSchema = Schema.Struct({ from: Schema.String, to: Schema.String });

const movedText = Schema.encodeOption(Schema.fromJsonString(MovedSchema));

/** The pane header's name (nocturne/header.ts): the shown tab's. */
export function setTitle(ed: EditorPane): void {
  const slot = ed.slot;

  if ((slot === null || slot === "")) return;

  const name = ed.scratch ? `Scratchpad · ${noteName(ed.path)}` : basename(ed.path) + (ed.dirty ? " ●" : "");
  const all = readShared(shared, TITLES_KEY, new Map<string, string>());

  if (all.get(slot) !== name) writeShared(setShared, TITLES_KEY, new Map([...all, [slot, name]]));
}

/** Acts on the change record's entries newer than the last seen, for every
 *  tab (from a task, never a render). */
export function followChanges(ed: EditorPane, cx: Context | null = ed.acx): void {
  const list = fileChanges(shared);
  const from = ed.seenChange;
  let seen = from;

  for (const d of ed.allDocs()) {
    const r = followFiles(list, from, d.path, ed.on);

    seen = Math.max(seen, r.seen);

    if (r.path !== d.path) moveTo(ed, r.path, cx, d);

    if (r.deleted && !d.deleted) markDeleted(ed, cx, d);
  }

  ed.seenChange = seen;
  cx?.notify();
}

/** The file is at `to` now: the buffer, its edits, caret, scroll and undo
 *  stay; the name, the folder, the language and the server's document follow. */
export function moveTo(ed: EditorPane, to: string, cx: Context | null, d: Doc = ed.shown()): void {
  const from = d.path;
  const id = serverId(d.server);

  if (d.look) {
    d.path = to;
    d.deleted = false;
    d.kind = tabKind(to);

    if (d.kind === "text") {
      d.look = false;
      d.state = "unloaded";
    }

    if (d === ed.cur) {
      syncViewer(ed);

      if (!d.look && cx !== null) select(ed, d, cx, null, true);
    }

    setTitle(ed);
    keepTabs(ed);
    publish(ed);

    return;
  }

  if (id !== null) lspNotify(id, "textDocument/didClose", { textDocument: { uri: uri(from) } });

  d.path = to;
  d.deleted = false;

  const own = props();

  if (d.firstPath === Option.getOrElse(Option.flatMap(readPaneProps(own), (p) => Option.fromUndefinedOr(p.path)), () => d.firstPath)) {
    try {
      // Two strings always encode.
      Option.map(movedText({ from: d.firstPath, to }), (text) => localStorage.setItem("moved", text));
    } catch {
      /* a nicety */
    }
  }

  const lang = languageOf(to) ?? "text";

  if (lang !== d.lang) {
    // Another language: its grammar, settings and server.
    d.lang = lang;
    d.opts = languageSettings(settings().editor, lang);
    d.editor.set_language(lang);
    d.markdown = lang === "markdown";

    if (id !== null && !Arr.some(ed.allDocs(), (x) => x !== d && serverId(x.server) === id)) {
      lspRelease(id);
      ed.listening.delete(id);
    }

    d.server = null;
    ed.setProblems([], d);

    if (d.state === "ready") ed.startServer(cx, false, d);
  } else if (id !== null) {
    d.version += 1;
    d.sent = d.editor.value();
    lspNotify(id, "textDocument/didOpen", { textDocument: { uri: uri(to), languageId: languageId(lang, to), version: d.version, text: d.sent } });
  }

  if ((ed.on === null || ed.on === "") && d.state !== "unloaded") ed.watch(cx, d);

  noteUnsaved(ed);
  setTitle(ed);
  keepTabs(ed);
  publish(ed);

  if (d === ed.cur) ed.say(`moved to ${tilde(dirname(to), home())}`);
}

/** The file was deleted: the editor keeps its text and says so; a save writes it again. */
export function markDeleted(ed: EditorPane, cx: Context | null, d: Doc = ed.shown()): void {
  d.deleted = true;
  d.saved = null; // a save creates it (writeTextFile's "new file")
  d.conflict = false;
  d.dirty = d.editor.value() !== "";
  noteUnsaved(ed);
  setTitle(ed);
  cx?.notify();
}

/** Reads tab `d`'s file; `go`: the place to put the caret after. `quiet`: a
 *  poll or a change on disk, which leaves an edited buffer alone. */
export function loadDoc(ed: EditorPane, _cx: Context | null, go: Go | null, quiet: boolean, d: Doc = ed.shown()): void {
  // Drawn: the viewer reads it; a change on disk draws it again.
  if (d.look) {
    if (d === ed.cur && quiet) syncViewer(ed, { reload: ed.viewerProps.reload + 1 });

    return;
  }

  if (d.path === "") {
    d.state = "error";
    d.error = "No file given: editor.open {path}.";

    return;
  }

  ed.fx?.run(Effect.flatMap(readDoc(ed, d), (r) => Effect.sync(() => {
    if (d.gone) return;

    const cx = ed.acx;

    if (cx === null) return;

    if (quiet) return reloadFromDisk(ed, cx, d, r.text);

    showRead(ed, cx, d, r, go);
  })), { key: `load-${docKey(d)}` });
}

/** Tab `d`'s file as read: its text (null: not there), or why it can't be shown. */
interface Read {
  readonly text: string | null;
  readonly error: string | null;
}

const readDoc = (ed: EditorPane, d: Doc): Effect.Effect<Read, never, Files> => Files.use((f) => f.read(d.path, { on: ed.on })).pipe(
  Effect.map(Option.match({
    onNone: (): Read => ({ text: null, error: null }),
    onSome: (text): Read => (Str.includes("\0")(text) ? { text: null, error: "Not a text file: it holds binary data." } : { text, error: null }),
  })),
  // Too big, not allowed, the machine away: the app's reason, on the tab.
  Effect.catchTag("FileError", (e) => Effect.succeed<Read>({ text: null, error: e.message })),
);

/** What was read, in tab `d` (opened, or read again: cmd-r, "reload theirs"). */
function showRead(ed: EditorPane, cx: Context, d: Doc, { text, error }: Read, go: Go | null): void {
  if (error !== null && error !== "") {
    d.state = "error";
    d.error = error;
    cx.notify();

    return;
  }

  // Read again (cmd-r, "reload theirs"): where Developer was stays, as on a change on disk.
  const was = d.state === "ready" && d.hand === null && go === null && d.go === null && text !== null ? takePlace(d) : null;

  if (text === null) {
    d.state = "missing";
    d.saved = null;
    d.editor.set_value("");
  } else {
    d.state = "ready";
    d.saved = text;
    d.editor.set_value(text);
  }

  // Handed over with unsaved changes: that text, unsaved here too.
  const hand = d.hand;

  d.hand = null;

  if (hand?.text !== null && hand?.text !== undefined) d.editor.set_value(hand.text);

  d.text = hand?.text ?? text ?? "";

  if (d.markdown) refreshPreview(ed, cx, true, d);

  const moved = was !== null && text !== null ? putPlace(ed, d, was, text) : null;

  d.dirty = hand?.text !== null && hand?.text !== undefined && hand.text !== (d.saved ?? "");
  d.conflict = false;

  if (hand !== null) {
    d.editor.set_cursor(hand.caret.line, hand.caret.col);

    if (hand.top !== 0) d.editor.scroll_to_line(hand.top);
  }

  noteUnsaved(ed);
  setTitle(ed);

  const place = go ?? d.go;

  d.go = null;

  if (place !== null && d === ed.cur) ed.goto(place.line - 1, (place.col ?? 1) - 1, cx);

  if (d.markdown && d.view === "rendered") {
    d.rendered?.open(cx);

    if (moved !== null) d.rendered?.keepTop(moved);

    if (d === ed.cur && focusedHere(ed)) focusText(ed);
  }

  cx.notify();

  if (d.state === "ready" && d.server === null) ed.startServer(cx, false, d);
}

/** Where Developer was in tab `d` before its text is replaced (keep-place.ts): its text's
 *  lines, the line at the top of the text and of the preview, the selection. */
interface Place {
  readonly lines: readonly string[];
  readonly top: number | null;
  readonly preview: number | null;
  readonly start: Pos;
  readonly end: Pos;
}

function takePlace(d: Doc): Place {
  const s = d.editor.selection();

  return {
    lines: Str.split(d.editor.value(), "\n"),
    top: d.editor.top_line(),
    preview: d.markdown ? d.preview.lineAtY(d.preview.scrollY + 4) : null,
    start: s.start,
    end: s.end,
  };
}

/** `p` put back on the new `text` (already in the editor): the selection on the text it was
 *  on, the same lines at the top of the text and of the preview. Returns where a line of the
 *  old text is now, for the rendered view (rendered.ts keepTop). */
function putPlace(ed: EditorPane, d: Doc, p: Place, text: string): (line: number) => number {
  const now = Str.split(text, "\n");
  const a = placeAfter(p.lines, now, p.start);
  const b = placeAfter(p.lines, now, p.end);

  // With its end given the caret moves without taking the keyboard (without, set_cursor focuses the editor).
  d.editor.set_cursor(a.line, a.col, b);

  if (p.top !== null) keepTop(ed, d, topAfter(p.lines, now, p.top));

  if (p.preview !== null) d.preview.setScroll(d.preview.yOfLine(topAfter(p.lines, now, p.preview)) - 4);

  return (line) => lineAfter(p.lines, now, line);
}

/** Line `top` (fractional) at the top of tab `d`'s text. The first frame on a new text
 *  scrolls to the caret when its place in the text moved (gpui-base follows a changed
 *  selection), so the line is put back once that frame is drawn. */
function keepTop(ed: EditorPane, d: Doc, top: number): void {
  d.editor.scroll_to_line(top);

  ed.fx?.run(Effect.andThen(Effect.sleep(KEEP_TOP), Effect.sync(() => {
    if (d.gone) return;

    const now = d.editor.top_line();

    if (now !== null && Math.abs(now - top) >= 0.5) d.editor.scroll_to_line(top);
  })), { key: `keep-top-${docKey(d)}`, redraw: false });
}

/** The file read again while watched (a change on disk): our own write isn't news; an edited
 *  tab asks (it never drops what's typed); else the new text, with the same line at the top
 *  (of the text, the preview and the rendered view) and the caret and selection on the text
 *  they were on (keep-place.ts), the server told it's saved. */
function reloadFromDisk(ed: EditorPane, cx: Context, d: Doc, text: string | null): void {
  // Our own write (the autosave's, maybe read while it was under way) isn't news.
  if (text === null || text === d.saved || text === d.writing) return;

  // Edited (a scratchpad: typed but not written yet): it asks, never drops what's typed.
  if (d.dirty || (d.scratch && d.saveState !== "saved")) {
    if (text !== d.editor.value()) d.conflict = true;

    cx.notify();

    return;
  }

  const place = takePlace(d);

  d.saved = text;
  d.editor.set_value(text);
  d.text = text;

  if (d.markdown) refreshPreview(ed, cx, true, d);

  const moved = putPlace(ed, d, place, text);

  if (d.view === "rendered") {
    d.rendered?.open(cx);
    d.rendered?.keepTop(moved);
  }

  if (d === ed.cur && !d.scratch) ed.say("reloaded: it changed on disk");

  didChange(ed, cx, true, d);

  // What's in the editor is what's on disk now: saved, as far as the
  // server goes (rust-analyzer runs cargo check on a save, so an agent's
  // edit shows its errors as one of Developer's would).
  const id = serverId(d.server);

  if (id !== null) lspNotify(id, "textDocument/didSave", { textDocument: { uri: uri(d.path) }, text });

  cx.notify();
}

/** Follows tab `d`'s file on disk: its folder's changes (each batch naming it, or
 *  the folder itself: "read everything again") read it again; a folder that can't
 *  be watched (too big) is polled instead. A run of the pane, keyed by the tab: a
 *  moved file's tab watches its new folder, the old watch ends (and a closed tab's: stopRuns). */
export function watch(ed: EditorPane, _cx: Context | null, d: Doc = ed.shown()): void {
  const dir = dirname(d.path);
  const readAgain = Effect.suspend(() => (d.gone ? Effect.void : Effect.sync(() => loadDoc(ed, ed.acx, null, true, d))));
  const poll = Effect.forever(Effect.andThen(Effect.sleep(POLL), readAgain));
  const named = (changed: readonly string[]): boolean => Arr.some(changed, (p) => basename(p) === basename(d.path) || p === dir);
  const watched = Files.use((f) => Stream.runForEach(Stream.filter(f.watch(dir), named), () => readAgain));

  ed.fx?.run(Effect.catchTag(watched, "FileError", () => poll), { key: `watch-${docKey(d)}`, redraw: false });
}

/** Another machine's file: read again every few seconds (it can't be watched). */
export function pollRemote(ed: EditorPane, d: Doc): void {
  const readAgain = Effect.suspend(() => (d.gone || d.state === "unloaded" || d.state === "loading" ? Effect.void : Effect.sync(() => loadDoc(ed, ed.acx, null, true, d))));

  ed.fx?.run(Effect.forever(Effect.andThen(Effect.sleep(POLL), readAgain)), { key: `watch-${docKey(d)}`, redraw: false });
}

/** A closed tab's runs end: its watch, its read, its server's start. */
export function stopRuns(ed: EditorPane, d: Doc): void {
  for (const what of ["watch", "load", "server", "keep-top", "save"]) ed.fx?.run(Effect.void, { key: `${what}-${docKey(d)}`, redraw: false });
}

export function onChanged(ed: EditorPane, cx: Context, d: Doc = ed.shown()): void {
  d.text = d.editor.value();
  d.hovers.clear();

  // Typing closes the card.
  if (ed.card !== null && d === ed.cur) closeCard(ed, cx);

  // The preview's blocks are cut again only where they're shown (rendered draws its own):
  // a keystroke in the rendered view doesn't re-split the whole document.
  if (d.markdown && d.view !== "rendered") refreshPreview(ed, cx, false, d);
  else if (d.markdown) d.previewStale = true;

  if (d.markdown && d.view === "rendered") d.rendered?.pull(cx);

  if (d.scratch) {
    // A scratchpad saves itself: never unsaved, written a moment after the typing. Against
    // the write under way when there is one: a text back to what was on disk before it
    // (a new block left untouched) is written again.
    if (d.text !== (d.writing ?? d.saved ?? "") && d.autosave !== null) ed.fx?.run(d.autosave.touch);

    didChange(ed, cx, false, d);
    cx.notify();

    return;
  }

  const dirty = d.text !== (d.saved ?? "");

  if (dirty !== d.dirty) {
    d.dirty = dirty;
    noteUnsaved(ed);
    setTitle(ed);
  }

  didChange(ed, cx, false, d);
  cx.notify();
}

/** Saves the shown tab (cmd-s, :w): a run of the pane. */
export function save(ed: EditorPane, _cx: Context | null = null): void {
  const d = ed.shown();

  ed.fx?.run(saveDoc(ed, d), { key: `save-${docKey(d)}` });
}

/** On a phone, a stale save's question in the app's confirm dialog: yes runs editor.keep-mine. */
function askKeepMine(d: Doc): void {
  openOverlay({ mod: "confirm", kind: "dialog", props: {
    title: `${basename(d.path)} changed on disk`,
    detail: "It changed there while you edited it here. Keep yours and write it over theirs? Cancel leaves both choices in the bar.",
    command: { name: "editor.keep-mine" },
    yes: "keep mine",
  } });
}

/** Writes tab `d` (formatted first when its language says so), only over what was
 *  read: a file someone else changed since isn't overwritten, it's a conflict to
 *  settle. True when it was written. */
export const saveDoc = (ed: EditorPane, d: Doc = ed.shown()): Effect.Effect<boolean, never, EditorServices> => Effect.gen(function* () {
  if (d.state === "error" || d.state === "unloaded" || d.state === "loading") return false;

  const typed = d.editor.value();
  const formatted = d.opts.format_on_save === true && d.opts.format !== undefined ? yield* format(ed, typed, d) : null;
  const text = formatted ?? typed;
  const files = yield* Files;
  const wrote = yield* Effect.result(files.write(d.path, text, d.saved));

  if (Result.isFailure(wrote)) {
    const e = wrote.failure;

    ed.say(e.message, true);

    // Changed on disk since it was read: the bar's conflict line offers theirs or ours;
    // on a phone the app's confirm asks first (yes: mine over theirs; cancel: the bar's line).
    if (Predicate.isTagged(e, "StaleFile")) {
      d.conflict = true;

      if (phone()) askKeepMine(d);
    }

    return false;
  }

  d.saved = text;
  d.state = "ready";
  d.deleted = false;
  d.dirty = d.editor.value() !== text;
  d.conflict = false;
  noteUnsaved(ed);
  setTitle(ed);
  ed.say(d === ed.cur ? "saved" : `saved ${basename(d.path)}`);

  const id = serverId(d.server);

  if (id !== null) lspNotify(id, "textDocument/didSave", { textDocument: { uri: uri(d.path) }, text });
  else if (d.server === null) ed.startServer(ed.acx, false, d);

  yield* redraw;

  return true;
});

/** Runs settings.json's `format` on the text (it reads stdin, prints the
 *  result); puts the result in as one undoable edit. Null when it fails (said on the bar). */
export const format = (ed: EditorPane, text: string, d: Doc = ed.shown()): Effect.Effect<string | null, never, Files | Exec> => Effect.gen(function* () {
  const stamp = yield* Clock.currentTimeMillis;
  const salt = yield* Random.nextIntBetween(0, 2 ** 31);
  const tmp = `${appHome()}/cache/editor/format-${stamp}-${salt.toString(36)}`;
  const files = yield* Files;
  const exec = yield* Exec;

  yield* files.write(tmp, text, null);

  const r = yield* exec.run("sh", ["-c", 'f="$1"; shift; "$@" < "$f"', "format", tmp, ...(d.opts.format ?? [])], { cwd: dirname(d.path) });

  // The copy goes; one left behind only takes a little room in the cache.
  yield* Effect.ignore(exec.run("rm", ["-f", tmp]));

  if (r.code !== 0 || r.stdout === "") {
    ed.say(`formatter failed: ${Str.split(r.stderr, "\n")[0] ?? ""}`, true);

    return null;
  }

  if (r.stdout !== text) {
    const lines = Str.split(text, "\n");

    d.editor.edit([{ start: { line: 0, col: 0 }, end: { line: lines.length - 1, col: (lines.at(-1) ?? "").length }, text: r.stdout }]);
  }

  return r.stdout;
}).pipe(Effect.catchTags({
  FileError: (e) => Effect.sync(() => formatFailed(ed, e.message)),
  StaleFile: (e) => Effect.sync(() => formatFailed(ed, e.message)),
  ExecError: (e) => Effect.sync(() => formatFailed(ed, e.message)),
}));

const formatFailed = (ed: EditorPane, message: string): null => {
  ed.say(`formatter: ${message}`, true);

  return null;
};

export function say(ed: EditorPane, text: string, bad = false): void {
  ed.message = { text, bad, at: nowMs() };
}
