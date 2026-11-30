// The files pane's file operations: a new file or folder and renames (the
// name row), moves, cut and paste, delete to the Trash after asking; each
// change recorded for the editors to follow.

import { Array as Arr, Effect, Match, Option, String as Str } from "effect";
import type { Context, KeyEvent } from "gpui-kit";
import { home, shared, setShared } from "herdr";
import { Exec, readShared, writeShared } from "@fireflies/kit";
import type { Clip, CutItem, DraftRow, Moved, Row } from "./logic.ts";
import { isHidden, lists, withChanges, cutItems, base, dirOf } from "./logic.ts";
import type { Ask, Outcome } from "./state.ts";
import { CHANGES, CUT, tilde, DRAFT } from "./state.ts";
import { nowMs } from "./fx.ts";
import { clearSearch } from "./search.ts";
import type { default as Files } from "./main.ts";
import { runSet, setOf } from "./drag.ts";
import type { NewKind } from "./fit.ts";
import { join, relTo, resolveName, renameTarget, moveRefusal, stemRange, neighbour, movedFolders, parentsOf, cleanError, PROBE, OPS } from "./ops.ts";

/** Runs one of OPS's operations on this pane's machine: true when it worked;
 *  otherwise the reason is said in the pane and the tree is listed again. */
export const fileOp = Effect.fn("fileOp")(function* (v: Files, args: readonly string[], name: string) {
  const r = yield* runOp(v, args);

  if (r.code === 0) return true;

  v.say(why(r, name), { draft: r.code === 3 });
  v.refresh();

  return false;
});

/** One of OPS's operations on this pane's machine: its exit code and stderr (one that couldn't run: -1 and why). */
export const runOp = (v: Files, args: readonly string[]): Effect.Effect<Outcome, never, Exec> =>
  Exec.use((x) => x.run("sh", ["-c", OPS, "files-op", ...args], { on: v.on })).pipe(
    Effect.catchTag("ExecError", (e) => Effect.succeed({ code: -1, stderr: e.message })),
  );

/** Why an operation on `name` failed, in a line. */
export function why(r: Outcome, name: string): string {
  // OPS's own exit codes (ops.ts); anything else says what the command said.
  return Match.value(r.code).pipe(
    Match.when(3, () => `“${name}” already exists`),
    Match.when(4, () => `“${name}” isn't there anymore`),
    Match.when(5, () => `“${name}” couldn't go to the Trash`),
    Match.orElse(() => cleanError(r.stderr)),
  );
}

/** Renames, moves and deletes that worked ({ from, to } absolute; `to`
 *  null for a delete; a folder once, with its own paths), appended to the
 *  shared record the editors follow. */
export function recordChanges(v: Files, entries: readonly Moved[]): void {
  if (entries.length !== 0) writeShared(setShared, CHANGES, withChanges(readShared(shared, CHANGES, []), entries, v.on, nowMs()));
}

/** After `rel` moved to `to` (relative, or null: out of the tree or
 *  deleted): its unfolded folders follow it, its listings go, a cut of it is used up. */
export function forget(v: Files, rel: string | null, to: string | null, abs: string): void {
  if (rel !== null) {
    v.folders = movedFolders(v.folders, rel, to);

    for (const k of v.entries.keys()) if (k === rel || Str.startsWith(`${rel}/`)(k)) v.entries.delete(k);
  }

  const all = cutItems(clipNow(v));
  const left = Arr.filter(all, (c) => c.abs !== abs && !Str.startsWith(`${abs}/`)(c.abs));

  if ((clipNow(v)) !== null && left.length !== all.length) writeShared(setShared, CUT, left.length !== 0 ? { on: v.on, items: left } : null);
}

/** The machine's trash tool ("" where there is none: deletes are permanent), asked once. A probe
 *  that couldn't run says none this time (the question says permanently) and is asked again next time. */
export const trashTool = (v: Files): Effect.Effect<string, never, Exec> =>
  v.trash !== null ? Effect.succeed(v.trash) : Exec.use((x) => x.run("sh", ["-c", PROBE, "files-trash-probe"], { on: v.on })).pipe(
    Effect.map((r) => (r.code === 0 ? Str.trim(r.stdout) : "")),
    Effect.tap((tool) => Effect.sync(() => {
      v.trash = tool;
    })),
    Effect.catchTag("ExecError", () => Effect.succeed("")),
  );

export function absOf(v: Files, rel: string): string {
  return join(v.root, rel);
}

/** Shows `abs` once the tree is listed again: its folders unfold, the
 *  selection lands on it. Outside the root, or hidden by a filter: said. */
export function landOn(v: Files, abs: string, cx: Context | null, done: string): string | null {
  // From the search's hits: the search ends, the result shows in the tree.
  if (v.query !== "") clearSearch(v, cx);

  const rel = relTo(v.root, abs);

  if (rel === null) v.say(`${done} ${tilde(abs)}`, { error: false });
  else if (rel !== "" && !lists(rel, v.filters, v.ignored)) v.say(`${done} “${base(rel)}”: ${isHidden(rel) ? "dotfiles are hidden (H)" : "ignored files are hidden (I)"}`, { error: false });
  else if (rel !== "") {
    for (const p of parentsOf(rel)) v.folders.add(p);

    v.want = rel;
  }

  v.refresh();

  return rel;
}

