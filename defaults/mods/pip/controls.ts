// The player's bar: its controls in bar order, in four sections with a
// dithered seam between them (where the video came from, playback, where it
// goes, the player's own), and which of them a bar of a given width shows
// (the rest go into ⋯, in the same sections).

import { Array as Arr, Order } from "effect";
import type { PlainIcon } from "@fireflies/look";
import type { ControlId } from "./commands.ts";
import { SKIP } from "./commands.ts";

/** What a control's glyph and name depend on. */
export interface PlayerState {
  readonly playing: boolean;
  readonly muted: boolean;
  readonly snap: boolean;
}

/** A glyph or name, following the player (`always` for a fixed one). */
type Label = (s: PlayerState) => string;

const always = (text: string): Label => () => text;

export const label = (v: Label, s: PlayerState): string => v(s);

type Section = "from" | "play" | "to" | "window";

/** A control's mark: a glyph (and the line icon a plain layout draws for it, where there is one), or one of icons/ by name. */
type Mark = { readonly glyph: Label; readonly plain: PlainIcon | null } | { readonly icon: (s: PlayerState) => string };

/** One control of the bar (and of its ⋯ menu). */
export interface Control {
  readonly id: ControlId;
  readonly section: Section;
  /** The lower, the longer it stays on a narrow bar. */
  readonly keep: number;
  readonly mark: Mark;
  readonly name: Label;
  /** Only on the window, not in a pane. */
  readonly window?: true;
  /** Its mark in the accent while this holds (a mode that is on). */
  readonly lit?: (s: PlayerState) => boolean;
}

// « » ❚❚ ▶ have no line icon in the plain set: they stay glyphs there.
export const CONTROLS: readonly Control[] = [
  { id: "back", section: "from", keep: 3, mark: { glyph: always("↩"), plain: "arrow-left" }, name: always("Back to the page") },
  { id: "rewind", section: "play", keep: 5, mark: { glyph: always("«"), plain: null }, name: always(`Back ${SKIP} seconds`) },
  { id: "toggle", section: "play", keep: 0, mark: { glyph: (s) => (s.playing ? "❚❚" : "▶"), plain: null }, name: (s) => (s.playing ? "Pause" : "Play") },
  { id: "forward", section: "play", keep: 6, mark: { glyph: always("»"), plain: null }, name: always(`On ${SKIP} seconds`) },
  { id: "mute", section: "play", keep: 2, mark: { icon: (s) => (s.muted ? "volume-x" : "volume") }, name: (s) => (s.muted ? "Sound on" : "Sound off") },
  { id: "pane", section: "to", keep: 7, mark: { glyph: always("◧"), plain: "panel-left" }, name: always("Into a pane"), window: true },
  { id: "park", section: "to", keep: 4, mark: { glyph: always("⤓"), plain: "pin" }, name: always("Park as a chip") },
  { id: "out", section: "to", keep: 8, mark: { glyph: always("⇱"), plain: "maximize-2" }, name: always("Out of Fireflies") },
  { id: "snap", section: "window", keep: 10, mark: { icon: () => "magnet" }, name: (s) => (s.snap ? "Snap to corners: on" : "Snap to corners: off"), lit: (s) => s.snap },
  { id: "keys", section: "window", keep: 9, mark: { glyph: always("?"), plain: "keyboard" }, name: always("Keys") },
  { id: "close", section: "window", keep: 1, mark: { glyph: always("✕"), plain: "x" }, name: always("Close") },
];

/** A control's place on the bar. */
export const BAR = 22;

// The bar keeps this much for its title before controls go into ⋯.
const TITLE = 70;

// A seam's place on the bar: 8 px, the seam in the middle.
export const SEAM = 8;

/** `list` cut into its sections, in order: [[control, …], …]; none empty. */
export function sections<C extends { readonly section: string }>(list: readonly C[]): C[][] {
  const out: C[][] = [];

  for (const c of list) {
    const last = out[out.length - 1];

    if (last !== undefined && last[0]?.section === c.section) last.push(c);
    else out.push([c]);
  }

  return out;
}

/** How wide a bar of these controls is (and ⋯, `more`), its title's room too:
 *  a place per control, a seam between sections (⋯ sits in the last one). */
const barWidth = (shown: readonly Control[], more: boolean) => 8 + TITLE + (shown.length + (more ? 1 : 0)) * BAR + Math.max(0, sections(shown).length - 1) * SEAM;

/** The bar's controls at a width: those it shows, those in ⋯. */
interface Fitted {
  readonly shown: readonly Control[];
  readonly more: readonly Control[];
}

const byKeep = Order.mapInput(Order.Number, (c: Control) => c.keep);

/** The controls a `width` px bar shows, and those for ⋯ (which takes a place
 *  itself, before ✕). The lowest `keep`s stay, two at the least. */
export function fit(controls: readonly Control[], width: number): Fitted {
  if (barWidth(controls, false) <= width) return { shown: controls, more: [] };

  const order = Arr.sort(controls, byKeep);

  for (let n = controls.length - 1; ; n--) {
    const keep = new Set(Arr.map(Arr.take(order, n), (c) => c.id));
    const shown = Arr.filter(controls, (c) => keep.has(c.id));

    if (n <= 2 || barWidth(shown, true) <= width) return { shown, more: Arr.filter(controls, (c) => !keep.has(c.id)) };
  }
}
