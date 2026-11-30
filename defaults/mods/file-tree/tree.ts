// The files pane's tree: rooting it, listing folders (capped), reading it
// again on changes, folding, and the rows it shows (the tree, or the search's
// hits; the name row of a new file among them).

import { Array as Arr, Effect, Option, Stream, String as Str } from "effect";
import type { Context } from "gpui-kit";
import { panes } from "herdr";
import { Exec, Files as FileSystem } from "@fireflies/kit";
import type { Row, TreeRow } from "./logic.ts";
import { parent, parseIgnored, isIgnored, isHidden, lists } from "./logic.ts";
import { MOD, directory, PER_FOLDER, TOTAL, byName, isSlotted } from "./state.ts";
import type { default as Files } from "./main.ts";
import { reloadLook } from "./look.ts";
import { clearSearch } from "./search.ts";

export function reroot(v: Files, folder: string, cx: Context): void {
  v.root = folder;
  v.gen++;
  v.entries = new Map();
  v.folders = new Set();
  v.pending = new Set();
  v.marks = new Map();
  v.ignored = new Set();
  v.error = null;
  v.limited = false;
  v.sel = null;
  v.marked = new Set();
  v.range = null;
  v.anchor = null;
  v.watched = null;

  if (v.query !== "") clearSearch(v, cx);

  v.refresh();
}

/** Lists `path` (relative to the root, "" the root) into the tree, capped at PER_FOLDER and TOTAL rows in all;
 *  a listing for a tree rooted elsewhere since (`gen`), or a folder folded meanwhile, is dropped. */
export const loadFolderOf = Effect.fn("loadFolderOf")(function* (v: Files, path: string, gen: number) {
  const entries = yield* directory(path !== "" ? `${v.root}/${path}` : v.root, v.on);

  if (gen !== v.gen || (path !== "" && !v.folders.has(path))) return;

  let used = 0;

  for (const [p, e] of v.entries) if (p !== path) used += e.length;

  const room = Math.max(0, Math.min(PER_FOLDER, TOTAL - used));

  if (entries.length > room) v.limited = true;

  v.entries.set(path, Arr.sort(entries.slice(0, room), byName));
});

/** A git command's output in `root` when it exited 0. Git missing or not runnable there reads as
 *  no repository: the tree shows without marks. */
const gitOut = (root: string, on: string | null, args: readonly string[]): Effect.Effect<Option.Option<string>, never, Exec> =>
  Exec.use((x) => x.run("git", args, { cwd: root, on })).pipe(
    Effect.map((r) => (r.code === 0 ? Option.some(r.stdout) : Option.none())),
    Effect.catchTag("ExecError", () => Effect.succeed(Option.none<string>())),
  );

/** Git's marks under `root`: each changed file's letter (a folder with changes under it "•"), what it ignores, the branch. */
export const gitState = Effect.fn("gitState")(function* (root: string, on: string | null) {
  const marks = new Map<string, string>();
  const top = yield* gitOut(root, on, ["rev-parse", "--show-toplevel"]);

  if (Option.isNone(top)) return { marks, ignored: new Set<string>(), branch: null };

  const base = Str.trim(top.value);
  // Writes nothing under .git (index lock, fsmonitor cookie): the folder watch would fire again.
  const st = yield* gitOut(root, on, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]);

  for (const entry of Option.match(st, { onNone: () => [], onSome: (out) => Arr.filter(Str.split(out, "\0"), Str.isNonEmpty).slice(0, TOTAL) })) {
    const abs = `${base}/${Str.slice(3)(entry)}`;

    marks.set(abs, statusMark(Str.slice(0, 2)(entry)));

    // A folder carries a dot when anything under it changed.
    for (let d = parent(abs); d.length > base.length && !marks.has(d); d = parent(d)) marks.set(d, "•");
  }

  // What git ignores here, relative to the root (an ignored folder once, not its files).
  const ig = yield* gitOut(root, on, ["--no-optional-locks", "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"]);
  const current = yield* gitOut(root, on, ["branch", "--show-current"]);
  const branch = Str.trim(Option.getOrElse(current, () => ""));

  return { marks, ignored: Option.match(ig, { onNone: () => new Set<string>(), onSome: parseIgnored }), branch: branch !== "" ? branch : null };
});

/** A file's mark from porcelain's two letters: added (untracked too), unmerged, deleted, else modified. */
const statusMark = (xy: string): string => (xy === "??" || Str.includes("A")(xy) ? "A" : Str.includes("U")(xy) ? "U" : Str.includes("D")(xy) ? "D" : "M");

