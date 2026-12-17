// What a finger reaches on a phone (docs/touch-mods.md): every action of the
// desk's key table (keytable.ts BINDINGS, what ? lists) has a place: a
// control drawn on the list (op-), on a firefly in full (od-) or in an ask's
// answers at the foot (oa-), an entry of ⋯ (its id), a chip, or a finger's
// own way with the words that say how. scripts/orchestra-touch.test.ts walks
// the table and finds each drawn place: none is left out.

import type { Action } from "./keytable.ts";

/** Where an act is on a phone. */
export type Place =
  | { readonly where: "bar"; readonly id: string }
  | { readonly where: "chip"; readonly id: string }
  | { readonly where: "more"; readonly id: string }
  | { readonly where: "finger"; readonly how: string };

const bar = (id: string): Place => ({ where: "bar", id });
const chip = (id: string): Place => ({ where: "chip", id });
const more = (id: string): Place => ({ where: "more", id });
const finger = (how: string): Place => ({ where: "finger", how });

/** Each action of the key table by its place. */
export const PLACES: ReadonlyMap<Action, Place> = new Map<Action, Place>([
  ["down", finger("scroll the column")],
  ["up", finger("scroll the column")],
  ["first", finger("scroll to the top")],
  ["last", finger("scroll to the end")],
  ["next-panel", finger("one column: the panels follow each other, scroll")],
  ["prev-panel", finger("one column: the panels follow each other, scroll")],
  ["pick", finger("tap a row under needs you")],
  ["enter", bar("od-terminal")],
  ["tab-report", chip("od-chip-report")],
  ["tab-brief", chip("od-chip-brief")],
  ["tab-diff", chip("od-chip-diff")],
  ["tab-screen", chip("od-chip-screen")],
  ["tab-log", chip("od-chip-log")],
  ["open", more("od-x-open")],
  ["peek", chip("od-chip-screen")],
  ["shots", more("od-x-shots")],
  ["follow", bar("od-follow")],
  ["yes", bar("oa-yes")],
  ["no", bar("oa-no")],
  ["copy", bar("oa-copy")],
  ["done", bar("oa-done")],
  ["next-batch", more("op-x-next")],
  ["prev-batch", more("op-x-prev")],
  ["refresh", more("op-x-read")],
  ["keys", finger("no keys to list by finger")],
  ["close", finger("the app's sheet: swipe down")],
]);
