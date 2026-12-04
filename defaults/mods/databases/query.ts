// The query tabs: an SQL editor each (gpui-kit's EditorState, language sql,
// the editor mod's colours), and running what's in it: the selection, else
// the statement under the caret, else (run all) every statement, in one
// session. Before it runs: a read-only connection refuses a write, a write
// asks once, a destructive statement twice (the name typed). After: the
// result under the editor, the error underlined where the client says, a line
// in the Log, an entry in the connection's history.

import type { Context, KeyEvent } from "gpui-kit";
import { EditorState, InputState } from "gpui-base";
import { settings, theme } from "herdr";
import { Array as Arr, Clock, Effect, Option, String as Str } from "effect";
import { redraw } from "@fireflies/kit";
import type { Conn } from "./kinds.ts";
import type { Statement } from "./split.ts";
import { splitStatements, statementAt } from "./split.ts";
import type { Verdict } from "./safety.ts";
import { allowedReadOnly, asks, classify, worst } from "./safety.ts";
import type { Ran } from "./session.ts";
import { dataHome, needsPassword, runOn } from "./session.ts";
import { cancel } from "./runner.ts";
import { closest, namedIn, resultWords } from "./parse-out.ts";
import { addHistory } from "./store.ts";
import type { HistoryEntry } from "./store.ts";
import type { QueryTab } from "./state.ts";
import { gridStart } from "./state.ts";
import { selectionColor, syntaxColors } from "./kit.ts";
import { NO_LAYOUT } from "./columns.ts";
import type { default as DbView } from "./main.ts";
import type { DbRun } from "./app.ts";

/** A place in the editor (0-based line, UTF-16 column). */
interface Pos {
  readonly line: number;
  readonly col: number;
}

/** A 0-based place as an offset into `text`. */
export function offsetOf(text: string, p: Pos): number {
  let at = 0;

  for (let l = 0; l < p.line; l++) {
    const nl = Str.indexOf("\n")(Str.slice(at)(text));

    if (Option.isNone(nl)) return text.length;

    at += nl.value + 1;
  }

  return Math.min(text.length, at + p.col);
}

/** An offset as a 0-based place. */
export function posOf(text: string, offset: number): Pos {
  const before = Str.slice(0, offset)(text);
  const nl = Option.getOrElse(Str.lastIndexOf("\n")(before), () => -1);

  return { line: Str.split(before, "\n").length - 1, col: offset - nl - 1 };
}

let ids = 0;

/** A new query tab, its editor wired to the window's keys (ctrl-enter runs before the editor types). */
export function newQuery(v: DbView, text = ""): QueryTab {
  const t = theme();

  const editor = EditorState.new({
    language: "sql", value: text, font_family: settings().font_family || "JetBrains Mono", font_size: 13,
    line_numbers: true, folding: false, soft_wrap: false, syntax: syntaxColors(t), selection: selectionColor(t),
  });

  ids += 1;

  const tab: QueryTab = { id: ids, name: `Query ${ids}`, editor, outcome: null, shown: 0, running: null, ms: null, inResults: false, at: gridStart(), ranText: "", verdicts: [], layout: NO_LAYOUT, sort: null };

  editor.on("key", (e, cx) => editorKey(v, tab, e, cx));
  editor.on("change", () => {
    v.queriesDirty = true;
  });

  return tab;
}

/** What a key in the editor does before the editor sees it: run (⌘/ctrl-enter, with shift every
 *  statement), cancel or leave (esc), history (ctrl-h), new tab (ctrl-n). Else the editor's. */
export function editorKey(v: DbView, tab: QueryTab, e: KeyEvent, cx: Context): boolean {
  const m = e.modifiers;
  const mod = m.control || m.platform;

  if (e.key === "enter" && mod) {
    runQuery(v, tab, m.shift);
  } else if (e.key === "escape") {
    if (tab.running !== null) cancelQuery(v, tab);
    else {
      tab.inResults = true;
      v.focusSelf();
    }
  } else if (m.control && e.key === "h") v.openHistory(cx);
  else if (m.control && e.key === "n") v.addQuery("");
  else return false;

  cx.notify();

  return true;
}

