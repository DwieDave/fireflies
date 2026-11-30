// The sky's plan (sky.ts and its parts draw it): its sizes and timings, the
// clock, the lanes fireflies fly in and how far each may stray, the jar's plan
// and the shelf's height, the moon's phase.

import type { Color, Context, MouseButtonEvent } from "gpui-kit";
import { settings, window as appWindow } from "herdr";
import type { AgentInfo, PaneInfo, Status } from "herdr";
import * as herdrAll from "herdr";
import { GLOW_SQUARE, atRest } from "./kit.ts";
import type { JarItem } from "./pins.ts";
import type { NavActs } from "./nav.ts";
import type { GlowProps } from "./glow.ts";
import { Array as Arr, String as Str, Schema } from "effect";
import { sharedKey } from "@fireflies/kit";
import { localTime } from "@fireflies/kit";
import { nowMs } from "./fx.ts";

export const stop = (_e: MouseButtonEvent, cx: Context) => cx.stop_propagation();

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const pad = (n: number) => Str.padStart(2, "0")(String(n));

/** The time and date as the sky shows them. */
export interface Clock {
  readonly time: string;
  readonly date: string;
}

/** The time ("14:05") and date ("Fri 6 Nov") right now. */
export function clock(): Clock {
  const d = localTime(nowMs());

  return { time: `${pad(d.hours)}:${pad(d.minutes)}`, date: `${DAYS[d.weekday] ?? ""} ${d.day} ${MONTHS[d.month - 1] ?? ""}` };
}

/** A lane of the meadow: its top and height (layout px), and whether it's in the jar. */
export interface Lane {
  readonly y: number;
  readonly h: number;
  readonly jar: boolean;
}

/** How far a lane's press area reaches into the gaps above and below it. */
export interface Reach {
  up: number;
  down: number;
}

/** How far each lane's press area reaches into the gaps above and below it
 *  (layout px): half the gap to its neighbour, so no strip between two
 *  agents is dead; the jar's lanes only to each other (its glass between). */
export function laneReach(lanes: readonly Lane[]): Reach[] {
  const order = Arr.map(lanes, (_l, i) => i).sort((i, j) => (lanes[i]?.y ?? 0) - (lanes[j]?.y ?? 0));
  const out: Reach[] = Arr.map(lanes, () => ({ up: 0, down: 0 }));

  for (let k = 0; k + 1 < order.length; k++) {
    const ia = order[k] ?? 0;
    const ib = order[k + 1] ?? 0;
    const a = lanes[ia];
    const b = lanes[ib];
    const ra = out[ia];
    const rb = out[ib];

    if (a == null || b == null || ra == null || rb == null || a.jar !== b.jar) continue;

    const gap = Math.max(0, b.y - (a.y + a.h));

    ra.down = Math.floor(gap / 2);
    rb.up = gap - Math.floor(gap / 2);
  }

  return out;
}

/** The shelf's height for `n` tiles in `w` px (layout px): the board and the
 *  rows of tiles (as many to a row as fit). A tile's name is its tooltip. */
export function shelfHeight(n: number, w: number): number {
  if (n === 0) return 0;

  const perRow = Math.max(1, Math.floor((w - 2 * SHELF_PAD + TILE_GAP) / (TILE + TILE_GAP)));
  const rows = Math.ceil(n / perRow);

  return BOARD + BOARD_GAP + rows * TILE + (rows - 1) * TILE_GAP;
}

/** The open jar's rows (jarPlan). */
export interface JarPlan {
  readonly ys: number[];
  readonly shelfY: number;
  readonly jarH: number;
}

/**
 * The open jar's rows when the sky has room (layout px from the meadow's top):
 * each firefly lane's top (`lanes`: their heights, in jar order), the shelf's
 * top (`shelfH`: its height, 0 for none) and the jar's height. A jar held at
 * its least height (JAR.min) centers what it holds in the glass, so one firefly
 * sits in the middle with as much glass above as under it.
 */
