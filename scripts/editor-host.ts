// The editor's tests, in one place:
// - its services: files on a Map (and other machines', folders that can't be
//   watched, a folder's changes handed in with `changed`), programs from a
//   handler the test gives, the language servers from handlers (a start, an
//   answer per question, messages the test queues per server), and the key
//   commands `run("editor.x")` on the herdr stand-in hands the pane's loop;
// - the one stand-in for herdr, for what the pane still reads from the app
//   directly in a render or a key (settings, theme, props, keys, panes, shared
//   state, run, overlays, highlight, languageOf, setUnsaved) and what the
//   libraries it draws with ask (their promise entries answer from the same
//   host);
// - a stand-in for gpui's AsyncContext whose timers run on a clock the test
//   moves, never the wall clock, and `settle`: every fiber that can move, moved.

import { Effect, Layer, Option, Queue } from "effect";
import type { ExecResult } from "herdr";
import { Commands, Exec, Files } from "@fireflies/kit";
import { filesTest } from "@fireflies/kit/testing";
// Types only: lsp.ts reads herdr, so a test imports it after its stand-in (editorServices takes it).
import type * as LspModule from "../defaults/mods/editor/lsp.ts";

/** An answer: at once, or an effect (Effect.never: it never comes). */
export type Reply<A> = A | Effect.Effect<A>;

const replied = <A>(r: Reply<A>): Effect.Effect<A> => (Effect.isEffect(r) ? r : Effect.succeed(r)) as Effect.Effect<A>;

/** What the herdr stand-in and the services answer, each field read when asked: a test sets the ones it needs. */
export interface EditorHost {
  props: unknown;
  shared: Record<string, unknown>;
  panes: any[];
  spaces: any[];
  focused: any;
  terminals: any[];
  agents: any[];
  /** settings.json: its zoom and its editor section. */
  settings: { zoom: number; editor: Record<string, unknown>; [k: string]: unknown };
  platform: string;
  /** The shown layout's root (layout()): nocturne's dithered, square look by default; its name in shared("layout"). */
  layout: unknown;
  home: string;
  appHome: string;
  /** keys.json as herdr.keys() lists it. */
  keys: { section: string; keys: string; action: string; args?: unknown }[];
  /** Files on disk. */
  readonly files: Map<string, string>;
  /** Other machines' files (`on`). */
  readonly machines: Map<string, Map<string, string>>;
  /** Folders whose watch fails (too big to watch). */
  readonly unwatchable: Set<string>;
  /** A program's run (none: it never ends, as a server's start that stops at its first process). */
  exec: (command: string, args: readonly string[], options?: { readonly cwd?: string; readonly on?: string | null; readonly timeout?: number }) => Reply<ExecResult>;
  /** A server's start (none: it never ends). */
  lspStart: (spec: { readonly argv: readonly string[]; readonly root: string }) => Reply<{ id: number; capabilities: unknown }>;
  /** A server's answer to a question. */
  lspAnswer: (method: string, params: any, key: string | null) => Reply<unknown>;
  /** The system's file picker's answer. */
  pickFile: () => string | null;
  languageOf: (path: string) => string | null;
  highlight: (text: string, path: string) => [number, number, string][];
  /** What the pane told the servers (notifications), asked them, let go of. */
  readonly notes: [string, any][];
  readonly requests: [string, any, string | null][];
  readonly released: number[];
  /** Each wait for a server's next message, by its id (one listener per server). */
  readonly listens: number[];
  /** Notifications and releases in the order they came: [method, the document's uri] or ["release", id]. */
  readonly lspLog: [string, unknown][];
  /** What a write waits for before it lands (a slow disk: a Deferred's await); none by default. */
  writeHold: Effect.Effect<void>;
  /** Every write to disk: [path, text]. */
  readonly writes: [string, string][];
  /** Every program run, run(name, args), overlay opened and closed, unsaved note, toast. */
  readonly execs: string[][];
  readonly ran: [string, unknown][];
  readonly opened: any[];
  readonly closed: string[];
  readonly unsaved: unknown[];
  readonly toasts: unknown[];
}

