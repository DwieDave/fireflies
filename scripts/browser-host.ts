// The web pane's tests, in one place (docs/effect-mods.md):
// - each web pane its own copy of the mod (as in the app: its own props,
//   command queue and native view), loaded synchronously (no await at a test
//   file's top) with stand-ins for herdr, gpui-kit and gpui-base;
// - each copy's services (fx.ts useServices on that copy's module): its
//   commands from its own queue (`send`), its web views' events never (a test
//   calls onEvent), programs answered by `app.answer`, the favicon cache's
//   names from `app.cached`, shared state over `app.store`, the panes and the
//   focus from `app`;
// - one clock for every copy's timers, moved by the test (`flush`, `advance`),
//   and `settle`: the copies' work run as far as it goes.
// No promise is made here: a test returns `run(function* () { … })`.

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Effect, Layer, Option, Queue, Schema, Stream } from "effect";
import { Commands, Exec, Files, Shared, execError, fileError } from "@fireflies/kit";
import { workspaceTest } from "@fireflies/kit/testing";
import { keyhelpFor, copier } from "./mod-source.ts";

/** An element that records what it's asked to draw: `calls`, its children (`nodes`). */
export class Element {
  calls: [string, any[]][] = [];
  nodes: any[] = [];
  constructor() {
    return new Proxy(this, {
      get: (target, key: string, proxy) => key in target ? (target as any)[key] : (...args: any[]) => {
        if (key === "child") target.nodes.push(args[0]);
        else if (key === "children") target.nodes.push(...args[0]);
        else if (key === "when") { if (args[0]) args[1](proxy); }
        else target.calls.push([key, args]);
        return proxy;
      },
    });
  }
}

interface Timer { at: number; fire: (cx: unknown) => void; live: boolean; cx: unknown }

/** The app, one for every copy: what they share and what they asked of it. */
export const app = {
  store: {} as Record<string, any>,
  panes: [] as any[],
  focusedPane: null as string | null,
  ran: [] as [string, any][],
  overlays: [] as any[],
  closed: [] as any[],
  // exec's calls, and what each answers (`answer`: by the call; none: code 1).
  execs: [] as [string, string[]][],
  answer: null as null | ((cmd: string, args: string[]) => { code: number; stdout: string; stderr: string }),
  /** The favicon cache's names (the cache folder's listing; null: no folder yet; "unreadable": a FileError). */
  cached: null as string[] | null | "unreadable",
  /** Chromium is enabled (nativeViewCapabilities lists its kind), and settings.json web_engine. */
  chromium: false,
  webEngine: "webkit" as "webkit" | "chromium",
  chromiumVideo: undefined as undefined | "fallback" | "ask" | "error",
  notes: [] as any[],
  /** The theme every copy draws with (none set: no colours). */
  theme: {} as Record<string, string>,
  /** The shown layout's tree (nocturne's: the dithered look; null: none). */
  layout: null as unknown,
  /** The test's clock and every copy's timers on it. */
  now: 0,
  timers: [] as Timer[],
};

/** A fresh app (every copy before it left behind: its timers never fire). */
export const reset = () => {
  for (const t of app.timers) t.live = false;
  Object.assign(app, { layout: null, store: {}, panes: [], focusedPane: null, ran: [], overlays: [], closed: [], execs: [], answer: null, cached: null, chromium: false, webEngine: "webkit", chromiumVideo: undefined, notes: [], timers: [] });
};

/** An element that remembers its source (svg / image). */
const sourced = (kind: string) => (src: string) => { const el: any = new Element(); el[kind] = src; return el; };
export const kit = { View: class {}, div: () => new Element(), svg: sourced("svg"), image: sourced("image"), PathBuilder: { fill: () => new Element() }, Background: { checkerboard: () => ({}) } };