export function jarPlan(lanes: readonly number[], shelfH = 0): JarPlan {
  const held = Arr.reduce(lanes, 0, (n, l) => n + l) + (shelfH !== 0 ? (lanes.length !== 0 ? SHELF_ABOVE : 0) + shelfH : 0);
  const jarH = Math.max(JAR.min, JAR.top + held + JAR.bottom);
  let y = JAR.top + Math.floor((jarH - JAR.top - held - JAR.bottom) / 2);

  const ys = Arr.map(lanes, (l) => {
    const at = y;

    y += l;

    return at;
  });

  return { ys, shelfY: shelfH !== 0 ? (lanes.length !== 0 ? y + SHELF_ABOVE : y) : 0, jarH };
}

/** The shelf's inset from the jar's walls (layout px): its tiles start where a firefly's square does (its lane's mark at x 6, the glow's
 *  square GLOW_SQUARE.at in), so they line up under the fireflies. */
export const SHELF_PAD = 6 + GLOW_SQUARE.at;

export function moonPhase(list: readonly AgentInfo[]): number {
  if (list.length === 0) return 8;

  const rest = Arr.filter(list, (a) => a.status === "idle" || a.status === "done").length;

  return Math.round((rest / list.length) * 8);
}

// Fireflies shows a hidden tab's terminals at 54x52 for a moment before their
// real size, and Claude Code's renderer is left half-drawn by the double
// resize until something makes it draw again. So when a tab comes into view,
// once the sizes have settled, idle Claude Codes there get an "x" and a
// backspace: a redraw that leaves the prompt as it was. Working ones get it
// too (their spinner only redraws its own line); blocked ones show a dialog
// where a letter can be an answer, so they're left alone. Only on stock
// Fireflies: the DwieDave fork (the one with native views) holds a new size until
// the layout settles, so programs never see the placeholder.
export const REDRAW_ON_SHOW = !("nativeView" in herdrAll);

// Agents with a dithered mark in art/ (art/logos.py), by program key or the
// agent's own app name. Others wear Fireflies' icon for them.
// Fireflies' shipped check (lucide), the done mark.
export const CHECK = "mods/workspace-chrome/check.svg";

// How long a mark's scanline takes there and back, by status; still otherwise.
export const SWEEP: ReadonlyMap<Status, number> = new Map([["working", 2400], ["blocked", 900]]);

// How fast the wings beat (there and back), by status; resting ones fold them.
export const FLAP: ReadonlyMap<Status, number> = new Map([["working", 260], ["blocked", 140], ["done", 900]]);

// Going to rest: how long the flight down to the ridge takes, while the
// glow and the mark's last awake color fade into the resting one.
export const LAND = 1800;

// Late enough for both resizes of a space switch to have landed.
export const REDRAW_DELAY = 700;

// Folding: the rail's width and where the open width is remembered.
// Narrower than RAIL_BELOW draws the rail, so dragging the edge in folds it
// too. On macOS the window buttons sit at the layout's traffic_lights (16 pt
// in, about 54 pt wide) in points, not zoomed: the rail gives them 16 pt on
// the far side too, in layout px at the zoom it's folded at.
export const RAIL = 76;
export const LIGHTS_ROOM = 86;
export const railWidth = (): number => (appWindow().platform === "macos" ? Math.max(RAIL, Math.ceil(LIGHTS_ROOM / (settings().zoom || 1))) : RAIL);
export const RAIL_BELOW = 160;

// The rail's ground (railGround): how far above the usage the stack ends (on
// the near ridge), how many at rest stand in one column before they pair
// up, and how many cells it shows at most (the last becomes "+n").
export const RAIL_RIDGE = 74;
export const RAIL_GROUND_ONE = 4;
export const RAIL_GROUND_MAX = 8;
export const OPEN_WIDTH = sharedKey("nocturne.sidebar", Schema.Finite);
export const OPEN_DEFAULT = 252;

// How long a fold gets to land before its width is checked (ms).
export const SETTLE = 350;

// The jar of pinned fireflies (pins.ts) at the top of the sky: where its
// first lane starts under the lid, the glass under its last, the clear sky
// before the next firefly (layout px).
export const JAR = { at: 4, top: 38, bottom: 12, gap: 10, min: 112 } as const;

