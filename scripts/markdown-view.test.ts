// The Markdown viewer (markdown/main.ts) on markdown-host.ts' stand-ins: the
// file read and read again as its folder changes (the scroll kept), a poll
// where it can't watch (another machine, a folder too big), what the page
// says when it can't show the file, a task ticked in the file only over what
// was read, the pictures copied into the cache, the system's opener, its key
// commands, every key (tab, enter, ] [, f y ?, esc), and closing it ends its
// runs. Its own process: mock.module is process-wide.
import { test, expect, mock, beforeEach, afterEach } from "bun:test";
import { Effect } from "effect";
import { hostContext, markdownHerdr, markdownServices, newHost, resetHost, settle } from "./markdown-host.ts";

const host = newHost();
const theme = new Proxy({}, { get: () => "#808080" });
mock.module("herdr", () => markdownHerdr(host, theme));

// Every element records its children; `when` runs its branch.
class Element {
  calls: [string, any[]][] = [];
  nodes: any[] = [];
  constructor() {
    return new Proxy(this, {
      get: (target, key: string, proxy) => key in target ? (target as any)[key] : key === "then" ? undefined : (...args: any[]) => {
        if (key === "child") target.nodes.push(args[0]);
        else if (key === "children") target.nodes.push(...args[0]);
        else if (key === "when") { if (args[0]) args[1](proxy); }
        else target.calls.push([key, args]);
        return proxy;
      },
    });
  }
}
const el = () => new Element();
mock.module("gpui-kit", () => ({ View: class {}, div: el, svg: el, img: el, image: el, PathBuilder: { fill: el }, Background: { checkerboard: () => ({}) } }));
mock.module("gpui-base", () => ({
  h_flex: el, v_flex: el, v_virtual_list: el, Scrollbar: { vertical: el }, VirtualListScrollHandle: { new: () => ({}) },
  Editor: { new: el }, EditorState: { new: () => ({}) }, TextView: { markdown: (id: string, text: string) => Object.assign(el(), { kind: "markdown", id, text }) },
}));
(globalThis as any).window = { paint_path: el };

const files = new Map<string, string>();
const machines = new Map<string, Map<string, string>>();
const unwatchable = new Set<string>();
const services = markdownServices(host, files, { machines, unwatchable });
const { cx, advance, reset, waiting, focus } = hostContext();
const { default: Markdown, KEYS } = await import("../defaults/mods/markdown/main.ts");
const { runtime, useServices } = await import("../defaults/mods/markdown/fx.ts");
const { MarkdownDoc, fenced } = await import("@fireflies/markdown");
const { documentLinks } = await import("../defaults/mods/markdown/links.ts");
useServices(services.layer);

/** A test's body, run on the viewer's runtime (bun waits for it). */
const run = <A, E>(e: Effect.Effect<A, E, any>): Promise<A> => runtime.managed().runPromise(e);

const open: any[] = [];
beforeEach(() => {
  resetHost(host);
  reset();
  files.clear(); machines.clear(); unwatchable.clear();
});
afterEach(() => run(Effect.gen(function* () {
  for (const v of open.splice(0)) v.close();
  yield* settle;
})));

/** A viewer opened on `props`, its first read done. */
const mount = (props: unknown) => Effect.gen(function* () {
  host.props = props;
  const v: any = new Markdown();
  open.push(v);
  v.init(props, cx);
  yield* settle;
  return v;
});

const walk = (e: any): any[] => (e && typeof e === "object" && Array.isArray(e.nodes) ? [e, ...e.nodes.flatMap(walk)] : []);
const strings = (e: any): string[] => walk(e).flatMap((x: any) => x.nodes.filter((n: any) => typeof n === "string"));

test("the file is read, and read again when its folder changes: the scroll stays, the same text changes nothing", () => run(Effect.gen(function* () {
  files.set("/d/a.md", "# One\n\ntext");
  const v = yield* mount({ path: "/d/a.md", slot: "m1" });
  expect(v.text).toBe("# One\n\ntext");
  expect(v.error).toBe(null);
  v.doc.scrollY = 120;
  files.set("/d/a.md", "# Two\n\ntext");
  yield* services.changed("/d", ["/private/d/a.md"]);
  yield* settle;
  expect(v.text).toBe("# Two\n\ntext");
  expect(v.doc.scrollY).toBe(120);
  // Its title and path for the pane header and markdown.open.
  expect(host.shared["markdown.titles"]).toEqual({ m1: "a.md" });
  expect(host.shared["markdown.paths"]).toEqual({ m1: "/d/a.md" });
  // A watch needs no timer.
  expect(waiting()).toBe(0);
})));

