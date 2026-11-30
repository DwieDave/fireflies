// The web pane's look by layout (docs/plain-look.md): in nocturne the dithered,
// square chrome drawn exactly as before the plain look (each state's element
// tree recorded from the mod before it; its hash in
// scripts/browser-look.nocturne.json); in herdr-app's default layout (main)
// no checker anywhere, rings and the menu rounded, no moon on a blank page.
// Elements record what they're asked to draw; herdr and gpui are
// browser-host.ts' one stand-in.
//
// BR_MOD=<folder> BR_RECORD=<file> draws another copy of the mod (the one
// before) and writes its nocturne trees instead of comparing (to see what
// changed: record both and diff them).
import { test, expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { app, context, loadCopy, reset } from "./browser-host.ts";

const ROOT = `${import.meta.dir}/..`;
const layouts: Record<string, unknown> = {
  nocturne: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/nocturne.json`, "utf8")),
  main: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/main.json`, "utf8")),
};
let looks = 0;
/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
const use = (name: string) => { app.layout = layouts[name]; looks += 1; app.store.layout = `${name}-${looks}`; };
const theme = new Proxy({ background: "#080808", foreground: "#c6c6c6", accent: "#80a0ff", muted: "#949494", dim: "#5F6D6D", border: "#323437", input: "#323437", popover: "#101010", raised: "#181818", selected: "#1c1c1c", hover: "#1c1c1c", canvas: "#050505" } as Record<string, string>, { get: (o, k: string) => o[k] ?? "#808080" });

/** An element tree as plain data (what's drawn, not the handlers). */
const shape = (el: any): any => (el && typeof el === "object" && "nodes" in el
  ? { paint: el.paint === true, svg: el.svg ?? null, image: typeof el.image === "string" ? el.image : null, calls: el.calls.map(([k, a]: [string, any[]]) => [k, a.filter((x: any) => typeof x !== "function" && (typeof x !== "object" || x === null))]), nodes: el.nodes.map(shape) }
  : typeof el === "object" && el !== null ? "object" : el);

/** A web pane on `url` (none: blank), its slot s1. */
function pane(url: string | null = "https://a.example/docs/x", props: Record<string, unknown> = {}) {
  app.panes = [{ pane: "p1", mod: "browser", props: { slot: "s1" }, tab: "t1", focused: true }];
  const p = { slot: "s1", ...(url !== null ? { url } : {}), ...props };
  app.theme = theme;
  const copy = loadCopy({ props: p, copy: 1, ...(process.env.BR_MOD === undefined ? {} : { from: process.env.BR_MOD }) });
  const cx = context();
  const view: any = new copy.mod.default();
  view.init(p, cx);
  view.barW = 900;
  return view;
}
const loaded = (v: any) => { Object.assign(v.page, { href: "https://a.example/docs/x", title: "Docs", loading: false, progress: 1, canGoBack: true }); return v; };
const ringed = (ring: string) => { const v = loaded(pane()); v.handle.is_focused = () => true; v.handle.focused = 1; v.ring = ring; return v; };

