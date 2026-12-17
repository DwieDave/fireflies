// The files pane on a phone (docs/touch-mods.md): drawn from the same state
// and acts as the desktop's at 393x852 with the phone test layer, in both
// looks; and the desktop's draw unchanged (each state's element tree
// recorded before the phone layout existed; their hashes in
// scripts/file-tree-touch.desktop.json). herdr and gpui are
// file-tree-host.ts' one stand-in, with the device the test says.
//
// FTT_RECORD=<file> writes the desktop trees to <file> (and their hashes
// to <file>.hashes) instead of comparing.
import { test, expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, deviceTest } from "@fireflies/kit/testing";
import { loadFileTree, shape, byId, words, handler, walk, run } from "./file-tree-host.ts";

const ROOT = `${import.meta.dir}/..`;
const dev = deviceTest(DESKTOP);
const t = loadFileTree(undefined, { drawRows: true });
const world = t.h;
const { cx } = t;
world.device = () => dev.device();
const { default: Files } = t.require("main.ts");
const layouts: Record<string, unknown> = {
  nocturne: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/nocturne.json`, "utf8")),
  main: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/main.json`, "utf8")),
};
let looks = 0;
/** Draws from the next turn in `name`'s look on `d`. */
const use = async (name: "nocturne" | "main", d = DESKTOP) => {
  world.layout = layouts[name];
  looks += 1;
  world.shared.layout = `${name}-${looks}`;
  dev.set(d);
  await Promise.resolve();
};

const TREE: Record<string, [string, boolean][]> = {
  "": [["src", true], ["target", true], [".github", true], [".env", false], ["README.md", false], ["paper.pdf", false]],
  src: [["main.rs", false], ["app.log", false], ["lib", true]],
};

/** A pane on /repo, its folders listed, drawn `size` big. */
function pane(state: Record<string, unknown> = {}, size = { width: 420, height: 600 }): any {
  const props = { path: "/repo", slot: "lk" };
  world.props = props;
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props }];
  world.spaces = [{ active: true, tabs: [{ id: "t1", active: true }], folder: "/repo" }];
  const v: any = new Files();
  v.refresh = () => {};
  v.init.call(v, props, cx);
  t.forget();
  for (const [k, list] of Object.entries(TREE)) v.entries.set(k, list.map(([name, dir]) => ({ name, dir })));
  v.folders.add("src");
  v.size = size;
  v.ignored = new Set(["target", "src/app.log"]);
  v.marks = new Map([["/repo/src/main.rs", "M"], ["/repo/src", "•"], ["/repo/README.md", "A"]]);
  v.branch = "main";
  v.sel = "src/main.rs";
  Object.assign(v, state);
  return v;
}
const row = (path: string, dir = false) => ({ path, name: path.split("/").pop(), dir, depth: path.split("/").length - 1 });

/** The desktop states drawn, by name. */
const STATES: Record<string, () => any> = {
  tree: () => pane(),
  menu: () => { const v = pane(); v.render(cx); v.openMenu(row("src/main.rs"), null, { x: 60, y: 90 }); return v; },
  rootMenu: () => { const v = pane(); v.render(cx); v.openMenu(row("", true), null); return v; },
  draft: () => { const v = pane(); v.draft = { kind: "file", dir: "src", after: "src/main.rs", busy: false, shown: false }; return v; },
  ask: () => pane({ ask: { path: "README.md", dir: false, name: "README.md", trash: "/usr/bin/trash" } }),
  marked: () => pane({ marked: new Set(["README.md", "src/main.rs"]) }),
  search: () => pane({ query: "main", hits: [{ path: "src", name: "src", dir: true, depth: 0, head: true }, { path: "src/main.rs", name: "main.rs", dir: false, depth: 1, hit: true, ranges: [[0, 4]], git: "M" }] }),
  narrow: () => pane({}, { width: 160, height: 600 }),
};

const hash = (tree: unknown) => createHash("sha256").update(JSON.stringify(tree)).digest("hex").slice(0, 16);

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", async () => {
  const now: Record<string, unknown> = {};
  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      await use(look);
      const shared = { ...world.shared };
      const v = state();
      v.render(cx);
      now[`${look}:${name}`] = shape(v.render(cx));
      world.shared = shared;
    }
  }
  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));
  if (process.env.FTT_RECORD !== undefined) {
    writeFileSync(process.env.FTT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.FTT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));
    return;
  }
  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/file-tree-touch.desktop.json`, "utf8"));
  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});

// ---- the phone

/** A pane on the phone in `look`, drawn at 393x852. */
const onPhone = async (look: "nocturne" | "main", state: Record<string, unknown> = {}) => {
  await use(look, PHONE);
  return pane(state, { ...PHONE_SIZE });
};
const calls = (el: any, name: string) => el.calls.filter(([k]: [string]) => k === name).map(([, a]: [string, any[]]) => a);
/** A finger down on `id` and up again, on the pane as drawn now. */
const tapRow = (v: any, id: string) => {
  const drawn = v.render(cx);
  handler(byId(drawn, id), "on_mouse_down", "left")({ position: { x: 30, y: 200 } }, cx);
  handler(byId(drawn, "file-tree-phone"), "on_mouse_up", "left")({}, cx);
};
const press = (v: any, id: string) => handler(byId(v.render(cx), id), "on_click")({}, cx);

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the folder's sheet, rows of 56 indented by depth, the filter and + file / + folder at the foot, no keys`, async () => {
    const v = await onPhone(look);
    const d = v.render(cx);
    expect(byId(d, "file-tree-phone")).toBeDefined();
    expect(byId(d, "nf-foot")).toBeUndefined();
    const said = words(d);
    expect(said.filter((w) => w !== "‹")[0]).toBe("repo");
    for (const w of ["src", "main.rs", "README.md"]) expect(said).toContain(w);
    expect(said).not.toContain("FILES");
    expect(calls(byId(d, "fp-src"), "min_h")).toEqual([[56]]);
    const line = byId(d, "fp-src/main.rs").nodes.at(-1);
    expect(calls(line, "pl")).toEqual([[20 + 16]]);
    expect(words(byId(d, "fp-src/main.rs"))).toEqual(["M", "main.rs"]);
    // A file without a git mark keeps the mark's column: its name lines up with a folder's at its depth.
    const parts = (id: string) => byId(d, id).nodes.at(-1).nodes.length;
    expect(words(byId(d, "fp-paper.pdf"))).toEqual(["", "paper.pdf"]);
    expect(parts("fp-paper.pdf")).toBe(parts("fp-src"));
    expect(byId(d, "fp-filter")).toBeDefined();
    expect(words(byId(d, "fp-bar"))).toEqual(["+ file", "+ folder"]);
    expect(calls(byId(d, "fp-bar"), "pb")).toEqual([[12 + 34]]);
    expect(said.some((w) => /^(esc|enter|space)$/.test(w))).toBe(false);
    expect(walk(d).some((e) => e.kind === "paint_path")).toBe(look === "nocturne");
    expect(walk(d).some((e) => e.calls.some(([k]: [string]) => k === "rounded"))).toBe(look === "main");
  });
}

