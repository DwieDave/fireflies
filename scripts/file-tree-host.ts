// The files pane's tests, in one place (docs/effect-mods.md):
// - the mod loaded as the app loads it (its modules copied with stand-ins for
//   the app's: `loadFileTree`), synchronously, so a test file awaits nothing
//   at its top;
// - the one stand-in for herdr, gpui-kit and gpui-base, for what a render or
//   a key reads of the app (theme, props, settings, panes, spaces, shared
//   state, run, the native views): plain values the test sets;
// - the mod's services (fx.ts useServices): programs from `host.exec` (a
//   fake, or a real one run to its end with `spawnReply`), shared state over
//   the same `host.shared` the herdr stand-in reads, commands from a queue,
//   the window from `host`, the app's watch and index from `host.changed`
//   and `host.find`;
// - the copy's context, its timers on a clock the test moves (`advance`,
//   `flush`), and `settle`: the copy's work run as far as it goes.
// No promise is made here: a test returns `run(function* () { … })`.

import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Effect, Layer, Option, Queue, Schema } from "effect";
import type { ExecResult } from "herdr";
import { Commands, Exec, Shared, execError, fileError } from "@fireflies/kit";
import { filesTest, workspaceTest } from "@fireflies/kit/testing";
import { copier } from "./mod-source.ts";