/** The statements a run takes: the selection's, else the one under the caret, else (all) every one. */
export function pickStatements(tab: QueryTab, kind: Conn["kind"], all: boolean): Statement[] {
  const text = tab.editor.value();
  const sel = tab.editor.selection();

  if (Str.isNonEmpty(Str.trim(sel.text))) {
    const base = offsetOf(text, sel.start);
    const lineBase = sel.start.line;

    return Arr.map(splitStatements(sel.text, kind), (s) => ({ ...s, start: s.start + base, end: s.end + base, line: s.line + lineBase }));
  }

  const list = splitStatements(text, kind);

  if (all) return list;

  const at = statementAt(list, text, offsetOf(text, tab.editor.cursor()));

  return at !== null ? [at] : [];
}

/** The words of an ask (and for a destructive one, what to type). */
function askText(c: Conn, v: Verdict, count: number): string {
  const what = `${v.verb}${v.target !== null && Str.isNonEmpty(v.target) ? ` ${v.target}` : ""}`;
  const more = count > 1 ? ` (and ${count - 1} more)` : "";

  const said = v.risk === "destructive" ? `${what}${more} on ${c.name}? It can't be undone.` : `Run ${what}${more} on ${c.name}?`;

  return Str.capitalize(said);
}

/** Runs the tab's statements, after the asks. */
export function runQuery(v: DbView, tab: QueryTab, all: boolean): void {
  const c = v.active;

  if (c === null) {
    v.say("connect first: pick a connection in [1] and press enter", "failed");

    return;
  }

  if (tab.running !== null) return;

  const list = pickStatements(tab, c.kind, all);

  if (list.length === 0) {
    v.say("nothing to run here", "failed");

    return;
  }

  const verdicts = Arr.map(list, (s) => classify(s.text, c.kind));
  const w = worst(verdicts);

  if (c.readonly && !Arr.every(verdicts, allowedReadOnly)) {
    v.say(`${c.name} is read only: ${w.verb} is refused here (e on the connection to change that)`, "failed");

    return;
  }

  const go = () => {
    if (needsPassword(v, c)) v.askPassword(c, false, () => v.run(execute(v, tab, c, list, verdicts)));
    else v.run(execute(v, tab, c, list, verdicts));
  };

  if (!asks(w)) {
    go();

    return;
  }

  v.ask = { verdict: w, yes: null, text: askText(c, w, list.length), step: 1, input: w.risk === "destructive" ? InputState.new({ placeholder: w.target ?? "yes" }) : null, go };
}

/** Runs them (asked already) and shows the answer. */
const execute = (v: DbView, tab: QueryTab, c: Conn, list: readonly Statement[], verdicts: readonly Verdict[]): Effect.Effect<void, never, DbRun> => Effect.gen(function* () {
  const at = yield* Clock.currentTimeMillis;

  tab.running = { nonce: null, at };
  tab.ranText = tab.editor.value();
  tab.editor.set_diagnostics([]);
  yield* redraw;

  const o = yield* runOn(v, c, Arr.map(list, (s, i) => ({ text: s.text, risk: verdicts[i]?.risk ?? "write" })), (nonce) => {
    tab.running = { nonce, at };
  });

  tab.running = null;
  tab.outcome = withSuggestion(v, o);
  tab.ms = o.ms;
  tab.at = gridStart();

  // The last statement that returned rows, else the last one.
  const withRows = Arr.reduce(o.results, -1, (last, r, i) => (r.set !== null && r.set.columns.length > 0 ? i : last));

  tab.shown = withRows >= 0 ? withRows : Math.max(0, o.results.length - 1);
  tab.inResults = false;
  placeError(tab, list, o);
  const now = yield* Clock.currentTimeMillis;
  record(v, c, list, verdicts, o, now);
  tab.verdicts = Arr.map(verdicts, (x) => x.risk);

  // A statement that changed the schema: read the tables again.
  if (Arr.some(verdicts, (x) => x.risk !== "read" && x.risk !== "session") && o.error === null) v.refreshCatalog();
});