test("a tap folds a folder and opens a file (in the editor, as a double-click does)", async () => {
  const v = await onPhone("nocturne");
  tapRow(v, "fp-src");
  expect(v.folders.has("src")).toBe(false);
  const before = world.commands.length;
  tapRow(v, "fp-README.md");
  expect(v.sel).toBe("README.md");
  expect(world.commands.length).toBeGreaterThan(before);
});

/** A phone's pane opened with `select` (files.open from a path held in a terminal), its folders listed. */
const selecting = async (select: string) => {
  await use("nocturne", PHONE);
  const props = { path: "/repo", slot: "sel", select };
  world.props = props;
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props }];
  const v: any = new Files();
  v.refresh = () => {};
  v.init.call(v, props, cx);
  t.forget();
  for (const [k, list] of Object.entries(TREE)) v.entries.set(k, list.map(([name, dir]) => ({ name, dir })));
  v.size = { ...PHONE_SIZE };
  return v;
};

test("select: the file given is selected once its row shows, its folders unfolded (show in files from a terminal's path)", async () => {
  const v = await selecting("/repo/src/main.rs");
  expect(v.folders.has("src")).toBe(true);
  expect(v.want).toBe("src/main.rs");
  v.render(cx);
  expect(v.sel).toBe("src/main.rs");
  expect(v.want).toBe(null);
  // At the root's top.
  const w = await selecting("/repo/README.md");
  w.render(cx);
  expect(w.sel).toBe("README.md");
  // Outside the root, or the root itself: nothing selected.
  for (const off of ["/elsewhere/x.rs", "/repo", ""]) {
    const u = await selecting(off);
    u.render(cx);
    expect(u.sel).toBe(null);
    expect(u.want).toBe(null);
  }
});

test("a hold opens the row's menu at the foot: Mark, then its entries without keys and without the preview split", async () => {
  const v = await onPhone("main");
  const drawn = v.render(cx);
  handler(byId(drawn, "fp-README.md"), "on_mouse_down", "left")({ position: { x: 30, y: 200 } }, cx);
  await run(function* () { yield* t.advance(450); });
  expect(v.menu?.row.path).toBe("README.md");
  const box = byId(v.render(cx), "fp-menu-box");
  const said = words(box);
  expect(said[0]).toBe("README.md");
  expect(said).toContain("Mark");
  expect(said).toContain("Delete…");
  expect(said).not.toContain("Show the preview");
  expect(said).not.toContain("enter");
  const top = calls(box, "top")[0][0];
  const h = calls(box, "h")[0][0];
  expect(top + h).toBe(852 - 34 - 8);
  handler(byId(v.render(cx), "fp-mi-mark"), "on_click")({}, cx);
  expect(v.marked.has("README.md")).toBe(true);
  expect(v.menu).toBe(null);
});

test("⋯ opens the root's menu with the filters first; + file asks for a name in the bar; the delete question is a sheet", async () => {
  const v = await onPhone("nocturne");
  press(v, "fp-head-more");
  const said = words(byId(v.render(cx), "fp-menu-box")).filter((w) => w !== "");
  expect(said.slice(1, 4)).toEqual(["Show dotfiles", "Show ignored files", "Forward"]);
  expect(said).toContain("New file");
  v.menu = null;
  press(v, "fp-new-file");
  expect(v.draft?.kind).toBe("file");
  expect(words(byId(v.render(cx), "fp-bar"))).toEqual(["new file in src/", "cancel", "create"]);
  press(v, "fp-name-no");
  expect(v.draft).toBe(null);
  v.ask = { path: "README.md", dir: false, name: "README.md", trash: "/usr/bin/trash" };
  const ask = byId(v.render(cx), "fp-ask-box");
  expect(words(ask)).toEqual(["Delete “README.md” to the Trash?", "keep it", "move to the Trash"]);
  press(v, "fp-ask-no");
  expect(v.ask).toBe(null);
});
