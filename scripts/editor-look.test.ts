// The editor's look by layout (docs/plain-look.md): in nocturne the dithered,
// square chrome, drawn exactly as before the plain look (each state's element
// tree recorded from the mod before the look; its hash in
// scripts/editor-look.nocturne.json); in herdr-app's default layout (main) no
// 1-px checker anywhere. Elements record what they're asked to draw (a hover's
// style too); herdr and the pane's services are editor-host.ts' stand-ins
// (mock.module is process-wide: this file runs alone).
//
// ED_RECORD=<file> writes the nocturne trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record before and after, and diff them.
import { test, expect, mock, beforeEach, afterEach } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Effect } from "effect";
import { editorHerdr, editorServices, hostContext, newHost, resetHost, settle } from "./editor-host.ts";

/** An element the stand-in draws: what it was asked (`calls`), its children (`nodes`). */
class Element {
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
const shape = (el: any): any => (el instanceof Element
  ? { kind: el.kind, arg: plain(el.arg) ?? null, calls: el.calls.map(([k, a]) => JSON.stringify([k, a.map(plain).filter((x: any) => x !== undefined)])).sort(), nodes: el.nodes.map(shape) }
  : typeof el === "object" && el !== null ? "entity" : el);
const walk = (el: any): any[] => (el instanceof Element ? [el, ...el.nodes.flatMap(walk)] : []);

// A theme whose every color is its own (the tones the mod picks are seen).
const tone = (k: string) => `#${createHash("md5").update(k).digest("hex").slice(0, 6)}`;
const theme: any = new Proxy({}, { get: (_t, k: string) => (k === "name" ? "test" : tone(k)) });

const host = newHost();
mock.module("herdr", () => editorHerdr(host, theme));
mock.module("gpui-kit", () => ({
  View: class {}, div: () => new Element(), svg: (p: string) => new Element("svg", p), image: (p: string) => new Element("image", p),
  PathBuilder: { fill: () => new Element("path") }, Background: { checkerboard: (color: string, px: number) => ({ checker: [color, px] }) },
}));
type P = { line: number; col: number };
/** gpui-base's EditorState: its text, caret and handlers; where it drew a place. */
class Ed {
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
mock.module("gpui-base", () => ({
  h_flex: () => new Element("h_flex"), v_flex: () => new Element("v_flex"),
  InputState: { new: () => new Input() }, Input: { new: () => new Element("input") }, TextareaState: { new: () => new Input() }, Textarea: { new: () => new Element("textarea") },
  TextView: { html: (_id: string, h: string) => new Element("html", h), markdown: (_id: string, md: string) => new Element("markdown", md) },
  EditorState: { new: (o: any) => new Ed(o) }, Editor: { new: () => new Element("editor") },
  ScrollHandle: { new: () => ({ scroll_to_item() {} }) }, VirtualListScrollHandle: { new: () => ({ scroll_to_item() {} }) },
  Scrollbar: { new: () => new Element("scrollbar"), vertical: () => new Element("scrollbar") },
}));
(globalThis as any).window = { paint_path: (_p: unknown, bg: unknown) => new Element("paint_path", bg) };
let store: Record<string, string> = {};
(globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = String(v); } };

const { default: EditorPane } = await import("../defaults/mods/editor/main.ts");
const { runtime: editorRuntime, useServices } = await import("../defaults/mods/editor/fx.ts");
useServices(editorServices(host, await import("../defaults/mods/editor/lsp.ts")).layer);
const run = <A, E>(e: Effect.Effect<A, E, any>): Promise<A> => editorRuntime.managed().runPromise(e);
const { cx: hostCx, drain, reset } = hostContext({ new: (C: unknown, props: unknown) => ({ C, props, set_props() {} }) });
const cx = (): any => hostCx;

const ROOT = `${import.meta.dir}/..`;
const LAYOUTS: Record<string, unknown> = {
  nocturne: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/nocturne.json`, "utf8")),
  main: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/main.json`, "utf8")),
};
let looks = 0;
/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
const use = (name: string) => { host.layout = LAYOUTS[name]; looks += 1; host.shared.layout = `${name}-${looks}`; };

