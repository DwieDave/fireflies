// The desk's small pieces, in the layout's look (@fireflies/look: nocturne's
// square, dithered one, or the plain one elsewhere): the colours by whose move
// it is, a firefly's track of stages, the test bar's cells, a disk's gauge, a
// key's button.

import { div } from "gpui-kit";
import type { Color, Element } from "gpui-kit";
import { h_flex } from "gpui-base";
import { Array as Arr, String as Str } from "effect";
import type { Theme } from "herdr";
import { boxed, edge, fill, pick, radius } from "@fireflies/look";
import type { Bar, Disk, Firefly, Stage, Status, Who } from "./batch.ts";
import { STAGES } from "./batch.ts";
import type { Event } from "./events.ts";

/** The desk's text size: nocturne's pixel font at 11, the plain look's at 12. */
export const size = (): number => pick(11, 12);

/** A line of text in a colour. */
export const text = (color: Color, words: string): Element => div().text_color(color).child(words);

/** A firefly's state's colour (its terminal gone: dim). */
export function stateColor(t: Theme, state: Status | "gone"): Color {
  switch (state) {
    case "working": return t.working;
    case "blocked": return t.blocked;
    case "done": return t.done;
    case "idle": return t.idle;
    case "gone": return t.dim;
  }
}

/** Whose move it is, as a colour: yours the needs-you colour, the orchestrator's the accent,
 *  a build slot's yellow, a firefly's purple, nobody's dim. */
export function whoColor(t: Theme, who: Who): Color {
  switch (who) {
    case "you": return t.blocked;
    case "orchestrator": return t.accent;
    case "slot": return t.ansi3;
    case "firefly": return t.ansi5;
    case "none": return t.dim;
  }
}

/** A bar's colour by its state: green, red, else running (yellow). */
export function barColor(t: Theme, state: string | undefined): Color {
  switch (state) {
    case "green": return t.ansi2;
    case "red": return t.ansi1;
    default: return t.ansi3;
  }
}

/** A log event's colour: reports and green bars green, merges, waits and slots yellow, sends and spawns blue, red bars red, asks and answers yours. */
export function evColor(t: Theme, e: Event): Color {
  switch (e.ev) {
    case "report": case "ship": return t.ansi2;
    case "bar": return barColor(t, e.state);
    case "merge": case "wait": case "slot": return t.ansi3;
    case "spawn": case "send": return t.ansi4;
    case "ask": case "answer": return t.blocked;
    default: return t.muted;
  }
}

/** One bead of a track. */
function bead(t: Theme, id: string, kind: "past" | "now" | "fail" | "hold" | "todo", now: Color): Element {
  const b = div().id(id).size(7).flex_none().rounded(radius(2));

  switch (kind) {
    case "past": return b.bg(t.muted);
    case "now": return b.bg(now);
    case "fail": return b.bg(t.ansi1);
    case "hold": return b.bg(t.blocked);
    case "todo": return b.border(1).border_color(edge(t));
  }
}

/** A firefly's track: a bead per stage shown (settings' stages), the one it is at in its state's colour,
 *  red on a red bar, yours while it waits on a prompt; a working one's bead breathes. */
export function track(t: Theme, f: Firefly, stages: readonly Stage[]): Element {
  const at = Arr.filter(STAGES, (s) => stages.includes(s));

  // The stage shown as now: the last shown stage at or before where it is.
  const here = Arr.reduce(at, -1, (best, s) => {
    const i = STAGES.indexOf(s);

    return i <= f.now ? i : best;
  });

  return h_flex().id(`track-${f.name}`).flex_none().gap(2).items_center().children(Arr.map(at, (s) => {
    const i = STAGES.indexOf(s);
    const kind = i < here ? "past" : i > here ? "todo" : f.mark ?? "now";
    const b = bead(t, `track-${f.name}-${s}`, kind, stateColor(t, f.state));

    return kind === "now" && f.state === "working" ? b.loop("opacity", { from: 0.45, to: 1, period: 1400 }) : b;
  }));
}

