// The editor's file tabs, as data: no app calls, so scripts/editor-tabs.test.ts
// drives them. A pane holds several files (main.ts keeps one record per file:
// its text, undo, caret, scroll, unsaved changes, server document); these
// decide where a new tab goes, which one shows after a close, what comes back
// after a restart, what closing the pane asks, the names on the strip and
// which of them fit, whether the strip shows (from two tabs on), where a
// dragged tab lands, and whether a tab is text or drawn (the preview's
// viewer: a picture, a PDF, a table).

import type { KeyEvent } from "gpui-kit";
import type { EditorPosition, EditorState } from "gpui-base";
import type { EditorView } from "@fireflies/editor-route";
import { EditorViewSchema, HANDOVER } from "@fireflies/editor-route";
import type { KeyRow } from "@fireflies/keyhelp";
import { ICON_SIZE } from "@fireflies/viewer/file-icons";
import { kindOf } from "@fireflies/viewer/kinds";
import { basename, dirname } from "./logic.ts";
import { Array as Arr, Option, Predicate, Schema, String as Str } from "effect";
import { decodeJsonOption, sharedKey } from "@fireflies/kit";

/** Where a file goes among the tabs: its index, and whether it's a new tab. */
export interface Placed {
  readonly index: number;
  readonly added: boolean;
}

/** Where a file opened in the pane goes: the index of its tab when it is
 *  open already, else a new tab right after the shown one. -> { index, added } */
export function placeTab(paths: readonly string[], active: number, path: string): Placed {
  const at = paths.indexOf(path);

  if (at >= 0) return { index: at, added: false };

  return { index: Math.min(paths.length, Math.max(0, active + 1)), added: true };
}

/** The tab shown after closing tab `index` of `count`: the next one, else the
 *  one before (null: none left). `active`: the one shown before the close. */
export function afterClose(count: number, active: number, index: number): number | null {
  if (count <= 1) return null;

  if (index !== active) return active > index ? active - 1 : active;

  return index < count - 1 ? index : index - 1;
}

/** The next (d 1) or previous (d -1) tab, wrapping. */
export function stepTab(count: number, active: number, d: number): number {
  if (count <= 0) return 0;

  return (((active + d) % count) + count) % count;
}

/** What the pane opens with: its tabs as kept (localStorage `tabs`), else the
 *  props' file (where the files pane moved it, localStorage `moved`), and
 *  which one shows. Files the props ask for that aren't kept get a tab. */
export function restoreTabs(kept: KeptTabsNote | null | undefined, path: string | null | undefined, moved: MovedNote | null | undefined): KeptTabs {
  let first = path ?? "";

  if (moved?.from === first && (moved.to !== undefined && moved.to !== "")) first = moved.to;

  // The paths one by one: a name that isn't a file's is left out.
  const list = Arr.filter(kept?.paths ?? [], (p): p is string => Predicate.isString(p) && p !== "");

  if (list.length === 0) return { paths: [first], active: 0 };

  const unique = [...new Set(list)];
  const shown = kept?.active;
  const active = Math.max(0, Math.min(unique.length - 1, shown !== undefined && Number.isInteger(shown) ? shown : 0));

  return { paths: unique, active };
}

/** The tabs a pane keeps (localStorage `tabs`): the files in order and the one shown. */
export interface KeptTabs {
  readonly paths: readonly string[];
  readonly active: number;
}

/** localStorage `tabs` as read back (this mod wrote it, maybe an older version): its
 *  paths are read one by one (restoreTabs). */
export const KeptTabsNoteSchema = Schema.Struct({ paths: Schema.optionalKey(Schema.Array(Schema.Unknown)), active: Schema.optionalKey(Schema.Finite) });

export type KeptTabsNote = typeof KeptTabsNoteSchema.Type;

/** localStorage `tabs` read back (none: not JSON of that shape). */
export const readKeptTabs = decodeJsonOption(KeptTabsNoteSchema);

/** localStorage `moved`: the files pane moved this pane's file from `from` to `to`. */
export const MovedNoteSchema = Schema.Struct({ from: Schema.optionalKey(Schema.String), to: Schema.optionalKey(Schema.String) });

export type MovedNote = typeof MovedNoteSchema.Type;

/** localStorage `moved` read back (none: not JSON of that shape). */
export const readMoved = decodeJsonOption(MovedNoteSchema);

