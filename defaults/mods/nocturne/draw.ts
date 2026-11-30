// One draw's reads. A render asks for the same things many times: a
// terminal's labels once per agent and again in every comparison of the sort,
// a shared key once per row that shows it. Each terminals() hands the whole
// listing over (every terminal with its argv: an agent started with a brief
// carries kilobytes), and each read of a shared key decodes it through its
// schema. Asked afresh each time, a sidebar with a dozen agents ran past the
// render's 50 ms budget and stopped drawing ("could not be re-rendered", seen
// 2026-11-16). So a render runs inside oneDraw: the listing is read and
// decoded once, and each shared key decoded at most once, for all of it.
// Outside a draw (a key, a click, a command) every read is fresh.

// herdr as a namespace, each function looked up when called: a test's partial stand-in still loads Nocturne.
import * as herdr from "herdr";
import { Clock, Option, Schema } from "effect";
import { listOf, writeShared } from "@fireflies/kit";
import type { Codec, SharedKey } from "@fireflies/kit";
import { runtime } from "./fx.ts";
import { TerminalSchema } from "./schemas.ts";
import type { Terminal } from "./schemas.ts";

/** herdr-core's listing, entry by entry (a terminal of another shape is left out, not the listing). */
const decodeListing = Schema.decodeUnknownOption(listOf(TerminalSchema));

/** A shared key's value as one draw read it (undefined: absent or of another shape), and the schema it was read with. */
interface Kept {
  readonly schema: Codec<unknown, unknown>;
  readonly value: unknown;
}

/** The draw under way: its listing (read on first ask) and the shared keys it read. */
interface Draw {
  readonly at: number;
  listing: readonly Terminal[] | null;
  readonly kept: Map<string, Kept>;
}

/** A draw the engine cut off (past its 50 ms budget) never reached its end: a read outside any draw
 *  counts it as over after this (ms). Long enough that a slow draw keeps its one listing to its end. */
const DRAW_MS = 1000;
let current: Draw | null = null;

/** What reads decoded (the draw-cost test counts one draw's): listings, and shared keys read through their schemas. */
export const decoded = { listings: 0, keys: 0 };

const millis = (): number => runtime.now(Clock.currentTimeMillis);

const drawNow = (): Draw | null => {
  if (current === null) return null;

  const age = millis() - current.at;

  return age >= 0 && age < DRAW_MS ? current : null;
};

const listed = (): readonly Terminal[] => {
  decoded.listings++;

  return Option.getOrElse(decodeListing(herdr.terminals()), () => []);
};

/** Every terminal herdr-core lists, as Nocturne reads them: the draw's one listing, or a fresh one outside a draw. */
export function terminalsNow(): readonly Terminal[] {
  const d = drawNow();

  if (d === null) return listed();

  if (d.listing === null) d.listing = listed();

  return d.listing;
}

const isA = <A, I>(_key: SharedKey<A, I>, value: unknown): value is A => value !== undefined;

/** `key`'s value (`fallback` when absent or of another shape): decoded once per draw, fresh outside one. */
export function readNow<A, I>(key: SharedKey<A, I>, fallback: A): A {
  const d = drawNow();
  const kept = d?.kept.get(key.name);

  // The same schema (a key's own; keys made per call share one) is the same reading.
  if (kept !== undefined && kept.schema === key.schema) return isA(key, kept.value) ? kept.value : fallback;

  decoded.keys++;

  const value = Option.getOrUndefined(Schema.decodeUnknownOption(key.schema)(herdr.shared(key.name)));

  d?.kept.set(key.name, { schema: key.schema, value });

  return value === undefined ? fallback : value;
}

/** Writes `key` (through its schema); a draw under way reads it afresh. */
export function writeNow<A, I>(key: SharedKey<A, I>, value: A): boolean {
  drawNow()?.kept.delete(key.name);

  return writeShared(herdr.setShared, key, value);
}

/** Runs a render with one listing and one reading of each shared key for all of it: a draw under way
 *  is joined (a part's render inside the copy's), else one starts. */
export function oneDraw<A>(draw: () => A): A {
  return drawNow() !== null ? draw() : freshDraw(draw);
}

/** Runs a copy's whole render as a draw of its own (main.ts): one cut off before it is over and done with. */
export function freshDraw<A>(draw: () => A): A {
  current = { at: millis(), listing: null, kept: new Map() };

  try {
    return draw();
  } finally {
    current = null;
  }
}
