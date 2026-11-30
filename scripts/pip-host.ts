// The picture in picture player's tests, in one place:
// - the one stand-in for herdr: what the views read in a render (theme,
//   props, layout, shared state, the native view's element) and the overlays
//   and commands that take objects (pane.split's props, a window's size);
// - its services over the same host: commands (recorded beside herdr's run),
//   shared state (the host's store, which herdr's shared reads too), the panes
//   and focus, and the player's native view (its actions recorded, its events
//   from a list, its answers from a function);
// - recorders for the elements (draw-record.ts).
// mock.module is process-wide: a test file calls standIn() once, then loads
// the mod with require.

import { mock } from "bun:test";
import { Effect, Layer, Queue } from "effect";
import type { Schema } from "effect";
import { Commands } from "@fireflies/kit";
import { sharedTest, workspaceTest } from "@fireflies/kit/testing";
import { Player, PlayerGone, PlayerRefused } from "../defaults/mods/pip/player.ts";
import { layouts, make, theme } from "./draw-record.ts";

export { byId, callOf, handler, idOf, kids, make, texts, tree } from "./draw-record.ts";
export type { Rec } from "./draw-record.ts";

/** What the window shows and what the player did there: a test sets and reads these. */
export interface Host {
  props: unknown;
  layout: unknown;
  layoutName: string;
  readonly store: Map<string, Schema.Json>;
  panes: unknown[];
  focused: unknown;
  /** Whether the app has native views (stock Herdr: none). */
  native: boolean;
  /** The view's answer to an action (a thrown error: it refused). */
  answer: (action: string, args: unknown) => unknown;
  readonly opened: any[];
  readonly closed: string[];
  /** run(name, args): herdr's and the kit's Commands, in one list. */
  readonly runs: [string, any][];
  /** The view's actions: [id, action, args]. */
  readonly calls: [string, string, any][];
}

export const newHost = (): Host => ({
  props: { of: "1:web" }, layout: layouts.nocturne, layoutName: "nocturne", store: new Map(), panes: [], focused: null, native: true,
  answer: () => null, opened: [], closed: [], runs: [], calls: [],
});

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
    shared: (k: string) => (k === "layout" ? host.layoutName : host.store.get(k) ?? null),
    setShared: (k: string, v: any) => { host.store.set(k, v); return null; },
    openOverlay: (spec: unknown) => { host.opened.push(spec); return `o${host.opened.length + 10}`; },
    closeOverlay: (id: string) => { host.closed.push(id); return null; },
    run: (name: string, args: unknown) => { host.runs.push([name, args]); return null; },
    panes: () => host.panes,
    focused: () => host.focused,
    nativeView: { new: make("nativeView") },
    nativeViewCall: (id: string, action: string, args: unknown) => { host.calls.push([id, action, args]); return host.answer(action, args); },
    notify: () => null,
    keys: () => [],
    ...extra,
  }));
  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), PathBuilder: { fill: make("path") }, Background: { checkerboard: (c: string, px: number) => ({ checker: c, px }) } }));
  mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex") }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}

/** The player's services over `host` (see the top): `send` hands the view's events (JSON text) to the copies, `say` a key command. */
export function pipServices(host: Host) {
  const events = Effect.runSync(Queue.unbounded<string>());
  const said = Effect.runSync(Queue.unbounded<string>());
  const commands = Layer.succeed(Commands, Commands.of({
    run: (name, args) => Effect.sync(() => { host.runs.push([name, args ?? {}]); }),
    next: Queue.take(said),
  }));
  const player = Layer.succeed(Player, Player.of({
    available: Effect.sync(() => host.native),
    next: Effect.suspend(() => (host.native ? Queue.take(events) : Effect.fail(PlayerGone.make({ message: "no native views" })))),
    call: (action, args = {}) => Effect.try({
      try: () => {
        host.calls.push(["pip", action, args]);

        return host.answer(action, args);
      },
      catch: (cause) => PlayerRefused.make({ action, message: cause instanceof Error ? cause.message : String(cause) }),
    }),
  }));
  const look = { panes: () => host.panes as any, focused: () => host.focused as any };
  const layer = Layer.mergeAll(commands, player, sharedTest(host.store).layer, workspaceTest(look).layer);

  return { layer, send: (text: string) => Queue.offerUnsafe(events, text), say: (c: string) => Queue.offerUnsafe(said, c) };
}

/** A timer the copy set (its sleeps), until the test moves the clock past it. */
interface Timer {
  readonly at: number;
  readonly fire: () => void;
  live: boolean;
}

/** A copy's context: redraws counted, a focus handle that says when it took
 *  the keyboard, timers on a clock the test moves (`advance`). */
export function context() {
  const seen = { redraws: 0, focused: 0, stopped: 0 };
  const timers: Timer[] = [];
  let now = 0;
  let focused = false;
  // Its state in the closure: the handle records as {} in a fixture, as integrate's did.
  const handle = { focus() { seen.focused += 1; focused = true; }, is_focused: () => focused };
  const cx: any = {
    notify() { seen.redraws += 1; },
    stop_propagation() { seen.stopped += 1; },
    focus_handle: () => handle,
    timer: {
      after(ms: number, fire: () => void) {
        const t: Timer = { at: now + ms, fire, live: true };

        timers.push(t);

        return { cancel() { t.live = false; } };
      },
      every: () => ({ cancel() {} }),
    },
  };
  /** Moves the clock `ms` on, firing every timer due by then (each wakes its fiber on its next turn). */
  const advance = (ms: number) => {
    now += ms;

    for (const t of timers.filter((x) => x.live && x.at <= now).sort((a, b) => a.at - b.at)) {
      t.live = false;
      t.fire();
    }
  };

  return { cx, seen, handle, advance };
}

/** Until `done()` holds, yielding to the copies' fibers (at most 200 turns: then the test sees what is). */
export const until = (done: () => boolean): Effect.Effect<void> => Effect.gen(function* () {
  for (let i = 0; i < 200 && !done(); i++) yield* Effect.yieldNow;
});

/** A few turns, for what should not happen to have had its chance. */
export const turns = Effect.gen(function* () {
  for (let i = 0; i < 20; i++) yield* Effect.yieldNow;
});
