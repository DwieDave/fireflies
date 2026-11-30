// The picker (finder/main.ts) as the window drives it, on finder-host.ts'
// stand-ins: what a render costs with a full page of grep lines, that typing
// waits for a pause before it searches, that an answer to an older query never
// replaces a newer one, what the preview says it can't show, and that closing
// the picker ends its runs. Its own process: mock.module is process-wide.
import { test, expect, mock, beforeEach, afterEach } from "bun:test";
import { Deferred, Effect } from "effect";
import { FileError } from "@fireflies/kit";
import { filesTest } from "@fireflies/kit/testing";
import { finderHerdr, finderServices, hostContext, newHost, refusingFiles, resetHost, settle } from "./finder-host.ts";

const host = newHost();
const theme = new Proxy({}, { get: () => "#808080" });
mock.module("herdr", () => finderHerdr(host, theme));

// Every element method chains; `when` runs its branch, so what it adds is built.
const el: any = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : k === "when" ? (c: any, f: Function) => (c ? f(el) : el) : () => el),
  apply: () => el,
});
// A list draws the first screenful, as GPUI would.
const SCREEN = 20;
const lists: { n: number; sizes: any }[] = [];
let drawnRows = 0;
const input = { v: "", handlers: {} as Record<string, Function>, on(e: string, f: Function) { this.handlers[e] = f; return true; }, value() { return this.v; }, focus() {}, release() { return true; } };
mock.module("gpui-kit", () => ({ div: () => el, svg: () => el, View: class {}, PathBuilder: { fill: () => el }, Background: { checkerboard: () => el } }));
mock.module("gpui-base", () => ({
  h_flex: () => el, v_flex: () => el, Input: { new: () => el }, Scrollbar: { vertical: () => el },
  v_virtual_list: (_id: string, n: number, sizes: any, _key: (i: number) => string, render: Function) => {
    lists.push({ n, sizes });
    drawnRows += render({ start: 0, end: Math.min(n, SCREEN) }).length;
    return el;
  },
  VirtualListScrollHandle: { new: () => ({ scroll_to_item() {}, release() {} }) },
  InputState: { new: () => input },
}));
(globalThis as any).window = { paint_path: () => el };

const { cx, advance, reset } = hostContext();
const { default: Picker } = await import("../defaults/mods/finder/main.ts");
const { runtime, useServices } = await import("../defaults/mods/finder/fx.ts");
useServices(finderServices(host, await import("../defaults/mods/finder/search.ts")));

/** A test's body, run on the picker's runtime (bun waits for it). */
const run = <A, E>(e: Effect.Effect<A, E, any>): Promise<A> => runtime.managed().runPromise(e);

const open: any[] = [];
beforeEach(() => {
  resetHost(host);
  reset();
  host.props = { mode: "grep", folder: "/src", overlay: "o1" };
  lists.length = 0; drawnRows = 0; input.v = ""; input.handlers = {};
});
// Every picker a test opened closes: its command loop and runs end with it.
afterEach(() => run(Effect.gen(function* () {
  for (const p of open.splice(0)) p.close();
  yield* settle;
})));

const page = (n: number) => ({
  matches: Array.from({ length: n }, (_, i) => ({ path: `src/f${Math.floor(i / 7)}.rs`, line: i + 1, col: 0, text: `let needle_${i} = ${"x".repeat(200)};`, ranges: [[4, 10]] as [number, number][] })),
  files: Math.ceil(n / 7), truncated: true, error: null, scanning: false,
});

/** A picker opened with the host's props, its folder found and first search done. */
const opened = Effect.gen(function* () {
  const p: any = new Picker();
  open.push(p);
  p.init({}, cx);
  yield* settle;
  return p;
});

/** Text typed into the box (its change handler, as each key fires it). */
const type = (text: string) => Effect.sync(() => { input.v = text; input.handlers.change({}, cx); });

const shown = (p: any) => p.rows.map((r: any) => r.path + (r.match?.line ?? ""));

