// Opening from the files pane: a file in the editor (the same editor each
// time), $EDITOR in a terminal, Neovim, a viewer pane, the system's app, a
// files pane of a folder; copying paths; closing a pane of its own; what the
// pane shows, for its header.

import { Array as Arr, Effect, Option, Schema, String as Str } from "effect";
import type { Context } from "gpui-kit";
import * as herdr from "herdr";
import { editorProps, openInEditor } from "@fireflies/editor-route";
import { run, panes, spaces, terminals, focused, home, shared, setShared } from "herdr";
import { Exec, readShared, writeShared } from "@fireflies/kit";
import type { Row } from "./logic.ts";
import { nvimLaunch, parent, relativeTo } from "./logic.ts";
import type { EditorPlace } from "./state.ts";
import { MOD, FROM, isSlotted, isTerminal, isEdit, isMarkdown, isPreviewFile, viewerFor, editTool, TITLES, PATHS } from "./state.ts";
import type { EditorAsk } from "./routing.ts";
import { noteMine, ownEditor, ownPreview, showInPreview } from "./routing.ts";
import { keptFor, liveSlots, rowAt } from "./tree.ts";
import type { default as Files } from "./main.ts";
import { absOf } from "./file-ops.ts";
import { nowMs } from "./fx.ts";
import { setOf } from "./drag.ts";

/** This copy's own pane (found by its slot). */
export function ownPane(v: Files): herdr.PaneInfo | null {
  const slot = v.slot;

  return slot !== null && slot !== "" ? Option.getOrUndefined(Arr.findFirst(panes(), (p) => p.mod === MOD && isSlotted(p.props) && p.props.slot === slot)) ?? null : null;
}

/** The shown tab, and the editor pane this panel opened there (nocturne-edit's terminal). */
export function editorPlace(v: Files): EditorPlace {
  const tab = v.shownTab();
  const ours = new Set(Arr.flatMap(terminals(), (x) => (isTerminal(x) && isEdit(x.argv?.[0]) ? [x.address] : [])));

  return { tab, pane: Option.getOrUndefined(Arr.findFirst(panes(), (p) => p.tab === tab && p.terminal !== undefined && p.terminal !== null && ours.has(p.terminal))) ?? null };
}

/** Where files open: beside a pane of its own; from the panel, beside the tab's first other pane. */
export function besidePane(v: Files): herdr.PaneInfo | null {
  if (v.alone) {
    const me = ownPane(v);

    if (me !== null) return me;
  }

  const tab = v.shownTab();

  return Option.getOrUndefined(Arr.findFirst(panes(), (p) => p.tab === tab && p.mod !== MOD && !p.parked))
    ?? Option.getOrUndefined(Arr.findFirst(panes(), (p) => p.tab === tab && p.mod === MOD)) ?? null;
}

/** Edits a file (relative to the root) in the app's editor (editor),
 *  beside this tab's other panes; a folder, or a file on another machine, in
 *  $EDITOR (terminalEdit). */
export function editPath(v: Files, path: string): void {
  const row = rowAt(v, path);

  if ((v.on !== null && v.on !== "") || path === "" || row?.dir === true) {
    terminalEdit(v, path);

    return;
  }

  // Markdown edited as text opens with its preview beside it.
  toEditor(v, path, { view: isMarkdown(path) ? "split" : (viewerFor(path)) !== null ? "text" : null });
}

/** Opens a file to look at it in the editor as a tab (Markdown in the
 *  editor's view for it, a table drawn): routing.ts says which editor. */
export function openLooked(v: Files, path: string): void {
  toEditor(v, path, { look: true });
}

/** A file (relative to the root) in the editor: as a tab of the one holding
 *  it, else this pane's own, else the shown tab's (editor-route.ts); with no
 *  editor at all, a new one beside, noted as this pane's by its file. A
 *  preview pane of this pane's stays a preview. */
export function toEditor(v: Files, path: string, ask: EditorAsk): void {
  const abs = `${v.root}/${path}`;
  const mine = ownEditor(v);
  const beside = besidePane(v);
  const to = openInEditor(herdr, { path: abs, pane: beside?.pane ?? null, prefer: mine !== null ? editorProps(mine).slot ?? null : null, view: ask.view ?? null, look: ask.look === true });
  const slot = to !== null ? editorProps(to).slot : undefined;

  // The editor it went to is this pane's from now on, unless it has its own.
  if (mine === null) noteMine(v, "editor", slot !== undefined && slot !== "" ? { slot } : { path: abs });
}