/** A missing table's error with the nearest table named ("did you mean lanterns?"). */
function withSuggestion(v: DbView, o: Ran): Ran {
  const e = o.error;
  const name = e !== null && (e.hint === null || Str.isEmpty(e.hint)) ? namedIn(e.message) : null;
  const near = name !== null && Str.isNonEmpty(name) ? closest(name, Arr.map(v.catalog.tables, (t) => t.name)) : null;

  return e !== null && (near !== null && Str.isNonEmpty(near)) ? { ...o, error: { ...e, hint: `did you mean ${near}?` } } : o;
}

/** Underlines the error where the client says (its statement's first line when it doesn't). */
function placeError(tab: QueryTab, list: readonly Statement[], o: Ran): void {
  const e = o.error;
  const s = e !== null && e.index !== null ? list[e.index] : null;

  if (e === null || (s === null || s === undefined)) return;

  const start = posOf(tab.ranText, s.start);
  const line = start.line + (e.line ?? 1) - 1;
  const col = e.col === null ? 0 : (e.line ?? 1) === 1 ? start.col + e.col - 1 : e.col - 1;
  const end = e.col === null ? 999 : col + 1;

  tab.editor.set_diagnostics([{ line, col, end_line: line, end_col: end, severity: "error", message: e.message, source: "database" }]);
}

/** The Log panel's lines and the history's entries for a run. */
function record(v: DbView, c: Conn, list: readonly Statement[], verdicts: readonly Verdict[], o: Ran, now: number): void {
  Arr.forEach(list, (s, i) => {
    const r = Option.getOrUndefined(Arr.findFirst(o.results, (x) => x.index === i));
    const failed = o.error?.index === i;

    if (r === undefined && !failed) return;

    const rows = r?.set !== null && r?.set !== undefined ? r.set.rows.length : null;
    const writes = verdicts[i]?.risk !== "read";
    const said = failed ? o.error?.message ?? "" : resultWords(r, writes);

    v.logLine({ sql: s.text, ok: !failed, ms: o.ms, said, conn: c.name, run: o.run });

    if (c.origin === "saved") {
      const entry: HistoryEntry = rows === null ? { sql: s.text, at: now, ms: o.ms, ok: !failed } : { sql: s.text, at: now, ms: o.ms, ok: !failed, rows };

      // A history that can't be written: the run stands, its line is in the Log.
      v.run(Effect.ignore(Effect.map(addHistory(dataHome(), c.id, entry), (h) => {
        if (v.active?.id === c.id) v.history = h;
      })));
    }
  });

  if (o.error !== null && o.error.index === null) v.logLine({ sql: Arr.join(Arr.map(list, (s) => s.text), "; "), ok: false, ms: o.ms, said: o.error.message, conn: c.name, run: o.run });
}

/** Stops the tab's run. */
export function cancelQuery(v: DbView, tab: QueryTab): void {
  const n = tab.running?.nonce;
  const dir = v.dir;

  if ((n === null || n === undefined || Str.isEmpty(n)) || (dir === null || Str.isEmpty(dir))) return;

  v.say("cancelling…", "working");
  v.run(cancel(dir, n));
}

/** The text of a query tab after an insert at its caret (a table or column name). */
export function insertAtCaret(tab: QueryTab, text: string): void {
  const p = tab.editor.cursor();

  tab.editor.edit([{ start: p, end: p, text }]);
  tab.editor.set_cursor(p.line, p.col + text.length);
}
