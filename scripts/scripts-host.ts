// The script runner's tests, in one place (docs/effect-mods.md):
// - the one stand-in for herdr: what the deck reads in a render or a key
//   (theme, props, layout, settings, shared state, terminals, the window's
//   spaces and panes) and what it does at once (run, overlays), plus what
//   nocturne's jobs.ts and prompt.ts (the strip's side of a run) call;
// - the deck's services over the same host (programs and hc from the
//   host's answers, shared state in the host's store, the window, the
//   commands it runs recorded beside herdr's run, key commands from a queue);
// - recorders for the elements (draw-record.ts).
// mock.module is process-wide: a test file calls standIn() once, then loads
// the mod with require.

import { mock } from "bun:test";
import { Effect, Layer, Queue } from "effect";
import type { Schema } from "effect";
import type { ExecResult } from "herdr";
import { Commands, Notify } from "@fireflies/kit";
import { HC } from "./cores.ts";
import { execTest, hcTest, sharedTest, workspaceTest } from "@fireflies/kit/testing";
import { layouts, make, theme } from "./draw-record.ts";

export { byId, callOf, handler, idOf, kids, make, texts, tree } from "./draw-record.ts";
export type { Rec } from "./draw-record.ts";

const NONE: ExecResult = { code: 1, stdout: "", stderr: "" };

/** What the window shows and what the deck did there: a test sets and reads these. */
export interface Host {
  props: unknown;
  layout: unknown;
  layoutName: string;
  readonly store: Map<string, Schema.Json>;
  terminals: unknown[];
  spaces: any[];
  panes: any[];
  focused: any;
  platform: string;
  zoom: number;
  /** A program's answer (the probe, nix): none answers exit 1. */
  exec: (command: string, args: readonly string[], options?: { readonly cwd?: string; readonly on?: string | null }) => ExecResult;
  /** An `hc` answer (read, keys): none answers exit 1. */
  hc: (args: readonly string[]) => ExecResult;
  readonly opened: any[];
  readonly closed: unknown[];
  /** run(name, args): herdr's and the kit's Commands, in one list. */
  readonly runs: [string, any][];
  readonly notes: unknown[];
  /** Every hc and program run, through herdr or the deck's services. */
  readonly hcs: (readonly string[])[];
  readonly execs: (readonly string[])[];
}

/** How many input states and scroll handles the deck made: the app refuses one made during a draw. */
export const made = { n: 0 };

export const newHost = (): Host => ({
  props: null, layout: layouts.nocturne, layoutName: "nocturne", store: new Map(), terminals: [], spaces: [], panes: [], focused: null,
  platform: "macos", zoom: 0.9, exec: () => NONE, hc: () => NONE, opened: [], closed: [], runs: [], notes: [], hcs: [], execs: [],
});

/** A text field's state (the phone's filter): its value, its handlers; `type` is a finger typing. */
export class FakeInput {
  readonly handlers = new Map<string, (e: unknown, cx: unknown) => void>();

  constructor(public text: string) {}

  value() { return this.text; }

  set_value(next: string) { this.text = next; }

  on(event: string, handler: (e: unknown, cx: unknown) => void) {
    this.handlers.set(event, handler);

    return true;
  }

  focus() {}

  /** What a finger typed: the value, then its change handler. */
  type(text: string, cx: unknown) {
    this.text = text;
    this.handlers.get("change")?.({}, cx);
  }
}

let looks = 0;

/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
export const use = (host: Host, name: string) => {
  looks += 1;
  host.layout = layouts[name];
  host.layoutName = `${name}-${looks}`;
};

/** How a test file draws: with this file's recorders (draw-record.ts), or
 *  with dialog-stubs.ts' (imported first, they stand in for gpui already). */
export interface StandInOptions {
  readonly gpui?: boolean;
}