/** What localStorage keeps: the files in order and the one shown. */
export function keptTabs(paths: readonly string[], active: number): KeptTabs {
  return { paths: [...paths], active };
}

/** localStorage `tabs` as written. */
const KeptTabsSchema = Schema.Struct({ paths: Schema.Array(Schema.String), active: Schema.Finite });

/** The kept tabs as localStorage's text (none: an active index that isn't a number). */
export const keptTabsText = Schema.encodeOption(Schema.fromJsonString(KeptTabsSchema));

/** A tab as closing the pane asks about it. */
export interface UnsavedDoc {
  readonly path: string;
  readonly dirty?: boolean;
  readonly deleted?: boolean;
}

/** The note closing the pane shows (setUnsaved), once for every file with
 *  unsaved changes: `docs` [{ path, dirty, deleted }]; null when none. */
export function unsavedNote(docs: readonly UnsavedDoc[]): string | null {
  const dirty = Arr.filter(docs, (d) => d.dirty === true);
  const [only] = dirty;

  if (only === undefined) return null;

  if (dirty.length === 1) return `${basename(only.path)}: ${only.deleted === true ? "deleted, unsaved" : "unsaved changes"}`;

  const names = Arr.map(dirty, (d) => basename(d.path));

  return `${dirty.length} files with unsaved changes: ${Arr.join(names.slice(0, 4), ", ")}${names.length > 4 ? ", …" : ""}`;
}

/** Each tab's label: the file's name, and for names two tabs share, the
 *  folder that tells them apart (its last part). -> [{ name, hint }] */
export function tabLabels(paths: readonly string[]): TabLabel[] {
  const names = Arr.map(paths, (p) => basename(p) || "untitled");

  return Arr.map(paths, (p, i) => {
    const name = names[i] ?? "untitled";
    const same = Arr.filter(paths, (_q, j) => j !== i && names[j] === name);

    if (same.length === 0) return { name, hint: null };

    // The shortest tail of the folder that no twin shares.
    const parts = Arr.filter(Str.split(dirname(p), "/"), Boolean);

    for (let n = 1; n <= parts.length; n++) {
      const tail = Arr.join(parts.slice(-n), "/");

      if (Arr.every(same, (q) => Arr.join(Arr.filter(Str.split(dirname(q), "/"), Boolean).slice(-n), "/") !== tail)) return { name, hint: tail };
    }

    return { name, hint: parts.slice(-1)[0] ?? "/" };
  });
}

/** A tab's label: the file's name, and the folder that tells twins apart. */
export interface TabLabel {
  readonly name: string;
  readonly hint: string | null;
}

/** A tab's width on the strip (px, unzoomed): its padding, the unsaved mark,
 *  the file's type mark (file-icons.ts), the name (cut at MAX_NAME), the
 *  folder hint and the close box. */
export const TAB_PAD = 10;

export const MAX_NAME = 26;

export const CHAR_W = 6.6;

export function tabWidth(label: TabLabel): number {
  const chars = Math.min(label.name.length, MAX_NAME) + ((label.hint !== null && label.hint !== "") ? Math.min(label.hint.length, 18) + 3 : 0);

  return Math.round(TAB_PAD * 2 + 8 + 6 + ICON_SIZE + 6 + chars * CHAR_W + 6 + 14);
}

/** Which tabs fit in `room` px with the shown one among them: [from, to)
 *  and how many are left out on each side (the strip's ‹ n and n › marks
 *  take MORE px each). */
export const MORE = 30;

/** The tabs on the strip: [from, to), and how many are left out before and after. */
export interface Visible {
  readonly from: number;
  readonly to: number;
  readonly before: number;
  readonly after: number;
}

export function visibleTabs(widths: readonly number[], active: number, room: number): Visible {
  const n = widths.length;

  if (n === 0) return { from: 0, to: 0, before: 0, after: 0 };

  const total = Arr.reduce(widths, 0, (a, b) => a + b);

  if (total <= room) return { from: 0, to: n, before: 0, after: 0 };

  const width = (i: number): number => widths[i] ?? 0;
  let from = Math.max(0, Math.min(active, n - 1));
  let to = from + 1;
  let used = width(from);
  const fits = (w: number, f: number, t: number): boolean => used + w + (f > 0 ? MORE : 0) + (t < n ? MORE : 0) <= room;

  // Grow to the right first (the tabs after the shown one), then to the left.
  for (;;) {
    if (to < n && fits(width(to), from, to + 1)) {
      used += width(to);
      to++;
      continue;
    }

    if (from > 0 && fits(width(from - 1), from - 1, to)) {
      from--;
      used += width(from);
      continue;
    }

    break;
  }

  return { from, to, before: from, after: n - to };
}