const LANGS: readonly (readonly [RegExp, string])[] = [[/\.rs$/, "rust"], [/\.tsx$/, "tsx"], [/\.ts$/, "typescript"], [/\.m?js$/, "javascript"], [/\.md$/, "markdown"], [/\.json$/, "json"], [/\.py$/, "python"]];

/** A host with one empty disk, zoom 0.9, on a Mac, servers and programs that never answer. */
export const newHost = (): EditorHost => ({
  props: null, shared: {}, panes: [], spaces: [], focused: null, terminals: [], agents: [],
  settings: { zoom: 0.9, editor: {} }, platform: "macos", layout: { scrim: { dither: true }, corners: "square" }, home: "/home/a", appHome: "/tmp/app", keys: [],
  files: new Map(), machines: new Map(), unwatchable: new Set(),
  writeHold: Effect.void, exec: () => Effect.never, lspStart: () => Effect.never, lspAnswer: () => null, pickFile: () => null,
  languageOf: (p) => LANGS.find(([re]) => re.test(p))?.[1] ?? null, highlight: () => [],
  notes: [], requests: [], released: [], listens: [], lspLog: [], writes: [], execs: [], ran: [], opened: [], closed: [], unsaved: [], toasts: [],
});

/** Empties what a test filled (the host object stays: the stand-ins hold it). */
export function resetHost(host: EditorHost): void {
  const fresh = newHost();

  for (const k of Object.keys(host.shared)) delete host.shared[k];

  for (const k of ["props", "panes", "spaces", "focused", "terminals", "agents", "settings", "platform", "layout", "keys", "writeHold", "exec", "lspStart", "lspAnswer", "pickFile", "languageOf", "highlight"] as const) (host as any)[k] = (fresh as any)[k];

  for (const m of [host.files, host.machines]) m.clear();

  host.unwatchable.clear();

  for (const list of [host.notes, host.requests, host.released, host.listens, host.lspLog, host.writes, host.execs, host.ran, host.opened, host.closed, host.unsaved, host.toasts]) list.length = 0;
}

/** The pane's command queue: what `run("editor.<c>")` sends it. */
const commandQueue = Effect.runSync(Queue.unbounded<string>());

/** Each server's messages of its own, queued by the test (`serverSays`). */
const messages = new Map<number, Queue.Queue<{ method: string; params: unknown }>>();

const messagesOf = (id: number): Queue.Queue<{ method: string; params: unknown }> => {
  const known = messages.get(id);

  if (known !== undefined) return known;

  const q = Effect.runSync(Queue.unbounded<{ method: string; params: unknown }>());

  messages.set(id, q);

  return q;
};

/** Server `id` sends a message of its own (diagnostics, progress, its exit). */
export const serverSays = (id: number, method: string, params: unknown): void => {
  Queue.offerUnsafe(messagesOf(id), { method, params });
};

