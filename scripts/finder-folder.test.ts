// Which folder the picker searches (nocturne/picker.ts and nocturne/folders.ts
// pick the candidates, finder/main.ts the first one that's there), on
// finder-host.ts' stand-ins: a space's folder that was moved or deleted, or a
// finished shell's, is never searched; when no folder is there the picker
// names the missing one and how to point the space elsewhere. Opened without
// a folder, it searches the shown space's (the kit's `here`).
// Its own process: mock.module is process-wide.
import { test, expect, mock, beforeEach, afterEach } from "bun:test";
import { Effect } from "effect";
import { finderHerdr, finderServices, hostContext, newHost, resetHost, settle } from "./finder-host.ts";

const host = newHost();
const theme = new Proxy({}, { get: () => "#808080" });
mock.module("herdr", () => finderHerdr(host, theme));

const el: any = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : k === "when" ? (c: any, f: Function) => (c ? f(el) : el) : () => el),
  apply: () => el,
});
mock.module("gpui-kit", () => ({ div: () => el, svg: () => el, View: class {}, PathBuilder: { fill: () => el }, Background: { checkerboard: () => el } }));
const box = { v: "", on() { return true; }, value() { return this.v; }, focus() {}, release() { return true; } };
mock.module("gpui-base", () => ({
  h_flex: () => el, v_flex: () => el, Input: { new: () => el }, Scrollbar: { vertical: () => el }, v_virtual_list: () => el,
  VirtualListScrollHandle: { new: () => ({ scroll_to_item() {} }) },
  InputState: { new: (o: any) => { box.v = o?.value ?? ""; return box; } },
}));
(globalThis as any).window = { paint_path: () => el };

const { cx, reset } = hostContext();
const { default: Picker } = await import("../defaults/mods/finder/main.ts");
const { togglePicker, pickerFolder } = await import("../defaults/mods/nocturne/picker.ts");
const { folderCandidates, modFolder } = await import("../defaults/mods/nocturne/folders.ts");
const { runtime, useServices } = await import("../defaults/mods/finder/fx.ts");
useServices(finderServices(host, await import("../defaults/mods/finder/search.ts")));

/** A test's body, run on the picker's runtime (bun waits for it). */
const run = <A, E>(e: Effect.Effect<A, E, any>): Promise<A> => runtime.managed().runPromise(e);

const TAB = { id: "tb1", active: true }, WEB = { id: "tb2", active: false };
let space: any;
const open: any[] = [];
beforeEach(() => {
  resetHost(host);
  reset();
  host.home = "/Users/me";
  host.there = new Set();
  space = { id: "sp1", active: true, attached: false, folder: "/Users/me/old/proj", machine: null, tabs: [TAB, WEB] };
  host.spaces = [space];
  host.panes = [{ pane: "p1", tab: "tb1", terminal: "t1", cwd: "/Users/me/src/proj" }];
  host.focused = { space: "sp1", tab: "tb1", pane: "p1", terminal: "t1", cwd: "/Users/me/src/proj" };
});
afterEach(() => run(Effect.gen(function* () {
  for (const p of open.splice(0)) p.close();
  yield* settle;
})));

const there = (...dirs: string[]) => { for (const d of dirs) host.there!.add(d); };

/** A picker on `props`, its folder found and its first search done. */
const mount = (props: unknown) => Effect.gen(function* () {
  host.props = props;
  const p: any = new Picker();
  open.push(p);
  p.init({}, cx);
  yield* settle;
  return p;
});

/** The picker nocturne's opener opens. */
const opened = (mode: "files" | "grep" = "files") => Effect.suspend(() => {
  togglePicker(mode);
  return mount({ ...host.opened.at(-1).props, overlay: `o${host.opened.length}` });
});

test("a space folder that's gone isn't searched: the pane's live folder is", () => run(Effect.gen(function* () {
  there("/Users/me/src/proj");
  const p = yield* opened();
  expect(p.root).toBe("/Users/me/src/proj");
  expect(host.roots).toEqual(["/Users/me/src/proj"]);
  expect(p.note).toBe(null);
  // Which folders are there is read, not run: the only program is git's look for the repository's top.
  expect(host.execs.map((x) => x[0])).toEqual(["git"]);
})));