// min: the jar's least height, so with one firefly in it its lid, neck and
// shoulders don't take most of it (a wide flat band): there's glass under it.
// The jar's side margins in the open sky (equal both sides), and how far its
// fireflies' lanes sit in from the sidebar's edges (inside the 2 px walls).
export const JAR_SIDE = 8, JAR_INSET = JAR_SIDE + 2;

// How far the neck sits in from the body's walls: in the open sky, on the rail.
export const NECK = 22, RAIL_NECK = 11;

// Where the body's walls begin, under the lid, neck and shoulders.
export const BODY = 16;

// The open sky's mason jar: its lid (rim and thread) and where its walls
// begin, under the neck and the round shoulders.
export const LID = 10, JAR_BODY = 28;

/** How far a rail firefly's press area reaches past its cell, beside and above / below. */
export interface RailReach {
  readonly x: number;
  readonly y: number;
}

// How far a rail firefly's press area reaches past its cell: into the rail's
// padding beside it, half the 2 px gap above and below; the ground's pairs
// sit 2 px apart, so there only half that.
export const RAIL_REACH: RailReach = { x: 8, y: 1 };
export const PAIR_REACH: RailReach = { x: 1, y: 1 };

// How long the glass glints after a firefly flies in (ms): as long as the flight.
export const GLINT = 1800;

// The shelf at the jar's foot, where pinned panes that aren't agents sit as
// tiles (pins.ts onShelf): a tile's size and the gap between tiles, the
// room above it under the last firefly (clear of its halo: air before the
// board), its dithered board, the board's gap to the tiles; SHELF_PAD (above)
// is its inset from the jar's walls. On the rail: smaller tiles, two abreast.
export const TILE = 28, TILE_GAP = 6, SHELF_ABOVE = 10, BOARD = 2, BOARD_GAP = 6;
export const RAIL_TILE = 18, RAIL_TILE_GAP = 4;

/** A control the sidebar's cursor walks: its id, its section, what the keyboard's verbs do on it. */
export type NavEntry = NavActs & { readonly id: string; readonly sec: string };

/** The verbs a control acts on itself. */
export type ActVerb = keyof NavActs;

export const ACT_VERBS: ReadonlySet<string> = new Set<ActVerb>(["go", "menu", "rename", "folder", "delete", "tab", "worktree", "new", "pin", "pin-up", "pin-down"]);

export const isActVerb = (verb: string): verb is ActVerb => ACT_VERBS.has(verb);

/** The sidebar's sections, top to bottom, as the cursor walks them. */
export const SECTION_RANK: ReadonlyMap<string, number> = new Map([["top", 0], ["spaces", 1], ["flies", 2], ["usage", 3]]);

/** An agent just gone to rest: its last awake color, and until when it lands. */
export interface Landing {
  readonly color: Color;
  readonly until: number;
}

/** What the glow needs of the sky to light its backdrop. */
export type GlowSky = Pick<GlowProps, "folded" | "h" | "lift">;

/** A lane placed in the meadow: its agent, its top, its height. */
export type Placed = readonly [AgentInfo, number, number];

/** A jar item's pane, if it has one (a mod pane, a terminal shown in one). */
export const paneOf = (it: JarItem): PaneInfo | null => ("pane" in it ? it.pane : null);

/** What the jar holds by key: an agent's address, a pin's jar key. */
export const heldKey = (x: AgentInfo | JarItem): string => ("address" in x ? x.address : x.key);

/** The heights above the rail's space list (railTop): its clock, its » key. */
export interface RailTops {
  clock?: number;
  key?: number;
}

// ---- the meadow's plan: where every lane, the jar, its shelf and the count go

/** The "+n more in the grass" line's height (layout px): its 11 px text with room. */
export const MORE_H = 16;

/** The meadow laid out (layout px from its top): every lane placed, the jar's
 *  height (0: none), the shelf's top and height, how many fireflies didn't fit
 *  and where the line counting them goes (under the last lane, or the jar). */
export interface MeadowPlan {
  readonly placed: Placed[];
  readonly jarH: number;
  readonly shelfY: number;
  readonly shelfH: number;
  readonly more: number;
  readonly moreY: number;
}

/** The meadow's room for things, all in layout px. */
interface Room {
  readonly list: readonly AgentInfo[];
  readonly jarred: readonly AgentInfo[];
  readonly shelfH: number;
  readonly ground: number;
}