/** The strip shows from two tabs on: one file's name and unsaved mark are the bar's. */
export const showStrip = (count: number): boolean => count > 1;

// ---- moving a tab (a drag along the strip, ]B / [B, cmd-k < / >)

/** How far (px) a press moves before it's a drag rather than a click. */
export const DRAG_START = 4;

/** The gap the pointer is over in tab `index`: before it, or after it (its
 *  right half). `x`, `width`: the pointer's place in the tab, its width. */
export function gapAt(index: number, x: number, width: number): Gap {
  return { index, after: x >= width / 2 };
}

/** A gap between tabs: before tab `index` or after it; `index` null: past the last tab. */
export interface Gap {
  readonly index: number | null;
  readonly after?: boolean;
}

/** Where tab `from` of `count` ends up dropped into `gap` ({ index, after },
 *  or { index: null } the strip past the last tab): its new index, or null
 *  when the drop leaves it where it is (over itself or its own gaps). */
export function dropIndex(count: number, from: number, gap: Gap | null | undefined): number | null {
  if ((gap === null || gap === undefined) || from < 0 || from >= count) return null;

  let at: number;

  if (gap.index === null) at = count - 1;
  else {
    if (gap.index === from) return null;
    // The place among the others, then counted with the dragged one out.
    at = gap.index + (gap.after === true ? 1 : 0);

    if (at > from) at -= 1;
  }

  return at === from ? null : at;
}

/** Where the stake stands for a drop of `from` at `to` (dropIndex's): at the
 *  left edge of tab `before` (an index in the strip as it is), or at the end
 *  (`before` null). A gap after a tab is drawn as the one before the next. */
export function stakeAt(count: number, from: number, to: number | null | undefined): { readonly before: number | null } | null {
  if (to === null || to === undefined) return null;

  const before = to < from ? to : to + 1;

  return { before: before >= count ? null : before };
}

/** The list with item `from` moved to index `to`. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  const taken = out.splice(from, 1);

  out.splice(to, 0, ...taken);

  return out;
}

// ---- drawn tabs: what the preview shows, as a tab (viewer.ts, kinds.ts)

/** What a file is as a tab: "look" (drawn only: pictures, PDFs, databases,
 *  fonts, clips), "either" (drawn or as text: tables, patches, SVG) or "text". */
export function tabKind(path: string): TabKind {
  const kind = kindOf(path);

  if (kind === null) return "text";

  if (kind === "table" || kind === "diff" || /\.svg$/i.test(path)) return "either";

  return "look";
}

/** What a file is as a tab (tabKind). */
export type TabKind = "look" | "either" | "text";

/** How a request asks for a file: opened to be looked at, and the view asked for. */
export interface Asked {
  readonly look?: boolean;
  readonly view?: EditorView | null;
}

/** A view that shows the text. */
const isTextView = (view: EditorView | null): boolean => view === "text" || view === "split" || view === "rendered";

/** Whether a new tab of `path` starts drawn: always for "look" files; an
 *  "either" one when it was opened to be looked at (`look`: a files pane's
 *  open, a terminal's link) and no text view was asked for. */
export function startsDrawn(path: string, { look = false, view = null }: Asked = {}): boolean {
  const k = tabKind(path);

  if (k === "look") return true;

  if (k === "either") return view === "preview" || (look && !isTextView(view));

  return false;
}

/** Where a request takes an open tab: `view` "preview" draws an "either"
 *  file, "text" / "split" / "rendered" show its text; a "look" file stays
 *  drawn; `look` alone (an open, not an edit) leaves an open tab as it is.
 *  -> true (drawn), false (text) or null (unchanged). */
export function drawnAfter(path: string, { view = null }: Asked = {}): boolean | null {
  const k = tabKind(path);

  if (k === "look") return true;

  if (k === "text" || view === null) return null;

  return view === "preview" ? true : isTextView(view) ? false : null;
}

