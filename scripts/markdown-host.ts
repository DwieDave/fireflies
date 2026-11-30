// The Markdown viewer's tests, in one place:
// - its services from @fireflies/kit/testing: files in a Map (and other
//   machines', folders that can't be watched, a folder's changes handed in
//   with `changed`), programs from a handler the test gives (a picture's
//   copy, the system's opener), and the key commands `run("markdown.x")` on
//   the herdr stand-in hands the viewer's loop;
// - the one stand-in for herdr, for what the view still reads from the app
//   directly in a render or a key (theme, settings, props, shared state,
//   panes, run, notify): plain values the test sets, no app calls that wait;
// - a stand-in for gpui's AsyncContext whose timers run on a clock the test
//   moves, never the wall clock, and `settle`: every fiber that can move, moved.
// No promise is made here.

import { Effect, Layer, Queue } from "effect";
import type { ExecResult } from "herdr";
import { mock } from "bun:test";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { make } from "./draw-record.ts";
import { Commands } from "@fireflies/kit";
import { execTest, filesTest } from "@fireflies/kit/testing";
import type { FilesElsewhere } from "@fireflies/kit/testing";

/** What the herdr stand-in answers, each field read when the view asks: a test sets the ones it needs. */
export interface MdHost {
  props: unknown;
  shared: Record<string, unknown>;
  panes: any[];
  platform: string;
  /** Each program's answer (none: exit 1); `execs` records the argv. */
  exec: (command: string, args: readonly string[]) => ExecResult;
  readonly execs: string[][];
  /** Every run(name, args), and every toast. */
  readonly commands: [string, any][];
  readonly toasts: { title: string; body?: string; level?: string }[];
  /** The shown layout's root (the look reads its scrim and corners; null: nocturne's) and the device. */
  layout: unknown;
  device: DeviceInfo;
}

/** A host with nothing in it, on a Mac, zoom 1. */
export const newHost = (): MdHost => ({
  props: null, shared: {}, panes: [], platform: "macos", exec: () => ({ code: 1, stdout: "", stderr: "" }), execs: [], commands: [], toasts: [],
  layout: null, device: DESKTOP,
});

/** Empties what a test filled (the host object stays: the stand-ins hold it). */
export function resetHost(host: MdHost): void {
  Object.assign(host, { props: null, shared: {}, panes: [], platform: "macos", exec: () => ({ code: 1, stdout: "", stderr: "" }), layout: null, device: DESKTOP });

  for (const list of [host.execs, host.commands, host.toasts]) list.length = 0;
}

/** The viewer's command queue: what `run("markdown.<c>")` sends it. */
const commandQueue = Effect.runSync(Queue.unbounded<string>());

/** The herdr stand-in over `host` (mock.module("herdr", () => markdownHerdr(host, theme))). */
export function markdownHerdr(host: MdHost, theme: unknown): Record<string, (...a: any[]) => unknown> {
  return {
    props: () => host.props,
    theme: () => theme,
    settings: () => ({ zoom: 1, font_family: "", ui_font_family: "Departure Mono" }),
    window: () => ({ platform: host.platform }),
    layout: () => host.layout,
    device: () => host.device,
    keys: () => [],
    home: () => "/home/me",
    appHome: () => "/app",
    shared: (k: string) => host.shared[k] ?? null,
    setShared: (k: string, v: unknown) => { host.shared[k] = v; return null; },
    panes: () => host.panes, spaces: () => [], focused: () => null, terminals: () => [],
    run: (name: string, args: unknown) => {
      host.commands.push([name, args]);

      const m = /^markdown\.(.+)$/.exec(name);

      if (m !== null) Queue.offerUnsafe(commandQueue, m[1]);

      return null;
    },
    notify: (note: { title: string; body?: string; level?: string }) => { host.toasts.push(note); return null; },
    openOverlay: () => "o1", closeOverlay: () => null,
  };
}

/** The viewer's services for a test: files (`files`, `folders`, other machines, unwatchable folders), programs from `host.exec`. */
export function markdownServices(host: MdHost, files = new Map<string, string>(), elsewhere: FilesElsewhere = {}) {
  const disk = filesTest(files, new Set(), elsewhere);

  const exec = execTest((command, args) => {
    host.execs.push([command, ...args]);

    return host.exec(command, args);
  });

  const commands = Layer.succeed(Commands, Commands.of({
    run: (name, args) => Effect.sync(() => { host.commands.push([name, args]); }),
    next: Queue.take(commandQueue),
  }));

  return { layer: Layer.mergeAll(disk.layer, exec.layer, commands), files, changed: disk.changed };
}

interface Timer {
  readonly at: number;
  readonly fire: (cx: unknown) => void;
  live: boolean;
}

/** As many turns as the viewer's fibers need to finish what they can (a read, a copy, a redraw). */
export const settle: Effect.Effect<void> = Effect.gen(function* () {
  for (let i = 0; i < 25; i++) yield* Effect.yieldNow;
});

/** A view's context, and `advance(ms)`: moves its clock, firing every timer due by then, then settles. */
export function hostContext(extra: Record<string, unknown> = {}) {
  let now = 0;
  const timers: Timer[] = [];
  const focus = { focused: 0, focus() { focus.focused++; }, is_focused: () => true };
  const cx: any = {
    notify() {}, stop_propagation() {}, focus_handle: () => focus,
    write_to_clipboard(t: string) { cx.clip = t; },
    timer: {
      every() {},
      after(ms: number, fire: (cx: unknown) => void) {
        const t: Timer = { at: now + ms, fire, live: true };

        timers.push(t);

        return { cancel() { t.live = false; } };
      },
    },
    ...extra,
  };

  /** The earliest live timer due by now. */
  const due = (): Timer | undefined => timers.filter((t) => t.live && t.at <= now).sort((a, b) => a.at - b.at)[0];

  const advance = (ms: number): Effect.Effect<void> => Effect.gen(function* () {
    now += ms;

    for (let t = due(); t !== undefined; t = due()) {
      t.live = false;
      t.fire(cx);
      yield* settle;
    }

    yield* settle;
  });

  /** Live timers (a poll waiting, a watch's none). */
  const waiting = () => timers.filter((t) => t.live).length;

  /** Forgets every timer (a test's start). */
  const reset = () => { timers.length = 0; };

  return { cx, advance, reset, waiting, focus };
}

/** gpui-kit and gpui-base as recorders (draw-record.ts): a draw test compares what a render asks for. */
export function recordingGpui(): void {
  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), img: make("img"), image: make("image"), PathBuilder: { fill: make("path") }, Background: { checkerboard: (c: string, px: number) => ({ checker: c, px }) } }));
  mock.module("gpui-base", () => ({
    h_flex: make("h_flex"), v_flex: make("v_flex"), v_virtual_list: make("v_virtual_list"), Scrollbar: { vertical: make("scrollbar") }, VirtualListScrollHandle: { new: () => ({}) },
    Editor: { new: make("editor") }, EditorState: { new: () => ({}) }, TextView: { markdown: make("markdown") },
  }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}