/**
 * The sky's meadow (meadow.ts draws it), `w` x `hgt` layout px (the field as
 * measured, over the zoom): `list` every agent in the sidebar's order,
 * `jarred` the pinned ones (in the jar at the top), `kept` the tiles on its
 * shelf (the "+" tile comes on top of them). With room, the jar on top,
 * awake ones spread under it, resting ones on the ground; crowded, one tight
 * list and a count of the rest under it, never inside the jar.
 */
export function meadowPlan(list: readonly AgentInfo[], jarred: readonly AgentInfo[], kept: number, w: number, hgt: number): MeadowPlan {
  const room: Room = {
    list, jarred,
    shelfH: kept !== 0 ? shelfHeight(kept + 1, w - 2 * JAR_INSET) : 0,
    // above the far ridge (hills-rim), so labels stay on clear sky
    ground: hgt - 96,
  };

  return roomyPlan(room) ?? crowdedPlan(room);
}

/** The roomy meadow, or null when it doesn't fit (crowdedPlan). */
function roomyPlan({ list, jarred, shelfH, ground }: Room): MeadowPlan | null {
  const inJar = new Set(Arr.map(jarred, (a) => a.address));
  const free = Arr.filter(list, (a) => !inJar.has(a.address));
  const awake = Arr.filter(free, (a) => !atRest(a));
  const resting = Arr.filter(free, atRest);
  const lane = 40;
  const restLane = 28;
  const laneOf = (a: AgentInfo) => (a.status === "idle" ? restLane : lane);
  const jarOn = jarred.length > 0 || shelfH > 0;
  const jar = jarOn ? jarPlan(Arr.map(jarred, laneOf), shelfH) : null;

  if ((jar?.jarH ?? 0) + awake.length * lane + resting.length * restLane + 16 > ground) return null;

  const placed: Placed[] = [];

  Arr.forEach(jarred, (a, i) => placed.push([a, jar?.ys[i] ?? 0, laneOf(a)]));

  const jarH = jar?.jarH ?? 0;
  const top = jarH !== 0 ? jarH + JAR.gap : 8;
  const restTop = ground - resting.length * restLane;
  const step = awake.length !== 0 ? Math.min(46, (restTop - top) / awake.length) : 0;

  Arr.forEach(awake, (a, i) => placed.push([a, Math.round(top + i * step), lane]));
  Arr.forEach(resting, (a, i) => placed.push([a, restTop + i * restLane, restLane]));

  return { placed, jarH, shelfY: jar?.shelfY ?? 0, shelfH, more: 0, moreY: 0 };
}

/** The crowded meadow: one tight list (the jar's first, its shelf whole), then
 *  the count of the rest, under the last lane or under the jar, whichever is lower. */
function crowdedPlan({ list, jarred, shelfH, ground }: Room): MeadowPlan {
  const lane = 24;
  const inJar = new Set(Arr.map(jarred, (a) => a.address));
  const jarOn = jarred.length > 0 || shelfH > 0;
  const jarRoom = jarOn ? JAR.top + JAR.bottom + JAR.gap + (jarred.length !== 0 ? SHELF_ABOVE : 0) + shelfH - 8 : 0;
  const fit = Math.max(1, Math.floor((ground - 8 - jarRoom - MORE_H) / lane));
  const shown = [...jarred, ...Arr.filter(list, (a) => !inJar.has(a.address))].slice(0, fit);
  const placed: Placed[] = [];
  let y = jarOn ? JAR.top : 8;
  let jarH = 0;
  let shelfY = 0;

  const closeJar = () => {
    if (shelfH !== 0) {
      shelfY = jarred.length !== 0 ? y + SHELF_ABOVE : y;
      y = shelfY + shelfH;
    }

    jarH = y + JAR.bottom;
    y = jarH + JAR.gap;
  };

  Arr.forEach(shown, (a, i) => {
    if (i === jarred.length && jarOn) closeJar();

    placed.push([a, y, lane]);
    y += lane;
  });

  if (jarOn && jarH === 0) closeJar();

  return { placed, jarH, shelfY, shelfH, more: list.length - shown.length, moreY: y };
}