/** The herdr stand-in over `host` (mock.module("herdr", () => editorHerdr(host, theme))). */
export function editorHerdr(host: EditorHost, theme: unknown): Record<string, any> {
  const execNow = (command: string, args: readonly string[], options?: any) => {
    host.execs.push([command, ...args]);

    return Effect.runPromise(replied(host.exec(command, args, options)));
  };

  return {
    props: () => host.props, theme: () => theme, settings: () => host.settings, window: () => ({ platform: host.platform }),
    home: () => host.home, appHome: () => host.appHome, keys: () => host.keys, layout: () => host.layout, layouts: () => ["nocturne", "main"],
    panes: () => host.panes, spaces: () => host.spaces, focused: () => host.focused, terminals: () => host.terminals, agents: () => host.agents,
    shared: (k: string) => host.shared[k] ?? null, setShared: (k: string, v: unknown) => { host.shared[k] = v; return null; },
    run: (name: string, args?: unknown) => {
      host.ran.push([name, args]);

      const m = /^editor\.(.+)$/.exec(name);

      if (m !== null) Queue.offerUnsafe(commandQueue, m[1]);

      return null;
    },
    openOverlay: (spec: unknown) => { host.opened.push(spec); return `o${host.opened.length}`; }, closeOverlay: (id: string) => { host.closed.push(id); return null; },
    setUnsaved: (note: unknown) => { host.unsaved.push(note); return null; }, notify: (note: unknown) => { host.toasts.push(note); return null; },
    languageOf: (p: string) => host.languageOf(p), highlight: (t: string, p: string) => host.highlight(t, p),
    // What the libraries the pane draws with ask the app (their promise entries), from the same host.
    exec: execNow,
    readTextFile: (p: string, o?: { on?: string | null }) => Effect.runPromise(Effect.sync(() => ((o?.on ?? null) === null ? host.files.get(p) : host.machines.get(o?.on ?? "")?.get(p)) ?? null)),
    writeTextFile: (p: string, t: string) => Effect.runPromise(Effect.sync(() => { host.files.set(p, t); return null; })),
    watchFolder: () => Effect.runPromise(Effect.never),
    nextCommand: () => Effect.runPromise(Queue.take(commandQueue)),
    pickFile: () => Effect.runPromise(Effect.sync(() => host.pickFile())),
    lspNotify: (_id: number, method: string, params: any) => { host.notes.push([method, params]); host.lspLog.push([method, params?.textDocument?.uri]); return null; },
    lspRelease: (id: number) => { host.released.push(id); host.lspLog.push(["release", id]); return null; },
    nativeView: { new: () => ({}) }, nativeViewCall: () => null, nextNativeViewEvent: () => Effect.runPromise(Effect.never),
  };
}

/** The pane's services for a test, over `host` (`lsp`: editor/lsp.ts, imported after the herdr stand-in). */
export function editorServices(host: EditorHost, lsp: typeof LspModule) {
  const disk = filesTest(host.files, new Set(), { machines: host.machines, unwatchable: host.unwatchable });
  // The disk's writes recorded as they land.
  const files = Layer.provide(Layer.effect(Files, Effect.gen(function* () {
    const f = yield* Files;

    return Files.of({
      ...f,
      write: (path: string, text: string, expected: string | null) => Effect.tap(Effect.andThen(Effect.suspend(() => host.writeHold), f.write(path, text, expected)), () => Effect.sync(() => { host.writes.push([path, text]); })),
    });
  })), disk.layer);

  const exec = Layer.succeed(Exec, Exec.of({
    run: (command, args, options) => Effect.suspend(() => {
      host.execs.push([command, ...args]);

      return replied(host.exec(command, args, options));
    }),
  }));

  const commands = Layer.succeed(Commands, Commands.of({
    run: (name, args) => Effect.sync(() => { host.ran.push([name, args]); }),
    next: Queue.take(commandQueue),
  }));

  const servers = Layer.succeed(lsp.Lsp, lsp.Lsp.of({
    start: (spec) => Effect.suspend(() => replied(host.lspStart(spec))),
    request: (_id, method, params, key) => Effect.suspend(() => {
      host.requests.push([method, params, key]);

      return replied(host.lspAnswer(method, params, key));
    }),
    notify: (_id, method, params: any) => Effect.sync(() => { host.notes.push([method, params]); host.lspLog.push([method, params?.textDocument?.uri]); }),
    next: (id) => Effect.suspend(() => { host.listens.push(id); return Queue.take(messagesOf(id)); }),
    release: (id) => Effect.sync(() => { host.released.push(id); host.lspLog.push(["release", id]); }),
  }));

  return { layer: Layer.mergeAll(files, exec, commands, servers), changed: disk.changed };
}

interface Timer {
  readonly at: number;
  readonly ms: number;
  readonly fire: (cx: unknown) => void;
  live: boolean;
}

/** As many turns as the pane's fibers need to finish what they can (a read, a question, a redraw). */
export const settle: Effect.Effect<void> = Effect.gen(function* () {
  for (let i = 0; i < 25; i++) yield* Effect.yieldNow;
});