test("what the page says when it can't show the file: not there, not text, no file given", () => run(Effect.gen(function* () {
  const gone = yield* mount({ path: "/d/gone.md" });
  expect(gone.error).toBe("It isn't there (moved or deleted?)");
  expect(strings(gone.render(cx))).toContain("Can't show this file");
  files.set("/d/bin.md", "a\0b");
  const bin = yield* mount({ path: "/d/bin.md" });
  expect(bin.error).toBe("Not a text file");
  const none = yield* mount({});
  expect(none.error).toBe("No file given");
})));

test("another machine's file is read there, every 4 s; a folder too big to watch is polled the same", () => run(Effect.gen(function* () {
  machines.set("box", new Map([["/srv/r.md", "one"]]));
  const v = yield* mount({ path: "/srv/r.md", on: "box" });
  expect(v.text).toBe("one");
  machines.get("box")!.set("/srv/r.md", "two");
  yield* advance(3000);
  expect(v.text).toBe("one");
  yield* advance(1000);
  expect(v.text).toBe("two");
  unwatchable.add("/big");
  files.set("/big/b.md", "x");
  const w = yield* mount({ path: "/big/b.md" });
  files.set("/big/b.md", "y");
  yield* advance(4000);
  expect(w.text).toBe("y");
})));

test("a ticked task is written over what was read; changed meanwhile, the file as it is now; refused, said", () => run(Effect.gen(function* () {
  files.set("/d/t.md", "- [ ] one\n- [ ] two");
  const v = yield* mount({ path: "/d/t.md" });
  v.tick(0, cx);
  yield* settle;
  expect(files.get("/d/t.md")).toBe("- [x] one\n- [ ] two");
  // Someone else wrote it after the viewer read it: theirs stays, and shows.
  files.set("/d/t.md", "- [ ] one\n- [x] two\n- [ ] three");
  v.tick(1, cx);
  yield* settle;
  expect(files.get("/d/t.md")).toBe("- [ ] one\n- [x] two\n- [ ] three");
  expect(v.text).toBe("- [ ] one\n- [x] two\n- [ ] three");
  expect(host.toasts).toEqual([]);
})));

test("local pictures are copied into the cache once; a change to one copies it again; one that can't be shows as its link", () => run(Effect.gen(function* () {
  host.exec = (command, args) => (command === "sh" && args[3] === "/d/p.png" ? { code: 0, stdout: "123.png\n", stderr: "" } : { code: 3, stdout: "", stderr: "" });
  files.set("/d/a.md", "![p](p.png)\n\n![q](q.png)");
  const v = yield* mount({ path: "/d/a.md" });
  expect(v.image("p.png")).toEqual({ abs: "/d/p.png", name: "cache/markdown/123.png" });
  expect(v.image("q.png")).toEqual({ abs: "/d/q.png", name: null });
  expect(host.execs.length).toBe(2);
  yield* services.changed("/d", ["/d/p.png"]);
  yield* settle;
  expect(host.execs.length).toBe(3);
})));

test("a link to another kind of file goes to the system's opener; one that fails says so", () => run(Effect.gen(function* () {
  files.set("/d/a.md", "[notes](notes.txt)");
  host.exec = () => ({ code: 1, stdout: "", stderr: "no application knows .txt" });
  const v = yield* mount({ path: "/d/a.md" });
  v.link("notes.txt");
  yield* settle;
  expect(host.execs.at(-1)).toEqual(["open", "/d/notes.txt"]);
  expect(host.toasts).toEqual([{ title: "Markdown", body: "no application knows .txt", level: "error" }]);
})));

