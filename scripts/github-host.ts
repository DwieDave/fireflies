// The GitHub window's tests, in one place (docs/effect-mods.md):
// - its services: gh and git answered by the test (`h.reply`: at once, or an
//   effect that takes the window's time), the cache file in `h.files`,
//   shared state in `h.shared` (herdr's `shared` and the kit's `Shared`
//   read the same one), commands and notes recorded; given to the mod with
//   useServices (github/fx.ts);
// - the one stand-in for herdr, for what the view still reads from the app
//   directly in a render or a key (theme, settings, shared state, props,
//   spaces, panes, focus, run, overlays): plain values the test sets. exec,
//   hc, the files and the command loop go through the services: a call to
//   herdr's is a test's mistake and throws;
// - gpui-kit and gpui-base whose elements record what they're asked to draw,
//   scroll handles that record each reveal, inputs that record their
//   handlers. As in the engine, a handler registered (or cx.notify()) while a
//   virtual list's item renderer runs throws, and so does an input made
//   while the view draws (`drawing`);
// - the view's context as the engine hands it: its timers on a clock the
//   test moves (Date.now too, the kit's clock reads it); a handler's cx is
//   refused once its call has returned (`call`), init's stays good;
// - how a test waits: `until(ok)`, `flush` and `advance(ms)` are effects,
//   and a test returns `run(effect)` (bun waits for it).
// No promise is made here. Call standIn() before the mod is imported.

import { mock, setSystemTime } from "bun:test";
import { Effect, Layer, Option, Schema } from "effect";
import type { ExecResult } from "herdr";
import { Commands, DESKTOP, Exec, Redraw, Shared } from "@fireflies/kit";
import type { Note, ViewFx } from "@fireflies/kit";
import { filesTest, notifyTest } from "@fireflies/kit/testing";

/** A program's answer: at once, or an effect (one that sleeps takes the window's time; one held on a Deferred). */
export type Reply = ExecResult | Effect.Effect<ExecResult>;

/** No program answers: exit 1. */
export const NONE: ExecResult = { code: 1, stdout: "", stderr: "" };

/** Exit 0 with `stdout`. */
export const ok = (stdout: string): ExecResult => ({ code: 0, stdout, stderr: "" });

/** A program's answer after `ms` of the window's time (gh takes a moment). */
export const after = (ms: number, r: ExecResult): Effect.Effect<ExecResult> => Effect.as(Effect.sleep(ms), r);

/** A scroll handle that records each reveal ([index, strategy]); `y` is its offset in window px (negative: scrolled down). */
export interface Handle {
  readonly calls: [number, string | null][];
  y: number;
  scroll_to_item(i: number, s?: string): void;
  offset(): { x: number; y: number };
  release(): boolean;
}

export const handle = (): Handle => {
  const h: Handle = { calls: [], y: 0, scroll_to_item(i, s) { h.calls.push([i, s ?? null]); }, offset: () => ({ x: 0, y: h.y }), release: () => true };

  return h;
};

/** What the window sees of the app, and what it did there: a test sets and reads these. */
export interface GhHost {
  shared: Record<string, unknown>;
  props: any;
  /** The shown layout's tree (layout()); null: none (the look library reads nocturne's). Its name is shared("layout"). */
  layout: unknown;
  panes: any[];
  spaces: any[];
  focused: any;
  zoom: number;
  platform: string;
  appHome: string;
  /** Each program's answer (gh, git); `execs` records each argv, `cmd` first. */
  reply: (cmd: string, args: readonly string[], options?: { readonly cwd?: string; readonly on?: string | null }) => Reply;
  /** Commands the window's command loop reads next (github.refresh …). */
  readonly queue: string[];
  readonly files: Map<string, string>;
  readonly execs: string[][];
  /** Every run(name, args), by herdr's run or the Commands service. */
  readonly commands: [string, any][];
  /** Every shared key written, in order (herdr's setShared or the Shared service). */
  readonly writes: string[];
  readonly opened: any[];
  readonly closed: string[];
  readonly notes: Note[];
  readonly stores: Map<string, Map<string, string>>;
  overlayN: number;
  clipboard: string;
  urls: string[];
  /** What the draws since the last `drawn = []` asked for: each builder call (`child`, `tooltip`, `on_item_click` …) and its arguments. */
  drawn: [string, any[]][];
  /** The last virtual list's keys, by row. */
  listKeys: string[];
  /** The input that has the keyboard. */
  focusedInput: StandInput | null;
  /** Every refusal of a cx used after its call returned (the engine throws; a run's failure would only show as a note). */
  readonly refused: string[];
  /** The view draws now (`drawing`): an input made now throws. */
  rendering: boolean;
  /** A virtual list's item renderer runs now: a handler or cx.notify() throws. */
  inRenderer: boolean;
  /** What herdr's device() answers (the desktop unless a test says: @fireflies/kit/testing's deviceTest). */
  device: () => unknown;
}

