// The files pane (the file-tree mod): a narrow column along the tab's
// whole right edge, rooted at the focused pane's folder on its machine; files
// open in panes to its left (file-tree). The tab strip's files button
// and cmd-e (nocturne.files) toggle it. Folder links and "+ new" > Files open
// files panes of their own (props.path, `files.open`, panels.ts filesHere):
// those aren't the panel, and stay when it toggles.
//
// cmd-e is the keyboard's way in and out (focusFiles): it opens the panel
// with the keyboard in it, moves the keyboard into an open one, and closes
// it once the keyboard is there, back to the pane it came from (FROM; esc
// in the panel goes back there too and leaves it open).
//
// Paths for every mod (pathCommand, from the sidebar's command loop):
//   nocturne.copy-path:{"path"}  the path on the clipboard, as given
//   nocturne.reveal:{"path"}     the path in the system's file manager, selected
// A bare path (`nocturne.reveal:/abs/x`) works too; `~/` is the home; this
// computer's paths only. The files pane's menu runs nocturne.reveal.

import { spaces, panes, focused, run, shared, setShared, exec, notify, home, window as appWindow } from "herdr";
import type { PaneInfo } from "herdr";
import { folderCandidates } from "./folders.ts";
import { Array as Arr, Option, String as Str, Schema } from "effect";
import { tilde } from "./folderlist.ts";
import { sharedKey, readShared, writeShared, decodeJsonOption } from "@fireflies/kit";

const MOD = "file-tree";
const WIDTH = 280;

/** The pane the keyboard came from into the panel (file-tree reads it on esc). */
export const FROM = "file-tree.from";
const FROM_KEY = sharedKey(FROM, Schema.NullOr(Schema.String));

/** A files pane's props, as far as telling the panel from a pane of its own goes. */
const FilesPropsSchema = Schema.Struct({ path: Schema.optionalKey(Schema.String) });

const isFilesProps = Schema.is(FilesPropsSchema);

/** The files panel in the shown tab, if any (not a files pane of its own). */
export function filesPane(): PaneInfo | null {
  const tab = Option.getOrUndefined(Arr.findFirst(spaces(), (s) => s.active))?.tabs.find((c) => c.active)?.id;

  return Option.getOrNull(Arr.findFirst(panes(), (p) => p.mod === MOD && p.tab === tab && !(isFilesProps(p.props) && p.props.path)));
}

/** A slot names a files pane, so it keeps its own filters. */
export const filesSlot = (): string => `files-${Date.now().toString(36)}${Str.slice(2, 6)(Math.random().toString(36))}`;

/** Opens the files pane at the focused pane's folder; closes it when it's there. */
export function toggleFiles(): void {
  const open = filesPane();

  if (open != null) {
    closeFiles(open);

    return;
  }

  const space = Option.getOrUndefined(Arr.findFirst(spaces(), (s) => s.active));
  const f = focused();

  const pane = f?.pane != null && f?.pane !== "" ? Option.getOrUndefined(Arr.findFirst(panes(), (p) => p.pane === f.pane)) : null;
  // Its live folder, else the mod pane's, the space's terminals', the space's (folders.ts).
  const folder = folderCandidates(space, pane, f, panes(), { attached: false })[0] ?? null;
  run("pane.split", { edge: "right", px: WIDTH, mod: MOD, props: { folder, on: space?.machine ?? null, slot: filesSlot() } });
}

/** Closes the panel; the keyboard goes back to where it came from. */
function closeFiles(open: PaneInfo): void {
  const from = readShared(shared, FROM_KEY, null);
  const had = focused()?.pane === open.pane;

  run("pane.close", { pane: open.pane });

  if (had && from != null && from !== "" && from !== open.pane && Arr.some(panes(), (p) => p.pane === from)) run("pane.focus", { pane: from });
}

/** cmd-e (nocturne.files): the panel with the keyboard in it (opening it if
 *  need be); pressed in the panel, closes it. */
export function focusFiles(): void {
  const open = filesPane();
  const here = focused()?.pane ?? null;

  if (open != null && here === open.pane) {
    closeFiles(open);

    return;
  }

  writeShared(setShared, FROM_KEY, here);

  if (open == null) {
    toggleFiles(); // the new pane is focused and takes the keyboard itself

    return;
  }

  run("pane.focus", { pane: open.pane });
  // pane.focus leaves the keys with the window; the panel takes them.
  run("file-tree.take-panel");
}

// ---- paths for every mod: nocturne.copy-path, nocturne.reveal

/** How the system's file manager shows `abs` selected, the path one argument: macOS
 *  `open -R`, Windows `explorer /select,`, elsewhere `xdg-open` on its folder. */
export function revealArgv(platform: string, abs: string): readonly [string, string[]] {
  if (platform === "macos") return ["open", ["-R", abs]];

  if (platform === "windows") return ["explorer", [`/select,${abs.replace(/\//g, "\\")}`]];

  return ["xdg-open", [abs.replace(/\/[^/]+\/*$/, "") || "/"]];
}

const PathArgSchema = Schema.Struct({ path: Schema.String });

const pathArg = decodeJsonOption(PathArgSchema);

/** The path a command names (`{"path"}` or the bare path), `~/` the home; null unless absolute. */
function pathOf(value: string): string | null {
  let path = value.trim();

  if (path.startsWith("{")) path = Option.match(pathArg(path), { onNone: () => "", onSome: (v) => v.path });

  if (path === "~" || path.startsWith("~/")) path = `${home()}${path.slice(1)}`;

  return /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(path) ? path : null;
}

/** A toast, if one can show. */
function tell(level: "success" | "error", title: string, body: string): void {
  try {
    notify({ title, body, level });
  } catch {
    /* said nothing */
  }
}

async function reveal(path: string): Promise<void> {
  const platform = appWindow().platform;
  const [cmd, args] = revealArgv(platform, path);
  const failed = (why: string) => tell("error", "couldn't show it in the file manager", why);

  try {
    const r = await exec(cmd, args);

    // explorer answers 1 when it worked.
    if (r.code !== 0 && platform !== "windows") failed(r.stderr.trim() || `${cmd} exited with ${r.code}`);
  } catch (cause) {
    failed(cause instanceof Error ? cause.message : String(cause));
  }
}

/** nocturne.copy-path:<path> and nocturne.reveal:<path> (true: it was one of them). */
export function pathCommand(c: string, cx: { write_to_clipboard(text: string): void }): boolean {
  const m = /^(copy-path|reveal):([\s\S]*)$/.exec(c);

  if (!m) return false;

  const [, what, value = ""] = m;
  const path = pathOf(value);

  if (!path) {
    tell("error", `nocturne.${what}`, "give an absolute path: {\"path\": \"/…\"}");

    return true;
  }

  if (what === "reveal") {
    void reveal(path);

    return true;
  }

  try {
    cx.write_to_clipboard(path);
    tell("success", "copied the path", tilde(path, home()));
  } catch (cause) {
    tell("error", "couldn't copy the path", cause instanceof Error ? cause.message : String(cause));
  }

  return true;
}