test("from a mod pane (the editor) a gone space folder is passed over for the file's folder", () => run(Effect.gen(function* () {
  there("/Users/me/src/proj/src");
  host.panes = [{ pane: "p1", tab: "tb1", terminal: null, mod: "editor", props: { path: "/Users/me/src/proj/src/main.rs" } }];
  host.focused = { space: "sp1", tab: "tb1", pane: "p1", terminal: null, cwd: null };
  const p = yield* opened("grep");
  box.v = "needle"; p.query();
  yield* settle;
  expect(p.root).toBe("/Users/me/src/proj/src");
  expect(host.roots.at(-1)).toBe("/Users/me/src/proj/src");
})));

test("from the web pane the space's terminal's live folder is searched, not the space's gone one", () => run(Effect.gen(function* () {
  there("/Users/me/src/proj");
  host.panes = [{ pane: "p1", tab: "tb1", terminal: "t1", cwd: "/Users/me/src/proj" }, { pane: "p2", tab: "tb2", terminal: null, mod: "browser", props: { slot: "x" } }];
  space.tabs = [{ id: "tb1", active: false }, { id: "tb2", active: true }];
  host.focused = { space: "sp1", tab: "tb2", pane: "p2", terminal: null, cwd: null };
  expect(pickerFolder().folders).toEqual(["/Users/me/src/proj", "/Users/me/old/proj"]);
  yield* opened();
  expect(host.roots).toEqual(["/Users/me/src/proj"]);
})));

test("a pane folder that's gone (a finished shell's launch folder) gives way to the space's", () => run(Effect.gen(function* () {
  there("/Users/me/old/proj");
  host.focused.cwd = host.panes[0].cwd = "/Users/me/moved/away";
  const p = yield* opened();
  expect(p.root).toBe("/Users/me/old/proj");
  expect(host.roots).toEqual(["/Users/me/old/proj"]);
})));

test("no folder there: nothing is searched, the note names the space's folder and how to change it", () => run(Effect.gen(function* () {
  host.panes[0].cwd = host.focused.cwd = "/Users/me/moved/away";
  const p = yield* opened();
  expect(host.roots).toEqual([]);
  expect(p.root).toBe(null);
  expect(p.note).toContain("~/old/proj isn't there any more");
  expect(p.note).toContain("f on the space in the sidebar");
  expect(p.note).not.toContain("is not a folder");
})));

test("an attached space folder still comes first when it's there", () => {
  space.attached = true;
  expect(pickerFolder().folder).toBe("/Users/me/old/proj");
  expect(folderCandidates(space, host.panes[0], host.focused, host.panes, { attached: false })[0]).toBe("/Users/me/src/proj");
});

test("a mod pane's folder: the files pane's folder, the editor's file's folder", () => {
  expect(modFolder({ mod: "file-tree", props: { folder: "/a/b" } })).toBe("/a/b");
  expect(modFolder({ mod: "editor", props: { path: "/a/b/c.rs" } })).toBe("/a/b");
  expect(modFolder({ mod: "editor", props: { path: "c.rs" } })).toBe(null);
  expect(modFolder({ terminal: "t1", cwd: "/x" } as any)).toBe(null);
});

test("an old picker's props (folder only) still search that folder", () => run(Effect.gen(function* () {
  there("/tmp/proj");
  yield* mount({ mode: "files", folder: "/tmp/proj", on: null, overlay: "o9" });
  expect(host.roots).toEqual(["/tmp/proj"]);
})));

test("opened without a folder (mod.open in any layout): the shown space's folder, by scripts' rule", () => run(Effect.gen(function* () {
  there("/Users/me/src/proj");
  const p = yield* mount({ overlay: "o5" });
  expect(p.root).toBe("/Users/me/src/proj");
  expect(host.roots).toEqual(["/Users/me/src/proj"]);
  // A space with a folder chosen for it: that one.
  host.roots.length = 0;
  there("/Users/me/old/proj");
  space.attached = true;
  yield* mount({ overlay: "o6" });
  expect(host.roots).toEqual(["/Users/me/old/proj"]);
})));

test("on another machine nothing is searched here, and the note says so", () => run(Effect.gen(function* () {
  const p = yield* mount({ mode: "files", folder: "/srv/app", on: "box", overlay: "o3" });
  expect(host.roots).toEqual([]);
  expect(p.root).toBe("/srv/app");
  expect(p.note).toBe("Files on another machine can't be searched here yet.");
})));