/** A text input or textarea: its text, its handlers, focus and release. */
export class StandInput {
  handlers: Record<string, Function> = {};
  v = "";
  focused = false;
  released = false;
  masked = false;
  constructor(private readonly h: GhHost, private readonly cx: unknown, o: any) {
    if (h.rendering) throw new Error("InputState.new(...) cannot run during render");

    this.v = o?.value ?? "";
  }
  on(e: string, f: Function) { this.handlers[e] = f; return true; }
  value() { return this.v; }
  set_value(v: string) { this.v = v; }
  focus() { this.h.focusedInput = this; this.focused = true; }
  release() { this.released = true; return true; }
  set_auto_grow() {}
  set_masked(m: boolean) { this.masked = m; }
  /** Its handler for `e` called as the engine calls it. */
  fire(e: string) { this.handlers[e]?.({}, this.cx); }
  /** Typing: the text, then its change handler. */
  type(v: string) { this.v = v; this.fire("change"); }
}

interface Timer { at: number; every: number; fire: () => void; live: boolean }

export interface StandInOptions {
  /** The clock's start (ms since the epoch); the default 2026-11-22 12:00 UTC. */
  readonly start?: number;
  /** The app's home (the default: /tmp/herdr-test). */
  readonly appHome?: string;
}

/** Takes `n` turns: every fiber ready to go runs meanwhile. */
const turns = (n: number): Effect.Effect<void> => Effect.repeat(Effect.yieldNow, { times: n - 1 });

const truthy = (on: unknown): boolean => on === true || (on !== false && on !== null && on !== undefined && on !== 0 && on !== "");