const RS = "fn main() {\n    let x = 1;\n    x.frob();\n}\n";
const MD = ["# Plan", "", "A paragraph with [a link](https://example.com).", "", "- [ ] a task", "- [x] done", "- a plain item", "1. a numbered one", "", "> [!NOTE]", "> a callout", "", "![moth](assets/moth.png)", "", "---", "", "```rust", "fn x() {}", "```", "", ...Array.from({ length: 40 }, (_, i) => `line ${i}`)].join("\n");
const PROBLEM = { line: 2, col: 4, end_line: 2, end_col: 8, severity: "error", message: "no method named `frob`", code: "E0599", source: "rustc", related: [{ path: "/p/src/a.rs", line: 1, message: "x is here" }] };
const WARNING = { ...PROBLEM, line: 1, severity: "warning", message: "unused variable", code: null, related: [] };
const HOVER = { contents: { kind: "markdown", value: "```rust\nlet x: i32\n```\n---\nA number. See [Vec](https://doc.rust-lang.org/std/vec/struct.Vec.html) and [b](file:///p/src/b.rs#L3)." } };

const open: any[] = [];
afterEach(() => run(Effect.gen(function* () {
  for (const p of open.splice(0)) p.close();
  yield* settle;
})));
beforeEach(() => {
  resetHost(host);
  reset();
  store = {};
  host.settings = { zoom: 1, editor: { vim: true } };
  for (const [path, text] of Object.entries({ "/p/src/a.rs": RS, "/p/src/b.rs": "fn b() {}\n", "/p/docs/n.md": MD, "/tmp/app/scratchpad/app-0a1b2c3d.md": MD, "/p/img/logo.png": "PNG" })) host.files.set(path, text);
  host.lspStart = () => ({ id: 7, capabilities: { textDocumentSync: 2, hoverProvider: true } });
  host.lspAnswer = (method) => (method === "textDocument/hover" ? HOVER : null);
});

/** A pane on `path`, read, its vim as asked, `view` a Markdown file's view. */
const pane = (path = "/p/src/a.rs", { vim = true, view = "text", width = 900 }: { vim?: boolean; view?: string; width?: number } = {}) => Effect.gen(function* () {
  store = { preview: view };
  host.props = { path, slot: "s1" };
  host.panes = [{ pane: "p1", tab: "t1", mod: "editor", props: host.props }];
  host.spaces = [{ active: true, tabs: [{ id: "t1", active: true }] }];
  const p: any = new EditorPane();
  open.push(p);
  p.init({}, cx());
  yield* settle;
  p.paneVim = vim;
  p.vimSettled(vim);
  p.size = { width, height: 700 };
  yield* drain;
  p.message = null;
  return p;
});

/** The states drawn, by name: each an effect giving the pane to draw. */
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

/** Draws every state in the shown look: name -> its tree. */
const drawAll = (names = Object.keys(STATES)) => Effect.gen(function* () {
  const out: Record<string, unknown> = {};
  for (const name of names) {
    const p = yield* STATES[name]();
    // The rendered view measures on its first draw: draw twice, keep the second.
    p.render(cx());
    out[name] = shape(p.render(cx()));
  }
  return out;
});

const RECORDED = `${import.meta.dir}/editor-look.nocturne.json`;
const hash = (tree: unknown) => createHash("sha256").update(JSON.stringify(tree)).digest("hex").slice(0, 16);

