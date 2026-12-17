// The desk's keys (the concept's, git's way): one table for what a key does,
// the foot's hints and the ? overview. A key acts on the panel that has the
// keyboard ([1] what needs you, [2] the fireflies, [3] the log) and its row.
//
//   j k ↓ ↑ move · g G first / last · tab shift-tab the next / previous panel
//   1-9 the nth thing that needs you
//   enter   a firefly: its tab · a blocked firefly's prompt: the notifications
//           mod's answer, on its request · an ask with a file: open it
//   r b d s l   [4] shows its report, brief, diff, screen, log
//   o open what [4] shows in its mod (markdown, editor, git's review, a peek)
//   p peek at its screen · v its shots in preview · f a follow-up to it
//   y yes (logged, sent to the orchestrator) · n not now · c copy the command · x done
//   ] [ the next / previous orchestrator's batch · R read again
//   ? keys · q esc close

import { Array as Arr } from "effect";
import type { KeyEvent } from "gpui-kit";
import type { KeyRow, KeySection } from "@fireflies/keyhelp";
import type { Focus } from "./state.ts";

/** A row of the table: its label, the keys that do it, the action, what it does, where. */
type Row = readonly [label: string, keys: readonly string[], action: string, what: string, where: "move" | "firefly" | "needs you" | "desk"];

export const BINDINGS = [
  ["j ↓", ["j", "down"], "down", "down", "move"],
  ["k ↑", ["k", "up"], "up", "up", "move"],
  ["g", ["g", "home"], "first", "first", "move"],
  ["G", ["G", "end"], "last", "last", "move"],
  ["tab", ["tab"], "next-panel", "the next panel", "move"],
  ["shift-tab", ["shift-tab"], "prev-panel", "the previous panel", "move"],
  ["1-9", ["1", "2", "3", "4", "5", "6", "7", "8", "9"], "pick", "the nth that needs you", "move"],
  ["enter", ["enter"], "enter", "its tab · answer its prompt · open", "firefly"],
  ["r", ["r"], "tab-report", "its report", "firefly"],
  ["b", ["b"], "tab-brief", "its brief", "firefly"],
  ["d", ["d"], "tab-diff", "its diff against integrate", "firefly"],
  ["s", ["s"], "tab-screen", "its screen", "firefly"],
  ["l", ["l"], "tab-log", "its part of the log", "firefly"],
  ["o", ["o"], "open", "open that in its mod", "firefly"],
  ["p", ["p"], "peek", "peek at its terminal", "firefly"],
  ["v", ["v"], "shots", "its shots in preview", "firefly"],
  ["f", ["f"], "follow", "a follow-up to it", "firefly"],
  ["y", ["y"], "yes", "yes: sent to the orchestrator", "needs you"],
  ["n", ["n"], "no", "not now", "needs you"],
  ["c", ["c"], "copy", "copy its command", "needs you"],
  ["x", ["x"], "done", "done: you did it", "needs you"],
  ["]", ["]"], "next-batch", "the next orchestrator's batch", "desk"],
  ["[", ["["], "prev-batch", "the previous orchestrator's batch", "desk"],
  ["R", ["R"], "refresh", "read again now", "desk"],
  ["?", ["?"], "keys", "keys", "desk"],
  ["q esc", ["q", "escape"], "close", "close", "desk"],
] as const satisfies readonly Row[];

export type Action = (typeof BINDINGS)[number][2];

const ROWS: readonly Row[] = BINDINGS;

/** Each key's action. */
const BY_KEY: ReadonlyMap<string, Action> = new Map(Arr.flatMap(BINDINGS, (r): (readonly [string, Action])[] => Arr.map(r[1], (k: string) => [k, r[2]] as const)));

/** The key as the table names it: the typed character for printable keys, shift-tab for tab with shift. */
export function keyName(e: KeyEvent): string | null {
  const m = e.modifiers;

  if (m.platform || m.control || m.alt) return null;

  if (e.key === "tab") return m.shift ? "shift-tab" : "tab";

  const c = e.key_char;

  return c !== undefined && c !== null && c.length === 1 && c !== " " ? c : e.key;
}

/** What a key does, and the number for 1-9. */
export interface Pressed {
  readonly action: Action;
  readonly n: number;
}

export function pressed(e: KeyEvent): Pressed | null {
  const name = keyName(e);

  return name === null ? null : named(name);
}

/** What the key the table calls `name` does (a click on a key's button). */
export function named(name: string): Pressed | null {
  const action = BY_KEY.get(name);

  return action === undefined ? null : { action, n: Number(name) };
}

/** The foot's hints for the panel that has the keyboard. */
export function hints(focus: Focus): readonly KeyRow[] {
  const shown = focus === "asks" ? ["j k", "enter", "y", "n", "c", "x", "o", "1-9"] : ["j k", "enter", "r", "b", "d", "s", "o", "f", "p", "1-9"];

  const words: ReadonlyMap<string, string> = new Map([
    ["j k", "move"], ["enter", focus === "asks" ? "answer · open" : "its tab"], ["y", "yes"], ["n", "not now"], ["c", "copy"], ["x", "done"], ["o", "open"],
    ["1-9", "needs you"], ["r", "report"], ["b", "brief"], ["d", "diff"], ["s", "screen"], ["f", "follow-up"], ["p", "peek"],
  ]);

  return Arr.map(shown, (k) => [k, words.get(k) ?? ""] as const);
}

/** The ? overview: the table by section. */
export function keySections(): readonly KeySection[] {
  const titles = ["move", "firefly", "needs you", "desk"] as const;

  return Arr.map(titles, (title) => ({ title, keys: Arr.map(Arr.filter(ROWS, (r) => r[4] === title), (r) => [r[0], r[3]] as const) }));
}
