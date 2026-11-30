// The usage pane's tests, in one place (docs/effect-mods.md):
// - the one stand-in for herdr: what the pane reads in a render or a key
//   (theme, layout, settings, shared state: the picked provider, its last
//   answer and note, whether a copy is asking), gpui-kit and gpui-base as
//   recorders (draw-record.ts);
// - the states the look tests draw the pane in (`STATES`), at a fixed clock.
// mock.module is process-wide: a test file calls standIn() once, then loads
// the mod with require.

import { mock } from "bun:test";
import type { Schema } from "effect";
import { layouts, make, theme, tree } from "./draw-record.ts";

export { byId, callOf, handler, idOf, kids, make, texts, tree } from "./draw-record.ts";
export type { Rec } from "./draw-record.ts";

/** The clock every state draws at (setSystemTime it before a render). */
export const NOW = 1_700_000_000_000;

/** What the window shows: a test sets and reads these. */
export interface Host {
  layout: unknown;
  layoutName: string;
  readonly store: Map<string, Schema.Json>;
  platform: string;
  zoom: number;
  readonly notes: unknown[];
}

export const newHost = (): Host => ({ layout: layouts.nocturne, layoutName: "nocturne", store: new Map(), platform: "macos", zoom: 0.9, notes: [] });

let looks = 0;

/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
export const use = (host: Host, name: string) => {
  looks += 1;
  host.layout = layouts[name];
  host.layoutName = `${name}-${looks}`;
};

/** herdr, gpui-kit and gpui-base as stand-ins over `host` (once per test file); `extra`: more of herdr (a device). */
export function standIn(host: Host, extra: Record<string, unknown> = {}) {
  mock.module("herdr", () => ({
    theme: () => theme,
    layout: () => host.layout,
    settings: () => ({ zoom: host.zoom, ui_font_family: "Departure Mono" }),
    window: () => ({ platform: host.platform }),
    shared: (k: string) => (k === "layout" ? host.layoutName : host.store.get(k) ?? null),
    setShared: (k: string, v: Schema.Json) => { host.store.set(k, v); return null; },
    notify: (note: unknown) => { host.notes.push(note); return null; },
    run: () => null,
    terminals: () => [],
    spaces: () => [],
    panes: () => [],
    focused: () => null,
    agents: () => [],
    keys: () => [],
    home: () => "/h",
    ...extra,
  }));
  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), PathBuilder: { fill: make("path") }, Background: { checkerboard: (c: string, px: number) => ({ checker: c, px }) } }));
  mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex") }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}

const H = 3600_000;
const D = 24 * H;

/** A limit window `used`% through, resetting in `resets` ms (null: no reset time). */
const win = (used: number, resets: number | null, length: number | null = null) => ({ used, resets: resets === null ? null : NOW + resets, length });

/** A good answer read a minute ago. */
const answer = (session: Schema.Json, week: Schema.Json, scoped: Schema.Json[] = [], plan: string | null = "max") => ({ state: "ok", session, week, scoped, plan, at: NOW - 60_000 });

/** One state the pane is drawn in: the shared store's keys, its size, keys shown. */
export interface State {
  readonly store: Record<string, Schema.Json>;
  readonly size: { readonly width: number; readonly height: number };
  readonly keysShown?: boolean;
}

const FULL = answer(win(30, 2 * H, 5 * H), win(55, 3 * D, 7 * D), [{ name: "Opus", used: 20, resets: NOW + 3 * D, length: 7 * D }]);

/** The states the look tests draw: every branch of the page, toolbar, cards, candle, moon, path and sheep. */
export const STATES: Record<string, State> = {
  side: { store: { "usage.last": FULL }, size: { width: 1100, height: 700 } },
  stacked: { store: { "usage.last": FULL }, size: { width: 600, height: 900 } },
  big: { store: { "usage.last": FULL }, size: { width: 1600, height: 1000 } },
  out: { store: { "usage.last": answer(win(100, 40 * 60_000), win(92, 2 * D)) }, size: { width: 1100, height: 700 } },
  drowsy: { store: { "usage.last": answer(win(90, H), win(40, 5 * D), [], null) }, size: { width: 1100, height: 700 } },
  pacing: { store: { "usage.last": answer(win(70, null), null) }, size: { width: 900, height: 600 } },
  short: { store: { "usage.last": FULL }, size: { width: 1100, height: 300 } },
  tiny: { store: { "usage.last": FULL }, size: { width: 300, height: 220 } },
  asking: { store: { "usage.asking": NOW - 1000 }, size: { width: 800, height: 500 } },
  nologin: { store: { "usage.note": { state: "nologin", local: true, at: NOW } }, size: { width: 800, height: 500 } },
  busy: { store: { "usage.note": { state: "busy", retry: 0, at: NOW, until: NOW + 4 * 60_000 } }, size: { width: 800, height: 500 } },
  error: { store: { "usage.note": { state: "error", message: "curl: (6) no host", at: NOW, until: NOW + 60_000 } }, size: { width: 800, height: 500 } },
  expired: { store: { "usage.last": FULL, "usage.note": { state: "expired", at: NOW } }, size: { width: 1100, height: 700 } },
  codex: { store: { "usage.provider": "codex", "usage.last.codex": answer(win(40, 2.5 * H), null, [], "plus") }, size: { width: 1100, height: 700 } },
  keys: { store: { "usage.last": FULL }, size: { width: 1100, height: 700 }, keysShown: true },
};

/** A pane as the app makes one (the mod's default export), drawn in `state` at NOW: its recorded tree as plain data. */
export function drawState(host: Host, Pane: new () => { size: { width: number; height: number }; keysShown: boolean; render: () => unknown }, state: State): unknown {
  host.store.clear();

  for (const [k, v] of Object.entries(state.store)) host.store.set(k, v);

  const pane = new Pane();

  pane.size = { ...state.size };
  pane.keysShown = state.keysShown === true;

  return JSON.parse(JSON.stringify(tree(pane.render())));
}