/** Opens a file or folder (relative to the root; "" is the root) in $EDITOR: in this
 *  tab's nvim when it is listening, else in a new terminal pane to this one's left. */
export function terminalEdit(v: Files, path: string): void {
  const abs = path !== "" ? `${v.root}/${path}` : v.root;
  const { tab, pane } = editorPlace(v);
  // One socket per tab; ids from other machines carry a "machine/" prefix.
  const key = Str.replace(/[^A-Za-z0-9_-]/g, "_")((tab ?? "default"));
  // Left of this pane: the files column stays on the tab's right edge.
  const self = ownPane(v) ?? Option.getOrUndefined(Arr.findFirst(panes(), (p) => p.tab === tab && p.mod === MOD));
  const argv = [editTool(v.on), "--listen", key, abs];
  const open = (): null => run("terminal.open", self !== undefined ? { argv, folder: v.root, place: "left", pane: self.pane } : { argv, folder: v.root, place: "left" });

  if (pane === null) {
    open();

    return;
  }

  // That nvim takes the file; one that isn't listening any more (or a wrapper that can't run): a new terminal.
  v.fx?.run(Exec.use((x) => x.run(editTool(v.on), ["--remote", key, abs], { cwd: v.root, on: v.on })).pipe(
    Effect.map((r) => r.code === 0),
    Effect.catchTag("ExecError", () => Effect.succeed(false)),
    Effect.map((took) => (took ? run("pane.focus", { pane: pane.pane }) : open())),
  ));
}

/** Neovim (the one on PATH) in a new terminal beside: on a file, in its
 *  folder; on a folder (or the root), `nvim .` there. */
export function nvim(v: Files, row: Row | null): void {
  const path = row?.path ?? "";
  const { argv, folder } = nvimLaunch(path !== "" ? `${v.root}/${path}` : v.root, path === "" || Boolean(row?.dir));
  const self = ownPane(v) ?? (v.alone ? null : Option.getOrUndefined(Arr.findFirst(panes(), (p) => p.tab === editorPlace(v).tab && p.mod === MOD)));
  const place = v.alone ? "auto" : "left";

  run("terminal.open", self !== null && self !== undefined ? { argv, folder, place, pane: self.pane } : { argv, folder, place });
}

/** A folder (relative to the root) in a new files pane of its own. */
export function openPane(v: Files, path: string): void {
  const beside = besidePane(v);
  const at = path !== "" ? `${v.root}/${path}` : v.root;

  run("files.open", { path: at, ...(beside !== null ? { pane: beside.pane } : null), ...(v.on !== null && v.on !== "" ? { on: v.on } : null) });
}

/** The copied note goes after a moment. */
export function copiedNow(v: Files): void {
  v.copied = nowMs();
  v.fx?.run(Effect.andThen(Effect.sleep(1400), Effect.sync(() => {
    v.copied = 0;
  })), { key: "copied" });
}

/** A path as y (absolute; another machine's as `machine:/path`) or Y copies it: relative to
 *  the shown space's folder (on the pane's machine; a space at home doesn't count) when it
 *  is in it, else to the tree's root. */
function copied(v: Files, abs: string, relative: boolean): string {
  if (!relative) return v.on !== null && v.on !== "" ? `${v.on}:${abs}` : abs;

  const shown = Option.getOrUndefined(Arr.findFirst(spaces(), (s) => s.active));
  const folder = shown !== undefined && (shown.machine ?? null) === (v.on ?? null) ? shown.folder : "";
  const space = folder !== "" && ((v.on !== null && v.on !== "") || Str.replace(/\/+$/, "")(folder) !== home()) ? [folder] : [];

  return relativeTo(abs, [...space, v.root]);
}

/** y (Y: relative) with marks: every marked path, one a line. */
export function copySet(v: Files, cx: Context, relative = false): void {
  const rows = setOf(v, rowAt(v, v.sel));
  const paths = Arr.map(rows, (r) => copied(v, absOf(v, r.path), relative));

  cx.write_to_clipboard(Arr.join(paths, "\n"));
  v.copiedText = `${paths.length} ${relative ? "relative paths" : "paths"} copied`;
  copiedNow(v);
}

/** y: the row's path (the root's for ""); Y (`relative`): relative to the space's folder (copied()). */
export function copyPath(v: Files, path: string, cx: Context, relative = false): void {
  if (v.marked.size !== 0 && (path === "" || v.marked.has(path) || path === v.sel)) {
    copySet(v, cx, relative);

    return;
  }

  cx.write_to_clipboard(copied(v, path !== "" ? `${v.root}/${path}` : v.root, relative));
  v.copiedText = relative ? "relative path copied" : null;
  copiedNow(v);
}

