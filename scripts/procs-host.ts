// The process deck's tests, in one place (docs/effect-mods.md):
// - a fake machine: the probe's text (ps, lsof), the system reading's, and
//   kill / ps -p that end processes only on paper (`alive`, `stubborn`);
// - the one stand-in for herdr: what the deck reads in a render or a key
//   (theme, props, layout, settings, shared state, the window's terminals,
//   panes, spaces and focus) and what it does at once (run, overlays);
// - the deck's services over the same host (programs from the fake machine,
//   shared state in the host's store, the window, commands recorded beside
//   herdr's run, key commands from a queue, toasts);
// - recorders for the elements (draw-record.ts).
// mock.module is process-wide: a test file calls standIn() once, then loads
// the mod with require.

import { mock } from "bun:test";
import { Effect, Layer, Queue } from "effect";
import type { Schema } from "effect";
import type { ExecResult } from "herdr";
import { Commands, Notify } from "@fireflies/kit";
import { execTest, hcTest, sharedTest, workspaceTest } from "@fireflies/kit/testing";
import { COMM, LSOF, PANES, PS, SPACES, SYS, TERMS } from "./fixtures/procs.ts";
import { layouts, make, theme } from "./draw-record.ts";

export { byId, callOf, handler, idOf, kids, make, texts, tree } from "./draw-record.ts";
export type { Rec } from "./draw-record.ts";

const NONE: ExecResult = { code: 1, stdout: "", stderr: "" };

/** The probe's sections' separator (logic.ts PROBE). */
export const SEP = "@@procs@@";

/** The probe's text for `ps` and `lsof`'s output. */
export const probe = (ps = PS, lsof = LSOF) => `dev\n${SEP}\n${COMM}${SEP}\n${ps}${SEP}\n${lsof}`;

/** What the window shows, what the machine runs, and what the deck did: a test sets and reads these. */
export interface Host {
  props: unknown;
  layout: unknown;
  layoutName: string;
  readonly store: Map<string, Schema.Json>;
  terminals: unknown[];
  panes: any[];
  spaces: any[];
  focused: any;
  platform: string;
  zoom: number;
  /** The probe's output and the system reading's. */
  probeText: string;
  sysText: string;
  /** Processes running (kill ends them, ps -p lists them); `stubborn` ones outlive a TERM. */
  readonly alive: Set<number>;
  readonly stubborn: Set<number>;
  /** Any other program's answer. */
  other: (command: string, args: readonly string[]) => ExecResult;
  readonly opened: any[];
  readonly closed: unknown[];
  /** run(name, args): herdr's and the kit's Commands, in one list. */
  readonly runs: [string, any][];
  readonly notes: unknown[];
  /** Every program run (through herdr or the deck's services): its argv. */
  readonly calls: string[][];
  readonly clip: string[];
}

export const newHost = (): Host => ({
  props: {}, layout: layouts.nocturne, layoutName: "nocturne", store: new Map(), terminals: TERMS, panes: PANES, spaces: SPACES,
  focused: { tab: "tB", pane: "p2", terminal: "t7" }, platform: "macos", zoom: 0.9, probeText: probe(), sysText: SYS,
  alive: new Set(), stubborn: new Set(), other: () => NONE, opened: [], closed: [], runs: [], notes: [], calls: [], clip: [],
});

/** The fake machine's answer to a program (see the top). */
export function machine(host: Host, command: string, args: readonly string[]): ExecResult {
  host.calls.push([command, ...args]);

  if (command === "sh") return { code: 0, stdout: (args[1] ?? "").includes("nocturne-sys") ? host.sysText : host.probeText, stderr: "" };

  if (command === "kill") {
    const sig = args[0];

    for (const p of args.slice(1).map(Number)) if (sig === "-KILL" || !host.stubborn.has(p)) host.alive.delete(p);

    return { code: 0, stdout: "", stderr: "" };
  }

  if (command === "ps") {
    const out = (args.at(-1) ?? "").split(",").map(Number).filter((p) => host.alive.has(p)).map((p) => `${p} S`).join("\n");

    return { code: out === "" ? 1 : 0, stdout: out, stderr: "" };
  }

  return host.other(command, args);
}

let looks = 0;

/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
export const use = (host: Host, name: string) => {
  looks += 1;
  host.layout = layouts[name];
  host.layoutName = `${name}-${looks}`;
};

/** How a test file draws: with draw-record.ts' recorders, or with its own (mocked before). */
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
    openOverlay: (spec: any) => { const id = `o${host.opened.length + 1}`; host.opened.push({ ...spec, id }); return id; },
    closeOverlay: (id: unknown) => { host.closed.push(id); return null; },
    run: (name: string, args: unknown) => { host.runs.push([name, args]); return null; },
    terminals: () => host.terminals,
    panes: () => host.panes,
    spaces: () => host.spaces,
    focused: () => host.focused,
    agents: () => [],
    keys: () => [],
    home: () => "/home/dev",
    appHome: () => "/home/dev/.config/herdr-app",
    notify: (note: unknown) => { host.notes.push(note); return null; },
    exec: (command: string, args: readonly string[]) => Promise.resolve(machine(host, command, args)),
    hc: () => Promise.resolve(NONE),
    ...extra,
  }));

  if (options.gpui === false) return;

  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), PathBuilder: { fill: make("fill"), stroke: make("stroke") }, Background: { checkerboard: make("checkerboard"), solid: make("solid") } }));
  mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex"), ScrollHandle: { new: () => ({ scroll_to_item() {}, bounds_for_item: () => null, offset: () => ({ x: 0, y: 0 }) }) } }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}

/** The deck's services over `host` (see the top); `say` hands a key command (procs.focus) to the copies. */
export function procsServices(host: Host) {
  const said = Effect.runSync(Queue.unbounded<string>());
  const commands = Layer.succeed(Commands, Commands.of({
    run: (name, args) => Effect.sync(() => { host.runs.push([name, args ?? {}]); }),
    next: Queue.take(said),
  }));
  const exec = execTest((command, args) => machine(host, command, args));
  const hc = hcTest(() => NONE);
  const look = { spaces: () => host.spaces, panes: () => host.panes, focused: () => host.focused, terminals: () => host.terminals };
  const notify = Layer.succeed(Notify, Notify.of({ post: (note) => Effect.sync(() => { host.notes.push(note); }) }));
  const layer = Layer.mergeAll(commands, exec.layer, hc.layer, sharedTest(host.store).layer, workspaceTest(look).layer, notify);

  return { layer, say: (c: string) => Queue.offerUnsafe(said, c) };
}

/** A timer the copy set (its sleeps), until the test moves the clock past it. */
interface Timer {
  readonly at: number;
  readonly fire: () => void;
  live: boolean;
}

/** A copy's context: redraws counted, a focus handle that counts, the clipboard, timers on a clock the test moves. */
export function context(host: Host) {
  const seen = { redraws: 0, focused: 0, stopped: 0 };
  const timers: Timer[] = [];
  let now = 0;
  let focused = false;
  // Its state in the closure: the handle records as {} in a fixture.
  const handle = { focus() { seen.focused += 1; focused = true; }, is_focused: () => focused };
  const cx: any = {
    notify() { seen.redraws += 1; },
    stop_propagation() { seen.stopped += 1; },
    focus_handle: () => handle,
    bind_keys() {},
    write_to_clipboard(text: string) { host.clip.push(text); },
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