/** How many cells a bar draws at most. */
export const CELLS = 72;

/** The test bar: a cell per test (or per a few, past CELLS), green as they pass, red where they fail;
 *  a running bar fills as its log says and breathes at the cell it is on. */
export function cells(t: Theme, id: string, bar: Bar): Element {
  const total = Math.max(bar.total ?? 0, bar.passed + bar.failed.length, 1);
  const n = Math.min(total, CELLS);
  const per = total / n;
  const green = Math.floor(bar.passed / per);
  const red = bar.failed.length === 0 ? 0 : Math.max(1, Math.round(bar.failed.length / per));

  return h_flex().id(id).w_full().h(9).gap(1).children(Arr.makeBy(n, (i) => {
    const c = div().flex_1().min_w(1).h_full().rounded(radius(1));

    if (i < green) return c.bg(t.ansi2);

    if (i < green + red) return c.bg(t.ansi1);

    if (bar.state === "run" && i === green + red) return c.bg(t.ansi3).loop("opacity", { from: 0.3, to: 1, period: 900 });

    return c.border(1).border_color(edge(t));
  }));
}

/** The bar in words: "118 / 201 · running", "212 / 212 green · 10:02", "1 red of 218 · a_test". */
export function barWords(bar: Bar): string {
  const total = bar.total ?? bar.passed + bar.failed.length;

  if (bar.state === "run") return `${bar.passed}${bar.total === null ? "" : ` / ${bar.total}`} · running since ${bar.t}`;

  if (bar.state === "green") return `${bar.passed} / ${total} green · ${bar.t}`;

  return `${bar.failed.length} red of ${total} · ${Arr.join(Arr.take(bar.failed, 2), ", ")}`;
}

/** Bytes as gigabytes, rounded: "12 GB". */
export const gb = (bytes: number): string => `${Math.round(bytes / 1024 ** 3)} GB`;

/** A disk: how full it is, a tick at its floor (free space it must keep), red once less than twice the floor is free. */
export function gauge(t: Theme, d: Disk): Element {
  const free = d.free / 1024 ** 3;
  const low = d.floor !== null && free < d.floor * 2;
  const used = d.size > 0 ? Math.min(100, Math.max(0, 100 - (d.free / d.size) * 100)) : 0;
  const tone = low ? t.ansi1 : t.muted;

  const bar = div().id(`gauge-${d.mount}`).relative().flex_1().min_w(40).h(9).border(1).border_color(edge(t)).rounded(radius(2))
    .child(div().absolute().left(0).top(0).bottom(0).w(`${used}%`).overflow_hidden().child(fill(tone, 1)));

  const floored = d.floor === null || d.size <= 0
    ? bar
    : bar.child(div().absolute().top(-2).bottom(-2).w(1).left(`${Math.max(0, 100 - ((d.floor * 1024 ** 3) / d.size) * 100)}%`).bg(t.blocked));

  const words = d.floor === null ? `${gb(d.free)} free` : `${gb(d.free)} free · floor ${d.floor}`;

  return h_flex().id(`disk-${d.mount}`).w_full().gap(8).items_center()
    .child(text(t.muted, d.name).w(44).flex_none().truncate())
    .child(floored)
    .child(div().w(150).flex_none().text_color(low ? t.ansi1 : t.dim).truncate().child(words));
}

/** A key's button: the key in the accent, what it does, in a box (the tone: a yes, a no). */
export function keyButton(t: Theme, id: string, key: string, what: string, tone: Color | null = null): Element {
  return boxed(t, h_flex().id(id).flex_none().h(16).px(4).gap(4).items_center()
    .child(text(t.accent, key))
    .child(text(tone ?? t.muted, what)), tone);
}

/** A word in caps, nocturne's way (the plain look writes it as it is). */
export const caps = (word: string): string => pick(Str.toUpperCase(word), word);