/** f: the row in the system's file manager, selected (nocturne.reveal); under another
 *  layout the file's folder (a folder itself) opens there. Not for another machine's rows. */
export function revealRow(v: Files, row: Row): void {
  if (v.on !== null && v.on !== "") return;

  const abs = row.path !== "" ? `${v.root}/${row.path}` : v.root;

  if (shared("layout") === "nocturne") Option.map(revealJson({ path: abs }), (json) => run(`nocturne.reveal:${json}`));
  else run("files.open", { path: row.dir ? abs : parent(abs), in: "system" });
}

/** nocturne.reveal's argument. */
const revealJson = Schema.encodeOption(Schema.fromJsonString(Schema.Struct({ path: Schema.String })));

/** Closes this pane (the panel too); from the panel, the keyboard goes back where it came from.
 *  Not close(): Fireflies calls that as cleanup once the pane is gone. */
export function closePane(v: Files): void {
  const me = ownPane(v) ?? (v.alone ? null : v.panel() ?? null);

  if (me === null) return;

  const from = readShared(shared, FROM, null);
  const had = focused()?.pane === me.pane;

  run("pane.close", { pane: me.pane });

  if (!v.alone && had && (from !== null && from !== "") && from !== me.pane && Arr.some(panes(), (p) => p.pane === from)) run("pane.focus", { pane: from });
}

/** p: a file in the app's viewer pane for it (the preview, Markdown), on
 *  purpose; others in the editor. */
export function previewRow(v: Files, row: Row | undefined): void {
  if (row !== undefined && !row.dir && row.head === undefined) openViewer(v, row.path);
}

/** Opens a file: a preview file in a preview pane (this pane's own, else
 *  one the app finds in the tab, else a new one: routing.ts), else as a tab
 *  of the editor: Markdown in its view, a table drawn (look), other text to edit; on
 *  another machine the viewers' panes, as before (the editor's drawn tabs
 *  read this computer's files). `other` (alt-double-click, `e`): Markdown,
 *  tables and patches as text, a picture in the system's app. */
export function openFileAt(v: Files, path: string, other = false): void {
  const viewer = viewerFor(path);

  if (viewer === null || (other && viewer.other === "edit")) v.edit(path);
  else if (other) run(viewer.open, { path: `${v.root}/${path}`, in: "system", ...(v.on !== null && v.on !== "" ? { on: v.on } : null) });
  else if ((v.on !== null && v.on !== "") || isPreviewFile(path)) openViewer(v, path);
  else openLooked(v, path);
}

/** A file in the app's viewer pane for it (the Markdown viewer, the
 *  preview), beside this tab's editor or its first other pane (else this
 *  one); a file without one in the editor. */
export function openViewer(v: Files, path: string): void {
  const viewer = viewerFor(path);

  if (viewer === null) {
    v.edit(path);

    return;
  }

  const abs = `${v.root}/${path}`;
  const preview = viewer.open === "preview.open" ? ownPreview(v) : null;

  // The preview: this pane's own shows it; a new one is noted as this pane's.
  if (preview !== null) {
    showInPreview(preview, abs);

    return;
  }

  if (viewer.open === "preview.open" && (v.on === null || v.on === "")) noteMine(v, "preview", { path: abs });

  const beside = (v.alone ? ownPane(v) : null) ?? editorPlace(v).pane ?? besidePane(v);

  run(viewer.open, { path: `${v.root}/${path}`, ...(beside !== null ? { pane: beside.pane } : null), ...(v.on !== null && v.on !== "" ? { on: v.on } : null) });
}

/** Tells the pane header which folder a pane of its own shows, and the app
 *  (files.open finds the pane already on a folder) where it is rooted. */
export function publish(v: Files): void {
  const slot = v.slot;

  if (!v.alone || (slot === null || slot === "")) return;

  const live = liveSlots();
  const name = v.root === "/" ? "/" : Str.split(v.root, "/").pop() ?? "";

  for (const [key, value] of [[TITLES, name], [PATHS, v.root]] as const) {
    const was = readShared(shared, key, new Map());

    if (was.get(slot) === value && Arr.every([...was.keys()], (k) => live.has(k) || k === slot)) continue;

    writeShared(setShared, key, keptFor(v, was, slot, value));
  }
}
