// The files pane's look by layout (docs/plain-look.md): in nocturne the
// dithered, square chrome, drawn exactly as before the plain look (each
// state's element tree recorded from the mod at ffbd5bc2, before the look;
// its hash in scripts/file-tree-look.nocturne.json); in herdr-app's default
// layout (main) no checker anywhere, a rounded lit row, the shared title
// bar's place, a popover menu. Elements record what they're asked to draw;
// herdr and gpui are file-tree-host.ts' one stand-in.
//
// FT_MOD=<folder> FT_RECORD=<file> draws another copy of the mod (the one
// before) and writes its nocturne trees to <file> instead of comparing (to
// see what changed: record both copies and diff them).
import { test, expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { loadFileTree, shape } from "./file-tree-host.ts";

const ROOT = `${import.meta.dir}/..`;
const t = loadFileTree(undefined, { drawRows: true, ...(process.env.FT_MOD === undefined ? {} : { from: process.env.FT_MOD }) });
const world = t.h;
const { cx } = t;
const { default: Files } = t.require("main.ts");
const layouts: Record<string, unknown> = {
  nocturne: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/nocturne.json`, "utf8")),
  main: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/main.json`, "utf8")),
};
let looks = 0;
/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
const use = (name: string) => { world.layout = layouts[name]; looks += 1; world.shared.layout = `${name}-${looks}`; };

const TREE: Record<string, [string, boolean][]> = {
  "": [["src", true], ["target", true], [".github", true], [".env", false], ["README.md", false], ["paper.pdf", false]],
  src: [["main.rs", false], ["app.log", false], ["lib", true]],
};

/** A pane on /repo (a pane of its own unless `panel`), its folders listed, drawn `width` wide. */
function pane(state: Record<string, unknown> = {}, { panel = false, width = 420, height = 600 } = {}): any {
  const props = panel ? { folder: "/repo", slot: "lk" } : { path: "/repo", slot: "lk" };
  world.props = props;
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props }];
  world.spaces = [{ active: true, tabs: [{ id: "t1", active: true }], folder: "/repo" }];
  const v: any = new Files();
  v.refresh = () => {};
  v.init.call(v, props, cx);
  t.forget();
  for (const [k, list] of Object.entries(TREE)) v.entries.set(k, list.map(([name, dir]) => ({ name, dir })));
  v.folders.add("src");
  v.size = { width, height };
  v.ignored = new Set(["target", "src/app.log"]);
  v.marks = new Map([["/repo/src/main.rs", "M"], ["/repo/src", "•"], ["/repo/README.md", "A"]]);
  v.branch = "main";
  v.sel = "src/main.rs";
  Object.assign(v, state);
  return v;
}
const row = (path: string, dir = false) => ({ path, name: path.split("/").pop(), dir, depth: path.split("/").length - 1 });

/** The states drawn, by name. */
const STATES: Record<string, () => any> = {
  tree: () => pane(),
  panel: () => pane({}, { panel: true, width: 280 }),
  narrow: () => pane({}, { panel: true, width: 160 }),
  filters: () => pane({ filters: { hidden: true, ignored: true } }),
  search: () => pane({ query: "main", note: "indexing the folder… (hits grow)", hits: [{ path: "src", name: "src", dir: true, depth: 0, head: true }, { path: "src/main.rs", name: "main.rs", dir: false, depth: 1, hit: true, ranges: [[0, 4]], git: "M" }] }),
  menu: () => { const v = pane(); v.render(); v.openMenu(row("src/main.rs"), null, { x: 60, y: 90 }); return v; },
  rootMenu: () => { const v = pane(); v.render(); v.openMenu(row("", true), null); return v; },
  draft: () => { const v = pane(); v.draft = { kind: "file", dir: "src", after: "src/main.rs", busy: false, shown: false }; v.msg = { text: "“a.rs” already exists", error: true, draft: true, at: 1 }; return v; },
  ask: () => pane({ ask: { path: "README.md", dir: false, name: "README.md", trash: "/usr/bin/trash" } }),
  askSet: () => pane({ ask: { set: [{ path: "README.md", dir: false, name: "README.md" }, { path: "src", dir: true, name: "src" }], trash: "" } }),
  marked: () => pane({ marked: new Set(["README.md", "src/main.rs"]) }),
  said: () => pane({ msg: { text: "Moved “a” to the Trash", error: false, draft: false, at: 1 } }),
  keys: () => pane({ keysShown: true }),
  copied: () => pane({ copied: 1, copiedText: "relative path copied" }),
  cut: () => { world.shared["file-tree.cut"] = { on: null, items: [{ abs: "/repo/README.md", dir: false, name: "README.md" }] }; return pane(); },
  error: () => pane({ error: "Cannot list this folder", entries: new Map() }),
  empty: () => { const v = pane(); v.entries = new Map([["", []]]); v.folders = new Set(); return v; },
  limited: () => pane({ limited: true }),
  drag: () => pane({ drag: { paths: ["README.md"], into: "src", ok: true, why: null, at: { x: 50, y: 120 }, moving: ["README.md"] } }),
  dragRefused: () => pane({ drag: { paths: ["src"], into: "src", ok: false, why: "a folder can't go into itself", at: { x: 50, y: 80 }, moving: [] } }),
  lookFolder: () => { world.shared["file-tree.look"] = { lk: { on: true, right: 0.5, bottom: 0.5 } }; const v = pane({}, { width: 1000, height: 600 }); v.lookDir = { abs: "/repo/src", rel: "src", entries: TREE.src.map(([name, dir]) => ({ name, dir })), error: null }; return v; },
  lookBottom: () => { world.shared["file-tree.look"] = { lk: { on: true, right: 0.5, bottom: 0.4 } }; const v = pane({ dividerHover: true }, { width: 300, height: 900 }); return v; },
  stop: () => pane({ stop: "add-file" }),
};

/** Draws every state in the shown look: name -> its tree. */
function drawAll(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, state] of Object.entries(STATES)) {
    const shared = { ...world.shared };
    const v = state();
    v.render(cx);
    out[name] = shape(v.render(cx));
    world.shared = shared;
  }
  return out;
}

const RECORDED = `${import.meta.dir}/file-tree-look.nocturne.json`;
const hash = (tree: unknown) => createHash("sha256").update(JSON.stringify(tree)).digest("hex").slice(0, 16);

test("nocturne: every state draws as before the plain look (the element trees recorded then)", () => {
  use("nocturne");
  const now = drawAll();
  if (process.env.FT_RECORD !== undefined) { writeFileSync(process.env.FT_RECORD, JSON.stringify(now, null, 1)); writeFileSync(`${process.env.FT_RECORD}.hashes`, JSON.stringify(Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)])), null, 1)); return; }
  const before: Record<string, string> = JSON.parse(readFileSync(RECORDED, "utf8"));
  for (const name of Object.keys(STATES)) expect([name, hash(now[name])]).toEqual([name, before[name]]);
});