test("its key commands: down, top, raw, reload, focus", () => run(Effect.gen(function* () {
  files.set("/d/a.md", "x");
  const v = yield* mount({ path: "/d/a.md" });
  v.doc.viewH = 400;
  host.commands.length = 0;
  const send = (c: string) => Effect.andThen(Effect.sync(() => markdownHerdr(host, theme).run(`markdown.${c}`, {})), settle);
  yield* send("raw");
  expect(v.raw).toBe(true);
  yield* send("raw");
  files.set("/d/a.md", "y");
  yield* send("reload");
  expect(v.text).toBe("y");
  const before = focus.focused;
  yield* send("focus");
  expect(focus.focused).toBe(before + 1);
})));

test("closing the viewer ends its runs: the watch, the poll", () => run(Effect.gen(function* () {
  machines.set("box", new Map([["/srv/r.md", "one"]]));
  const v = yield* mount({ path: "/srv/r.md", on: "box" });
  expect(v.fx.running()).toBeGreaterThan(0);
  v.close();
  yield* settle;
  expect(v.fx.running()).toBe(0);
  expect(waiting()).toBe(0);
  machines.get("box")!.set("/srv/r.md", "two");
  yield* advance(8000);
  expect(v.text).toBe("one");
})));

test("the viewer: tab marks a link's block and shows where it goes, enter follows, ] [ headings, f y ?, esc backs out", () => {
  const view: any = Object.create(Markdown.prototype);
  const text = "# Top\nRead [next](next.md).\n\n![shot](shot.png)\n\n## Later\nSee [web](https://x.example).";
  const doc = new MarkdownDoc("md");
  doc.setText(text);
  doc.parts.forEach((p: any, i: number) => doc.heights.set(p.key, [30, 70, 200, 30, 70][i]!));
  doc.viewH = 150;
  const rawDoc = new MarkdownDoc("md-raw");
  rawDoc.setText(fenced(text));
  Object.assign(view, {
    fx: null, path: "/d/a.md", on: null, slot: "m1", handle: { focus() {}, is_focused: () => true }, raw: false, history: [], images: new Map(),
    text, error: null, doc, rawDoc, links: documentLinks(doc.parts), sel: null, width: 700, keysShown: false, gAt: 0,
  });
  const opened: string[] = [];
  view.open = (p: string) => { opened.push(p); view.sel = null; };
  const key = (k: string, extra: any = {}) => view.key({ key: k, modifiers: {}, ...extra }, cx);
  key("tab");
  expect(view.sel).toBe(0);
  expect(strings(view.render(cx))).toEqual(expect.arrayContaining(["enter", "next", "next.md", "1/3"]));
  key("tab");
  expect(view.sel).toBe(1);
  // The picture's block is lower down: it scrolls into view.
  expect(doc.scrollY).toBeGreaterThan(0);
  key("enter");
  expect(host.commands.at(-1)).toEqual(["preview.open", { path: "/d/shot.png" }]);
  // Nothing chosen: shift-tab starts from the last link in view.
  key("tab", { modifiers: { shift: true } });
  expect(view.sel).toBe(1);
  key("escape");
  expect(view.sel).toBe(null);
  key("tab", { modifiers: { shift: true } });
  key("tab", { modifiers: { shift: true } });
  expect(view.sel).toBe(0);
  key("enter");
  expect(opened).toEqual(["/d/next.md"]);
  // ] goes to the next heading.
  doc.scrollY = 0;
  key("]", { key_char: "]" });
  expect(doc.scrollY).toBeGreaterThan(200);
  key("[", { key_char: "[" });
  // The first heading, where an #anchor puts it.
  expect(doc.scrollY).toBe(12);
  // gg: the top; one g alone doesn't move.
  doc.scrollY = 100;
  key("g", { key_char: "g" });
  expect(doc.scrollY).toBe(100);
  key("g", { key_char: "g" });
  expect(doc.scrollY).toBe(0);
  key("f");
  expect(host.commands.at(-1)).toEqual(["pane.split", { edge: "right", px: 280, mod: "file-tree", props: { folder: "/d", on: null } }]);
  key("y");
  expect(cx.clip).toBe("/d/a.md");
  key("/", { key_char: "?", modifiers: { shift: true } });
  expect(strings(view.render(cx))).toEqual(expect.arrayContaining(["tab ⇧tab", "links", "] [", "headings"]));
  expect(KEYS.at(-1)).toEqual(["?", "keys"]);
  key("escape");
  expect(view.keysShown).toBe(false);
});