/** A pane's context: its timers on a clock the test moves (`advance`), the clipboard, focus handles; `notified` counts redraws. */
export function hostContext(extra: Record<string, unknown> = {}) {
  let now = 0;
  const timers: Timer[] = [];
  const cx: any = {
    notified: 0, stopped: 0, clip: null as string | null,
    notify() { cx.notified++; }, stop_propagation() { cx.stopped++; },
    focus_handle: () => ({ focus() {}, is_focused: () => true }),
    read_from_clipboard: () => cx.clip, write_to_clipboard(t: string) { cx.clip = t; },
    bind_keys: () => 0,
    spawn: (f: (cx: unknown) => unknown) => { f(cx); },
    timer: {
      every() {},
      after(ms: number, fire: (cx: unknown) => void) {
        const t: Timer = { at: now + ms, ms, fire, live: true };

        timers.push(t);

        return { cancel() { t.live = false; } };
      },
    },
    ...extra,
  };

  /** The earliest live timer due by now. */
  const due = (): Timer | undefined => timers.filter((t) => t.live && t.at <= now).sort((a, b) => a.at - b.at)[0];

  /** Moves the clock `ms` on, firing every timer due by then (each one's fiber a turn), then settles. */
  const advance = (ms: number): Effect.Effect<void> => Effect.gen(function* () {
    now += ms;
    yield* settle;

    for (let t = due(); t !== undefined; t = due()) {
      t.live = false;
      t.fire(cx);
      yield* settle;
    }
  });

  /** Every live timer fired once, whenever it's due, without the runs turning over (a key handler's helper): those they set wait. */
  const tick = () => {
    for (const t of timers.filter((x) => x.live)) {
      t.live = false;
      t.fire(cx);
    }
  };

  /** Every live timer but those set for `ms` forgotten; how many are left. */
  const only = (ms: number): number => {
    for (const t of timers) if (t.ms !== ms) t.live = false;

    return timers.filter((t) => t.live).length;
  };

  /** Live timers waiting (a poll, a debounce). */
  const waiting = () => timers.filter((t) => t.live).length;

  /** Every timer fired, and those they set (a wait after a wait), the runs turned over between (ten rounds at most: a poll would go on). */
  const drain: Effect.Effect<void> = Effect.gen(function* () {
    for (let i = 0; i < 10 && (i === 0 || waiting() > 0); i++) yield* advance(1_000_000);
  });

  /** Forgets every timer (a test's start). */
  const reset = () => { timers.length = 0; };

  return { cx, advance, drain, tick, only, reset, waiting, clock: () => now };
}

/** The host's disk as a record (`files[path]`, `files[path] = text`, `delete files[path]`), for tests written against one. */
export const filesView = (host: EditorHost): Record<string, string> => new Proxy({} as Record<string, string>, {
  get: (_t, k: string) => host.files.get(k),
  set: (_t, k: string, v: string) => { host.files.set(k, v); return true; },
  deleteProperty: (_t, k: string) => host.files.delete(k),
  has: (_t, k: string) => host.files.has(k),
  ownKeys: () => [...host.files.keys()],
  getOwnPropertyDescriptor: (_t, k: string) => (host.files.has(k) ? { value: host.files.get(k), enumerable: true, configurable: true, writable: true } : undefined),
});

/** A file on disk is `text` from now on (for a test that writes it). */
export const onDisk = (host: EditorHost, path: string, text: string | null): void => {
  if (text === null) host.files.delete(path);
  else host.files.set(path, text);
};

/** Whether `path` is on the host's disk. */
export const there = (host: EditorHost, path: string): boolean => Option.isSome(Option.fromUndefinedOr(host.files.get(path)));

// ---- the draw tests (editor-look, editor-touch): gpui's elements recorded,
// the code editor and inputs, localStorage, and the pane's drawn states.

