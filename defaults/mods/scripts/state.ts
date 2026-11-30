// The script runner's state: its props and shared records (the open deck,
// the prompts, recent runs, found scripts, nix flakes), its sizes, and the
// shapes it holds (a question, a run's output, a chip, the password bar).

import type { Color } from "gpui-kit";
import { Array as Arr, Option, Schema, String as Str } from "effect";
import { listOf, mapOf, sharedKey } from "@fireflies/kit";
import { home, props } from "herdr";
import type { Row, Script } from "./detect.ts";
import { ScriptSchema } from "./detect.ts";
import { JsonObjectSchema } from "./nix.ts";
import type { Run } from "./runs.ts";

export const ART = "mods/nocturne/art";

/** A space that doesn't collapse or break (a typed filter's, an output line's). */
export const NBSP = String.fromCharCode(160);

/** `text` with its spaces kept as drawn. */
export const keepSpaces = (text: string) => Str.replaceAll(" ", NBSP)(text);

/** What the deck is opened with: by the tab strip ({ folder, on, focus,
 *  show?, again? }, ../nocturne/scripts.ts toggleDeck), or as the bar of a
 *  switch's password window ({ password: address, name }, ../nocturne/prompt.ts). */
export const DeckPropsSchema = Schema.Struct({
  overlay: Schema.optionalKey(Schema.String),
  slot: Schema.optionalKey(Schema.String),
  folder: Schema.optionalKey(Schema.NullOr(Schema.String)),
  on: Schema.optionalKey(Schema.NullOr(Schema.String)),
  focus: Schema.optionalKey(Schema.String),
  show: Schema.optionalKey(Schema.String),
  again: Schema.optionalKey(Schema.Boolean),
  password: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
});

export type DeckProps = typeof DeckPropsSchema.Type;

export const NO_PROPS: DeckProps = {};

const readProps = Schema.decodeUnknownOption(DeckPropsSchema);

/** This copy's props; props of another shape are none. */
export const deckProps = (): DeckProps => Option.getOrElse(readProps(props()), () => NO_PROPS);

// The tab strip's note that the deck is open (../nocturne/scripts.ts DECK).
export const DECK = sharedKey("scripts.deck", Schema.NullOr(Schema.Struct({ id: Schema.String, beat: Schema.Finite })));

// The switch password windows ../nocturne/prompt.ts opens, by run: this copy
// is the bar of one when props has { password: address, name }. Each is
// { id } (the window, null while it opens) or { closed: true } (cancelled here).
export const PROMPTS = sharedKey("scripts.prompts", mapOf(Schema.Union([Schema.Struct({ id: Schema.NullOr(Schema.String) }), Schema.Struct({ closed: Schema.Literal(true) })])));

// The deck's key context and its esc (init).
export const CONTEXT = "NocturneScriptsDeck";
export const ESCAPE = "nocturne_scripts_escape";

// The last scripts run per folder, newest first: { "<machine>:<folder>": [id] }.
export const RECENT = sharedKey("scripts.recent", mapOf(Schema.Array(Schema.String)));

// What each folder had last time, shown at once while it's looked at again
// (a script kept in another shape is left out, not the folder's list).
export const FOUND = sharedKey("scripts.found", ScriptSchema.pipe(listOf, mapOf));

// Each flake's last `nix flake show --json`: { "<machine>:<folder>": { at, show } }.
export const FLAKE = sharedKey("scripts.flake", mapOf(Schema.Struct({ show: JsonObjectSchema, at: Schema.optionalKey(Schema.Finite) })));

// A flake evaluated this recently isn't evaluated again on the next open.
export const FLAKE_FRESH = 30000;

export const H = 470;
export const HEAD = 36;
export const SECTION = 24;
export const ROW = 26;
export const INPUT = 32;
export const FOOT = 26;
export const RUNS_SHOWN = 5;

// A run's chips (runChips): their height, the most room they take (asking
// "again?" the widest), and how long a "stop?" / "again?" waits for the
// second press (ms).
export const CHIP = 20;
export const CHIPS_W = 140;
export const ASK_MS = 3000;

export const ICON = (n: string) => `mods/workspace-chrome/${n}.svg`;
export const OWN = (n: string) => `mods/scripts/${n}.svg`;

/** The keys entry where ? types (the filter): cmd-k then ?, as in the editor. */
export const CHORD = "cmd-k ?";

export function short(folder: string | null) {
  if (folder === null || folder === "") return "";

  const h = home();

  if (folder === h) return "~";

  return Str.startsWith(`${h}/`)(folder) ? `~${Str.slice(h.length)(folder)}` : folder;
}

/** What a script row says beside its name: what it runs (package.json's
 *  line, a recipe's parameters), else its command when that says more than
 *  "<runner> <name>". */
export function aside(s: Script) {
  if (s.hint !== undefined && s.hint !== "") return s.hint;

  const plain = [`${s.runner} ${s.name}`, `${s.runner} run ${s.name}`, `${s.runner} task ${s.name}`];

  return Arr.contains(plain, s.cmd) ? "" : s.cmd;
}

/** A terminal escape: ESC [ parameters, a letter (built from its code: a control character in a pattern reads as a slip). */
const ESCAPES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");

/** `line` without its terminal escapes (ESC [ … a letter). */
export function plain(line: string) {
  return Str.replace(ESCAPES, "")(line);
}


/** What a run's chips and keys do. */
export type Act = "watch" | "stop" | "dismiss" | "again";

/** The presses that ask first on a running one (ASK_MS). */
export type Asked = "stop" | "again";

/** A press asked for: the same one again on the same run before `until` does it. */
export interface Asking {
  readonly what: Asked;
  readonly address: string;
  readonly until: number;
}

/** An ended run's output, shown in place of the scripts. */
export interface Output {
  readonly r: Run;
  /** Its last lines; null while they're read. */
  lines: string[] | null;
  /** Lines scrolled back from the end. */
  back: number;
  /** It failed for want of App Management (nix.ts APP_MANAGEMENT). */
  grant: boolean;
  /** Lines that fit (outputView); null before its first draw. */
  shown: number | null;
  /** The cursor was put on its run. */
  placed: boolean;
}

/** One row the cursor moves over: a run, then the scripts. */
export type Item = { readonly kind: "run"; readonly r: Run } | { readonly kind: "script"; readonly row: Row };

/** A run's control (chip). */
export interface Chip {
  readonly mark: string;
  readonly key: string;
  readonly tip: string;
  readonly color?: Color | null;
  readonly asking?: boolean;
  readonly ask?: string;
}

/** The bar of a switch's password window: its run and its name. */
export interface PasswordBar {
  readonly address: string;
  readonly name: string;
}

/** Where a script row and its group's head sit in the list. */
export interface Top {
  readonly head: boolean;
  readonly title: number;
  readonly row: number;
}
