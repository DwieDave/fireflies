// Leaving the git window for something else: a program in a terminal floating
// over the tab (an editor on a file or folder), the system's opener, another
// repo (recent ones from the spaces' folders).

import { Array as Arr, String as Str } from "effect";
import * as herdr from "herdr";
import { spaces, panes, run, closeOverlay } from "herdr";
import { openInEditor } from "@fireflies/editor-route";
import { phone } from "@fireflies/look";
import { baseName } from "./parse.ts";
import { start } from "./reads.ts";
import type { default as GitView } from "./main.ts";

/** A program in a terminal floating over the tab (an editor, git's own editor). */
export function terminal(v: GitView, argv: readonly string[], name: string, folder: string | null = v.git?.root ?? null) {
  run("terminal.open", { argv, folder, place: "float", name });

  // lazygit suspends for an editor; the floating window would sit over it.
  if (v.overlay !== null) {
    v.saveState();
    closeOverlay(v.overlay);
  }
}

export function editFile(v: GitView, path: string) {
  // A phone floats no terminal: the editor mod opens on the file (over the window, which stays).
  if (phone()) {
    openInEditor(herdr, { path: Str.startsWith("/")(path) ? path : `${v.git?.root ?? v.folder ?? ""}/${path}`, on: v.on });

    return;
  }

  terminal(v, ["sh", "-c", 'exec ${VISUAL:-${EDITOR:-vi}} "$1"', "-", path], baseName(path));
}

/** $VISUAL / $EDITOR on a folder (a worktree), in a floating terminal there. */
export function editIn(v: GitView, folder: string) {
  terminal(v, ["sh", "-c", 'exec ${VISUAL:-${EDITOR:-vi}} .'], baseName(folder), folder);
}

export function openFile(v: GitView, path: string) {
  const root = v.git?.root ?? "";

  run("preview.open", v.on !== null ? { path: `${root}/${path}`, in: "system", on: v.on } : { path: `${root}/${path}`, in: "system" });
}

export function recentRepos(v: GitView) {
  const seen = new Set([v.git?.root, v.folder]);
  const out: { folder: string; name: string }[] = [];

  for (const s of spaces()) {
    for (const f of [s.folder, ...Arr.map(Arr.filter(panes(), (p) => Arr.some(s.tabs, (c) => c.id === p.tab)), (p) => p.cwd)]) {
      if (f === null || f === undefined || Str.isEmpty(f) || seen.has(f) || s.machine !== v.on) continue;

      seen.add(f);
      out.push({ folder: f, name: baseName(f) });
    }
  }

  return out.slice(0, 20);
}

export function switchRepo(v: GitView, folder: string) {
  v.saveState();
  v.folder = folder;
  v.git = null;
  v.state = "loading";
  v.subs = { status: [], files: [], branches: [], commits: [], stash: [] };
  v.sel = {};
  v.top = {};
  v.staging = null;
  v.focus = "side";
  v.main = null;
  v.data.main = null;
  v.review.files = [];
  v.watching = false;
  v.wtPicked = new Set();
  start(v);
}