/** An element the stand-in draws: what it was asked (`calls`), its children (`nodes`). */
export class Element {
  calls: [string, any[]][] = [];
  nodes: any[] = [];
  constructor(public kind = "div", public arg?: any) {
    return new Proxy(this, {
      get: (target, key: string, proxy) => key in target ? (target as any)[key] : key === "then" ? undefined : (...args: any[]) => {
        if (key === "child") target.nodes.push(args[0]);
        else if (key === "children") target.nodes.push(...args[0]);
        else if (key === "when") { if (args[0]) args[1](proxy); }
        else if (key === "map") return args[0](proxy);
        // A style for a state (hover, active): what it sets, recorded as an element of its own.
        else if (STYLES.has(key) && typeof args.at(-1) === "function") { const s = new Element("style"); args.at(-1)(s); target.calls.push([key, [...args.slice(0, -1), shape(s)]]); }
        else target.calls.push([key, args]);
        return proxy;
      },
    });
  }
}
const STYLES = new Set(["hover", "active", "group_hover", "focus", "focus_visible"]);
/** What a call's argument draws: data kept, handlers and entities left out. */
const plain = (x: any): any => (typeof x === "function" ? undefined : x instanceof Element ? shape(x) : Array.isArray(x) ? x.map(plain) : x !== null && typeof x === "object" ? (x.style !== undefined || x.kind === "style" ? x : Object.getPrototypeOf(x) === Object.prototype ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)]).filter(([, v]) => v !== undefined)) : "object") : x);
/** An element tree as plain data (what's drawn, not the handlers), to compare two renders: an
 *  element's calls as a set (the order its style setters ran in draws nothing), its children in order. */
export const shape = (el: any): any => (el instanceof Element
  ? { kind: el.kind, arg: plain(el.arg) ?? null, calls: el.calls.map(([k, a]) => JSON.stringify([k, a.map(plain).filter((x: any) => x !== undefined)])).sort(), nodes: el.nodes.map(shape) }
  : typeof el === "object" && el !== null ? "entity" : el);

type P = { line: number; col: number };
/** gpui-base's EditorState: its text, caret and handlers; where it drew a place. */
export class Ed {
  v = ""; caret: P = { line: 0, col: 0 }; handlers: Record<string, any> = {}; opts: any;
  constructor(o: any) { this.opts = o; }
  on(name: string, fn: any) { this.handlers[name] = fn; return true; }
  value() { return this.v; } set_value(v: string) { this.v = v; }
  cursor() { return { ...this.caret }; } set_cursor(line: number, col: number) { this.caret = { line, col }; }
  selection() { return { start: this.caret, end: this.caret, text: "" }; }
  bounds() { return { x: 120, y: 80, width: 8, height: 18, view: { x: 0, y: 0, width: 800, height: 560 } }; }
  focused() { return true; } focus() {} set_tab_size() {} set_cursor_shape() {} set_diagnostics() {} set_line_notes() {} find_close() {} top_line() { return 0; }
  edit() {} set_selections() {} scroll_to_line() {} set_soft_wrap() {} set_language() {} undo() {} redo() {}
  find() { return { query: "", count: 0, current: null, active: false }; }
}
class Input { v = ""; on() { return true; } value() { return this.v; } set_value(v: string) { this.v = v; } focus() {} set_selected_range() {} }

/** gpui-kit as the draw tests stand it in (mock.module("gpui-kit", drawKit)). */
export const drawKit = () => ({
  View: class {}, div: () => new Element(), svg: (p: string) => new Element("svg", p), image: (p: string) => new Element("image", p),
  PathBuilder: { fill: () => new Element("path") }, Background: { checkerboard: (color: string, px: number) => ({ checker: [color, px] }) },
});