/** A drawn tab's keys (the keys overview lists them). */
export const LOOK_KEYS: readonly KeyRow[] = [
  ["H L gt gT", "previous / next tab"], ["]b [b", "next / previous tab"], ["]B [B", "move the tab right / left"],
  ["j k J K", "scroll (tables, patches, a PDF's pages)"], ["e", "as text (a table, patch or SVG)"],
  ["p", "in the preview pane"], ["o", "the system's app"], ["y", "copy the path"], ["d", "close the tab"], ["?", "keys"],
];

/** What a key on a drawn tab does. */
export type LookAct = "prev-tab" | "next-tab" | "move-tab-right" | "move-tab-left" | "down" | "up" | "text" | "pane" | "system" | "copy" | "close" | "keys";

/** The keys (typed, a pending prefix included) and what they do. */
const LOOK_ACTS: ReadonlyMap<string, LookAct> = new Map<string, LookAct>([
  ["H", "prev-tab"], ["gT", "prev-tab"], ["[b", "prev-tab"], ["L", "next-tab"], ["gt", "next-tab"], ["]b", "next-tab"],
  ["]B", "move-tab-right"], ["[B", "move-tab-left"],
  ["j", "down"], ["J", "down"], ["down", "down"], ["pagedown", "down"], ["space", "down"], ["k", "up"], ["K", "up"], ["up", "up"], ["pageup", "up"],
  ["e", "text"], ["p", "pane"], ["o", "system"], ["y", "copy"], ["d", "close"], ["?", "keys"],
]);

/** What a key on a drawn tab came to: what to do, whether it's taken, what waits for the next key. */
export interface LookKey {
  readonly act: LookAct | null;
  readonly taken: boolean;
  readonly pending: string;
}

/** The character a key types (shift-h is H, a German ? is ?), else the key's name (down, space). */
function typed(e: KeyEvent, space: boolean): string {
  const key = e.key;
  const ch = e.key_char;

  if (Predicate.isString(ch) && ch.length === 1 && (space || ch !== " ")) return ch;

  return key.length === 1 ? (e.modifiers.shift ? Str.toUpperCase(key) : key) : key;
}

/** A key on a drawn tab, after `pending` (g, ] or [ waiting for the next):
 *  -> { act, taken, pending }. Keys with cmd / ctrl / alt go on to the app. */
export function lookAction(pending: string, e: KeyEvent): LookKey {
  const m = e.modifiers;
  const key = e.key;

  if (["shift", "control", "alt", "platform", "function", "capslock"].includes(key)) return { act: null, taken: false, pending };

  if (m.platform || m.control || m.alt) return { act: null, taken: false, pending: "" };

  if (key === "escape") return { act: null, taken: Boolean(pending), pending: "" };

  // The typed character (shift-h is H, a German ? is ?), else the key's name (down, space).
  const ch = typed(e, false);

  if (pending === "" && (ch === "g" || ch === "]" || ch === "[")) return { act: null, taken: true, pending: ch };

  const act = LOOK_ACTS.get(pending + ch) ?? null;

  return { act, taken: Boolean(act) || Boolean(pending), pending: "" };
}

// ---- the tab's menu (a right-click on a tab, space b m, the tab-menu command)

/** What the tab menu does. */
export type MenuAct = "pop-out" | "pop-out-tab" | "pop-in" | "move-left" | "move-right" | "copy-path" | "close" | "close-others";

/** An entry of the tab menu: its letter, what it does, its words. */
export interface MenuItem {
  readonly key: string;
  readonly act: MenuAct;
  readonly label: string;
}

/** The tab a menu is for: how many tabs, its index, another editor beside, a scratchpad's. */
export interface MenuFor {
  readonly count: number;
  readonly index: number;
  readonly others?: boolean;
  readonly scratch?: boolean;
}

/** What a key in the tab menu came to: the marked entry, what to run, whether it closes. */
export interface MenuKey {
  readonly at: number;
  readonly act: MenuAct | null;
  readonly close: boolean;
  readonly taken: boolean;
}

/** The tab menu's entries for tab `index` of `count`: pop out (beside, or
 *  to a tab of its own), into the editor beside (`others`: another editor in
 *  the window's tab), move left / right, close, close the others. */
