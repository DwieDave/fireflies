// The finder's tests, in one place:
// - its services: fff's search answering from the test (Search), git (Exec:
//   never a repository), the folders the test says are there and the
//   preview's files from a Map (Files), the window the test sets (Workspace), and the
//   key commands nocturne's opener sends (Commands: `run("finder.grep")` on
//   the herdr stand-in reaches the picker's command loop);
// - the one stand-in for herdr, for what the view still reads from the app
//   directly in a render or a key (theme, settings, keys, props, shared state,
//   overlays, highlight) and what nocturne's opener (nocturne/picker.ts) calls:
//   plain values the test sets, no app calls that wait;
// - a stand-in for gpui's AsyncContext whose timers run on a clock the test
//   moves, never the wall clock;
// - how a test waits for the picker's work: every fiber that can move, moved.
// No promise is made here: answers are values or effects (a Deferred holds a
// slow search).

import { Effect, Layer, Option, Queue, Stream } from "effect";
import { Commands, Exec, Files } from "@fireflies/kit";
import type { FileError } from "@fireflies/kit";
import { workspaceTest } from "@fireflies/kit/testing";
import { mock } from "bun:test";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { make } from "./draw-record.ts";
// Types only: search.ts reads herdr, so the test imports it after its stand-in (finderServices takes it).
import type { FilesAnswer, GrepAnswer } from "../defaults/mods/finder/search.ts";
import type * as SearchModule from "../defaults/mods/finder/search.ts";

/** What the herdr stand-in and the services answer, each field read when asked: a test sets the ones it needs. */
export interface FinderHost {
  props: unknown;
  shared: Record<string, unknown>;
  spaces: any[];
  panes: any[];
  focused: any;
  home: string;
  zoom: number | undefined;
  /** The bound keys (herdr `keys()`). */
  keys: unknown[];
  /** Folders on disk: `Files.list` finds them, and fff searches only these (another root is refused, as fff refuses a missing folder). null: every folder is there. */
  there: Set<string> | null;
  /** fff's answers by query ("f:main", "g:needle"); none: nothing found. An effect answers when it ends (a Deferred: a slow search). */
  readonly answers: Map<string, FilesAnswer | GrepAnswer | Effect.Effect<FilesAnswer | GrepAnswer>>;
  /** Each search fff was asked: "files:q" / "grep:q", and the root it searched. */
  readonly searched: string[];
  readonly roots: string[];
  /** The preview's files. */
  readonly files: Map<string, string>;
  /** Every program the picker ran (command and args). */
  readonly execs: string[][];
  /** Every overlay opened and closed, every run(name, args). */
  readonly opened: any[];
  readonly closed: string[];
  readonly commands: [string, unknown][];
  /** How often each herdr function was asked (a render's highlight count). */
  readonly calls: Record<string, number>;
  /** The shown layout's root (the look reads its scrim and corners; null: nocturne's) and the device. */
  layout: unknown;
  device: DeviceInfo;
}

/** A host with nothing in it: no spaces, at home in /home/me, zoom 0.9, every folder there. */
export const newHost = (): FinderHost => ({
  props: null, shared: {}, spaces: [], panes: [], focused: null, home: "/home/me", zoom: 0.9, keys: [], there: null,
  answers: new Map(), searched: [], roots: [], execs: [], files: new Map(), opened: [], closed: [], commands: [], calls: {},
  layout: null, device: DESKTOP,
});

/** Empties what a test filled (the host object stays: the stand-ins hold it). */
export function resetHost(host: FinderHost): void {
  Object.assign(host, { props: null, shared: {}, spaces: [], panes: [], focused: null, keys: [], there: null, zoom: 0.9, layout: null, device: DESKTOP });

  for (const list of [host.searched, host.roots, host.execs, host.opened, host.closed, host.commands]) list.length = 0;

  host.answers.clear();
  host.files.clear();

  for (const k of Object.keys(host.calls)) delete host.calls[k];
}

const isThere = (host: FinderHost, dir: string): boolean => host.there === null || host.there.has(dir);

/** The picker's command queue: what nocturne's opener sends it (`finder.files` / `finder.grep`). */
const commandQueue = Effect.runSync(Queue.unbounded<string>());

/** The herdr stand-in over `host` (mock.module("herdr", () => finderHerdr(host, theme))). */
export function finderHerdr(host: FinderHost, theme: unknown): Record<string, (...a: any[]) => unknown> {
  const fns: Record<string, (...a: any[]) => unknown> = {
    props: () => host.props,
    theme: () => theme,
    settings: () => ({ zoom: host.zoom, font_family: "", ui_font_family: "Departure Mono" }),
    window: () => ({ platform: "macos" }),
    layout: () => host.layout,
    device: () => host.device,
    keys: () => host.keys,
    home: () => host.home,
    appHome: () => "/app-home",
    shared: (k: string) => host.shared[k] ?? null,
    setShared: (k: string, v: unknown) => { host.shared[k] = v; return null; },
    spaces: () => host.spaces, panes: () => host.panes, focused: () => host.focused,
    openOverlay: (spec: unknown) => { host.opened.push(spec); return `o${host.opened.length}`; },
    closeOverlay: (id: string) => { host.closed.push(id); return null; },
    run: (name: string, args: unknown) => {
      host.commands.push([name, args]);

      const m = /^finder\.(.+)$/.exec(name);

      if (m !== null) Queue.offerUnsafe(commandQueue, m[1]);

      return null;
    },
    highlight: () => [], languageOf: () => null, notify: () => null,
  };

  return Object.fromEntries(Object.entries(fns).map(([k, f]) => [k, (...a: any[]) => { host.calls[k] = (host.calls[k] ?? 0) + 1; return f(...a); }]));
}