/** gpui-base as the draw tests stand it in (mock.module("gpui-base", drawBase)). */
export const drawBase = () => ({
  h_flex: () => new Element("h_flex"), v_flex: () => new Element("v_flex"),
  InputState: { new: () => new Input() }, Input: { new: () => new Element("input") }, TextareaState: { new: () => new Input() }, Textarea: { new: () => new Element("textarea") },
  TextView: { html: (_id: string, h: string) => new Element("html", h), markdown: (_id: string, md: string) => new Element("markdown", md) },
  EditorState: { new: (o: any) => new Ed(o) }, Editor: { new: () => new Element("editor") },
  ScrollHandle: { new: () => ({ scroll_to_item() {} }) }, VirtualListScrollHandle: { new: () => ({ scroll_to_item() {} }) },
  Scrollbar: { new: () => new Element("scrollbar"), vertical: () => new Element("scrollbar") },
});

/** The pane's localStorage (its view, its tabs), emptied by a test. */
export const local: { store: Record<string, string> } = { store: {} };

/** The window's paint_path and localStorage, as the draw tests stand them in. */
export function drawGlobals(): void {
  (globalThis as any).window = { paint_path: (_p: unknown, bg: unknown) => new Element("paint_path", bg) };
  (globalThis as any).localStorage = { getItem: (k: string) => local.store[k] ?? null, setItem: (k: string, v: string) => { local.store[k] = String(v); } };
}

export const RS = "fn main() {\n    let x = 1;\n    x.frob();\n}\n";
export const MD = ["# Plan", "", "A paragraph with [a link](https://example.com).", "", "- [ ] a task", "- [x] done", "- a plain item", "1. a numbered one", "", "> [!NOTE]", "> a callout", "", "![moth](assets/moth.png)", "", "---", "", "```rust", "fn x() {}", "```", "", ...Array.from({ length: 40 }, (_, i) => `line ${i}`)].join("\n");
export const PROBLEM = { line: 2, col: 4, end_line: 2, end_col: 8, severity: "error", message: "no method named `frob`", code: "E0599", source: "rustc", related: [{ path: "/p/src/a.rs", line: 1, message: "x is here" }] };
export const WARNING = { ...PROBLEM, line: 1, severity: "warning", message: "unused variable", code: null, related: [] };
export const HOVER = { contents: { kind: "markdown", value: "```rust\nlet x: i32\n```\n---\nA number. See [Vec](https://doc.rust-lang.org/std/vec/struct.Vec.html) and [b](file:///p/src/b.rs#L3)." } };

/** A draw test's start: the host emptied, vim on, the files the states open, a server that starts and answers hover. */
export function seedHost(host: EditorHost): void {
  resetHost(host);
  local.store = {};
  host.settings = { zoom: 1, editor: { vim: true } };
  for (const [path, text] of Object.entries({ "/p/src/a.rs": RS, "/p/src/b.rs": "fn b() {}\n", "/p/docs/n.md": MD, "/tmp/app/scratchpad/app-0a1b2c3d.md": MD, "/p/img/logo.png": "PNG" })) host.files.set(path, text);
  host.lspStart = () => ({ id: 7, capabilities: { textDocumentSync: 2, hoverProvider: true } });
  host.lspAnswer = (method) => (method === "textDocument/hover" ? HOVER : null);
}

/** What the drawn states need: the pane's class, the host, the context, its drain, the panes to close after. */
export interface StateDeps {
  readonly EditorPane: new () => any;
  readonly host: EditorHost;
  readonly cx: () => any;
  readonly drain: Effect.Effect<void>;
  readonly open: any[];
}

/** A pane opener over `deps`: a pane on `path`, read, its vim as asked, `view` a Markdown file's view, `width` wide. */
export function paneOpener({ EditorPane, host, cx, drain, open }: StateDeps) {
  return (path = "/p/src/a.rs", { vim = true, view = "text", width = 900, height = 700 }: { vim?: boolean; view?: string; width?: number; height?: number } = {}) => Effect.gen(function* () {
    local.store = { preview: view };
    host.props = { path, slot: "s1" };
    host.panes = [{ pane: "p1", tab: "t1", mod: "editor", props: host.props }];
    host.spaces = [{ active: true, tabs: [{ id: "t1", active: true }] }];
    const p: any = new EditorPane();
    open.push(p);
    p.init({}, cx());
    yield* settle;
    p.paneVim = vim;
    p.vimSettled(vim);
    p.size = { width, height };
    yield* drain;
    p.message = null;
    return p;
  });
}