/** a / A: an input row for the new file's or folder's name, in the
 *  selected folder (unfolded), beside the selected file, or in the root. */
export function startDraft(v: Files, kind: NewKind, row: Row | null | undefined, cx: Context): void {
  if (v.query !== "") clearSearch(v, cx);

  let dir = "";
  let after: string | null = null;

  if (row?.path !== undefined && row?.path !== "") {
    dir = row.dir ? row.path : dirOf(row.path);
    after = row.path;

    for (const p of parentsOf(row.path)) if (!v.folders.has(p)) v.toggle(p, cx);

    if (row.dir && !v.folders.has(row.path)) v.toggle(row.path, cx);
  }

  v.draft = { kind, dir, after, busy: false, shown: false };
  v.msg = null;
  v.nameInput?.set_value("");
  v.nameInput?.focus();
  cx.notify();
}

/** R: the row's name in the input, its stem selected. */
export function startRename(v: Files, row: Row | null | undefined, cx: Context): void {
  if (row?.path === undefined || row?.path === "") {
    v.say("The tree's root can't be renamed");

    return;
  }

  const name = base(row.path);

  v.draft = { kind: "rename", path: row.path, dir: row.dir, name, busy: false, shown: false };
  v.sel = row.path;
  v.msg = null;
  v.nameInput?.set_value(name);
  v.nameInput?.focus();
  selectStem(v);
  cx.notify();
}

export function selectStem(v: Files): void {
  const d = v.draft;

  if (d?.kind === "rename" && v.nameInput?.value() === d.name) v.nameInput.set_selected_range(stemRange(d.name, d.dir));
}

/** Closes the input; the keyboard back on the tree. */
export function endDraft(v: Files, cx: Context | null, focus = true): void {
  v.draft = null;

  if (v.msg?.draft === true) v.msg = null;

  if (focus) v.focus();

  cx?.notify();
}

/** Enter in the input: creates, or renames / moves. A refusal or a failure
 *  leaves the input open to fix the name. */
export function commitDraft(v: Files, cx: Context): void {
  const d = v.draft;

  if (d === null || d.busy) return;

  const typed = v.nameInput?.value() ?? "";
  const at = v.on !== null && v.on !== "" ? null : home();

  if (d.kind === "rename") {
    const src = absOf(v, d.path);
    const t = renameTarget(src, typed, at);

    if (t.error !== undefined) v.say(t.error, { draft: true });
    else if (t.abs === src) v.endDraft(cx);
    else moveEntry(v, src, t.abs, d.path, "Moved to");

    return;
  }

  const r = resolveName(absOf(v, d.dir), typed, at);

  if (r.error !== undefined) {
    v.say(r.error, { draft: true });

    return;
  }

  const folder = d.kind === "folder" || r.folder;

  d.busy = true;
  v.fx?.run(Effect.gen(function* () {
    const ok = yield* fileOp(v, [folder ? "folder" : "file", r.abs], base(r.abs)).pipe(Effect.ensuring(Effect.sync(() => {
      d.busy = false;
    })));

    if (ok && v.draft === d) v.endDraft(null);

    if (ok) {
      const rel = landOn(v, r.abs, null, "Made");

      // A new file opens to be written: its text (a Markdown file with its preview beside).
      if (!folder && (rel !== null && rel !== "")) v.edit(rel);
    }
  }));
}

/** Moves `src` to `dst` (absolute; `rel`: src in the tree). Unfolded folders
 *  under it stay unfolded where it lands; a cut of it is used up. */
export function moveEntry(v: Files, src: string, dst: string, rel: string | null, done: string): void {
  const why = moveRefusal(src, dst, v.root);

  if (why !== null && why !== "") {
    v.say(why, { draft: Boolean(v.draft) });

    return;
  }

  const d = v.draft;

  if (d !== null) d.busy = true;

  v.fx?.run(Effect.gen(function* () {
    const ok = yield* fileOp(v, ["move", src, dst], base(dst)).pipe(Effect.ensuring(Effect.sync(() => {
      if (d !== null) d.busy = false;
    })));

    if (ok && d !== null && v.draft === d) v.endDraft(null);

    if (ok) {
      const to = relTo(v.root, dst);

      recordChanges(v, [{ from: src, to: dst }]);
      forget(v, rel, to !== null && to !== "" ? to : null, src);
      landOn(v, dst, null, done);
    }
  }));
}

/** What's cut on this pane's machine, or null. */
export function clipNow(v: Files): Clip | null {
  const c = readShared(shared, CUT, null);

  return c !== null && (c.on ?? null) === v.on ? c : null;
}

/** Whether `abs` is cut (on this machine). */
export function isCut(v: Files, abs: string): boolean {
  return Arr.some(cutItems(clipNow(v)), (c) => c.abs === abs);
}

