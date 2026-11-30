// The picker's props, its shared note, its rows and the small helpers its
// view draws with (main.ts).

import type { Color } from "gpui-kit";
import type { Props } from "gpui-shell";
import type { Theme } from "herdr";
import { props, settings, home } from "herdr";
import { Option, Schema, String as Str } from "effect";
import { sharedKey } from "@fireflies/kit";
import { edge, pick } from "@fireflies/look";
import type { FoundFile, GrepRow, Run } from "./logic.ts";

/** What the picker is opened with (nocturne/picker.ts, `openOverlay` adds `overlay`). */
export const PickerPropsSchema = Schema.Struct({
  mode: Schema.optionalKey(Schema.String),
  folder: Schema.optionalKey(Schema.NullOr(Schema.String)),
  // To try, best first: the first that's there is searched.
  folders: Schema.optionalKey(Schema.Array(Schema.String)),
  // The space's folder, named when none is there.
  space: Schema.optionalKey(Schema.NullOr(Schema.String)),
  on: Schema.optionalKey(Schema.NullOr(Schema.String)),
  // The box's first text.
  query: Schema.optionalKey(Schema.String),
  overlay: Schema.optionalKey(Schema.String),
});

export type PickerProps = typeof PickerPropsSchema.Type;

const decodeProps = Schema.decodeUnknownOption(PickerPropsSchema);

/** The props the app holds for this copy, else those `init` was given, else none. */
export const pickerProps = (p?: Props): PickerProps => Option.getOrElse(Option.orElse(decodeProps(props()), () => decodeProps(p)), () => ({}));

/** The folders a picker's props name, best first. */
export const foldersOf = (pr: PickerProps): readonly string[] => {
  if (pr.folders !== undefined && pr.folders.length > 0) return pr.folders;

  return pr.folder === undefined || pr.folder === null || pr.folder === "" ? [] : [pr.folder];
};

// nocturne/picker.ts's note of the open picker: { id, mode }.
export const OPEN = sharedKey("nocturne.picker-open", Schema.NullOr(Schema.Struct({ id: Schema.String, mode: Schema.Literals(["files", "grep"]) })));

/** fff's file row: its path in the root, and what fff says of it. */
export interface FileRow {
  readonly head: false;
  readonly path: string;
  readonly file: FoundFile;
}

/** A row of the list: a file (files), or a file's head or one of its lines (grep). */
export type Row = FileRow | GrepRow;

/** The picked file around its line; `note` when it can't be shown. */
export interface Preview {
  readonly path: string;
  readonly line: number;
  readonly count: number;
  readonly from: number;
  readonly lines: readonly string[];
  readonly runs: readonly (readonly Run[])[];
  readonly lang: string | null;
  readonly note: string | null;
}

/** A file's git state, in its color. */
export function gitColor(t: Theme, g: string): Color {
  switch (g) {
    case "M": return t.ansi3;
    case "A": return t.ansi2;
    case "U": return t.ansi5;
    case "D": return t.ansi1;
    case "R": return t.ansi4;
    case "!": return t.ansi9;
    default: return t.dim;
  }
}

/** The zoom the window draws at (1 when it isn't a positive number). */
export const zoom = (): number => {
  const z = settings().zoom;

  return z > 0 ? z : 1;
};

export const tilde = (p: string): string => {
  const h = home();

  return h !== "" && Str.startsWith(`${h}/`)(p) ? `~${Str.slice(h.length)(p)}` : p;
};

/** A preview that says why there's no text. */
export const noted = (path: string, line: number, note: string): Preview => ({ path, line, count: 0, from: 1, lines: [], runs: [], lang: null, note });

/** The row under the pointer: nocturne's edge tone, or upstream's hover. */
export const hovered = (t: Theme): Color => pick<Color>(`${edge(t)}55`, t.hover);

/** grep's note: a regex that didn't compile, more matches than shown, an index still growing. */
export function grepNote(error: string | null, truncated: boolean, scanning: boolean): string | null {
  if (error !== null && error !== "") return `regex: ${error} (searched as text)`;

  if (truncated) return "more matches: type more to narrow";

  return scanning ? "indexing the folder…" : null;
}