/** An element the stand-in draws: what it was asked (`calls`), its children (`nodes`). */
export class Element {
  calls: [string, any[]][] = [];
  nodes: any[] = [];
  constructor(public kind = "div", public arg?: any) {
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

/** Every element of a tree, depth first. */
export const walk = (el: any): any[] => (el && typeof el === "object" && "nodes" in el ? [el, ...el.nodes.flatMap(walk)] : []);
/** The element with `id`. */
export const byId = (el: any, id: string) => walk(el).find((e) => e.calls.some(([k, a]: [string, any[]]) => k === "id" && a[0] === id));
/** An element's handler (`on_mouse_down` …), for `button` when given. */
export const handler = (el: any, name: string, button?: string) => el.calls.find(([k, a]: [string, any[]]) => k === name && (button == null || a[0] === button))?.[1].at(-1);
/** The text a tree draws. */
export const words = (el: any): string[] => (typeof el === "string" ? [el] : el && typeof el === "object" && "nodes" in el ? el.nodes.flatMap(words) : []);
/** An element tree as plain data (what's drawn, not the handlers), to compare two renders. */
export const shape = (el: any): any => (el && typeof el === "object" && "nodes" in el
  ? { kind: el.kind, arg: typeof el.arg === "string" ? el.arg : null, calls: el.calls.map(([k, a]: [string, any[]]) => [k, a.filter((x: any) => typeof x !== "function" && (typeof x !== "object" || x === null))]), nodes: el.nodes.map(shape) }
  : typeof el === "object" && el !== null ? "entity" : el);

/** A program's answer: at once, or an effect (one held open). */
export type Reply = ExecResult | Effect.Effect<ExecResult>;

/** What the app's index answers for a query. */
export interface Found {
  readonly files: readonly { readonly path: string; readonly ranges: readonly (readonly [number, number])[]; readonly git?: string | null }[];
  readonly scanning: boolean;
}

/** What the files pane sees of the app, and what it did there: a test sets and reads these. */
export interface Host {
  props: any;
  /** The shown layout's tree (nocturne's: the dithered look; null: none) and its name in shared("layout"). */
  layout: any;
  panes: any[];
  spaces: any[];
  terminals: any[];
  shared: Record<string, any>;
  settings: any;
  focused: any;
  platform: string;
  /** Native views can be made (the preview split's PDFs, clips, fonts). */
  native: boolean;
  /** Each program's answer (`execs` records the call); the default: exit 1, nothing said. */
  exec: (cmd: string, args: string[], options?: any) => Reply | { code: number; stdout: string | null; stderr?: string };
  /** The index's answer; a throw: it can't go there. */
  find: (root: string, query: string) => Found;
  /** This machine's files the pane reads (Files): the Databases mod's mod.json says it's installed. */
  readonly files: Map<string, string>;
  /** The app's highlighter (the preview's code). */
  highlight: (text: string, lang: string) => (readonly [number, number, string])[];
  readonly execs: { cmd: string; args: readonly string[]; on: string | null; cwd?: string }[];
  readonly commands: [string, any][];
  readonly nativeCalls: [string, string, any][];
  readonly clipboard: string[];
  /** The files the viewer reads (readTextFile), by path. */
  readonly texts: Map<string, string>;
  /** herdr's device() (the kit's deviceTest().device for a phone; a desktop's answer by default: none). */
  device: () => unknown;
}

const NO: ExecResult = { code: 1, stdout: "", stderr: "" };

/** A host with nothing in it, at home in /home/me, zoom 1, on Linux. */
export const newHost = (): Host => ({
  props: {}, layout: null, panes: [], spaces: [], terminals: [], shared: {}, settings: { zoom: 1 }, focused: null, platform: "linux", native: true,
  exec: () => NO, find: () => ({ files: [], scanning: false }), files: new Map(), highlight: () => [],
  execs: [], commands: [], nativeCalls: [], clipboard: [], texts: new Map(), device: () => null,
});

/** A real program's run, to its end (the test's process waits: no promise, no clock). */
export const spawnReply = (cmd: string, args: readonly string[], options?: { readonly cwd?: string }): ExecResult => {
  const r = spawnSync(cmd, [...args], { cwd: options?.cwd, encoding: "utf8" });

  return r.error !== undefined && r.status === null ? { code: 127, stdout: "", stderr: String(r.error.message) } : { code: r.status ?? 137, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
};

/** An answer as the app gives it: a missing stdout or stderr is "". */
const reply = (r: Reply | { code: number; stdout: string | null; stderr?: string }): Effect.Effect<ExecResult> =>
  (Effect.isEffect(r) ? r : Effect.succeed({ code: r.code, stdout: r.stdout ?? "", stderr: r.stderr ?? "" }));

/** The theme the stand-in's herdr gives (moonfly's colors). */
export const theme: any = new Proxy({ background: "#080808", foreground: "#c6c6c6", hover: "#1c1c1c", ansi0: "#323437", ansi1: "#ff5454", ansi2: "#8cc85f", ansi3: "#e3c78a", ansi4: "#80a0ff", ansi5: "#cf87e8", ansi8: "#949494", ansi12: "#74b2ff", accent: "#80a0ff", muted: "#949494", dim: "#5F6D6D",
  border: "#323437", input: "#323437", popover: "#101010", raised: "#181818", selected: "#1c1c1c", canvas: "#050505", ring: "#80a0ff" }, { get: (o: any, k) => o[k] ?? "#808080" });

/** The herdr stand-in over `h`: what a render or a key reads, and the viewer library's calls. */
export function herdrOf(h: Host): Record<string, any> {
  return {
    props: () => h.props, theme: () => theme, settings: () => h.settings, layout: () => h.layout,
    run: (name: string, args: any) => { h.commands.push([name, args]); return null; },
    panes: () => h.panes, spaces: () => h.spaces, terminals: () => h.terminals, focused: () => h.focused,
    shared: (k: string) => h.shared[k] ?? null, setShared: (k: string, v: any) => { h.shared[k] = v; return null; },
    home: () => "/home/me", appHome: () => "/home/me/.config/herdr-app",
    window: () => ({ platform: h.platform }), appWindow: () => ({ platform: h.platform }),
    notify: () => null, keys: () => [], agents: () => [], device: () => h.device(),
    highlight: (text: string, lang: string) => h.highlight(text, lang),
    languageOf: (p: string) => (p.endsWith(".rs") ? "rust" : p.endsWith(".ts") ? "typescript" : p.endsWith("Cargo.lock") ? "toml" : null),
    nativeView: { new: (id: string, props: any) => new Element("native", { id, props }) },
    nativeViewCapabilities: () => ({ available: h.native }),
    nativeViewCall: (id: string, action: string, args: any) => { h.nativeCalls.push([id, action, args]); return { content: {} }; },
    // The viewer library's own runtime (viewer-fx.ts, over the kit's live services) reads through these.
    exec: (cmd: string, args: string[], o?: any) => {
      h.execs.push({ cmd, args, on: o?.on ?? null, cwd: o?.cwd });

      return Effect.runPromise(reply(h.exec(cmd, args, o)));
    },
    readTextFile: (path: string) => Effect.runPromise(Effect.succeed(h.texts.get(path) ?? null)),
    writeTextFile: (path: string, text: string) => Effect.runPromise(Effect.sync(() => { h.texts.set(path, text); return null; })),
    nextNativeViewEvent: () => Effect.runPromise(Effect.never),
    // The files pane reaches these through its services (useServices): a call here is a test's mistake.
    ...Object.fromEntries(["watchFolder", "findFiles", "nextCommand"].map((name) => [name, () => { throw new Error(`herdr.${name}: the files pane's services answer this (file-tree-host.ts)`); }])),
  };
}

/** A text input: its text, its handlers; `drawn` (an Input drew it) before `focus()` takes, as in GPUI. */
export function inputStandIn(cx: unknown) {
  return () => {
    let v = "";
    const on: Record<string, any> = {};
    const state: any = {
      selected: null, drawn: false, focused: false,
      on: (e: string, f: any) => { on[e] = f; }, value: () => v, set_value: (x: string) => { v = x; state.selected = null; }, set_selected_range: (r: any) => { state.selected = r; },
      focus() { if (state.drawn && !state.focused) { state.focused = true; on.focus?.({}, cx); } },
      fire: (e: string) => on[e]?.({}, cx),
    };

    return state;
  };
}

interface Timer { at: number; fire: (cx: unknown) => void; live: boolean }

/** The mod's own files (and their folders), to copy. */
const modFiles = (dir: string, under = ""): string[] => readdirSync(join(dir, under)).flatMap((name) => {
  const rel = under === "" ? name : `${under}/${name}`;

  if (statSync(join(dir, rel)).isDirectory()) return name === "node_modules" ? [] : modFiles(dir, rel);

  return /\.(ts|js)$/.test(name) && !name.endsWith(".d.ts") ? [rel] : [];
});

/** Copies the mod `mod` with `standins` for the app's modules: `require(file)` loads a module of the copy. */
export function copyMod(mod: string, standins: Record<string, Record<string, unknown>>, replace: Record<string, Record<string, unknown>> = {}, from?: string) {
  const src = from ?? new URL(`../defaults/mods/${mod}/`, import.meta.url).pathname;
  const copy = copier(`mod-${mod}-`, standins, replace);

  for (const f of modFiles(src)) copy.write(join(src, f), join(copy.dir, f));

  copy.standins();

  return (file: string): any => import.meta.require(join(copy.dir, file));
}

export interface LoadOptions {
  /** More of gpui-base (TextView …). */
  readonly base?: Record<string, unknown>;
  /** A module of the mod to leave out ("./x.ts": its stand-in). */
  readonly replace?: Record<string, Record<string, unknown>>;
  /** Another copy of the mod's folder to load (the one at integrate, to record what it drew). */
  readonly from?: string;
  /** The list draws its rows (all of them) as children, for a test of what they look like. */
  readonly drawRows?: boolean;
}

/**
 * The files pane with its stand-ins: `require(file)` loads a module of the
 * copy (main.ts, logic.ts …: one copy, so they share their modules), `cx`
 * the copy's context, `services` given to fx.ts `useServices` already.
 */
export function loadFileTree(h: Host = newHost(), options: LoadOptions = {}) {
  let now = 0;
  const timers: Timer[] = [];
  const scrolled: number[] = [];
  const scrollTop = { y: 0 };
  const entities: any[] = [];
  const cx: any = {
    notify() {}, stop_propagation() {},
    focus_handle: () => ({ focus() {}, is_focused: () => true }),
    write_to_clipboard: (s: string) => { h.clipboard.push(s); },
    spawn() { throw new Error("the files pane runs its work on its runtime, not cx.spawn"); },
    timer: {
      every() { throw new Error("the files pane's loops are runs on its runtime, not cx.timer.every"); },
      after(ms: number, fire: (cx: unknown) => void) {
        const t: Timer = { at: now + ms, fire, live: true };

        timers.push(t);

        return { cancel() { t.live = false; } };
      },
    },
    // A nested view (the preview split's viewer): a handle that records the props it's given.
    new: (Class: unknown, props: unknown) => {
      const e = { Class, props, sets: [] as unknown[], set_props(p: unknown) { e.props = p; e.sets.push(p); }, release: () => true };

      entities.push(e);

      return e;
    },
  };
  const kit = {
    View: class {}, div: () => new Element(), svg: (p: string) => new Element("svg", p), image: (p: string) => new Element("image", p),
    PathBuilder: { fill: () => new Element() }, Background: { checkerboard: () => ({}) },
  };
  const base = {
    h_flex: () => new Element(), v_flex: () => new Element(), Scrollbar: { vertical: () => new Element() },
    v_virtual_list: (id: string, n: number, _h: unknown, _key: unknown, rows: (r: { start: number; end: number }) => unknown[]) =>
      (options.drawRows === true ? (new Element("v_virtual_list", id) as any).children(rows({ start: 0, end: n })) : new Element()),
    VirtualListScrollHandle: { new: () => ({ scroll_to_item(i: number) { scrolled.push(i); }, offset: () => ({ x: 0, y: -scrollTop.y }) }) },
    InputState: { new: inputStandIn(cx) }, Input: { new: (s: any) => { if (s) s.drawn = true; return new Element("input"); } },
    TextView: { markdown: (_id: string, text: string) => new Element("markdown", text) },
    ...options.base,
  };
  const herdr = herdrOf(h);
  const standins = { herdr, "gpui-kit": kit, "gpui-base": base, "gpui-shell": {} };

  (globalThis as any).window = { paint_path: () => new Element("paint_path") };

  const require = copyMod("file-tree", standins, options.replace ?? {}, options.from);
  const fx = require("fx.ts");

  const exec = Layer.succeed(Exec, Exec.of({
    // A handler that throws: the program couldn't run (an ExecError, as the app's exec rejecting).
    run: (command, args, opts) => Effect.flatMap(Effect.try({
      try: () => {
        h.execs.push({ cmd: command, args, on: opts?.on ?? null, cwd: opts?.cwd });

        return h.exec(command, [...args], opts);
      },
      catch: execError(command),
    }), reply),
  }));
  // Key commands for the mod: `command(name)` hands the next one to whichever copy is waiting.
  const queue = Effect.runSync(Queue.unbounded<string>());
  const commands = Layer.succeed(Commands, Commands.of({
    run: (name, args) => Effect.sync(() => { h.commands.push([name, args]); }),
    next: Queue.take(queue),
  }));
  const shared = sharedOver(h);
  const tree = Layer.succeed(fx.TreeApp, fx.TreeApp.of({
    find: (root: string, query: string, _limit: number) => Effect.try({ try: () => h.find(root, query), catch: fileError(root) }),
  }));
  // `h.files`, and the folder watch (files.changed hands it a batch).
  const files = filesTest(h.files);
  const workspace = workspaceTest({ spaces: () => h.spaces, panes: () => h.panes, terminals: () => h.terminals, focused: () => h.focused, settings: () => h.settings });
  const services = Layer.mergeAll(exec, commands, shared, workspace.layer, files.layer, tree);

  fx.useServices(services);

  // Every copy opened, so a test can close the ones before it (their loops would take its commands).
  const opened = new Set<any>();
  const proto = require("main.ts").default.prototype;
  const init = proto.init;

  proto.init = function (this: any, ...args: unknown[]) {
    opened.add(this);

    return init.apply(this, args);
  };

  /** Closes a copy as the app does when its pane goes (View.close): everything it runs ends. */
  const close = (view: any): Effect.Effect<void, Error> => Effect.tryPromise({
    try: () => {
      opened.delete(view);

      return view.close() ?? Effect.runPromise(Effect.void);
    },
    catch: (e) => new Error(`close: ${String(e)}`),
  });

  const next = (): Timer | undefined => timers.filter((t) => t.live).sort((a, b) => a.at - b.at)[0];

  /** Fires `t`, the clock moved to it. */
  const fire = (t: Timer): void => {
    now = Math.max(now, t.at);
    t.live = false;
    t.fire(cx);
  };

  /** The copy's work run as far as it goes now (no timer fires). */
  const settle: Effect.Effect<void> = turns(40);

  /** Moves the clock by `ms`, firing each timer due on the way. */
  const advance = (ms: number): Effect.Effect<void> => Effect.gen(function* () {
    const to = now + ms;

    yield* turns(8);

    for (let t = next(); t !== undefined && t.at <= to; t = next()) {
      fire(t);
      yield* turns(8);
    }

    now = to;
    yield* turns(8);
  });

  /** The copy's work run as far as it goes, the timers due within a second fired (a frame's wait, focus's retries). */
  const flush: Effect.Effect<void> = advance(999);

  return {
    h, cx, kit, base, herdr, require, fx, services,
    close,
    /** Closes every copy still open. */
    closeAll: Effect.suspend(() => Effect.forEach([...opened], close, { discard: true })),
    /** A key command for the mod (`file-tree.keys`), to the copy waiting for one. */
    command: (name: string): Effect.Effect<void> => Effect.asVoid(Queue.offer(queue, name)),
    /** Hands the folder watch under `dir` a batch of changed paths. */
    changed: files.changed,
    /** Another mod (preview, finder) with the same stand-ins, herdr's with `more`: its copy's require. */
    other: (mod: string, more: Record<string, unknown> = {}) => copyMod(mod, { ...standins, herdr: { ...herdr, ...more } }), scrolled, scrollTop, entities, settle, advance, flush, now: () => now,
    /** The timers waiting, each with how long it has left (ms). */
    timers: () => timers.filter((x) => x.live).map((x) => ({ ms: x.at - now })),
    /** What was queued so far is dropped: its timers never fire. */
    forget: () => { for (const x of timers) x.live = false; timers.length = 0; },
  };
}

/** Takes `n` turns: every fiber ready to go runs meanwhile. */
const turns = (n: number): Effect.Effect<void> => Effect.repeat(Effect.yieldNow, { times: n - 1 });

/** Shared state over `h.shared` (the herdr stand-in's too): read through a key's schema, written encoded. */
function sharedOver(h: Host) {
  return Layer.succeed(Shared, Shared.of({
    get: (key) => Effect.sync(() => Schema.decodeUnknownOption(key.schema)(h.shared[key.name] ?? null)),
    set: (key, value) => Effect.sync(() => {
      Option.map(Schema.encodeOption(key.schema)(value), (json) => { h.shared[key.name] = json; });
    }),
  }));
}

/** A test's body: an effect run to its end, for bun (it waits for what a test returns). */
export const run = <A>(body: () => Generator<Effect.Effect<any, any, never>, A, any>): Promise<A> => Effect.runPromise(Effect.gen(body));
