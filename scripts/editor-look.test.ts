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
import { drawBase, drawGlobals, drawKit, drawnStates, editorHerdr, editorServices, hostContext, newHost, seedHost, settle, shape } from "./editor-host.ts";

// A theme whose every color is its own (the tones the mod picks are seen).
const tone = (k: string) => `#${createHash("md5").update(k).digest("hex").slice(0, 6)}`;
const theme: any = new Proxy({}, { get: (_t, k: string) => (k === "name" ? "test" : tone(k)) });

const host = newHost();
mock.module("herdr", () => editorHerdr(host, theme));
mock.module("gpui-kit", drawKit);
mock.module("gpui-base", drawBase);
drawGlobals();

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

const open: any[] = [];
afterEach(() => run(Effect.gen(function* () {
  for (const p of open.splice(0)) p.close();
  yield* settle;
})));
beforeEach(() => {
  seedHost(host);
  reset();
});

const STATES = drawnStates({ EditorPane, host, cx, drain, open });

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