/** The states drawn, by name. */
const STATES: Record<string, () => any> = {
  page: () => loaded(pane()),
  loading: () => { const v = pane(); Object.assign(v.page, { loading: true, progress: 0.4 }); return v; },
  editing: () => { const v = loaded(pane()); v.editing = true; return v; },
  ringBack: () => ringed("back"),
  ringAddress: () => ringed("address"),
  ringZoom: () => ringed("zoom"),
  ringKeys: () => ringed("keys"),
  tabs: () => {
    app.store["nocturne.pinned-panes"] = [{ pane: "p1", mod: "browser", props: { slot: "s1" }, at: 1, tab: "web" }];
    const v = loaded(pane());
    v.openTab("https://b.example/", { background: true }, context());
    v.openTab(null, { background: true }, context());
    v.tabs.list[1].page.loading = true;
    return v;
  },
  ringTab: () => { const v = STATES.tabs!(); v.handle.is_focused = () => true; v.ring = "tab:web-2"; return v; },
  drag: () => { const v = STATES.tabs!(); v.drag = { id: "web-2", gap: { id: "web", after: false } }; return v; },
  dragEnd: () => { const v = STATES.tabs!(); v.drag = { id: "web", gap: { id: null, after: false } }; return v; },
  error: () => { const v = loaded(pane()); v.error = "The page didn't load."; v.tab.failed = { url: "https://a.example/docs/x" }; return v; },
  blank: () => pane(null),
  keys: () => { const v = loaded(pane()); v.keysShown = true; return v; },
  away: () => { const v = loaded(pane()); v.away = true; return v; },
  menu: () => pane(null, { tabMenu: { tab: "web", title: "Docs", pinned: false, canPin: true, index: 0, count: 2 }, overlay: "o1" }),
  inspector: () => { const v = pane(null, { inspect: "1:web" }); v.lost = "Nothing to inspect."; return v; },
};

function drawAll(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, state] of Object.entries(STATES)) {
    reset();
    use(STATE_LOOK);
    out[name] = shape(state().render());
  }
  return out;
}
let STATE_LOOK = "nocturne";

const RECORDED = `${import.meta.dir}/browser-look.nocturne.json`;
const hash = (tree: unknown) => createHash("sha256").update(JSON.stringify(tree)).digest("hex").slice(0, 16);

test("nocturne: every state draws as before the plain look (the element trees recorded then)", () => {
  STATE_LOOK = "nocturne";
  const now = drawAll();
  if (process.env.BR_RECORD !== undefined) { writeFileSync(process.env.BR_RECORD, JSON.stringify(now, null, 1)); writeFileSync(`${process.env.BR_RECORD}.hashes`, JSON.stringify(Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)])), null, 1)); return; }
  const before: Record<string, string> = JSON.parse(readFileSync(RECORDED, "utf8"));
  for (const name of Object.keys(STATES)) expect([name, hash(now[name])]).toEqual([name, before[name]]);
});

/** Every element of a recorded tree. */
const all = (tree: any): any[] => (tree !== null && typeof tree === "object" && "nodes" in tree ? [tree, ...tree.nodes.flatMap(all)] : []);
const has = (tree: any, call: string, ...args: unknown[]) => all(tree).some((e) => e.calls.some(([k, a]: [string, unknown[]]) => k === call && JSON.stringify(a) === JSON.stringify(args)));

test("main (herdr-app's default): no checker anywhere, rings and the address rounded, the menu a popover, no moon on a blank page", () => {
  STATE_LOOK = "main";
  const drawn: Record<string, any> = drawAll();
  for (const [name, tree] of Object.entries(drawn)) expect([name, all(tree).filter((e) => e.paint).length]).toEqual([name, 0]);
  // The bar's foot and the strip's horizon: a 1 px border line.
  expect(has(drawn.page, "bg", theme.border)).toBe(true);
  // A ring: rounded, in the accent.
  expect(has(drawn.ringBack, "rounded", 5)).toBe(true);
  // The tab menu: upstream's popover.
  expect(has(drawn.menu, "bg", theme.popover) && has(drawn.menu, "rounded", 10)).toBe(true);
  expect(has(drawn.menu, "rounded", 6)).toBe(true);
  // A blank page: no moon.
  expect(all(drawn.blank).some((e) => String(e.svg).includes("moon"))).toBe(false);
});

test("nocturne keeps its own: the dithered foot, the moon, the menu's edge-toned frame", () => {
  STATE_LOOK = "nocturne";
  const drawn: Record<string, any> = drawAll();
  expect(all(drawn.page).some((e) => e.paint)).toBe(true);
  expect(all(drawn.blank).some((e) => String(e.svg).includes("moon-8"))).toBe(true);
  expect(has(drawn.menu, "rounded", 10)).toBe(false);
});