/** The window's stand-in (see the top): herdr, gpui, the context, the services, the clock. */
export function standIn(options: StandInOptions = {}) {
  const notify = notifyTest();
  const h: GhHost = {
    shared: {}, props: null, layout: null, panes: [], spaces: [], focused: null, zoom: 1, platform: "linux", appHome: options.appHome ?? "/tmp/herdr-test",
    reply: () => NONE, queue: [], files: new Map(), execs: [], commands: [], writes: [], opened: [], closed: [], stores: new Map(), refused: [],
    overlayN: 0, clipboard: "", urls: [], drawn: [], listKeys: [], focusedInput: null, rendering: false, inRenderer: false, notes: notify.posted, device: () => DESKTOP,
  };
  const theme: any = new Proxy({}, { get: (_t, k) => (String(k).startsWith("ansi") ? "#808080" : "#c0c0c0") });

  mock.module("herdr", () => ({
    agents: () => [], appHome: () => h.appHome, home: () => "/home/me", device: () => h.device(),
    closeOverlay: (id: string) => { h.closed.push(id); return null; },
    openOverlay: (spec: any) => { h.opened.push(spec); return `o${++h.overlayN}`; },
    focused: () => h.focused, keys: () => [], layout: () => h.layout, notify: () => null, panes: () => h.panes, props: () => h.props,
    run: (name: string, args: any) => { h.commands.push([name, args]); return null; },
    settings: () => ({ zoom: h.zoom, font_family: "Mono", ui_font_family: "Departure Mono" }),
    shared: (k: string) => h.shared[k] ?? null,
    setShared: (k: string, v: unknown) => { h.writes.push(k); h.shared[k] = v; return null; },
    spaces: () => h.spaces, terminals: () => [], theme: () => theme, window: () => ({ platform: h.platform }),
    ...Object.fromEntries(["exec", "hc", "readTextFile", "writeTextFile", "nextCommand", "watchFolder"].map((name) => [name, () => { throw new Error(`herdr.${name}: the window's services answer this (github-host.ts)`); }])),
  }));

  // ---- the context, its timers on the test's clock

  const start = options.start ?? Date.parse("2026-11-22T12:00:00Z");
  let now = 0;
  let timers: Timer[] = [];
  let live = 0;
  let calls = 0;

  const later = (ms: number, fire: () => void, every = 0) => {
    const t: Timer = { at: now + ms, every, fire, live: true };

    timers.push(t);

    return { cancel() { t.live = false; }, is_done: () => !t.live };
  };

  /** A context: `gen` null for init's (good for as long as the copy lives), else a handler call's (refused once it returned). */
  const makeCx = (gen: number | null): any => {
    const check = (what: string) => {
      if (gen === null || gen === live) return;

      const said = `cx is no longer valid (${what}): it was captured during an earlier call and used later`;

      h.refused.push(said);

      throw new Error(said);
    };

    return {
      spawn() { throw new Error("the window runs its work on its runtime, not cx.spawn"); },
      notify() {
        check("notify");

        if (h.inRenderer) throw new Error("cx.notify() inside an item renderer");
      },
      stop_propagation() { check("stop_propagation"); },
      open_url(url: string) { check("open_url"); h.urls.push(url); },
      write_to_clipboard(t: string) { h.clipboard = t; },
      focus_handle: () => ({ focus() {}, is_focused: () => false, release: () => true }),
      bind_keys() {},
      timer: {
        after(ms: number, f: (cx: unknown) => void) { check("timer.after"); return later(ms, () => f(cx)); },
        every(ms: number, f: (cx: unknown) => void) { check("timer.every"); return later(ms, () => f(cx), ms); },
      },
    };
  };
  const cx = makeCx(null);

  /** A handler call (a key, a click): its cx is good until it returns. */
  const call = <T>(fn: (cx: any) => T): T => {
    live = ++calls;

    try {
      return fn(makeCx(live));
    } finally {
      live = 0;
    }
  };

  setSystemTime(new Date(start));

  const next = (): Timer | undefined => timers.filter((t) => t.live).sort((a, b) => a.at - b.at)[0];

  /** Fires `t`, the clock moved to it. */
  const fire = (t: Timer): void => {
    now = Math.max(now, t.at);
    setSystemTime(new Date(start + now));

    if (t.every > 0) t.at = now + t.every;
    else t.live = false;

    t.fire();
  };

  /** Moves the clock on by `ms`, firing each timer due on the way. */
  const advance = (ms: number): Effect.Effect<void> => Effect.gen(function* () {
    const to = now + ms;

    yield* turns(8);

    for (let t = next(); t !== undefined && t.at <= to; t = next()) {
      fire(t);
      yield* turns(8);
    }

    now = to;
    setSystemTime(new Date(start + now));
    yield* turns(8);
  });

  /** The window's work run until `ok` holds: every fiber's turn taken, then the next timer fired while `ok` is still false. `within` caps how far the clock may move. */
  const until = (ok: () => boolean, within = 60_000): Effect.Effect<void> => Effect.gen(function* () {
    const end = now + within;

    for (;;) {
      yield* turns(8);

      if (ok()) return;

      const t = next();

      if (t === undefined || t.at > end) {
        yield* turns(40);

        if (ok()) return;

        return yield* Effect.die(new Error(`still waiting at +${now} ms (the window is idle) for ${String(ok)}`));
      }

      fire(t);
    }
  });

  /** The window's work run as far as it goes now, the timers due within a second fired (a frame's wait, a step aside). */
  const flush: Effect.Effect<void> = Effect.gen(function* () {
    yield* turns(8);

    for (let t = next(); t !== undefined && t.at <= now + 999; t = next()) {
      fire(t);
      yield* turns(8);
    }
  });

  /** The windows a test opened before are left behind: their timers never fire again. */
  const forget = (): void => {
    for (const t of timers) t.live = false;

    timers = [];
  };

  // ---- gpui: elements that record

  const el: any = new Proxy(function () {}, {
    get: (_t, k) => (k === "then" ? undefined
      : k === "when" ? (on: unknown, add: (e: unknown) => unknown) => { h.drawn.push(["when", []]); return truthy(on) ? add(el) : el; }
      : k === "map" ? (f: (e: unknown) => unknown) => f(el)
      : (...args: any[]) => {
        if (h.inRenderer && /^on_/.test(String(k))) throw new Error(`${String(k)} inside an item renderer`);

        h.drawn.push([String(k), args]);

        return el;
      }),
    apply: () => el,
  });

  class View {}
  mock.module("gpui-kit", () => ({ View, div: () => el, svg: () => el, image: () => el, img: () => el, canvas: () => el, PathBuilder: { fill: () => el, stroke: () => el }, Background: { checkerboard: () => el } }));

  const input = (o: any) => new StandInput(h, cx, o);

  mock.module("gpui-base", () => ({
    h_flex: () => el, v_flex: () => el, TextView: { markdown: () => el },
    v_virtual_list: (_id: string, n: number, _s: unknown, key: (i: number) => string, render: (range: { start: number; end: number }, cx: unknown) => unknown) => {
      h.listKeys = Array.from({ length: n }, (_, i) => key(i));
      h.inRenderer = true;

      try {
        render({ start: 0, end: n }, cx);
      } finally {
        h.inRenderer = false;
      }

      return el;
    },
    ScrollHandle: { new: handle }, VirtualListScrollHandle: { new: handle },
    InputState: { new: input }, Input: { new: () => el }, TextareaState: { new: input }, Textarea: { new: () => el },
  }));
  (globalThis as any).window = { paint_path: () => el };
  (globalThis as any).localStorage = {
    getItem: (k: string) => h.stores.get(JSON.stringify(h.props))?.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const key = JSON.stringify(h.props);

      if (!h.stores.has(key)) h.stores.set(key, new Map());

      h.stores.get(key)?.set(k, v);
    },
  };

  /** Draws with `fn` as the engine does (an input made now throws); what it asked for, from scratch. */
  const drawing = <T>(fn: () => T): [string, any[]][] => {
    h.drawn = [];
    h.rendering = true;

    try {
      fn();
    } finally {
      h.rendering = false;
    }

    return h.drawn;
  };

  // ---- the services

  // A program answers on a later turn at the soonest, as the app's exec does (never inside the key that ran it).
  const exec = Layer.succeed(Exec, Exec.of({
    run: (command, args, opts) => Effect.andThen(Effect.yieldNow, Effect.suspend(() => {
      h.execs.push([command, ...args]);

      const r = h.reply(command, args, opts);

      return Effect.isEffect(r) ? r : Effect.succeed(r);
    })),
  }));
  const commands = Layer.succeed(Commands, Commands.of({
    run: (name, args) => Effect.sync(() => { h.commands.push([name, args]); }),
    next: Effect.suspend(() => {
      const c = h.queue.shift();

      return c === undefined ? Effect.never : Effect.succeed(c);
    }),
  }));
  const shared = Layer.succeed(Shared, Shared.of({
    get: (key) => Effect.sync(() => Schema.decodeUnknownOption(key.schema)(h.shared[key.name] ?? null)),
    set: (key, value) => Effect.sync(() => {
      Option.map(Schema.encodeOption(key.schema)(value), (json) => {
        h.writes.push(key.name);
        h.shared[key.name] = json;
      });
    }),
  }));
  /** The window's services: give them to github/fx.ts useServices before a copy opens. */
  const services = Layer.mergeAll(exec, filesTest(h.files).layer, shared, commands, notify.layer);

  /** Runs `effect` (the test's steps) for bun's test to wait for: a redraw goes nowhere. */
  const run = <A, E>(effect: Effect.Effect<A, E, any>): Promise<A> =>
    Effect.runPromise(Effect.provide(Effect.provideService(effect, Redraw, Redraw.of({ now: Effect.void })), services) as Effect.Effect<A, E>);

  /**
   * The window as its tabs and forms see it (github/host.ts `Host`), for a tab
   * a test makes on its own: its runs go to a copy of `runtime` (github/fx.ts)
   * attached to init's cx, a run's failure is kept in `thrown`, the rest is
   * recorded (`asked`, `opened`, `refreshed`, `diffs`, `shown`). `refresh`
   * reads `tabObj` again when the test set one. `over` replaces any field.
   */
  const tabHost = (runtime: { attach: (cx: any, report: (said: string) => void) => ViewFx<any> }, over: Record<string, unknown> = {}): any => {
    const app: any = {
      repo: { owner: "me", name: "app", full: "me/app", host: "github.com", root: "/src/app", on: null, base: "main", branch: "main", url: "https://github.com/me/app" },
      closed: false, note: null, picker: null, next: Infinity, tab: "prs",
      thrown: null, asked: null, opened: null, refreshed: 0, diffs: [] as number[], shown: [] as unknown[], tabObj: null,
      focusSelf() { h.focusedInput = null; },
      now: () => Date.now(),
      run: (effect: Effect.Effect<unknown, unknown, any>, opts?: any) => app.fx.run(effect, opts),
      act: (effect: Effect.Effect<unknown, unknown, any>, said: string) => app.fx.run(Effect.andThen(effect, Effect.sync(() => { app.note = { text: said }; }))),
      openUrl(url: string) { app.opened = url; h.urls.push(url); },
      openDiff(n: number) { app.diffs.push(n); },
      showRun(runId: number, jobId: number | null) { app.shown.push({ runId, jobId }); },
      showRuns(filter: unknown) { app.shown.push(filter); },
      ask(text: string, go: Function) { app.asked = { text, go }; },
      kick() {},
      refresh() {
        app.refreshed++;

        if (app.tabObj !== null) app.run(app.tabObj.read({ all: true, fresh: true }));
      },
      dragged: () => false,
      pressAt: (e: { readonly position: unknown }) => e.position,
      resize() {},
      ...over,
    };

    app.fx = runtime.attach(cx, (said) => { app.thrown = said; });

    return app;
  };

  /** Until `app`'s copy runs nothing and no timer is due within a second (a focus's frame, a step aside). */
  const settled = (app: { readonly fx: ViewFx<any> }): Effect.Effect<void> => Effect.gen(function* () {
    for (let i = 0; i < 50; i++) {
      yield* until(() => app.fx.running() === 0);
      yield* flush;

      if (app.fx.running() === 0) return;
    }
  });

  /** A copy's close, to its end (the app's promise, at the edge). */
  const closing = (view: { close(): Promise<void> }): Effect.Effect<void, Error> => Effect.tryPromise({ try: () => view.close(), catch: (e) => new Error(String(e)) });

  return { h, theme, el, cx, call, drawing, forget, later, now: () => now, advance, until, flush, services, run, closing, tabHost, settled };
}

/** What `drawn` gave `child` as text. */
export const texts = (d: readonly [string, any[]][]): string[] => d.filter(([m]) => m === "child").flatMap(([, a]) => a.filter((x) => typeof x === "string"));

/** Every string any builder call was given, in order. */
export const strings = (d: readonly [string, any[]][]): string[] => d.flatMap(([, a]) => a.filter((x): x is string => typeof x === "string"));

/** What `drawn` gave `tooltip`. */
export const tips = (d: readonly [string, any[]][]): string[] => d.filter(([m]) => m === "tooltip").map(([, a]) => a[0]);

/** A key event as the engine hands it. */
export const key = (k: string, mods: Record<string, boolean> = {}) => ({ key: k, key_char: k.length === 1 ? k : undefined, modifiers: mods });
