// The diff stub's tests, in one place (docs/effect-mods.md):
// - recorders for gpui's elements (every call kept, children as their own
//   records), so a test compares what a render asks for;
// - the one stand-in for herdr: what the view reads in a render (theme,
//   props, layout) and the overlays and commands it hands over with;
// - the mod's services from @fireflies/kit/testing (commands, shared state,
//   the panes), given to the mod with useServices.
// mock.module is process-wide: a test file calls standIn() once, then loads
// the mod with require (after the stand-ins are in place).

import { mock } from "bun:test";
import { readFileSync } from "node:fs";
import { Effect, Layer } from "effect";
import type { Schema } from "effect";
import { commandsTest, sharedTest, workspaceTest } from "@fireflies/kit/testing";

const ROOT = `${import.meta.dir}/..`;

// ---- recorders

/** One element: its kind (div, svg("…")) and every call made on it. */
export interface Rec {
  readonly kind: string;
  readonly calls: [string, unknown[]][];
}

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && "calls" in v && "kind" in v;

/** A function's argument as recorded: functions as "fn", elements by kind. */
const arg = (x: unknown): unknown => (typeof x === "function" ? "fn" : x);

/** An element maker that records (`when` runs its branch, as gpui's). */
export const make = (kind: string) => (...a: unknown[]): any => {
  const rec: Rec = { kind: a.length > 0 ? `${kind}(${JSON.stringify(a.map((x) => (isRec(x) ? x.kind : arg(x))))})` : kind, calls: [] };
  const el: any = new Proxy(rec, {
    get: (o, k) => (k === "calls" || k === "kind" ? (o as any)[k] : k === "then" ? undefined : (...args: unknown[]) => {
      o.calls.push([String(k), args.map(arg)]);

      if (String(k) === "when" && args[0] === true && typeof args[1] === "function") return args[1](el);

      return el;
    }),
  });

  return el;
};

/** A recorded element as plain data (for toEqual and a fixture). */
export const tree = (v: unknown): unknown => (isRec(v) ? { kind: v.kind, calls: v.calls.map(([k, a]) => [k, a.map(tree)]) } : Array.isArray(v) ? v.map(tree) : v);

/** Every text child in a recorded tree, in order. */
export const texts = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) {
    for (const x of v) texts(x, out);

    return out;
  }

  if (!isRec(v)) return out;

  for (const [k, a] of v.calls) {
    if (k === "child" && typeof a[0] === "string") out.push(a[0]);

    texts(a, out);
  }

  return out;
};

// ---- the herdr stand-in

/** What the window shows and what the stub did there: a test sets and reads these. */
export interface Host {
  props: unknown;
  layout: unknown;
  layoutName: string;
  shared: Record<string, unknown>;
  panes: unknown[];
  readonly opened: unknown[];
  readonly closed: string[];
  readonly ran: [string, unknown][];
}

/** The two layouts: nocturne (dithered, square) and main (plain). */
export const layouts: Record<string, unknown> = {
  nocturne: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/nocturne.json`, "utf8")),
  main: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/main.json`, "utf8")),
};

export const theme: Record<string, string> = new Proxy({ background: "#080808", foreground: "#c6c6c6", accent: "#80a0ff", muted: "#949494", dim: "#5F6D6D", border: "#323437", input: "#323437", canvas: "#080808", popover: "#101010", raised: "#181818", selected: "#1c1c1c", hover: "#1c1c1c" }, { get: (o: any, k) => o[k] ?? "#808080" });

export const newHost = (): Host => ({ props: null, layout: layouts.nocturne, layoutName: "nocturne", shared: {}, panes: [], opened: [], closed: [], ran: [] });

let looks = 0;

/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
export const use = (host: Host, name: string) => {
  looks += 1;
  host.layout = layouts[name];
  host.layoutName = `${name}-${looks}`;
};

/** herdr, gpui-kit and gpui-base as stand-ins over `host` (once per test file); `extra`: more of herdr. */
export function standIn(host: Host, extra: Record<string, unknown> = {}) {
  mock.module("herdr", () => ({
    theme: () => theme,
    props: () => host.props,
    layout: () => host.layout,
    settings: () => ({ zoom: 0.9, ui_font_family: "Departure Mono" }),
    window: () => ({ platform: "macos" }),
    shared: (k: string) => (k === "layout" ? host.layoutName : host.shared[k] ?? null),
    setShared: (k: string, v: unknown) => { host.shared[k] = v; return null; },
    openOverlay: (spec: unknown) => { host.opened.push(spec); return `o${host.opened.length}`; },
    closeOverlay: (id: string) => { host.closed.push(id); return null; },
    run: (name: string, args: unknown) => { host.ran.push([name, args]); return null; },
    panes: () => host.panes,
    notify: () => null,
    ...extra,
  }));
  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), PathBuilder: { fill: make("path") }, Background: { checkerboard: (c: string) => ({ checker: c }) } }));
  mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex") }));
}

// ---- the services and a copy's context

/** The stub's services for a test: key commands from `queue`, shared state in `store`, the panes `host` shows. */
export function diffServices(panes: () => readonly unknown[], queue: string[] = [], store = new Map<string, Schema.Json>()) {
  const commands = commandsTest(queue);
  const shared = sharedTest(store);
  const layer = Layer.mergeAll(commands.layer, shared.layer, workspaceTest({ panes: () => panes() as any }).layer);

  return { layer, commands, shared };
}

/** A copy's context: redraws counted, a focus handle that says when it took the keyboard. */
export function context() {
  const seen = { redraws: 0, focused: 0 };
  const cx: any = {
    notify() { seen.redraws += 1; },
    stop_propagation() {},
    focus_handle: () => ({ focus() { seen.focused += 1; } }),
    timer: { after: () => ({ cancel() {} }), every() {} },
  };

  return { cx, seen };
}

/** Until the copy runs no more than `left` effects (its command loop stays). */
export const settled = (running: () => number, left = 1): Effect.Effect<void> => Effect.gen(function* () {
  yield* Effect.yieldNow;

  while (running() > left) yield* Effect.yieldNow;
});