/** The pane's drawn states, by name: each an effect giving the pane to draw (editor-look pins them in nocturne, editor-touch in both looks). */
export function drawnStates(deps: StateDeps): Record<string, () => Effect.Effect<any, never, any>> {
  const { host, drain } = deps;
  const pane = paneOpener(deps);
  const cx = deps.cx;
  const STATES: Record<string, () => Effect.Effect<any, never, any>> = {
    text: () => pane(),
    plainKeys: () => pane("/p/src/a.rs", { vim: false }),
    narrow: () => pane("/p/src/a.rs", { width: 360 }),
    problems: () => Effect.map(pane(), (p) => { p.cur.problems = [PROBLEM, WARNING]; p.server = { status: "ready", id: 7, name: "rust-analyzer" }; return p; }),
    drawer: () => Effect.map(pane(), (p) => { p.cur.problems = [PROBLEM, WARNING]; p.drawer = true; return p; }),
    dirty: () => Effect.map(pane(), (p) => { p.editor.v += "// more\n"; p.editor.handlers.change?.({}, cx()); return p; }),
    saved: () => Effect.map(pane(), (p) => { p.message = { text: "saved", bad: false, at: Date.now() }; return p; }),
    tabs: () => Effect.gen(function* () { const p = yield* pane(); p.openFile("/p/src/b.rs", cx()); yield* drain; p.openFile("/p/docs/n.md", cx()); yield* drain; p.docs[0].dirty = true; return p; }),
    drag: () => Effect.gen(function* () { const p = yield* STATES.tabs(); p.tabDrag = { from: 1, gap: { index: 0, after: false }, out: false }; return p; }),
    dragEnd: () => Effect.gen(function* () { const p = yield* STATES.tabs(); p.tabDrag = { from: 0, gap: { index: 2, after: true }, out: false }; return p; }),
    dropOut: () => Effect.gen(function* () { const p = yield* STATES.tabs(); p.tabDrag = { from: 1, gap: null, out: true }; return p; }),
    tabMenu: () => Effect.gen(function* () { const p = yield* STATES.tabs(); p.openTabMenu(cx()); return p; }),
    oneTabMenu: () => Effect.map(pane(), (p) => { p.openTabMenu(cx()); return p; }),
    asking: () => Effect.gen(function* () { const p = yield* STATES.tabs(); p.closeTab(cx(), p.docs[0]); return p; }),
    conflict: () => Effect.map(pane(), (p) => { p.conflict = true; return p; }),
    find: () => Effect.map(pane(), (p) => { p.mode = "find"; return p; }),
    replace: () => Effect.map(pane(), (p) => { p.mode = "replace"; p.findAt = "with"; p.caseSensitive = true; return p; }),
    line: () => Effect.map(pane(), (p) => { p.mode = "line"; return p; }),
    ex: () => Effect.map(pane(), (p) => { p.vim.ex = "set wrap"; return p; }),
    which: () => Effect.map(pane(), (p) => { p.which = [{ key: "w", label: "save" }, { key: "u", label: "+toggle" }]; return p; }),
    keys: () => Effect.map(pane(), (p) => { p.keysShown = true; return p; }),
    loading: () => Effect.map(pane(), (p) => { p.state = "loading"; return p; }),
    error: () => Effect.map(pane(), (p) => { p.state = "error"; p.error = "permission denied"; return p; }),
    card: () => Effect.gen(function* () { const p = yield* pane(); p.server = { status: "ready", id: 7, name: "rust-analyzer", caps: { textDocumentSync: 2 } }; p.cur.problems = [PROBLEM]; p.editor.caret = { line: 2, col: 5 }; p.command("hover", cx()); yield* drain; return p; }),
    cardAsking: () => Effect.gen(function* () { const p = yield* pane(); p.server = { status: "ready", id: 7, name: "rust-analyzer", caps: { textDocumentSync: 2 } }; host.lspAnswer = () => Effect.never; p.command("hover", cx()); yield* settle; return p; }),
    cardNone: () => Effect.gen(function* () { const p = yield* pane(); p.server = { status: "none", why: "missing", names: ["rust-analyzer"] }; p.command("hover", cx()); yield* settle; return p; }),
    markdown: () => pane("/p/docs/n.md", { view: "rendered", vim: false }),
    markdownVim: () => pane("/p/docs/n.md", { view: "rendered" }),
    markdownText: () => pane("/p/docs/n.md", { view: "text", vim: false }),
    markdownSplit: () => pane("/p/docs/n.md", { view: "split", vim: false }),
    mdMenu: () => Effect.map(pane("/p/docs/n.md", { view: "rendered", vim: false }), (p) => { p.mdMenu = { at: 0, chip: true }; return p; }),
    mdMenuKey: () => Effect.map(pane("/p/docs/n.md", { view: "text", vim: false }), (p) => { p.mdMenu = { at: 0, chip: false }; return p; }),
    scratch: () => pane("/tmp/app/scratchpad/app-0a1b2c3d.md", { view: "rendered", vim: false }),
    scratchSaving: () => Effect.map(pane("/tmp/app/scratchpad/app-0a1b2c3d.md", { view: "rendered", vim: false }), (p) => { p.saveState = "saving"; return p; }),
    scratchMore: () => Effect.map(pane("/tmp/app/scratchpad/app-0a1b2c3d.md", { view: "rendered", vim: false }), (p) => { p.moreMenu = { at: 0, near: { x: 40, y: 60 } }; return p; }),
    manyTabs: () => Effect.gen(function* () {
      const p = yield* pane("/p/src/a.rs", { width: 420 });
      for (let i = 0; i < 8; i++) { host.files.set(`/p/src/f${i}.rs`, "fn f() {}\n"); p.openFile(`/p/src/f${i}.rs`, cx()); yield* drain; }
      p.select(p.docs[4], cx());
      return p;
    }),
    deleted: () => Effect.map(pane(), (p) => { p.deleted = true; p.dirty = true; return p; }),
    recording: () => Effect.map(pane(), (p) => { p.vim.recording = { reg: "q", keys: [] }; return p; }),
    scratchConflict: () => Effect.map(pane("/tmp/app/scratchpad/app-0a1b2c3d.md", { view: "rendered", vim: false }), (p) => { p.conflict = true; p.cur.problems = [PROBLEM]; return p; }),
    scratchEmpty: () => Effect.gen(function* () { host.files.set("/tmp/app/scratchpad/app-0a1b2c3d.md", ""); return yield* pane("/tmp/app/scratchpad/app-0a1b2c3d.md", { view: "rendered", vim: false }); }),
    blankBlock: () => Effect.gen(function* () { host.files.set("/p/docs/n.md", "# T\n\n\n\nend"); const p = yield* pane("/p/docs/n.md", { view: "rendered", vim: false }); p.cur.editor.caret = { line: 2, col: 0 }; p.cur.rendered.pull(cx()); return p; }),
    csvText: () => Effect.gen(function* () { host.files.set("/p/data/rows.csv", "a,b\n1,2\n"); return yield* pane("/p/data/rows.csv", { view: "text" }); }),
    tsCard: () => Effect.gen(function* () {
      host.files.set("/p/src/a.ts", "const x = 1;\n");
      host.lspAnswer = () => ({ contents: { kind: "markdown", value: "```ts\nconst x: 1\n```" }, canIncreaseVerbosityLevel: true });
      const p = yield* pane("/p/src/a.ts");
      p.server = { status: "ready", id: 7, name: "typescript-language-server", caps: { textDocumentSync: 2 } };
      p.command("hover", cx());
      yield* drain;
      return p;
    }),
    look: () => Effect.gen(function* () { const p = yield* pane(); p.openFile("/p/img/logo.png", cx(), { look: true }); yield* drain; return p; }),
  };

  return STATES;
}