test("nocturne: every state draws as before the plain look (the element trees recorded then)", () => run(Effect.gen(function* () {
  use("nocturne");
  yield* settle;
  const now = yield* drawAll();
  const file = process.env.ED_RECORD;
  if (file !== undefined) {
    writeFileSync(file, JSON.stringify(now, null, 1));
    writeFileSync(`${file}.hashes`, JSON.stringify(Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)])), null, 1));
    return;
  }
  const before: Record<string, string> = JSON.parse(readFileSync(RECORDED, "utf8"));
  for (const name of Object.keys(STATES)) expect([name, hash(now[name])]).toEqual([name, before[name]]);
})));

/** Every element of a tree, with its kind, calls and text. */
const elements = (tree: any): any[] => (tree !== null && typeof tree === "object" && "nodes" in tree ? [tree, ...tree.nodes.flatMap(elements)] : []);
const callsOf = (el: any): [string, any[]][] => el.calls.map((c: string) => JSON.parse(c));
const has = (el: any, key: string, ...args: unknown[]) => callsOf(el).some(([k, a]) => k === key && args.every((x, i) => JSON.stringify(a[i]) === JSON.stringify(x)));

test("main: no dithered checker anywhere and no Nocturne art; rows lit in the theme's selected tone, boxes rounded, menus popovers", () => run(Effect.gen(function* () {
  use("main");
  yield* settle;
  const trees = yield* drawAll();
  for (const [name, tree] of Object.entries(trees)) {
    const all = elements(tree);
    // A checker only where it's a picture's transparency (a cell over 2 px).
    const checkers = all.filter((e) => e.kind === "paint_path" && (e.arg?.checker?.[1] ?? 0) <= 4);
    expect([name, checkers.length]).toEqual([name, 0]);
    expect([name, all.filter((e) => e.kind === "svg" && String(e.arg).startsWith("mods/nocturne/art/")).map((e) => e.arg)]).toEqual([name, []]);
  }
  // The shown tab: the selected tone, no dithered band.
  const tab = elements(trees.tabs).find((e) => has(e, "id", "editor-tab-2"));
  expect(has(tab, "bg", theme.selected)).toBe(true);
  // The tab menu: upstream's popover, rounded, with its shadow; its chosen row lit.
  const menu = elements(trees.tabMenu).find((e) => has(e, "id", "editor-tab-menu"));
  expect([has(menu, "bg", theme.popover), has(menu, "rounded", 8), has(menu, "shadow_lg")]).toEqual([true, true, true]);
  expect(elements(menu).some((e) => has(e, "bg", theme.selected) && has(e, "rounded", 6))).toBe(true);
  // The unsaved mark and the problems' squares: rounded boxes.
  expect(has(elements(trees.dirty).find((e) => has(e, "id", "bar-mark")), "rounded", 5)).toBe(true);
  // The scratchpad's "more": the ellipsis line icon in a rounded box, no pixel dots.
  for (const name of ["scratch", "scratchMore"]) {
    const more = elements(trees[name]).find((e) => has(e, "id", "bar-more"));

    expect([name, has(more, "rounded", 5), elements(more).some((e) => e.kind === "svg" && String(e.arg) === "mods/nocturne/plain/ellipsis.svg")]).toEqual([name, true, true]);
    expect([name, elements(trees[name]).filter((e) => e.kind === "svg" && String(e.arg).startsWith("mods/editor/art/")).length]).toEqual([name, 0]);
  }
  // An empty page: no moon.
  expect(elements(trees.error).some((e) => e.kind === "svg" && has(e, "w", 44))).toBe(false);
  // Find's previous / next: line icons.
  expect(elements(trees.find).filter((e) => e.kind === "svg" && String(e.arg).startsWith("mods/nocturne/")).map((e) => e.arg)).toEqual(["mods/nocturne/plain/chevron-up.svg", "mods/nocturne/plain/chevron-down.svg"]);
  // A bar's edge: a 1 px line in the border tone.
  expect(elements(trees.text).some((e) => has(e, "h", 1) && has(e, "bg", theme.border))).toBe(true);
})));