/** The tree read again: every listed folder, then git's marks; the watch starts once it's read. */
const readTree = Effect.fn("readTree")(function* (v: Files, gen: number) {
  const root = v.root;

  for (const path of ["", ...v.folders]) {
    if (gen !== v.gen) return;

    yield* loadFolderOf(v, path, gen);
  }

  const git = yield* gitState(root, v.on);

  if (gen !== v.gen) return;

  v.marks = git.marks;
  v.ignored = git.ignored;
  v.branch = git.branch;
  v.error = null;
  v.watch();
});

/** Reads the tree again (one read at a time: asked meanwhile, it reads once more after). */
export function refreshTree(v: Files): void {
  const fx = v.fx;

  if (fx === null) return;

  if (v.loading) {
    v.again = true;

    return;
  }

  const gen = v.gen;

  v.loading = true;
  v.limited = false;
  fx.run(readTree(v, gen).pipe(
    Effect.catch((e) => Effect.sync(() => {
      if (gen === v.gen) v.error = e.message;
    })),
    Effect.ensuring(Effect.sync(() => {
      v.loading = false;

      if (v.again) {
        v.again = false;
        v.refresh();
      }
    })),
  ));
}

/** Reads the tree again each time something under the root changes. A watch that fails (a tree too
 *  big to watch) stops; the timer still polls, and the next refresh tries it again. Another machine's
 *  folders can't be watched: the timer polls them. */
export function watchTree(v: Files): void {
  if ((v.on !== null && v.on !== "") || v.watched === v.root) return;

  const root = v.root;

  v.watched = root;
  // Rooted elsewhere, the next watch replaces this one (the same key).
  v.fx?.run(FileSystem.use((f) => Stream.runForEach(f.watch(root), () => Effect.sync(() => {
    if (v.watched !== root) return;

    v.refresh();
    reloadLook(v);
  }))).pipe(Effect.catchTag("FileError", () => Effect.sync(() => {
    if (v.watched === root) v.watched = null;
  }))), { key: "watch", redraw: false });
}

export function toggleFolder(v: Files, path: string, cx: Context | null): void {
  if (v.folders.has(path)) {
    for (const f of v.folders) {
      if (f === path || Str.startsWith(`${path}/`)(f)) {
        v.folders.delete(f);
        v.entries.delete(f);
      }
    }
  } else {
    v.folders.add(path);

    if (!v.entries.has(path) && !v.pending.has(path)) {
      const gen = v.gen;

      v.pending.add(path);
      v.fx?.run(loadFolderOf(v, path, gen).pipe(
        Effect.catch((e) => Effect.sync(() => {
          if (gen === v.gen) v.error = e.message;
        })),
        Effect.ensuring(Effect.sync(() => {
          v.pending.delete(path);
        })),
      ));
    }
  }

  cx?.notify();
}

/** The visible rows, depth-first: { path, name, dir, depth, ignored }; what
 *  the filters leave out is counted in `this.cut`. */
export function treeRows(v: Files): TreeRow[] {
  const out: TreeRow[] = [];
  const cut = { hidden: 0, ignored: 0 };

  const walk = (prefix: string, depth: number): void => {
    if (out.length >= TOTAL || depth > 40) return;

    for (const e of v.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;

      const path = prefix !== "" ? `${prefix}/${e.name}` : e.name;

      if (!lists(path, v.filters, v.ignored)) {
        if (!v.filters.hidden && isHidden(path)) cut.hidden++;
        else cut.ignored++;

        continue;
      }

      out.push({ path, name: e.name, dir: e.dir, depth, ignored: isIgnored(path, v.ignored) });

      if (e.dir && v.folders.has(path)) walk(path, depth + 1);
    }
  };

  walk("", 0);
  v.cut = cut;

  return out;
}

/** What the list shows: the search's hits while there's a query, else the tree. */
export function shownRows(v: Files): readonly Row[] {
  return (Str.trim(v.query)) !== "" && v.hits !== null ? v.hits : v.rows();
}

/** The row at `path` in the list. */
export function rowAt(v: Files, path: string | null): Row | null {
  return path === null ? null : Option.getOrUndefined(Arr.findFirst(v.shown(), (r) => r.path === path)) ?? null;
}

/** The slots of the files panes there are now (a kept entry of another is dropped). */
export function liveSlots(): Set<string> {
  return new Set(Arr.flatMap(panes(), (p) => (p.mod === MOD && isSlotted(p.props) && p.props.slot !== "" ? [p.props.slot] : [])));
}

/** `map` with this pane's `value` under its slot, the panes that are gone left out. */
export function keptFor<T>(view: Files, map: ReadonlyMap<string, T>, slot: string, value: T): Map<string, T> {
  const live = liveSlots();
  const out = new Map<string, T>();

  for (const [k, v] of map) if (live.has(k)) out.set(k, v);

  out.set(slot, value);

  return out;
}