/** A GPUI context on the test's clock: bound keys collected, a focus handle that counts. */
export function context() {
  const bound: any[] = [];
  const handle = { focused: 0, is_focused() { return this.focused > 0; }, focus() { this.focused++; } };
  const cx: any = {
    bound, handle,
    notify() {}, stop_propagation() { cx.stopped = true; },
    spawn() { throw new Error("the web pane runs its work on its runtime, not cx.spawn"); },
    timer: {
      every() { throw new Error("the web pane's loops are runs on its runtime, not cx.timer.every"); },
      after(ms: number, fire: (cx: unknown) => void) {
        const t: Timer = { at: app.now + ms, fire, live: true, cx };

        app.timers.push(t);

        return { cancel() { t.live = false; } };
      },
    },
    focus_handle: () => handle,
    bind_keys: (b: any[]) => { bound.push(...b); return b.length; },
  };

  return cx;
}

/** The mod's own files (and their folders), to copy. */
const modFiles = (dir: string, under = ""): string[] => readdirSync(join(dir, under)).flatMap((name) => {
  const rel = under === "" ? name : `${under}/${name}`;

  if (statSync(join(dir, rel)).isDirectory()) return name === "node_modules" ? [] : modFiles(dir, rel);

  return /\.(ts|js)$/.test(name) && !name.endsWith(".d.ts") ? [rel] : [];
});

const SRC = new URL("../defaults/mods/browser/", import.meta.url).pathname;

/** A copy of the mod: `mod` every module's exports (main.ts's default the view), its native calls in `native`,
 *  `send(c)` a key command to it. Its services are given to its own fx.ts. */
export function loadCopy(own: { props?: any; copy?: number; from?: string } = {}) {
  const src = own.from ?? SRC;
  const native: [string, string, any][] = [];
  const herdr = {
    props: () => own.props ?? {}, theme: () => app.theme, settings: () => ({ zoom: 1, web_engine: app.webEngine, chromium_video: app.chromiumVideo }),
    notify: (n: any) => { app.notes.push(n); return `n${app.notes.length}`; },
    nativeViewCapabilities: () => ({ kinds: app.chromium ? [{ kind: "web", actions: [] }, { kind: "chromium", actions: [] }] : [{ kind: "web", actions: [] }] }),
    shared: (k: string) => app.store[k] ?? null, setShared: (k: string, v: any) => { app.store[k] = v; return null; },
    run: (n: string, a: any) => { app.ran.push([n, a]); return null; },
    panes: () => app.panes, spaces: () => [], focused: () => ({ pane: app.focusedPane }), layout: () => app.layout, keys: () => [],
    openOverlay: (spec: any) => { app.overlays.push(spec); return null; }, closeOverlay: (id: any) => { app.closed.push(id); }, window: () => ({ platform: "macos" }),
    nativeView: { new: (id: string, p: any) => { const el: any = new Element(); el.view = [id, p]; return el; } },
    nativeViewCall: (id: string, action: string, args: any) => {
      native.push([id, action, args]);

      return action === "web.inspect" ? { of: `${own.copy ?? 1}:${id}` } : null;
    },
    appHome: () => "/app",
    // The pane reaches these through its services (useServices): a call here is a test's mistake.
    ...Object.fromEntries(["exec", "nextCommand", "nextNativeViewEvent", "readTextFile", "watchFolder"].map((name) => [name, () => { throw new Error(`herdr.${name}: the web pane's services answer this (browser-host.ts)`); }])),
  };
  const base = {
    h_flex: () => new Element(), v_flex: () => new Element(), Input: { new: () => new Element() },
    InputState: { new: () => {
      const handlers: Record<string, Function> = {};
      let v = "";
      const state: any = { handlers, focused: 0, selected: null, value: () => v, on(e: string, f: Function) { handlers[e] = f; }, focus() { this.focused++; },
        set_value(x: string) { v = x; state.selected = null; }, set_selected_range(r: any) { state.selected = r; } };
      return state;
    } },
  };

  (globalThis as any).window = { paint_path: () => { const el: any = new Element(); el.paint = true; return el; } };

  const copy = copier("mod-browser-", { herdr, "gpui-kit": kit, "gpui-base": base, "gpui-shell": {} });
  const files = modFiles(src);

  for (const f of files) copy.write(join(src, f), join(copy.dir, f));

  copy.standins();

  const require = (file: string): any => import.meta.require(join(copy.dir, file));
  const fx = require("fx.ts");
  const queue = Effect.runSync(Queue.unbounded<string>());

  const services = Layer.mergeAll(
    Layer.succeed(Commands, Commands.of({
      run: (name, args) => Effect.sync(() => { app.ran.push([name, args]); }),
      next: Queue.take(queue),
    })),
    // A handler that throws: the program couldn't run (an ExecError).
    Layer.succeed(Exec, Exec.of({
      run: (command, args) => Effect.try({
        try: () => {
          app.execs.push([command, [...args]]);

          return app.answer?.(command, [...args]) ?? { code: 1, stdout: "", stderr: "" };
        },
        catch: execError(command),
      }),
    })),
    Layer.succeed(Files, Files.of({
      read: () => Effect.succeed(Option.none()),
      write: (path) => Effect.fail(fileError(path)(new Error("the test writes no files"))),
      list: (dir) => (app.cached === "unreadable" ? Effect.fail(fileError(dir)(new Error("permission denied"))) : Effect.sync(() => Option.fromNullOr(app.cached === "unreadable" ? null : app.cached))),
      watch: () => Stream.never,
    })),
    Layer.succeed(Shared, Shared.of({
      get: (key) => Effect.sync(() => Schema.decodeUnknownOption(key.schema)(app.store[key.name] ?? null)),
      set: (key, value) => Effect.sync(() => {
        Option.map(Schema.encodeOption(key.schema)(value), (json) => { app.store[key.name] = json; });
      }),
    })),
    workspaceTest({ panes: () => app.panes, focused: () => ({ pane: app.focusedPane }) as any }).layer,
    Layer.succeed(fx.WebViews, fx.WebViews.of({ next: Effect.never })),
  );

  fx.useServices(services);

  const mod = Object.assign({}, ...files.filter((f) => !f.includes("/")).map((f) => require(f)), { default: require("main.ts").default });

  /** A key command for this copy (`browser.` …), its loop's turn taken. */
  const send = (c: string): Effect.Effect<void> => Effect.andThen(Queue.offer(queue, c), settle);

  return { mod, native, send, require, fx, herdr };
}