/** x: cuts the row for P (again on the same row: uncut); with marks, all of them. */
export function cutRow(v: Files, row: Row | null | undefined): void {
  const set = setOf(v, row ?? null);

  if (set.length > 1) {
    const items = Arr.map(set, (r): CutItem => ({ abs: absOf(v, r.path), dir: r.dir, name: base(r.path) }));

    writeShared(setShared, CUT, { on: v.on, items });
    v.say(`Cut ${items.length} items: P pastes them in the selected folder`, { error: false });

    return;
  }

  if (row?.path === undefined || row?.path === "") {
    v.say("The tree's root can't be moved");

    return;
  }

  const abs = absOf(v, row.path);

  if (isCut(v, abs) && cutItems(clipNow(v)).length === 1) {
    writeShared(setShared, CUT, null);

    return;
  }

  writeShared(setShared, CUT, { on: v.on, items: [{ abs, dir: row.dir, name: base(row.path) }] });
  v.say(`Cut “${base(row.path)}”: P pastes it in the selected folder`, { error: false });
}

/** P: moves what's cut into the selected folder (beside a selected file; the root with none). */
export function paste(v: Files, row: Row | null | undefined): void {
  const c = readShared(shared, CUT, null);
  const items = cutItems(c);
  const first = items[0];

  if (c === null || first === undefined) {
    v.say("Nothing is cut: x cuts a row");

    return;
  }

  if ((c.on ?? null) !== v.on) {
    v.say("It was cut on another machine");

    return;
  }

  const into = absOf(v, row?.path === undefined || row?.path === "" ? "" : row.dir ? row.path : dirOf(row.path));

  if (items.length === 1) moveEntry(v, first.abs, join(into, first.name), relTo(v.root, first.abs), "Moved to");
  else v.moveSet(Arr.map(items, (x) => x.abs), into);
}

/** d: asks first (the item named, a folder's contents, trash or permanently);
 *  with marks, once for all of them (the count and the first names). */
export function askDelete(v: Files, row: Row | null | undefined): void {
  const set = setOf(v, row ?? null);
  const path = row?.path;

  if (set.length <= 1 && (path === undefined || path === "")) {
    v.say("The tree's root can't be deleted");

    return;
  }

  v.fx?.run(Effect.map(trashTool(v), (trash) => {
    if (set.length > 1) v.ask = { set: Arr.map(set, (r) => ({ path: r.path, dir: r.dir, name: base(r.path) })), trash };
    else if ((row !== null && row !== undefined) && (path !== undefined && path !== "")) {
      v.ask = { path, dir: row.dir, name: base(path), trash };
      v.sel = path;
    }
  }));
}

/** The delete question's keys: y or enter deletes, anything else keeps it. */
export function askKey(v: Files, a: Ask, e: KeyEvent, cx: Context): void {
  const k = e.key;
  const m = e.modifiers;

  v.ask = null;

  if (!m.platform && !m.control && !m.alt && (k === "enter" || k === "y")) removeAsked(v, a);

  cx.stop_propagation();
  cx.notify();
}

export function removeAsked(v: Files, a: Ask): void {
  if (a.set !== undefined) {
    const verb = a.trash !== "" ? "Moved" : "Deleted";
    const where = a.trash !== "" ? " to the Trash" : "";

    runSet(v, Arr.map(a.set, (x) => ({ abs: absOf(v, x.path), args: ["delete", a.trash, absOf(v, x.path)], to: null })),
      (n) => `${verb} ${n} ${n === 1 ? "item" : "items"}${where}`);

    return;
  }

  const next = neighbour(v.shown(), a.path);
  const abs = absOf(v, a.path);

  v.fx?.run(Effect.map(fileOp(v, ["delete", a.trash, abs], a.name), (ok) => {
    if (!ok) return;

    recordChanges(v, [{ from: abs, to: null }]);
    forget(v, a.path, null, abs);
    v.want = next;

    // From the search's hits: they're looked up again without it.
    if ((Str.trim(v.query)) !== "") v.search(null);

    v.say(a.trash !== "" ? `Moved “${a.name}” to the Trash` : `Deleted “${a.name}”`, { error: false });
    v.refresh();
  }));
}

/** The rows with the new name's input row where it will appear. */
export function withDraft(v: Files, rows: readonly Row[]): readonly Row[] {
  const d = v.draft;

  if (d === null || d.kind === "rename") return rows;

  let at = 0;

  if (d.after !== null) {
    const i = Option.getOrElse(Arr.findFirstIndex(rows, (r) => r.path === d.after), () => -1);

    at = i >= 0 ? i + 1 : d.dir !== "" ? Option.getOrElse(Arr.findFirstIndex(rows, (r) => r.path === d.dir), () => -1) + 1 : 0;
  }

  const folder = d.kind === "folder" || Str.endsWith("/")((v.nameInput?.value() ?? ""));
  const row: DraftRow = { path: DRAFT, name: "", dir: folder, depth: d.dir !== "" ? Str.split(d.dir, "/").length : 0, draft: true };

  return [...rows.slice(0, at), row, ...rows.slice(at)];
}
