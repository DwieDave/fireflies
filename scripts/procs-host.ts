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
import { Deferred, Effect, Layer, Queue } from "effect";
import type { Schema } from "effect";
import type { ExecResult } from "herdr";
import { Commands, Exec, ExecError, Notify } from "@fireflies/kit";
import { hcTest, sharedTest, workspaceTest } from "@fireflies/kit/testing";
import { COMM, LSOF, PANES, PS, SPACES, SYS, TERMS } from "./fixtures/procs.ts";
import { layouts, make, theme } from "./draw-record.ts";

export { byId, callOf, handler, idOf, kids, make, texts, tree } from "./draw-record.ts";
export type { Rec } from "./draw-record.ts";

const NONE: ExecResult = { code: 1, stdout: "", stderr: "" };

/** The probe's sections' separator (logic.ts PROBE). */
/** How many input states and scroll handles the deck made: the app refuses one made during a draw. */
export const made = { n: 0 };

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
  /** A slow system reading: while set, the reading waits on it (the call is recorded at once). */
  sysGate: Deferred.Deferred<void> | null;
  /** The Databases mod is installed: the probe's last section says so. */
  dbInstalled: boolean;
  /** Programs that can't run here (the deck's Exec fails with an ExecError for them). */
  readonly refuse: Set<string>;
}

export const newHost = (): Host => ({
  props: {}, layout: layouts.nocturne, layoutName: "nocturne", store: new Map(), terminals: TERMS, panes: PANES, spaces: SPACES,
  focused: { tab: "tB", pane: "p2", terminal: "t7" }, platform: "macos", zoom: 0.9, probeText: probe(), sysText: SYS,
  alive: new Set(), stubborn: new Set(), other: () => NONE, opened: [], closed: [], runs: [], notes: [], calls: [], clip: [], sysGate: null, dbInstalled: false, refuse: new Set(),
});

/** Empties what a host recorded and puts its machine back (a test file's beforeEach). */
export function resetHost(host: Host): void {
  host.store.clear();
  host.opened.length = 0;
  host.closed.length = 0;
  host.runs.length = 0;
  host.notes.length = 0;
  host.calls.length = 0;
  host.clip.length = 0;
  host.alive.clear();
  host.stubborn.clear();
  host.probeText = probe();
  host.sysText = SYS;
  host.sysGate = null;
  host.dbInstalled = false;
  host.refuse.clear();
  host.other = () => NONE;
}

/** The fake machine's answer to a program (see the top), the call recorded. */
export function machine(host: Host, command: string, args: readonly string[]): ExecResult {
  host.calls.push([command, ...args]);

  return answer(host, command, args);
}

/** Whether a program run is the system reading (sys.ts SYS_PROBE). */
const isSysReading = (command: string, args: readonly string[]) => command === "sh" && (args[1] ?? "").includes("nocturne-sys");

/** The fake machine's answer to a program, not recorded. */
function answer(host: Host, command: string, args: readonly string[]): ExecResult {
  if (command === "sh") {
    const script = args[1] ?? "";

    if (script.includes("nocturne-sys")) return { code: 0, stdout: host.sysText, stderr: "" };

    // The refresh's probe asks, last, whether the Databases mod is installed.
    const db = host.dbInstalled && script.includes("'/home/dev/.config/herdr-app/mods/databases/mod.json'") ? `${SEP}\ndatabases\n` : "";

    return { code: 0, stdout: host.probeText + db, stderr: "" };
  }

  if (command === "lsof") return { code: 0, stdout: `p${args[2]}\nfcwd\nn/w/from-lsof/${args[2]}\n`, stderr: "" };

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

/** A text field's state (the phone's find field): its value, its handlers; `type` is a finger typing. */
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
  mock.module("gpui-base", () => ({
    h_flex: make("h_flex"), v_flex: make("v_flex"), Input: { new: make("Input") }, InputState: { new: (o?: { value?: string }) => { made.n += 1; return new FakeInput(o?.value ?? ""); } },
    ScrollHandle: { new: () => { made.n += 1; return { scroll_to_item() {}, bounds_for_item: () => null, offset: () => ({ x: 0, y: 0 }) }; } },
  }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}

/** The deck's services over `host` (see the top); `say` hands a key command (procs.focus) to the copies. */
export function procsServices(host: Host) {
  const said = Effect.runSync(Queue.unbounded<string>());
  const commands = Layer.succeed(Commands, Commands.of({
    run: (name, args) => Effect.sync(() => { host.runs.push([name, args ?? {}]); }),
    next: Queue.take(said),
  }));
  // Recorded when called; answered a turn later, as the app's exec (a slow reading waits on the gate).
  const exec = Layer.succeed(Exec, Exec.of({
    run: (command, args) => Effect.suspend(() => {
      host.calls.push([command, ...args]);

      if (host.refuse.has(command)) return Effect.fail(ExecError.make({ command, message: `${command}: not found` }));

      const gate = host.sysGate;
      const reply = Effect.sync(() => answer(host, command, args));

      return gate !== null && isSysReading(command, args) ? Effect.andThen(Deferred.await(gate), reply) : Effect.andThen(Effect.yieldNow, reply);
    }),
  }));
  const hc = hcTest(() => NONE);
  const look = { spaces: () => host.spaces, panes: () => host.panes, focused: () => host.focused, terminals: () => host.terminals };
  const notify = Layer.succeed(Notify, Notify.of({ post: (note) => Effect.sync(() => { host.notes.push(note); }) }));
  const layer = Layer.mergeAll(commands, exec, hc.layer, sharedTest(host.store).layer, workspaceTest(look).layer, notify);

  return { layer, say: (c: string) => Queue.offerUnsafe(said, c) };
}

/** A timer the copy set (its sleeps), until the test moves the clock past it. */
interface Timer {
  readonly at: number;
  readonly fire: (cx: unknown) => void;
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

/** A few turns of the fibers: what a test waited for with timeouts before. */
export const flush = Effect.gen(function* () {
  for (let i = 0; i < 12; i++) yield* Effect.yieldNow;
});

/** Until `done()` holds, yielding to the copies' fibers (at most 200 turns: then the test sees what is). */
export const until = (done: () => boolean): Effect.Effect<void> => Effect.gen(function* () {
  for (let i = 0; i < 200 && !done(); i++) yield* Effect.yieldNow;
});

/** A few turns, for what should not happen to have had its chance. */
export const turns = Effect.gen(function* () {
  for (let i = 0; i < 20; i++) yield* Effect.yieldNow;
});