/** Keyhelp as a loader's scope would have it (for a source that imports it). */
export const keyhelpScope = keyhelpFor;

/** Takes `n` turns: every fiber ready to go runs meanwhile. */
const turns = (n: number): Effect.Effect<void> => Effect.repeat(Effect.yieldNow, { times: n - 1 });

/** The copies' work run as far as it goes now (no timer fires). */
export const settle: Effect.Effect<void> = turns(40);

const next = (): Timer | undefined => app.timers.filter((t) => t.live).sort((a, b) => a.at - b.at)[0];

/** Moves the clock by `ms`, firing each timer due on the way. */
export const advance = (ms: number): Effect.Effect<void> => Effect.gen(function* () {
  const to = app.now + ms;

  yield* turns(8);

  for (let t = next(); t !== undefined && t.at <= to; t = next()) {
    app.now = Math.max(app.now, t.at);
    t.live = false;
    t.fire(t.cx);
    yield* turns(8);
  }

  app.now = to;
  yield* turns(8);
});

/** The copies' work run as far as it goes, the timers due within `ms` (a frame's wait, focus's retries) fired. */
export const flush = (ms = 450): Effect.Effect<void> => advance(ms);

/** Closes a copy as the app does when its pane goes (View.close). */
export const close = (view: any): Effect.Effect<void, Error> => Effect.tryPromise({
  try: () => view.close() ?? Effect.runPromise(Effect.void),
  catch: (e) => new Error(`close: ${String(e)}`),
});

/** A test's body: an effect run to its end, for bun (it waits for what a test returns). */
export const go = <A>(body: () => Generator<Effect.Effect<any, any, never>, A, any>): Promise<A> => Effect.runPromise(Effect.gen(body));