/** fff over the host: a root that isn't there is refused; an answer by query, else nothing found. */
function searchOver(host: FinderHost, { Search, SearchFailed }: typeof SearchModule): SearchModule.Search["Service"] {
  const answer = <A>(kind: "files" | "grep", root: string, query: string, none: A): Effect.Effect<A, SearchModule.SearchFailed> => Effect.suspend(() => {
    if (!isThere(host, root)) return Effect.fail(SearchFailed.make({ root, message: `${root} is not a folder` }));

    host.searched.push(`${kind}:${query}`);
    host.roots.push(root);

    const a = host.answers.get(`${kind === "files" ? "f" : "g"}:${query}`);

    if (a === undefined) return Effect.succeed(none);

    return (Effect.isEffect(a) ? a : Effect.succeed(a)) as Effect.Effect<A>;
  });

  return Search.of({
    files: (root, query) => answer("files", root, query, { files: [], total: 0, scanning: false }),
    grep: (root, query) => answer("grep", root, query, { matches: [], files: 0, truncated: false, error: null, scanning: false }),
  });
}

/** The picker's services for a test, over `host` (`search`: finder/search.ts, imported after the herdr stand-in). */
export function finderServices(host: FinderHost, search: typeof SearchModule) {
  // git: not a repository; `execs` records each program (the picker runs no other).
  const exec = Layer.succeed(Exec, Exec.of({
    run: (command, args) => Effect.sync(() => {
      host.execs.push([command, ...args]);

      return { code: 128, stdout: "", stderr: "fatal: not a git repository" };
    }),
  }));

  // The preview's files from the Map; a folder is there when the host says so.
  const files = Layer.succeed(Files, Files.of({
    read: (path) => Effect.sync(() => Option.fromUndefinedOr(host.files.get(path))),
    write: () => Effect.void,
    list: (dir) => Effect.sync(() => (isThere(host, dir) ? Option.some<readonly string[]>([]) : Option.none())),
    watch: () => Stream.empty,
  }));

  const commands = Layer.succeed(Commands, Commands.of({
    run: (name, args) => Effect.sync(() => { host.commands.push([name, args]); }),
    next: Queue.take(commandQueue),
  }));

  const workspace = workspaceTest({ spaces: () => host.spaces, panes: () => host.panes, focused: () => host.focused });

  return Layer.mergeAll(exec, commands, files, workspace.layer, Layer.succeed(search.Search, searchOver(host, search)));
}

/** Files that refuse every read (too big, not allowed). */
export const refusingFiles = (refuse: (path: string) => Effect.Effect<never, FileError>) => Layer.succeed(Files, Files.of({
  read: refuse,
  write: () => Effect.void,
  list: () => Effect.succeed(Option.none()),
  watch: () => Stream.empty,
}));

interface Timer {
  readonly at: number;
  readonly fire: (cx: unknown) => void;
  live: boolean;
}

/** As many turns as the picker's fibers need to finish what they can (a search, its preview, a redraw). */
export const settle: Effect.Effect<void> = Effect.gen(function* () {
  for (let i = 0; i < 25; i++) yield* Effect.yieldNow;
});

/** A view's context, and `advance(ms)`: moves its clock, firing every timer due by then, then settles. */
export function hostContext(extra: Record<string, unknown> = {}) {
  let now = 0;
  const timers: Timer[] = [];
  const cx: any = {
    notify() {}, stop_propagation() {}, focus_handle: () => ({ focus() {} }),
    bind_keys: () => 2,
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
      // The fiber that slept wakes on its own turn.
      yield* settle;
    }

    yield* settle;
  });

  /** Forgets every timer (a test's start). */
  const reset = () => { timers.length = 0; };

  return { cx, advance, reset };
}

/** gpui-kit and gpui-base as recorders (draw-record.ts): a draw test compares what a render asks for. A
 *  virtual list draws every row (its `rows` call holds them) and `input` stands for every text box. */
export function recordingGpui(input: unknown): void {
  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), PathBuilder: { fill: make("path") }, Background: { checkerboard: (c: string, px: number) => ({ checker: c, px }) } }));
  mock.module("gpui-base", () => ({
    h_flex: make("h_flex"), v_flex: make("v_flex"), Input: { new: make("Input") }, Scrollbar: { vertical: make("scrollbar") },
    v_virtual_list: (id: string, n: number, sizes: unknown, key: (i: number) => string, draw: (range: { start: number; end: number }) => unknown[]) =>
      make("v_virtual_list")(id, n, sizes, key).rows(draw({ start: 0, end: n })),
    VirtualListScrollHandle: { new: () => ({ scroll_to_item() {}, release() {} }) },
    InputState: { new: () => input },
  }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}