test("a full page of grep lines draws only what's on screen, and highlights each line once", () => run(Effect.gen(function* () {
  host.answers.set("g:needle", page(400));
  const p = yield* opened;
  yield* type("needle");
  yield* advance(1000);
  expect(p.rows.length).toBeGreaterThan(400);
  drawnRows = 0; host.calls.highlight = 0;
  p.render(cx);
  expect(lists.at(-1)!.n).toBe(p.rows.length);
  expect(drawnRows).toBeLessThanOrEqual(SCREEN);
  expect(host.calls.highlight).toBeLessThanOrEqual(SCREEN);
  // Moving the pick draws again without highlighting again.
  host.calls.highlight = 0;
  for (let i = 0; i < 5; i++) { p.pick(1); p.render(cx); }
  expect(host.calls.highlight ?? 0).toBe(0);
  // Row heights: a file's head and its lines.
  const sizes = lists.at(-1)!.sizes;
  expect(Array.isArray(sizes) && sizes.length === p.rows.length).toBe(true);
})));

test("typing searches once, after a pause, for what's in the box then", () => run(Effect.gen(function* () {
  yield* opened;
  host.searched.length = 0;
  for (const q of ["n", "ne", "nee", "need"]) { yield* type(q); yield* advance(20); }
  expect(host.searched).toEqual([]);
  yield* advance(500);
  expect(host.searched).toEqual(["grep:need"]);
})));

test("an older query's late answer doesn't replace the newer one's", () => run(Effect.gen(function* () {
  const slow = yield* Deferred.make<ReturnType<typeof page>>();
  host.answers.set("g:old", Deferred.await(slow));
  host.answers.set("g:new", page(3));
  const p = yield* opened;
  yield* type("old"); yield* advance(500);
  yield* type("new"); yield* advance(500);
  const before = shown(p);
  expect(p.total).toBe(3);
  yield* Deferred.succeed(slow, page(50));
  yield* settle;
  expect(shown(p)).toEqual(before);
  expect(p.total).toBe(3);
})));

test("the files mode draws only what's on screen too", () => run(Effect.gen(function* () {
  host.answers.set("f:main", { files: Array.from({ length: 80 }, (_, i) => ({ path: `src/m${i}/main.rs`, git: null, ranges: [[7, 11]] as [number, number][] })), total: 900, scanning: false });
  const p = yield* opened;
  p.switchMode();
  yield* type("main"); yield* advance(500);
  expect(p.rows.length).toBe(80);
  drawnRows = 0;
  p.render(cx);
  expect(lists.at(-1)!.n).toBe(80);
  expect(drawnRows).toBeLessThanOrEqual(SCREEN);
})));

test("the preview says why a file can't be shown: gone, or the app's reason", () => run(Effect.gen(function* () {
  const p = yield* opened;
  const gone: any = yield* Effect.provide(p.readPreview("/src/a.rs", 3, 10), filesTest().layer);
  expect(gone.note).toBe("this file isn't there any more");
  const big: any = yield* Effect.provide(p.readPreview("/src/a.rs", 3, 10), refusingFiles((path) => Effect.fail(FileError.make({ path, message: "too big to read" }))));
  expect(big.note).toBe("can't show this file: too big to read");
  const text: any = yield* Effect.provide(p.readPreview("/src/a.rs", 2, 10), filesTest(new Map([["/src/a.rs", "one\ntwo\nthree"]])).layer);
  expect(text.note).toBe(null);
  expect(text.lines).toEqual(["one", "two", "three"]);
})));

test("closing the picker ends its runs: a search still waiting is dropped", () => run(Effect.gen(function* () {
  const slow = yield* Deferred.make<ReturnType<typeof page>>();
  host.answers.set("g:late", Deferred.await(slow));
  const p = yield* opened;
  yield* type("late"); yield* advance(500);
  expect(p.fx.running()).toBeGreaterThan(0);
  p.close();
  yield* settle;
  expect(p.fx.running()).toBe(0);
  yield* Deferred.succeed(slow, page(5));
  yield* settle;
  expect(p.rows).toEqual([]);
})));
