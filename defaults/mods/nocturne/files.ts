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

import { spaces, panes, focused, run, shared, setShared } from "herdr";
import type { PaneInfo } from "herdr";
import { isString, nullable, object, readShared, sharedKey, writeShared } from "./guard.ts";
import { folderCandidates } from "./folders.ts";
import { Array as Arr, Option, String as Str } from "effect";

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