export function tabMenuItems({ count, index, others = false, scratch = false }: MenuFor): MenuItem[] {
  const item = (key: string, act: MenuAct, label: string): MenuItem => ({ key, act, label });

  return [
    ...(scratch ? [] : [item("o", "pop-out", "Pop out into its own pane"), item("t", "pop-out-tab", "Pop out into a new tab")]),
    ...(others && !scratch ? [item("i", "pop-in", "Move into the editor beside")] : []),
    ...(index > 0 ? [item("h", "move-left", "Move left")] : []),
    ...(index < count - 1 ? [item("l", "move-right", "Move right")] : []),
    item("y", "copy-path", "Copy its path"),
    item("d", "close", "Close"),
    ...(count > 1 ? [item("D", "close-others", "Close the others")] : []),
  ];
}

/** A key in the tab menu: j k ↑ ↓ move (wrapping), enter / space run the
 *  marked entry, an entry's letter runs it, esc or q closes. -> { at, act, close } */
export function tabMenuKey(items: readonly MenuItem[], at: number, e: KeyEvent): MenuKey {
  const key = e.key;
  const m = e.modifiers;

  if (m.platform || m.control || m.alt) return { at, act: null, close: false, taken: false };

  const ch = typed(e, true);
  const n = items.length;

  if (key === "escape") return { at, act: null, close: true, taken: true };

  if (key === "down" || ch === "j") return { at: (at + 1) % n, act: null, close: false, taken: true };

  if (key === "up" || ch === "k") return { at: (at + n - 1) % n, act: null, close: false, taken: true };

  if (key === "enter" || key === "space") return { at, act: items[at]?.act ?? null, close: true, taken: true };
  const hit = Option.getOrUndefined(Arr.findFirst(items, (x) => x.key === ch));

  if (hit !== undefined) return { at, act: hit.act, close: true, taken: true };

  // q closes, as in every menu (no entry is q's).
  return { at, act: null, close: ch === "q", taken: true };
}

/** What a tab hands to the editor it goes to (popped out, or moved into
 *  another): its text when it has unsaved changes, what's on disk, the caret,
 *  the first line shown, its Markdown view, wrap, drawn. Undo stays behind:
 *  it lives in the editor it was typed in. */
export function handover(d: HandoverFrom, slot: string, now: number): Handover {
  let caret: EditorPosition = { line: 0, col: 0 };
  let top = 0;

  try {
    caret = d.editor?.cursor() ?? caret;
  } catch {
    /* the start */
  }

  try {
    top = Number(d.editor?.top_line()) || 0;
  } catch {
    /* the top */
  }

  return {
    slot,
    path: d.path,
    text: d.dirty === true ? (d.editor?.value() ?? null) : null,
    saved: d.saved ?? null,
    caret,
    top,
    view: d.view ?? null,
    wrap: Boolean(d.softWrap),
    look: Boolean(d.look),
    at: now,
  };
}

/** The tab being handed over: its file, its editor, unsaved changes, what's on disk, its view. */
export interface HandoverFrom {
  readonly path: string;
  readonly editor?: Pick<EditorState, "cursor" | "top_line" | "value"> | null;
  readonly dirty?: boolean;
  readonly saved?: string | null;
  readonly view?: EditorView | null;
  readonly softWrap?: boolean;
  readonly look?: boolean;
}

/** Shared `editor.handover`: a tab on its way to the editor whose slot it names (this mod's
 *  copies write and read it). */
export const HandoverSchema = Schema.Struct({
  slot: Schema.String,
  path: Schema.String,
  text: Schema.NullOr(Schema.String),
  saved: Schema.NullOr(Schema.String),
  caret: Schema.Struct({ line: Schema.Finite, col: Schema.Finite }),
  top: Schema.Finite,
  view: Schema.NullOr(EditorViewSchema),
  wrap: Schema.Boolean,
  look: Schema.Boolean,
  at: Schema.Finite,
});

export type Handover = typeof HandoverSchema.Type;

export const HANDOVER_KEY = sharedKey(HANDOVER, Schema.NullOr(HandoverSchema));

/** A handover meant for this editor (`slot`) and file, fresh (10 s). */
export function handoverFor(h: Handover | null | undefined, slot: string | null | undefined, path: string | null | undefined, now: number): Handover | null {
  return h !== null && h !== undefined && h.slot === slot && h.path === path && now - h.at < 10000 ? h : null;
}