/** herdr, gpui-kit and gpui-base as stand-ins over `host` (once per test file); `extra`: more of herdr. */
export function standIn(host: Host, extra: Record<string, unknown> = {}, options: StandInOptions = {}) {
  mock.module("herdr", () => ({
    theme: () => theme,
    props: () => host.props,
    layout: () => host.layout,
    settings: () => ({ zoom: host.zoom, ui_font_family: "Departure Mono" }),
    window: () => ({ platform: host.platform }),
    shared: (k: string) => (k === "layout" ? host.layoutName : host.store.get(k) ?? null),
    setShared: (k: string, v: any) => { host.store.set(k, v); return null; },
    openOverlay: (spec: unknown) => { host.opened.push(spec); return `ov${host.opened.length}`; },
    closeOverlay: (id: unknown) => { host.closed.push(id); return null; },
    run: (name: string, args: unknown) => { host.runs.push([name, args]); return null; },
    terminals: () => host.terminals,
    spaces: () => host.spaces,
    panes: () => host.panes,
    focused: () => host.focused,
    agents: () => [],
    keys: () => [],
    core: () => HC,
    home: () => "/h",
    appHome: () => "/tmp/none",
    notify: (note: unknown) => { host.notes.push(note); return null; },
    // nocturne's jobs.ts and prompt.ts (the strip's side) call these.
    hc: (args: readonly string[]) => {
      host.hcs.push(args);

      return Promise.resolve(host.hc(args));
    },
    exec: (command: string, args: readonly string[], options?: { readonly cwd?: string; readonly on?: string | null }) => {
      host.execs.push([command, ...args]);

      return Promise.resolve(host.exec(command, args, options));
    },
    ...extra,
  }));
  if (options.gpui === false) return;

  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), PathBuilder: { fill: make("path") }, Background: { checkerboard: (c: string, px: number) => ({ checker: c, px }) } }));
  mock.module("gpui-base", () => ({
    h_flex: make("h_flex"), v_flex: make("v_flex"), Input: { new: make("Input") }, InputState: { new: (o?: { value?: string }) => { made.n += 1; return new FakeInput(o?.value ?? ""); } },
    // `scrolled`: the items asked into sight, kept out of a recorded tree (not enumerable).
    ScrollHandle: { new: () => (made.n += 1, Object.defineProperty({ scroll_to_item(i: number) { (this as any).scrolled.push(i); }, bounds_for_item: () => null, offset: () => ({ x: 0, y: 0 }) }, "scrolled", { value: [], enumerable: false })) },
  }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}

/** The deck's services over `host` (see the top); `say` hands a key command (scripts.focus) to the copies. */
export function scriptsServices(host: Host) {
  const said = Effect.runSync(Queue.unbounded<string>());
  const commands = Layer.succeed(Commands, Commands.of({
    run: (name, args) => Effect.sync(() => { host.runs.push([name, args ?? {}]); }),
    next: Queue.take(said),
  }));
  const exec = execTest((command, args, options) => {
    host.execs.push([command, ...args]);

    return host.exec(command, args, options);
  });
  const hc = hcTest((args) => {
    host.hcs.push(args);

    return host.hc(args);
  });
  const look = { spaces: () => host.spaces, panes: () => host.panes, focused: () => host.focused, terminals: () => host.terminals };
  // A toast, through the kit or herdr's notify, lands in host.notes.
  const notify = Layer.succeed(Notify, Notify.of({ post: (note) => Effect.sync(() => { host.notes.push(note); }) }));
  const layer = Layer.mergeAll(commands, exec.layer, hc.layer, sharedTest(host.store).layer, workspaceTest(look).layer, notify);

  return { layer, exec, hc, say: (c: string) => Queue.offerUnsafe(said, c) };
}

/** A timer the copy set (its sleeps), until the test moves the clock past it. */
interface Timer {
  readonly at: number;
  readonly fire: (cx: unknown) => void;
  live: boolean;
}

/** A copy's context: redraws counted, a focus handle that counts, timers on a
 *  clock the test moves (`advance`), keys bound recorded. */
export function context() {
  const seen = { redraws: 0, focused: 0, stopped: 0, bound: 0 };
  const timers: Timer[] = [];
  let now = 0;
  let focused = false;
  // Its state in the closure: the handle records as {} in a fixture.
  const handle = { focus() { seen.focused += 1; focused = true; }, is_focused: () => focused };
  const cx: any = {
    notify() { seen.redraws += 1; },
    stop_propagation() { seen.stopped += 1; },
    focus_handle: () => handle,
    bind_keys() { seen.bound += 1; },
    write_to_clipboard() {},
    timer: {
      after(ms: number, fire: (cx: unknown) => void) {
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
      t.fire(cx);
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

/** Two runs as the core lists them: a running `dev` and a `test` that failed, in /src. */
export const TERMINALS = [
  { address: "w1:t1", state: "running", created_ms: 1_700_000_000_000 - 65_000, labels: { "nocturne.script": "package.json#dev", "nocturne.script.name": "dev", "nocturne.script.runner": "bun", "nocturne.script.cmd": "bun run dev", "nocturne.script.folder": "/src", "nocturne.name": "dev" } },
  { address: "w1:t2", state: "finished", exit_code: 1, created_ms: 1_700_000_000_000 - 200_000, finished_ms: 1_700_000_000_000 - 190_000, labels: { "nocturne.script": "package.json#test", "nocturne.script.name": "test", "nocturne.script.runner": "bun", "nocturne.script.cmd": "bun run test", "nocturne.script.folder": "/src" } },
];

/** What the folder can run: two package.json scripts, a just recipe, one that asks for a password. */
export const SCRIPTS = [
  { id: "package.json#dev", runner: "bun", group: "package.json", name: "dev", cmd: "bun run dev", hint: "vite" },
  { id: "package.json#test", runner: "bun", group: "package.json", name: "test", cmd: "bun run test", hint: "bun test" },
  { id: "justfile#lint", runner: "just", group: "justfile", name: "lint", cmd: "just lint" },
  { id: "nix-darwin#switch mac", runner: "nix", group: "nix-darwin", name: "switch mac", cmd: "darwin-rebuild switch --flake .#mac", admin: "sudo" as const, plan: "darwin-rebuild:mac", here: true },
];
