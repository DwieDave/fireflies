import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { asJs, guard } from "./mod-source.ts";
import * as folders from "../defaults/mods/nocturne/folders.ts";
import { Element, loadFileTree, run, walk } from "./file-tree-host.ts";
import * as Effect from "effect";
import * as Kit from "@fireflies/kit";

// file-tree on its one stand-in (file-tree-host.ts): the mod as the app
// loads it, herdr and gpui answering from `world`, its services (programs,
// the index, shared state, commands) from the same, its timers on a clock the
// test moves. What it runs and shares is recorded there.
const t = loadFileTree();
const world = t.h;
const { cx, kit, base, herdr, scrolled, scrollTop, settle, flush } = t;
const commands = world.commands;
const clipboard = world.clipboard;
const noExec = () => ({ code: 1, stdout: "", stderr: "" });

/** A mod file (another mod's: nocturne's) evaluated with its imports dropped and the stand-ins in its scope. */
function load(path: string, extra: Record<string, unknown> = {}): any {
  const source = asJs(path, readFileSync(new URL(`../defaults/mods/${path}`, import.meta.url), "utf8"));
  const names: string[] = [];
  const body = source
    .replace(/^import .*;\n/gm, "")
    .replace(/^export default class (\w+)/m, (_m, n) => { names.push(`default: ${n}`); return `class ${n}`; })
    .replace(/^export (async function|function|const|class) (\w+)/gm, (_m, kind, n) => { names.push(n); return `${kind} ${n}`; });
  // The Effect modules a mod file imports by these names (its imports are dropped above).
  const fx = { Arr: Effect.Array, Str: Effect.String, Option: Effect.Option, Equal: Effect.Equal, Schema: Effect.Schema, decodeJsonOption: Kit.decodeJsonOption, sharedKey: Kit.sharedKey, readShared: Kit.readShared, writeShared: Kit.writeShared, readNow: (key: any, fallback: unknown) => Kit.readShared(herdr.shared, key, fallback), writeNow: (key: any, value: unknown) => Kit.writeShared(herdr.setShared, key, value), randomId: () => "r1", nowMs: () => Date.now() };
  // nocturne/files.ts reads its shared keys with the kit's (after guard.ts's names, which a loaded file of another mod may still use).
  const scope: Record<string, unknown> = { ...guard, ...fx, ...kit, ...base, ...herdr, ...extra, window: { paint_path: () => new Element() } };
  return new Function(...Object.keys(scope), `${body}\nreturn { ${names.join(", ")} };`)(...Object.values(scope));
}

// The pure parts (logic.ts and the modules it was split into), as the pane imports them.
const logic = Object.assign({}, ...["logic", "ops", "fit", "split-size"].map((m) => t.require(`${m}.ts`)));
const fileIcons = t.require("__lib/@fireflies/viewer/file-icons.ts");
const { default: Loaded } = t.require("main.ts");
/** A key event as GPUI sends it, every modifier there (the tests write only the ones held). */
const full = (e: any) => ({ ...e, modifiers: { shift: false, control: false, alt: false, platform: false, function: false, ...e.modifiers } });
class Files extends Loaded { key(e: any, cx: any) { return super.key(full(e), cx); } }
const { keyColumn, filterDefaults, parseIgnored, isIgnored, isHidden, lists, fuzzy, grouped, nvimLaunch, menuItems, marks } = logic;

/** A pane on /repo with its folders listed (nothing read): `entries` by folder. */
function pane(p: any = {}, entries: Record<string, [string, boolean][]> = {}) {
  const view: any = new Files();
  view.refresh = () => {};
  world.props = p;
  view.init.call(view, p, cx);
  for (const [k, list] of Object.entries(entries)) view.entries.set(k, list.map(([name, dir]) => ({ name, dir })));
  return view;
}

const TREE: Record<string, [string, boolean][]> = {
  "": [["src", true], ["target", true], [".github", true], [".env", false], ["README.md", false]],
  src: [["main.rs", false], ["app.log", false]],
};

// ---- logic

test("new panes leave dotfiles and git-ignored files out unless settings.json files says otherwise", () => {
  expect(filterDefaults({})).toEqual({ hidden: false, ignored: false });
  expect(filterDefaults(undefined)).toEqual({ hidden: false, ignored: false });
  expect(filterDefaults({ files: { hidden: true } })).toEqual({ hidden: true, ignored: false });
  expect(filterDefaults({ files: { ignored: true, hidden: false } })).toEqual({ hidden: false, ignored: true });
  expect(filterDefaults({ files: { hidden: false, ignored: false } })).toEqual({ hidden: false, ignored: false });
});

test("git's ignored list covers what is in an ignored folder; dotfiles by any part", () => {
  const ig = parseIgnored("target/\0src/app.log\0");
  expect([...ig]).toEqual(["target", "src/app.log"]);
  expect([isIgnored("target", ig), isIgnored("target/debug/x", ig), isIgnored("src/app.log", ig), isIgnored("src/main.rs", ig), isIgnored("targets", ig)]).toEqual([true, true, true, false, false]);
  expect([isHidden(".env"), isHidden("a/.git/x"), isHidden("a/b.c")]).toEqual([true, true, false]);
  expect(lists(".env", { hidden: false, ignored: true }, ig)).toBe(false);
  expect(lists("target/x", { hidden: true, ignored: false }, ig)).toBe(false);
  expect(lists("src/main.rs", { hidden: false, ignored: false }, ig)).toBe(true);
});

test("the fallback search matches in order, preferring the name", () => {
  expect(fuzzy("mr", "src/main.rs")).toEqual([[4, 5], [9, 10]]);
  expect(fuzzy("srcm", "src/main.rs")).toEqual([[0, 3], [4, 5]]);
  expect(fuzzy("xyz", "src/main.rs")).toBeNull();
  expect(fuzzy("", "a")).toEqual([]);
});

test("hits sit under their folders, each folder once where its best hit ranks", () => {
  const rows = grouped([
    { path: "src/main.rs", ranges: [[4, 8]], git: "M" },
    { path: "README.md", ranges: [[0, 1]] },
    { path: "docs/main.md", ranges: [[5, 9]] },
    { path: "src/mainly.rs", ranges: [[0, 3], [4, 8]] },
  ]);
  expect(rows.map((r: any) => [r.path, r.head ?? false, r.depth])).toEqual([
    ["src", true, 0], ["src/main.rs", false, 1], ["src/mainly.rs", false, 1], ["README.md", false, 0], ["docs", true, 0], ["docs/main.md", false, 1],
  ]);
  expect(rows[1]).toMatchObject({ name: "main.rs", ranges: [[0, 4]], git: "M", hit: true });
  expect(rows[2].ranges).toEqual([[0, 4]]);
  expect(marks("main.rs", [[0, 4]])).toEqual([["main", true], [".rs", false]]);
});

test("Neovim opens a file in its folder, a folder as nvim . there", () => {
  expect(nvimLaunch("/repo/src/main.rs", false)).toEqual({ argv: ["nvim", "/repo/src/main.rs"], folder: "/repo/src" });
  expect(nvimLaunch("/repo/src", true)).toEqual({ argv: ["nvim", "."], folder: "/repo/src" });
});

test("the menu offers Neovim for files and folders, a new pane for folders, close in a pane of its own", () => {
  const acts = (row: any, o?: any) => menuItems(row, o).map((x: any) => x.act);
  expect(acts({ path: "a.rs", dir: false })).toEqual(["open", "other", "terminal", "nvim", "new-file", "new-folder", "rename", "cut", "delete", "copy", "copy-rel", "look"]);
  expect(acts({ path: "src", dir: true }, { pane: true, reveal: "Reveal in Finder" })).toEqual(["toggle", "pane", "root", "edit", "nvim", "new-file", "new-folder", "rename", "cut", "delete", "copy", "copy-rel", "reveal", "look", "close"]);
  expect(menuItems({ dir: false }).find((x: any) => x.act === "nvim").label).toBe("Open in Neovim");
});

test("the menu's key column fits its widest key", () => {
  expect(keyColumn(menuItems({ dir: false }))).toBe("enter".length * 7 + 14);
  expect(keyColumn([{ key: "v" }])).toBe(30);
  // Drawn at that width, every row's key cell the same.
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.openMenu({ path: "README.md", name: "README.md", dir: false }, cx);
  const cells = walk(view.render()).filter((e: any) => e.nodes.length === 1 && ["enter", "e", "E", "v", "a", "A", "R", "x", "d", "y", "q"].includes(e.nodes[0]));
  expect(cells.length).toBe(11);
  for (const c of cells) expect(c.calls.find(([k]: [string]) => k === "w")?.[1]).toEqual([49]);
});

// ---- the pane

test("filters hide dotfiles and ignored files, count them, and are kept per pane", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  world.shared = {};
  world.settings = { zoom: 1, files: { ignored: true } };
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.ignored = parseIgnored("target/\0src/app.log\0");
  view.folders.add("src");
  expect(view.alone).toBe(true);
  expect(view.rows().map((r: any) => r.path)).toEqual(["src", "src/main.rs", "src/app.log", "target", "README.md"]);
  expect(view.cut).toEqual({ hidden: 2, ignored: 0 });
  expect(view.rows().find((r: any) => r.path === "target").ignored).toBe(true);
  view.key({ key: "i", modifiers: { shift: true } }, cx);
  expect(view.rows().map((r: any) => r.path)).toEqual(["src", "src/main.rs", "README.md"]);
  expect(view.cut).toEqual({ hidden: 2, ignored: 2 });
  view.key({ key: "H" }, cx);
  expect(view.rows().map((r: any) => r.path)).toContain(".env");
  expect(world.shared["file-tree.filters"]).toEqual({ s1: { hidden: true, ignored: false } });
  // A pane opened again with that slot takes its own choice, not the settings'.
  expect(pane({ path: "/repo", slot: "s1" }).filters).toEqual({ hidden: true, ignored: false });
  world.settings = { zoom: 1 };
});

test("a pane nobody toggled stores no choice and opens with the new defaults; a toggled one keeps its own", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }, { pane: "pg", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s2" } }];
  world.shared = {};
  world.settings = { zoom: 1 };
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.ignored = parseIgnored("target/\0src/app.log\0");
  view.folders.add("src");
  expect(view.filters).toEqual({ hidden: false, ignored: false });
  expect(view.rows().map((r: any) => r.path)).toEqual(["src", "src/main.rs", "README.md"]);
  expect(view.cut).toEqual({ hidden: 2, ignored: 2 });
  expect(world.shared["file-tree.filters"]).toBeUndefined();
  // Toggled to the old default (both shown): that is now this pane's choice.
  view.key({ key: "H" }, cx);
  view.key({ key: "I" }, cx);
  expect(world.shared["file-tree.filters"]).toEqual({ s1: { hidden: true, ignored: true } });
  expect(pane({ path: "/repo", slot: "s1" }).filters).toEqual({ hidden: true, ignored: true });
  expect(pane({ path: "/repo", slot: "s2" }).filters).toEqual({ hidden: false, ignored: false });
});

test("/ filters through the index: hits under folders, enter opens beside the pane, a folder shows in the tree", () => run(function* () {
  world.spaces = [{ active: true, tabs: [{ id: "t1", active: true }] }];
  world.panes = [{ pane: "p1", tab: "t1", terminal: "x" }, { pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  world.shared = {};
  const asked: string[] = [];
  world.find = (root, q) => { asked.push(`${root}:${q}`); return { files: [{ path: "src/main.rs", ranges: [[4, 8]], git: null }, { path: ".github/main.yml", ranges: [[8, 12]] }], scanning: false }; };
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.filters = { hidden: false, ignored: true };
  view.key({ key: "/", key_char: "/", modifiers: {} }, cx);
  view.render();
  yield* flush;
  expect(view.typing).toBe(true);
  // Typing j goes to the filter, not the tree.
  view.key({ key: "j" }, cx);
  view.input.set_value("main");
  view.input.fire("change");
  yield* settle;
  expect(asked).toEqual(["/repo:main"]);
  expect(view.shown().map((r: any) => r.path)).toEqual(["src", "src/main.rs"]);
  expect(view.sel).toBe("src/main.rs");
  commands.length = 0;
  view.input.fire("submit");
  expect(commands).toEqual([["editor.open", { path: "/repo/src/main.rs", pane: "pf" }]]);
  // Esc clears the filter; the tree is back.
  view.key({ key: "escape" }, cx);
  expect(view.query).toBe("");
  expect(view.shown().map((r: any) => r.path)).toEqual(["src", "target", "README.md"]);
  // Enter on a hit's folder shows it in the tree.
  view.query = "main"; view.search(cx); yield* settle;
  view.typing = false;
  view.sel = "src";
  view.key({ key: "enter" }, cx);
  expect(view.query).toBe("");
  expect(view.folders.has("src")).toBe(true);
  expect(view.want).toBe("src");
}));

// What GPUI's macOS keystroke carries for / and ?: on a US layout / is its
// own key and ? is shift-/; on a German one / is shift-7 and ? shift-ß. A
// shifted key that types punctuation arrives as that character with shift
// cleared (gpui-pre-macos events.rs); the last shape covers a layout that
// reports the key's own name with the typed character beside it.
const SLASH = {
  us: { key: "/", key_char: "/", modifiers: { shift: false } },
  de: { key: "/", key_char: "/", modifiers: { shift: false } },
  named: { key: "7", key_char: "/", modifiers: { shift: true } },
};
const QUESTION = {
  us: { key: "?", key_char: "?", modifiers: { shift: false } },
  de: { key: "?", key_char: "?", modifiers: { shift: false } },
  named: { key: "ß", key_char: "?", modifiers: { shift: true } },
};

for (const [layout, slash] of Object.entries(SLASH)) {
  test(`/ (${layout}) draws the filter, gives it the keyboard on the next frame, and typing goes to it`, () => run(function* () {
    world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
    world.shared = {};
    const view = pane({ path: "/repo", slot: "s1" }, TREE);
    view.render();
    expect(view.input.drawn).toBe(false);
    let stopped = 0;
    const kcx = { ...cx, stop_propagation() { stopped++; } };
    view.key(slash, kcx);
    // Not drawn yet, so not focused yet: the old way (focus at once) never took.
    expect([view.finding, view.typing, view.input.focused]).toEqual([true, false, false]);
    view.render();
    yield* flush;
    expect([view.input.focused, view.typing]).toEqual([true, true]);
    // Letters, digits and a German ö go on to the input: the pane doesn't stop them.
    stopped = 0;
    for (const k of ["j", "k", "q", "d", "7", "ö", "H"]) view.key({ key: k, key_char: k, modifiers: {} }, kcx);
    view.key(slash, kcx);
    expect(stopped).toBe(0);
    view.input.set_value("main"); view.input.fire("change");
    expect(view.query).toBe("main");
    // esc clears and ends it; the input is no longer drawn.
    view.key({ key: "escape", modifiers: {} }, kcx);
    expect([view.query, view.finding]).toEqual(["", false]);
  }));
}

test("a click on the filter line draws the input and focuses it, in the panel and in a pane of its own, with the preview split on", () => run(function* () {
  for (const props of [{ slot: "s1" }, { path: "/repo", slot: "s2" }]) {
    world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props }];
    world.shared = props.path ? { "file-tree.look": { s2: { on: true } } } : {};
    const view = pane(props, TREE);
    const find = walk(view.render(cx)).find((e: any) => e.calls.some(([k, a]: [string, any]) => k === "id" && a?.[0] === "nf-find"));
    const down = find.calls.find(([k]: [string]) => k === "on_mouse_down");
    down[1][1]({}, cx);
    view.render(cx);
    yield* flush;
    expect([view.input.focused, view.typing]).toEqual([true, true]);
  }
}));

for (const [layout, q] of Object.entries(QUESTION)) {
  test(`? (${layout}) opens and closes the keys overview, not the filter`, () => {
    const view = pane({ path: "/repo", slot: "s1" }, TREE);
    view.key(q, cx);
    expect([view.keysShown, view.finding]).toEqual([true, false]);
    view.key(q, cx);
    expect(view.keysShown).toBe(false);
  });
}

test("where the index can't go (another machine), the search covers the folders listed so far", () => run(function* () {
  world.find = () => { throw new Error("not here"); };
  const view = pane({ folder: "/repo", on: "box" }, TREE);
  view.query = "mrs";
  view.search(cx);
  yield* settle;
  expect(view.shown().map((r: any) => r.path)).toEqual(["src", "src/main.rs"]);
  expect(view.note).toContain("listed so far");
  // Home has no index either: the same fallback.
  const local = pane({ folder: "/home/me" }, TREE);
  local.query = "readme"; local.search(cx); yield* settle;
  expect(local.shown().map((r: any) => r.path)).toEqual(["README.md"]);
}));

test("v opens Neovim beside; o a folder in a new files pane; y copies; q and esc close only a pane of its own", () => {
  world.spaces = [{ active: true, tabs: [{ id: "t1", active: true }] }];
  world.panes = [{ pane: "p1", tab: "t1", terminal: "x" }, { pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  commands.length = 0;
  view.sel = "src";
  view.key({ key: "v" }, cx);
  view.key({ key: "o" }, cx);
  view.key({ key: "y" }, cx);
  view.sel = "README.md";
  view.key({ key: "v" }, cx);
  view.key({ key: "q" }, cx);
  expect(commands).toEqual([
    ["terminal.open", { argv: ["nvim", "."], folder: "/repo/src", place: "auto", pane: "pf" }],
    ["files.open", { path: "/repo/src", pane: "pf" }],
    ["terminal.open", { argv: ["nvim", "/repo/README.md"], folder: "/repo", place: "auto", pane: "pf" }],
    ["pane.close", { pane: "pf" }],
  ]);
  expect(clipboard.at(-1)).toBe("/repo/src");
  // The panel (no path of its own): esc hands the keyboard back to the pane it
  // came from, q closes it (the keyboard back there too); Neovim opens to its left.
  world.panes = [{ pane: "p1", tab: "t1", terminal: "x" }, { pane: "pp", tab: "t1", mod: "file-tree", props: { folder: "/repo" } }];
  world.shared = { "file-tree.from": "p1" };
  world.focused = { pane: "pp" };
  const panel = pane({ folder: "/repo" }, TREE);
  commands.length = 0;
  panel.key({ key: "escape" }, cx);
  panel.sel = "README.md";
  panel.key({ key: "v" }, cx);
  panel.sel = "src";
  panel.key({ key: "o" }, cx);
  panel.key({ key: "q" }, cx);
  expect(commands).toEqual([
    ["pane.focus", { pane: "p1" }],
    ["terminal.open", { argv: ["nvim", "/repo/README.md"], folder: "/repo", place: "left", pane: "pp" }],
    ["files.open", { path: "/repo/src", pane: "p1" }],
    ["pane.close", { pane: "pp" }],
    ["pane.focus", { pane: "p1" }],
  ]);
  // Without a pane to go back to: the pane to its left.
  world.shared = {};
  commands.length = 0;
  panel.key({ key: "escape" }, cx);
  expect(commands).toEqual([["pane.go", { direction: "left" }]]);
  world.focused = null;
});

test("the right-click menu runs by key or enter; it opens under the pointer and draws Open in Neovim", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.openMenu({ path: "README.md", name: "README.md", dir: false }, cx, { x: 30, y: 90 });
  expect(view.menu.at).toEqual({ x: 30, y: 90 });
  const labels = walk(view.render()).flatMap((e: any) => e.nodes).filter((n: any) => typeof n === "string");
  expect(labels).toContain("Open in Neovim");
  commands.length = 0;
  view.key({ key: "v" }, cx);
  expect(view.menu).toBeNull();
  expect(commands).toEqual([["terminal.open", { argv: ["nvim", "/repo/README.md"], folder: "/repo", place: "auto", pane: "pf" }]]);
  view.openMenu({ path: "src", name: "src", dir: true }, cx);
  view.key({ key: "j" }, cx);
  view.key({ key: "enter" }, cx);
  expect(commands.at(-1)).toEqual(["files.open", { path: "/repo/src", pane: "pf" }]);
  // On empty space: the root's menu, without fold and root.
  view.openMenu({ path: "", name: "/repo", dir: true }, cx);
  expect(view.menu.items.map((x: any) => x.act)).toEqual(["pane", "edit", "nvim", "new-file", "new-folder", "copy", "copy-rel", "reveal", "look", "close"]);
});

test("the header shows both filters, the search hint and a close button in a pane of its own", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  world.shared = {};
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.filters = { hidden: false, ignored: true };
  const els = walk(view.render());
  const text = els.flatMap((e: any) => e.nodes).filter((n: any) => typeof n === "string");
  // 400 px: a labelled "+ file" before the long labels ("+ folder" needs more).
  expect(text).toEqual(expect.arrayContaining([".*", "ign", "+", "file", "filter files", "/", "2"]));
  expect(text).not.toContain("folder");
  view.size = { width: 560, height: 600 };
  expect(walk(view.render()).flatMap((e: any) => e.nodes)).toEqual(expect.arrayContaining(["dotfiles", "ignored", "file", "folder"]));
  const svgs = els.filter((e: any) => e.kind === "svg").map((e: any) => e.arg);
  expect(svgs).toEqual(expect.arrayContaining(["mods/file-tree/eye-off.svg", "mods/workspace-chrome/eye.svg", "mods/workspace-chrome/x.svg", "mods/workspace-chrome/search.svg"]));
  // It names its folder in the pane header, and tells files.open where it's rooted.
  expect(world.shared["file-tree.titles"]).toEqual({ s1: "repo" });
  expect(world.shared["file-tree.paths"]).toEqual({ s1: "/repo" });
  const panel = pane({ folder: "/repo" }, TREE);
  expect(walk(panel.render()).filter((e: any) => e.kind === "svg").map((e: any) => e.arg)).not.toContain("mods/workspace-chrome/x.svg");
});

test("the panel toggle leaves files panes of their own alone", () => {
  const src = readFileSync(new URL("../defaults/mods/nocturne/files.ts", import.meta.url), "utf8");
  expect(src).toContain('p.mod === MOD && p.tab === tab && !(isFilesProps(p.props) && (p.props.path ?? "") !== "")');
});

// ---- the keyboard, the folders visited, narrow widths

test("a copy opened as the focused pane takes the keyboard, with a row picked; pane.go and cmd-e's take-panel give it too", () => run(function* () {
  world.spaces = [{ active: true, tabs: [{ id: "t1", active: true }] }];
  world.panes = [{ pane: "p1", tab: "t1", terminal: "x" }, { pane: "pp", tab: "t1", mod: "file-tree", props: { folder: "/repo", slot: "s9" } }];
  world.focused = { pane: "pp" };
  let focusedHandle = 0;
  const own = { ...cx, focus_handle: () => ({ focus() { focusedHandle++; }, is_focused: () => false }) };
  const view: any = new Files();
  view.refresh = () => {};
  world.props = { folder: "/repo", slot: "s9" };
  view.init.call(view, world.props, own);
  for (const [k, list] of Object.entries(TREE)) view.entries.set(k, list.map(([name, dir]) => ({ name, dir })));
  yield* flush;
  expect(focusedHandle).toBe(3);
  expect(view.sel).toBe("src");
  // Not the focused pane (a restart with the keyboard elsewhere): it leaves the keyboard be.
  world.focused = { pane: "p1" };
  focusedHandle = 0;
  const other: any = new Files();
  other.refresh = () => {};
  other.init.call(other, world.props, own);
  yield* flush;
  expect(focusedHandle).toBe(0);
  world.focused = null;
}));

test("cmd-e: opens the panel, moves the keyboard into an open one, closes it from inside, back where it came from", () => {
  const files = load("nocturne/files.ts", folders);
  world.spaces = [{ active: true, tabs: [{ id: "t1", active: true }], folder: "/repo" }];
  world.panes = [{ pane: "p1", tab: "t1", terminal: "x", cwd: "/repo" }];
  world.focused = { pane: "p1", cwd: "/repo" };
  world.shared = {};
  commands.length = 0;
  files.focusFiles();
  expect(commands[0][0]).toBe("pane.split");
  expect(world.shared["file-tree.from"]).toBe("p1");
  world.panes.push({ pane: "pp", tab: "t1", mod: "file-tree", props: { folder: "/repo", slot: "s1" } });
  commands.length = 0;
  files.focusFiles();
  expect(commands).toEqual([["pane.focus", { pane: "pp" }], ["file-tree.take-panel", undefined]]);
  world.focused = { pane: "pp" };
  commands.length = 0;
  files.focusFiles();
  expect(commands).toEqual([["pane.close", { pane: "pp" }], ["pane.focus", { pane: "p1" }]]);
  // The tab strip's button and the palette still just toggle.
  commands.length = 0;
  world.focused = { pane: "p1" };
  files.toggleFiles();
  expect(commands).toEqual([["pane.close", { pane: "pp" }]]);
  world.focused = null;
});

test("back and forward walk the folders the tree was rooted at; back with none goes up", () => {
  const { navGo, navBack, navForward, newNav } = logic;
  let nav = newNav(), root = "/repo";
  const step = (s: any) => { nav = s.nav; root = s.to; };
  step(navGo(nav, root, "/repo/src"));
  step(navGo(nav, root, "/repo/src/app"));
  expect(navGo(nav, root, root)).toBeNull();
  step(navBack(nav, root));
  expect(root).toBe("/repo/src");
  step(navBack(nav, root));
  expect(root).toBe("/repo");
  step(navForward(nav, root));
  expect(root).toBe("/repo/src");
  // Going somewhere new drops what was ahead.
  step(navGo(nav, root, "/repo/docs"));
  expect(navForward(nav, root)).toBeNull();
  // With nothing behind, back is up a folder, and forward returns.
  nav = newNav(); root = "/repo/src";
  step(navBack(nav, root));
  expect(root).toBe("/repo");
  step(navForward(nav, root));
  expect(root).toBe("/repo/src");
  expect(navBack(newNav(), "/")).toBeNull();
});

test("the pane's keys: [ ] and alt-arrows go back and forward, - and . are remembered", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.sel = "src";
  view.key({ key: "." }, cx);
  expect(view.root).toBe("/repo/src");
  view.key({ key: "[" }, cx);
  expect(view.root).toBe("/repo");
  expect(view.pendingSel).toBe("/repo/src");
  view.key({ key: "]" }, cx);
  expect(view.root).toBe("/repo/src");
  view.key({ key: "left", modifiers: { alt: true } }, cx);
  expect(view.root).toBe("/repo");
  view.key({ key: "right", modifiers: { alt: true } }, cx);
  expect(view.root).toBe("/repo/src");
  view.key({ key: "-" }, cx);
  expect(view.root).toBe("/repo");
  view.key({ key: "o", modifiers: { control: true } }, cx);
  expect(view.root).toBe("/repo/src");
  view.key({ key: "i", modifiers: { control: true } }, cx);
  expect(view.root).toBe("/repo");
});

test("p opens a file in its viewer; the whole tree can be walked by keys", () => {
  world.spaces = [{ active: true, tabs: [{ id: "t1", active: true }] }];
  world.panes = [{ pane: "p1", tab: "t1", terminal: "x" }, { pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  const view = pane({ path: "/repo", slot: "s1" }, { ...TREE, "": [...TREE[""], ["shot.png", false]] });
  commands.length = 0;
  for (const k of ["j", "l", "j", "j", "h", "h", "G", "p", "g", "g"]) view.key({ key: k }, cx);
  expect(view.folders.has("src")).toBe(false);
  expect(commands).toEqual([["preview.open", { path: "/repo/shot.png", pane: "pf" }]]);
  expect(view.sel).toBe("src");
});

test("the header fits every width from the narrowest panel up: nothing overlaps, labels shorten first", () => {
  const { lensFit, toolbarFit, CH } = logic;
  const cut = { hidden: 12, ignored: 3 };
  let last = "";
  for (let w = 140; w <= 900; w += 2) {
    const fit = lensFit(w, { cut, count: 120 });
    // Its estimate fits the width (CH px a character at size 11).
    const chip = (label: string, n: number) => 8 + 11 + (label ? 4 + label.length * CH : 0) + (fit.cuts && n ? 4 + String(n).length * CH : 0);
    const find = CH + (fit.find ? 5 + fit.find.length * CH : 0);
    const adds = ({ both: ["+ file", "+ folder"], file: ["+ file"], plus: ["+"] } as any)[fit.add].map((l: string) => 8 + l.length * CH);
    const parts = [11, find, chip(fit.labels[0], cut.hidden), chip(fit.labels[1], cut.ignored), ...adds, ...(fit.count ? [3 * CH] : [])];
    expect(16 + parts.reduce((a: number, b: number) => a + b, 0) + 6 * (parts.length - 1)).toBeLessThanOrEqual(w);
    last = fit.chips;
  }
  expect(last).toBe("full");
  // The panel's 280 px (the screenshot's overlap): short labels, the whole placeholder or most of it.
  expect(lensFit(280, { cut }).chips).toBe("short");
  expect(lensFit(420, {}).labels).toEqual(["dotfiles", "ignored"]);
  // "+ file" stays labelled in the 280 px panel; "+ folder" goes first, then the word.
  expect(lensFit(280, { cut }).add).toBe("file");
  expect(lensFit(500, {}).add).toBe("both");
  expect(lensFit(150, { cut }).add).toBe("plus");
  expect(lensFit(150, { cut }).chips).toBe("icon");
  // The toolbar drops its extras before the name gets too small.
  const narrow = toolbarFit(160, { branch: "main", changed: 3, name: "fireflies" });
  expect(narrow).toEqual({ close: false, changed: true, look: false, edit: false, branch: false, eyebrow: false, path: false, name: 56 });
  expect(toolbarFit(280, { branch: "main", changed: 0, name: "fireflies" })).toMatchObject({ edit: true, branch: true });
  expect(toolbarFit(600, { branch: "main", changed: 3, name: "fireflies", alone: true })).toEqual({ close: true, changed: true, look: true, edit: true, branch: true, eyebrow: true, path: true, name: 56 });
  // A pane squeezed to ~110 px keeps some of its name; its close button (the pane header has one) goes first.
  const tight = toolbarFit(110, { alone: true, name: "defaults" });
  expect(tight.close).toBe(false);
  expect(tight.name).toBeGreaterThanOrEqual(3 * CH);
});

test("drawn at 280 px with filters on, the header has no long labels; at 120 only the eyes", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { folder: "/repo", slot: "s1" } }];
  const view = pane({ folder: "/repo", slot: "s1" }, TREE);
  view.filters = { hidden: false, ignored: true };
  const words = () => walk(view.render()).flatMap((e: any) => e.nodes).filter((n: any) => typeof n === "string");
  view.size = { width: 280, height: 600 };
  expect(words()).not.toContain("dotfiles");
  expect(words()).toEqual(expect.arrayContaining([".*", "ign", "‹", "›"]));
  view.size = { width: 120, height: 600 };
  const narrow = words();
  expect(narrow).not.toContain(".*");
  expect(narrow).not.toContain("edit");
});

test("Fireflies' cleanup call when the pane goes closes nothing more (it used to close the pane a second time: 'no pane' toast)", () => {
  // Fireflies calls close() on the copy while its last panes() still lists the pane.
  world.spaces = [{ active: true, tabs: [{ id: "t1", active: true }] }];
  world.shared = { "file-tree.from": "p1" };
  world.focused = { pane: "pp" };
  world.panes = [{ pane: "p1", tab: "t1", terminal: "x" }, { pane: "pp", tab: "t1", mod: "file-tree", props: { folder: "/repo" } }];
  const panel = pane({ folder: "/repo" }, TREE);
  world.panes.push({ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } });
  const own = pane({ path: "/repo", slot: "s1" }, TREE);
  commands.length = 0;
  panel.close?.(cx);
  own.close?.(cx);
  expect(commands).toEqual([]);
  // q still closes it, once.
  own.key({ key: "q" }, cx);
  expect(commands).toEqual([["pane.close", { pane: "pf" }]]);
  world.focused = null;
});

test("? shows the keys over the files (? keys the filter line's last item), ? or esc hides them; / still filters", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  world.shared = {};
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  const texts = (el: any): string[] => typeof el === "string" ? [el] : el && typeof el === "object" && "nodes" in el ? el.nodes.flatMap(texts) : [];
  // The filter line ends with "? keys" (keyhelp.ts).
  expect(texts(view.lens(world.props, 400, 0)).slice(-2)).toEqual(["?", "keys"]);
  const q = { key: "/", key_char: "?", modifiers: { shift: true } };
  view.key(q, cx);
  expect(view.keysShown).toBe(true);
  expect(view.typing).toBeFalsy();
  const strip = texts(view.keysStrip(world.props));
  expect(strip.slice(-2)).toEqual(["?", "keys"]);
  expect(strip).toEqual(expect.arrayContaining(["j k  ↑ ↓", "/", "q"]));
  expect(texts(view.render())).toEqual(expect.arrayContaining(["?", "keys"]));
  view.key(q, cx);
  expect(view.keysShown).toBe(false);
  view.key(q, cx);
  commands.length = 0;
  view.key({ key: "escape" }, cx);
  expect(view.keysShown).toBe(false);
  expect(commands).toEqual([]); // esc hid the keys; it didn't close the pane
});

// ---- file operations: real ones, in a folder made for each test

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as pjoin } from "node:path";
import { spawnReply } from "./file-tree-host.ts";

const exists = (p: string) => existsSync(p);
/** The programs the pane ran (file-tree-host.ts records each). */
const execs = world.execs;

/** A temp folder: `root` (the tree), `Trash` and `bin/trash`, a stand-in for
 *  macOS's (the probe names it): it moves what it's given into `Trash`. Programs run for real. */
function sandbox(trash = true) {
  const dir = mkdtempSync(pjoin(tmpdir(), "nf-ops-"));
  const root = pjoin(dir, "root");
  mkdirSync(pjoin(root, "src", "sub"), { recursive: true });
  mkdirSync(pjoin(root, "docs"));
  mkdirSync(pjoin(dir, "Trash"));
  mkdirSync(pjoin(dir, "bin"));
  writeFileSync(pjoin(root, "src", "main.rs"), "fn main() {}\n");
  writeFileSync(pjoin(root, "src", "sub", "deep.rs"), "deep\n");
  writeFileSync(pjoin(root, "docs", "guide.txt"), "guide\n");
  writeFileSync(pjoin(root, "README.md"), "# readme\n");
  const tool = pjoin(dir, "bin", "trash");
  writeFileSync(tool, `#!/bin/sh\nfor p in "$@"; do mv "$p" "${pjoin(dir, "Trash")}/" || exit 1; done\n`);
  chmodSync(tool, 0o755);
  world.exec = (cmd, args = [], o = {}) => {
    if (args[2] === "files-trash-probe") return { code: 0, stdout: trash ? `${tool}\n` : "\n", stderr: "" };
    return spawnReply(cmd, args, { cwd: o.cwd ?? dir });
  };
  execs.length = 0;
  return { dir, root, trashDir: pjoin(dir, "Trash"), done: () => { chmodSync(dir, 0o755); rmSync(dir, { recursive: true, force: true }); world.exec = noExec; } };
}

/** A pane on `root` that lists the real folder (the folder watch left out), once it's read. */
function* realPane(root: string, extra: any = {}) {
  world.spaces = [{ active: true, tabs: [{ id: "t1", active: true }] }];
  world.panes = [{ pane: "p1", tab: "t1", terminal: "x" }, { pane: "pf", tab: "t1", mod: "file-tree", props: { path: root, slot: "s1", ...extra } }];
  world.shared = {};
  world.props = { path: root, slot: "s1", ...extra };
  const view: any = new Files();
  view.watch = () => {};
  view.init.call(view, world.props, cx);
  yield* settle;
  view.render();
  return view;
}
const paths = (view: any) => view.shown().map((r: any) => r.path);
const row = (view: any, p: string) => view.shown().find((r: any) => r.path === p);
/** Types a name into the open input and presses enter; the tree listed again and drawn. */
function* name(view: any, text: string) {
  view.nameInput.set_value(text);
  view.nameInput.fire("change");
  view.nameInput.fire("submit");
  yield* settle;
  view.render();
}
const words = (el: any): string[] => typeof el === "string" ? [el] : el && typeof el === "object" && "nodes" in el ? el.nodes.flatMap(words) : [];

test("names: paths resolve from the folder, a trailing / makes a folder, . and .. aren't names", () => {
  const { resolveName, renameTarget, stemRange, moveRefusal, relTo, join } = logic;
  expect(resolveName("/r/src", "a/b.rs")).toEqual({ abs: "/r/src/a/b.rs", folder: false });
  expect(resolveName("/r/src", "lib/")).toEqual({ abs: "/r/src/lib", folder: true });
  expect(resolveName("/r/src", "../x")).toEqual({ abs: "/r/x", folder: false });
  expect(resolveName("/r/src", "/etc/y")).toEqual({ abs: "/etc/y", folder: false });
  expect(resolveName("/r", "~/n", "/home/me")).toEqual({ abs: "/home/me/n", folder: false });
  expect(resolveName("/r", "~/n", null).error).toContain("~");
  for (const bad of ["", "  ", ".", "..", "a/..", "/"]) expect(resolveName("/r", bad).error).toBeTruthy();
  expect(resolveName("/r", "-dash 'q' \"ü\".txt").abs).toBe("/r/-dash 'q' \"ü\".txt");
  expect(renameTarget("/r/src/main.rs", "lib.rs")).toEqual({ abs: "/r/src/lib.rs" });
  expect(renameTarget("/r/src/main.rs", "../docs/")).toEqual({ abs: "/r/docs/main.rs" });
  expect(stemRange("main.rs")).toEqual({ start: 0, end: 4 });
  expect(stemRange("a.tar.gz")).toEqual({ start: 0, end: 5 });
  expect(stemRange(".env")).toEqual({ start: 0, end: 4 });
  expect(stemRange("Makefile")).toEqual({ start: 0, end: 8 });
  expect(stemRange("my.folder", true)).toEqual({ start: 0, end: 9 });
  expect(moveRefusal("/r", "/x/r", "/r")).toContain("root");
  expect(moveRefusal("/r/src", "/r/src/sub/src", "/r")).toContain("into itself");
  expect(moveRefusal("/r/src", "/r/src", "/r")).toContain("already");
  expect(moveRefusal("/r/src", "/r/srcs", "/r")).toBeNull();
  expect([relTo("/r", "/r/a/b"), relTo("/r", "/r"), relTo("/r", "/rx"), relTo("/", "/etc")]).toEqual(["a/b", "", null, "etc"]);
  expect(join("/", "etc")).toBe("/etc");
});

test("the rest of the operations' logic: the neighbour after a delete, unfolded folders after a move, errors in a line", () => {
  const { neighbour, movedFolders, cleanError, deleteQuestion } = logic;
  const rows = ["src", "src/a", "src/b", "docs", "z"].map((path) => ({ path }));
  expect(neighbour(rows, "src")).toBe("docs");
  expect(neighbour(rows, "src/b")).toBe("docs");
  expect(neighbour(rows, "z")).toBe("docs");
  expect([...movedFolders(new Set(["src", "src/sub", "docs"]), "src", "lib/src")]).toEqual(["lib/src", "lib/src/sub", "docs"]);
  expect([...movedFolders(new Set(["src", "src/sub", "docs"]), "src", null)]).toEqual(["docs"]);
  expect(cleanError(`2026-11-11 trash[1:2] # Error attempting to move /x/f to the trash folder, Error Domain=NSCocoaErrorDomain Code=513 "“f” couldn’t be moved to the trash because you don’t have permission to access it." UserInfo={NSURL=file:///x/f}`))
    .toBe("“f” couldn’t be moved to the trash because you don’t have permission to access it.");
  expect(cleanError("mv: rename /a to /b: Permission denied\n")).toBe("mv: rename /a to /b: Permission denied");
  expect(deleteQuestion("src", true, true)).toBe("Move “src/” and everything in it to the Trash?");
  expect(deleteQuestion("a.rs", false, false)).toBe("Delete “a.rs” permanently?");
});

test("w and the menu's Open in a web pane show an HTML file in the web pane: the shown tab's (a new front tab), else a new one beside the files pane", () => {
  const { menuItems, isHtml, fileUrl, webOpen } = logic;
  expect([isHtml("index.html"), isHtml("a/B.HTM"), isHtml("x.htmlx"), isHtml("notes.md")]).toEqual([true, true, false, false]);
  expect(fileUrl("/repo/my site/index.html")).toBe("file:///repo/my%20site/index.html");
  expect(fileUrl("/r/#1/ä.html")).toBe("file:///r/%231/%C3%A4.html");
  // The menu: right under Open, w its key; not for other files, folders, or another machine's.
  const acts = (row: any, o: any = {}) => menuItems(row, o).map((x: any) => `${x.key}:${x.act}`);
  expect(acts({ path: "site/index.html", dir: false }).slice(0, 3)).toEqual(["enter:open", "w:web", "e:other"]);
  expect(acts({ path: "a.rs", dir: false })).not.toContain("w:web");
  expect(acts({ path: "site.html", dir: true })).not.toContain("w:web");
  expect(acts({ path: "index.html", dir: false }, { web: false })).not.toContain("w:web");
  // Where it goes.
  expect(webOpen("file:///a.html", { browsers: [{ pane: "pb", props: { slot: "w1" } }], from: "pf", slot: "new" }))
    .toEqual(['browser.open:{"url":"file:///a.html","slot":"w1"}']);
  expect(webOpen("file:///a.html", { browsers: [], from: "pf", slot: "new" }))
    .toEqual(["pane.split", { direction: "auto", pane: "pf", mod: "browser", props: { url: "file:///a.html", slot: "new" } }]);

  const tree = { "": [["site", true], ["README.md", false]], site: [["index.html", false], ["style.css", false]] } as any;
  world.spaces = [{ active: true, tabs: [{ id: "t1", active: true }] }];
  // No web pane in the tab: one beside this files pane.
  world.panes = [{ pane: "p1", tab: "t1", terminal: "x" }, { pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  const view = pane({ path: "/repo", slot: "s1" }, tree);
  view.folders.add("site");
  view.sel = "site/index.html";
  commands.length = 0;
  view.key({ key: "w", key_char: "w", modifiers: {} }, cx);
  expect(commands).toHaveLength(1);
  expect(commands[0][0]).toBe("pane.split");
  expect(commands[0][1]).toMatchObject({ direction: "auto", pane: "pf", mod: "browser", props: { url: "file:///repo/site/index.html" } });
  expect(typeof commands[0][1].props.slot).toBe("string");
  // A web pane in the shown tab (another tab's doesn't count): a new tab in it.
  world.panes.push({ pane: "pw", tab: "t2", mod: "browser", props: { slot: "other" } }, { pane: "pb", tab: "t1", mod: "browser", props: { slot: "w1" } });
  commands.length = 0;
  view.openMenu(view.shown().find((r: any) => r.path === "site/index.html"), cx);
  view.menuKey({ key: "w", modifiers: {} }, cx);
  expect(commands).toEqual([['browser.open:{"url":"file:///repo/site/index.html","slot":"w1"}', undefined]]);
  // Enter still opens it as before (not the web pane); w on a stylesheet says why not.
  commands.length = 0;
  view.sel = "site/style.css";
  view.key({ key: "w", key_char: "w", modifiers: {} }, cx);
  expect(commands).toEqual([]);
  expect(view.msg?.text).toContain("HTML");
});

const byId = (root: any, id: string) => walk(root).find((e: any) => e.calls.some(([k, a]: [string, any[]]) => k === "id" && a?.[0] === id));
const clickOn = (el: any) => el.calls.find(([k]: [string]) => k === "on_click")[1][0]({}, cx);
const ringed = (el: any) => walk(el).some((e: any) => e !== el && e.calls.some(([k, a]: [string, any[]]) => k === "border_color" && a?.[0] === herdr.theme().accent));

test("+ file and + folder on the filter line start a's / A's name row: in the selected folder, beside a selected file, in the root with nothing selected", () => {
  for (const props of [{ folder: "/repo" }, { path: "/repo", slot: "s1" }]) {
    world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props }];
    const view = pane(props, TREE);
    view.size = { width: 560, height: 600 };
    view.folders.add("src");
    // Nothing selected: the root.
    clickOn(byId(view.render(), "nf-add-file"));
    expect(view.draft).toMatchObject({ kind: "file", dir: "", after: null });
    view.endDraft(cx);
    view.sel = "src";
    clickOn(byId(view.render(), "nf-add-folder"));
    expect(view.draft).toMatchObject({ kind: "folder", dir: "src", after: "src" });
    view.endDraft(cx);
    view.sel = "src/main.rs";
    clickOn(byId(view.render(), "nf-add-file"));
    expect(view.draft).toMatchObject({ kind: "file", dir: "src", after: "src/main.rs" });
    view.endDraft(cx);
  }
});

test("the 280 px panel keeps a labelled + file; at 150 a bare + that still makes a file", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { folder: "/repo" } }];
  const view = pane({ folder: "/repo" }, TREE);
  view.size = { width: 280, height: 600 };
  let el = view.render();
  expect(byId(el, "nf-add-file").nodes.flatMap((n: any) => n.nodes)).toEqual(["+", "file"]);
  expect(byId(el, "nf-add-folder")).toBeUndefined();
  view.size = { width: 150, height: 600 };
  el = view.render();
  expect(byId(el, "nf-add-file").nodes.flatMap((n: any) => n.nodes)).toEqual(["+"]);
  clickOn(byId(el, "nf-add-file"));
  expect(view.draft).toMatchObject({ kind: "file", dir: "" });
});

test("tab rings dotfiles, ignored, + file, + folder, ? in turn and then the list; shift-tab goes back; enter presses; esc and other keys leave", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  world.shared = {};
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.size = { width: 560, height: 600 };
  view.render();
  const tab = (shift = false) => view.key({ key: "tab", key_char: "\t", modifiers: { shift } }, cx);
  const seen: any[] = [];
  for (let i = 0; i < 6; i++) { tab(); seen.push(view.stop); }
  expect(seen).toEqual(["hidden", "ignored", "add-file", "add-folder", "keys", null]);
  tab(true);
  expect(view.stop).toBe("keys");
  tab(true); tab(true);
  expect(view.stop).toBe("add-file");
  // The ring is drawn on the stop, on no other chip.
  const el = view.render();
  expect([ringed(byId(el, "nf-add-file")), ringed(byId(el, "nf-add-folder")), ringed(byId(el, "nf-hidden"))]).toEqual([true, false, false]);
  view.key({ key: "enter", modifiers: {} }, cx);
  expect([view.draft?.kind, view.stop]).toEqual(["file", null]);
  view.key({ key: "escape", modifiers: {} }, cx);
  expect(view.draft).toBeNull();
  // enter on a switch flips it; space too.
  tab();
  view.key({ key: "enter", modifiers: {} }, cx);
  expect(view.filters.hidden).toBe(true);
  view.key({ key: "space", key_char: " ", modifiers: {} }, cx);
  expect(view.filters.hidden).toBe(false);
  // esc leaves the ring; the pane stays.
  view.key({ key: "escape", modifiers: {} }, cx);
  expect(view.stop).toBeNull();
  // Another key leaves it and does what it does in the list.
  tab();
  view.key({ key: "j", modifiers: {} }, cx);
  expect([view.stop, view.sel]).toEqual([null, "src"]);
  // A narrow pane has no + folder: the ring skips it.
  view.size = { width: 280, height: 600 };
  view.render();
  view.stop = "add-file";
  tab();
  expect(view.stop).toBe("keys");
});

test("an empty folder offers its first file: + new file starts the name row in the root", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { folder: "/empty" } }];
  const view = pane({ folder: "/empty" }, { "": [] });
  view.loading = false;
  const el = view.render();
  const add = byId(el, "nf-empty-add");
  expect(add.nodes.flatMap((n: any) => n.nodes)).toEqual(["+", "new file", "a"]);
  clickOn(add);
  expect(view.draft).toMatchObject({ kind: "file", dir: "" });
  // Still listing: no offer yet.
  view.endDraft(cx);
  view.loading = true;
  expect(byId(view.render(), "nf-empty-add")).toBeUndefined();
});

test("a: a new file in the selected folder, parents made for slashes, opened as enter would; from the menu beside a file", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    expect(paths(view)).toEqual(["docs", "src", "README.md"]);
    view.sel = "src";
    view.key({ key: "a" }, cx);
    yield* settle;
    expect(view.draft).toMatchObject({ kind: "file", dir: "src", after: "src" });
    // The input row sits first in the unfolded folder.
    const drawn = view.withDraft(view.shown()).map((r: any) => r.draft ? "<input>" : r.path);
    expect(drawn.slice(0, 4)).toEqual(["docs", "src", "<input>", "src/sub"]);
    expect(words(view.render())).toEqual(expect.arrayContaining(["New file in src/: end with / for a folder", "enter", "create", "esc", "cancel"]));
    // While it's open, the pane's keys go to the name: j doesn't move, q doesn't close.
    commands.length = 0;
    view.key({ key: "j" }, cx);
    view.key({ key: "q" }, cx);
    expect(commands).toEqual([]);
    yield* name(view, "new file.rs");
    expect(exists(pjoin(box.root, "src", "new file.rs"))).toBe(true);
    expect(view.draft).toBeNull();
    expect(view.sel).toBe("src/new file.rs");
    expect(commands).toEqual([["editor.open", { path: `${box.root}/src/new file.rs`, pane: "pf" }]]);
    // Slashes make the folders on the way; a new Markdown file opens to be written (its text, the preview beside).
    view.key({ key: "a" }, cx);
    yield* name(view, "notes/2026/plan.md");
    expect(exists(pjoin(box.root, "src", "notes", "2026", "plan.md"))).toBe(true);
    expect(view.folders.has("src/notes/2026")).toBe(true);
    expect(view.sel).toBe("src/notes/2026/plan.md");
    expect(commands.at(-1)).toEqual(["editor.open", { path: `${box.root}/src/notes/2026/plan.md`, pane: "pf" }]);
    // The menu on a file: beside it. A leading dash, quotes and unicode are a name like any other.
    view.mouse = { x: 10, y: 10 };
    view.openMenu(row(view, "README.md"), cx);
    expect(view.menu.items.find((x: any) => x.act === "new-file")).toMatchObject({ key: "a", label: "New file beside it" });
    view.key({ key: "a" }, cx);
    expect(view.draft).toMatchObject({ kind: "file", dir: "", after: "README.md" });
    yield* name(view, "-dash 'q' \"ü\".txt");
    expect(exists(pjoin(box.root, "-dash 'q' \"ü\".txt"))).toBe(true);
    expect(view.sel).toBe("-dash 'q' \"ü\".txt");
    // esc gives up: nothing made, the keyboard back on the tree.
    view.key({ key: "a" }, cx);
    view.nameInput.set_value("never.txt");
    view.key({ key: "escape" }, cx);
    expect(view.draft).toBeNull();
    expect(exists(pjoin(box.root, "never.txt"))).toBe(false);
  } finally { box.done(); }
}));

test("A: a new folder beside the selected file; from the menu in a folder and on the empty space (the root); a / ending a makes one too", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    view.toggle("src", cx); yield* settle; view.render();
    view.sel = "src/main.rs";
    view.key({ key: "a", modifiers: { shift: true } }, cx);
    expect(view.draft).toMatchObject({ kind: "folder", dir: "src" });
    yield* name(view, "lib");
    expect((statSync(pjoin(box.root, "src", "lib"))).isDirectory()).toBe(true);
    expect(view.sel).toBe("src/lib");
    // The menu on a folder that's folded: it unfolds, the folder goes in it.
    view.openMenu(row(view, "docs"), cx);
    expect(view.menu.items.find((x: any) => x.act === "new-folder")).toMatchObject({ key: "A", label: "New folder in it" });
    view.key({ key: "A" }, cx);
    yield* settle;
    expect(view.folders.has("docs")).toBe(true);
    yield* name(view, "img");
    expect((statSync(pjoin(box.root, "docs", "img"))).isDirectory()).toBe(true);
    expect(view.sel).toBe("docs/img");
    // The empty space's menu: new file and new folder in the root.
    view.openMenu({ path: "", name: box.root, dir: true }, cx);
    const acts = view.menu.items.map((x: any) => x.act);
    expect(acts).toEqual(expect.arrayContaining(["new-file", "new-folder"]));
    expect(acts).not.toEqual(expect.arrayContaining(["rename"]));
    view.act("new-folder", view.menu.row, cx);
    view.menu = null;
    expect(view.draft).toMatchObject({ kind: "folder", dir: "" });
    yield* name(view, "-out");
    expect((statSync(pjoin(box.root, "-out"))).isDirectory()).toBe(true);
    // a with a trailing /: a folder.
    view.sel = null;
    view.key({ key: "a" }, cx);
    yield* name(view, "made/");
    expect((statSync(pjoin(box.root, "made"))).isDirectory()).toBe(true);
    expect(view.sel).toBe("made");
  } finally { box.done(); }
}));

test("R: the name in the input, the stem selected; enter renames, the folder stays unfolded; a path moves it", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    view.toggle("src", cx); view.toggle("src/sub", cx); yield* settle; view.render();
    view.sel = "src/main.rs";
    view.key({ key: "R" }, cx);
    expect(view.draft).toMatchObject({ kind: "rename", path: "src/main.rs" });
    expect(view.nameInput.value()).toBe("main.rs");
    expect(view.nameInput.selected).toEqual({ start: 0, end: 4 });
    expect(words(view.render())).toEqual(expect.arrayContaining(["Rename “main.rs”: a path moves it", "rename"]));
    yield* name(view, "lib.rs");
    expect(readdirSync(pjoin(box.root, "src"))).toEqual(expect.arrayContaining(["lib.rs"]));
    expect(exists(pjoin(box.root, "src", "main.rs"))).toBe(false);
    expect(view.sel).toBe("src/lib.rs");
    // A folder from the menu (r with shift there too): unfolded folders under it stay unfolded.
    view.openMenu(row(view, "src"), cx);
    view.key({ key: "r", modifiers: { shift: true } }, cx);
    expect(view.nameInput.selected).toEqual({ start: 0, end: 3 });
    yield* name(view, "source");
    expect(exists(pjoin(box.root, "source", "sub", "deep.rs"))).toBe(true);
    expect([view.folders.has("source"), view.folders.has("source/sub"), view.folders.has("src")]).toEqual([true, true, false]);
    expect(view.sel).toBe("source");
    expect(paths(view)).toContain("source/sub/deep.rs");
    // A path in the name moves it: up a folder, and into a folder (a trailing /) keeping its name.
    view.sel = "source/lib.rs";
    view.key({ key: "R" }, cx);
    yield* name(view, "../top.rs");
    expect(exists(pjoin(box.root, "top.rs"))).toBe(true);
    expect(view.sel).toBe("top.rs");
    view.key({ key: "R" }, cx);
    yield* name(view, "docs/");
    expect(exists(pjoin(box.root, "docs", "top.rs"))).toBe(true);
    expect(view.sel).toBe("docs/top.rs");
    expect(view.folders.has("docs")).toBe(true);
    // The same name: nothing runs.
    execs.length = 0;
    view.key({ key: "R" }, cx);
    yield* name(view, "top.rs");
    expect(view.draft).toBeNull();
    expect(execs.filter((e) => e.args[2] === "files-op")).toEqual([]);
  } finally { box.done(); }
}));

test("x and P: cut a file, paste it in a folder; a folder by the menu; the cut row is marked, the cut used up", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    view.sel = "README.md";
    view.key({ key: "x" }, cx);
    expect(world.shared["file-tree.cut"]).toEqual({ on: null, items: [{ abs: `${box.root}/README.md`, dir: false, name: "README.md" }] });
    expect(words(view.render())).toContain("Cut “README.md”: P pastes it in the selected folder");
    expect(words(view.row(herdr.theme(), row(view, "README.md"), true))).toEqual(["README.md", "cut"]);
    view.sel = "docs";
    view.key({ key: "p", modifiers: { shift: true } }, cx);
    yield* settle; view.render();
    expect(exists(pjoin(box.root, "docs", "README.md"))).toBe(true);
    expect(exists(pjoin(box.root, "README.md"))).toBe(false);
    expect(view.sel).toBe("docs/README.md");
    expect(view.folders.has("docs")).toBe(true);
    expect(world.shared["file-tree.cut"]).toBeNull();
    // A folder, by the menu: cut, then paste beside a file in another folder (into that folder).
    view.openMenu(row(view, "docs"), cx);
    view.key({ key: "x" }, cx);
    view.toggle("src", cx); yield* settle; view.render();
    view.openMenu(row(view, "src/main.rs"), cx);
    expect(view.menu.items.find((x: any) => x.act === "paste")).toMatchObject({ key: "P", label: "Paste beside it" });
    view.key({ key: "P" }, cx);
    yield* settle; view.render();
    expect(exists(pjoin(box.root, "src", "docs", "guide.txt"))).toBe(true);
    expect(view.sel).toBe("src/docs");
    // Nothing cut: P says so.
    view.key({ key: "P" }, cx);
    expect(view.msg.text).toContain("Nothing is cut");
    // x again on the cut row uncuts it.
    view.sel = "src/main.rs";
    view.key({ key: "x" }, cx);
    view.key({ key: "x" }, cx);
    expect(world.shared["file-tree.cut"]).toBeNull();
  } finally { box.done(); }
}));

test("d: asks first, naming the item; y moves it to the Trash and the selection takes the next row; anything else keeps it", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    view.sel = "docs";
    view.key({ key: "d" }, cx);
    yield* settle;
    expect(view.ask).toMatchObject({ path: "docs", dir: true });
    expect(words(view.render())).toEqual(expect.arrayContaining(["Move “docs/” and everything in it to the Trash?", "y", "move to the Trash", "esc", "keep it"]));
    // Anything else cancels, and goes no further (j doesn't move).
    view.key({ key: "j" }, cx);
    expect(view.ask).toBeNull();
    expect(view.sel).toBe("docs");
    expect(exists(pjoin(box.root, "docs"))).toBe(true);
    view.key({ key: "d" }, cx); yield* settle;
    view.key({ key: "y" }, cx);
    yield* settle; view.render();
    expect(exists(pjoin(box.root, "docs"))).toBe(false);
    expect(exists(pjoin(box.trashDir, "docs", "guide.txt"))).toBe(true);
    expect(view.sel).toBe("src");
    expect(view.msg.text).toBe("Moved “docs” to the Trash");
    // A file by the menu, enter confirms; the last row: the one before takes the selection.
    view.openMenu(row(view, "README.md"), cx);
    view.key({ key: "d" }, cx);
    yield* settle;
    expect(words(view.render())).toContain("Move “README.md” to the Trash?");
    view.key({ key: "enter" }, cx);
    yield* settle; view.render();
    expect(exists(pjoin(box.trashDir, "README.md"))).toBe(true);
    expect(view.sel).toBe("src");
  } finally { box.done(); }
}));

test("d where the machine has no trash: the question says permanently, and it's gone", () => run(function* () {
  const box = sandbox(false);
  try {
    const view = yield* realPane(box.root);
    view.sel = "src";
    view.key({ key: "d" }, cx); yield* settle;
    expect(words(view.render())).toEqual(expect.arrayContaining(["Delete “src/” and everything in it permanently?", "delete"]));
    view.key({ key: "y" }, cx); yield* settle; view.render();
    expect(exists(pjoin(box.root, "src"))).toBe(false);
    expect(readdirSync(box.trashDir)).toEqual([]);
    expect(view.msg.text).toBe("Deleted “src”");
  } finally { box.done(); }
}));

test("refused: an existing target (nothing overwritten), the root, a folder into itself", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    // A new file over an existing one: said, the input stays open, the file untouched.
    view.sel = "README.md";
    view.key({ key: "a" }, cx);
    yield* name(view, "README.md");
    expect(view.msg.text).toBe("“README.md” already exists");
    expect(view.draft).not.toBeNull();
    expect(words(view.render())).toContain("“README.md” already exists");
    view.key({ key: "escape" }, cx);
    view.key({ key: "A" }, cx);
    yield* name(view, "src");
    expect(view.msg.text).toBe("“src” already exists");
    view.key({ key: "escape" }, cx);
    // A rename onto an existing file.
    view.sel = "README.md";
    view.key({ key: "R" }, cx);
    yield* name(view, "docs/guide.txt");
    expect(view.msg.text).toBe("“guide.txt” already exists");
    expect(readFileSync(pjoin(box.root, "docs", "guide.txt"), "utf8")).toBe("guide\n");
    expect(exists(pjoin(box.root, "README.md"))).toBe(true);
    view.key({ key: "escape" }, cx);
    // A paste where the name is taken.
    writeFileSync(pjoin(box.root, "docs", "README.md"), "other\n");
    view.sel = "README.md";
    view.key({ key: "x" }, cx);
    view.sel = "docs";
    view.key({ key: "P" }, cx);
    yield* settle;
    expect(view.msg.text).toBe("“README.md” already exists");
    expect(readFileSync(pjoin(box.root, "docs", "README.md"), "utf8")).toBe("other\n");
    expect(readFileSync(pjoin(box.root, "README.md"), "utf8")).toBe("# readme\n");
    // The root: no row, or the empty space's menu.
    view.sel = null;
    for (const k of ["R", "x", "d"]) {
      view.key({ key: k }, cx);
      yield* settle;
      expect(view.msg.text).toMatch(/root can't be (renamed|moved|deleted)/);
      expect(view.draft ?? view.ask).toBeNull();
    }
    // A folder into itself: pasted into its own subfolder, or renamed into it.
    view.toggle("src", cx); yield* settle; view.render();
    view.sel = "src";
    view.key({ key: "x" }, cx);
    view.sel = "src/sub";
    view.key({ key: "P" }, cx);
    expect(view.msg.text).toBe("A folder can't go into itself");
    view.sel = "src";
    view.key({ key: "R" }, cx);
    yield* name(view, "src/sub/");
    expect(view.msg.text).toBe("A folder can't go into itself");
    expect(exists(pjoin(box.root, "src", "sub", "deep.rs"))).toBe(true);
  } finally { box.done(); }
}));

test("a failed command shows its error and the tree as the disk has it: no permission, a vanished file", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    view.toggle("docs", cx); yield* settle; view.render();
    chmodSync(pjoin(box.root, "docs"), 0o555);
    view.sel = "docs/guide.txt";
    view.key({ key: "R" }, cx);
    yield* name(view, "renamed.txt");
    expect(view.msg.text).toContain("Permission denied");
    expect(view.msg.error).toBe(true);
    expect(view.draft).not.toBeNull();
    expect(exists(pjoin(box.root, "docs", "guide.txt"))).toBe(true);
    view.key({ key: "escape" }, cx);
    view.key({ key: "a" }, cx);
    yield* name(view, "new.txt");
    expect(view.msg.text).toContain("Permission denied");
    view.key({ key: "escape" }, cx);
    // The stand-in trash fails too.
    view.key({ key: "d" }, cx); yield* settle;
    view.key({ key: "y" }, cx); yield* settle; view.render();
    expect(view.msg.error).toBe(true);
    expect(exists(pjoin(box.root, "docs", "guide.txt"))).toBe(true);
    expect(paths(view)).toContain("docs/guide.txt");
    chmodSync(pjoin(box.root, "docs"), 0o755);
    // Gone behind the tree's back: said, and the tree drops it.
    rmSync(pjoin(box.root, "README.md"));
    view.sel = "README.md";
    view.key({ key: "R" }, cx);
    yield* name(view, "x.md");
    expect(view.msg.text).toBe("“x.md” isn't there anymore");
    expect(paths(view)).not.toContain("README.md");
  } finally { box.done(); }
}));

test("on another machine: every operation runs there, ~ isn't this Mac's home", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root, { on: "box" });
    view.sel = "src";
    view.key({ key: "a" }, cx);
    yield* name(view, "remote.txt");
    view.sel = "src/remote.txt";
    view.key({ key: "R" }, cx);
    yield* name(view, "moved.txt");
    view.key({ key: "x" }, cx);
    view.sel = "docs";
    view.key({ key: "P" }, cx); yield* settle; view.render();
    expect(view.sel).toBe("docs/moved.txt");
    view.key({ key: "d" }, cx); yield* settle;
    view.key({ key: "y" }, cx); yield* settle;
    const ops = execs.filter((e) => e.args[2] === "files-op" || e.args[2] === "files-trash-probe");
    expect(ops.map((e) => e.args[3] ?? "probe")).toEqual(["file", "move", "move", "probe", "delete"]);
    expect(ops.every((e) => e.on === "box")).toBe(true);
    expect(exists(pjoin(box.trashDir, "moved.txt"))).toBe(true);
    // A cut made here doesn't paste on this Mac's panes.
    expect(world.shared["file-tree.cut"]).toBeNull();
    view.sel = "README.md";
    view.key({ key: "x" }, cx);
    expect(world.shared["file-tree.cut"].on).toBe("box");
    view.on = null;
    view.key({ key: "P" }, cx);
    expect(view.msg.text).toBe("It was cut on another machine");
    view.on = "box";
    view.key({ key: "a" }, cx);
    yield* name(view, "~/x");
    expect(view.msg.text).toContain("~");
  } finally { box.done(); }
}));

test("? lists the new keys, each fitting the 280 px panel", () => {
  const { KEYS, CH } = logic;
  const flat = KEYS.map(([k, w]: string[]) => `${k} ${w}`);
  expect(flat).toEqual(expect.arrayContaining(["a A new file / folder", "R rename · move", "x P cut / paste", "d delete"]));
  for (const [k, w] of KEYS) expect(20 + (k.length + w.length) * CH + 4).toBeLessThanOrEqual(280);
});

test("from the search's hits: a rename ends the search and shows the result in the tree; a delete looks the hits up again", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    world.find = () => ({ files: [{ path: "src/main.rs", ranges: [[4, 8]] }, { path: "docs/guide.txt", ranges: [[5, 9]] }], scanning: false });
    view.query = "i"; view.search(cx); yield* settle;
    expect(paths(view)).toEqual(["src", "src/main.rs", "docs", "docs/guide.txt"]);
    view.typing = false;
    view.sel = "src/main.rs";
    view.key({ key: "R" }, cx);
    yield* name(view, "lib.rs");
    expect(view.query).toBe("");
    expect(view.sel).toBe("src/lib.rs");
    expect(view.folders.has("src")).toBe(true);
    let asked = 0;
    world.find = () => { asked++; return { files: [{ path: "docs/guide.txt", ranges: [[5, 9]] }], scanning: false }; };
    view.query = "i"; view.search(cx); yield* settle;
    view.typing = false;
    view.sel = "docs/guide.txt";
    view.key({ key: "d" }, cx); yield* settle;
    view.key({ key: "y" }, cx); yield* settle;
    expect(asked).toBe(2);
    expect(exists(pjoin(box.root, "docs", "guide.txt"))).toBe(false);
  } finally { box.done(); world.find = () => ({ files: [], scanning: false }); }
}));

// ---- several rows: marks, actions on a set, drag and drop, the changes record

const on = (el: any, name: string, button?: string) => el.calls.find(([k, a]: [string, any[]]) => k === name && (button == null || a[0] === button))?.[1].at(-1);
const listOf = (tree: any) => walk(tree).find((e: any) => e.calls.some(([k]: [string]) => k === "on_item_click"));
/** Drives the pane's own mouse handlers and the list's row click, as the app does. */
function mouse(view: any) {
  const tree = () => view.render(cx);
  const at = (i: number, x = 60) => ({ x, y: logic.TREE_TOP + i * logic.ROW_H + 11 });
  const index = (p: string) => (view.listed ?? view.shown()).findIndex((r: any) => r.path === p);
  return {
    /** A click on row `p` (down, up, the row's click), with modifiers. */
    click(p: string, modifiers: any = {}) {
      const t = tree();
      on(t, "on_mouse_down", "left")({ modifiers, local_position: at(index(p)) }, cx);
      on(t, "on_mouse_up", "left")({}, cx);
      on(listOf(t), "on_item_click")(p, cx);
    },
    down(p: string) { on(tree(), "on_mouse_down", "left")({ modifiers: {}, local_position: at(index(p)) }, cx); },
    /** The pointer to row `p` (or { y } in px), the button held. */
    move(to: string | { y: number; x?: number }) {
      const pos = typeof to === "string" ? at(index(to)) : { x: to.x ?? 60, y: to.y };
      on(tree(), "on_mouse_move")({ local_position: pos }, cx);
    },
    /** The release: on row `p` the row's click comes first (the app's order), then the pane's up. */
    up(p?: string) {
      const t = tree();
      if (p) on(listOf(t), "on_item_click")(p, cx);
      on(t, "on_mouse_up", "left")({}, cx);
    },
    leave() { on(tree(), "on_hover")(false, cx); },
  };
}
const changes = () => (world.shared["nocturne.files.changes"] ?? []).map((c: any) => [c.from, c.to]);

test("cmd-click adds and removes rows, shift-click marks a run; a plain click marks one row again; the hint line counts", () => {
  world.shared = {};
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.folders.add("src");
  const m = mouse(view);
  commands.length = 0;
  m.click("src/main.rs");
  expect([view.sel, view.marked.size]).toEqual(["src/main.rs", 0]);
  // cmd-click: the keyboard's row and the clicked one are marked; again: unmarked.
  m.click("README.md", { platform: true });
  expect([...view.marked]).toEqual(["src/main.rs", "README.md"]);
  m.click("target", { platform: true });
  m.click("README.md", { platform: true });
  expect([...view.marked].sort()).toEqual(["src/main.rs", "target"]);
  // Nothing opened, nothing folded by those clicks.
  expect(commands).toEqual([]);
  expect(view.folders.has("target")).toBe(false);
  // shift-click: every row from the last clicked one to this one (target up to src: four rows).
  m.click("target", { platform: true });
  m.click("src", { shift: true });
  expect([...view.marked]).toEqual(view.shown().slice(0, 4).map((r: any) => r.path));
  expect(view.shown()[3].path).toBe("target");
  expect(words(view.render(cx)).join(" ")).toContain("4 marked");
  // A plain click: that row alone, the marks gone.
  m.click("README.md");
  expect([view.marked.size, view.sel]).toEqual([0, "README.md"]);
});

test("t marks and steps, V marks a range while moving, shift-↑↓ mark while moving; esc unmarks before it closes", () => {
  world.shared = {};
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.filters = { hidden: true, ignored: true };
  view.folders.add("src");
  const rows = () => view.shown().map((r: any) => r.path);
  view.sel = "src";
  view.key({ key: "t" }, cx);
  expect([[...view.marked], view.sel]).toEqual([["src"], "src/main.rs"]);
  view.key({ key: "t" }, cx);
  expect([...view.marked]).toEqual(["src", "src/main.rs"]);
  view.key({ key: "k" }, cx);
  view.key({ key: "t" }, cx);
  expect([...view.marked]).toEqual(["src"]);
  // V: a range from here; moving grows and shrinks it; the marks before it stay.
  view.sel = "target";
  view.key({ key: "v", modifiers: { shift: true } }, cx);
  view.key({ key: "j" }, cx);
  view.key({ key: "j" }, cx);
  const at = rows().indexOf("target");
  expect([...view.marked].sort()).toEqual(["src", ...rows().slice(at, at + 3)].sort());
  view.key({ key: "k" }, cx);
  expect(view.marked.size).toBe(3);
  view.key({ key: "V" }, cx);
  expect(view.range).toBeNull();
  view.key({ key: "j" }, cx);
  expect(view.marked.size).toBe(3);
  // esc: the marks go first; the pane stays open.
  commands.length = 0;
  view.key({ key: "escape" }, cx);
  expect([view.marked.size, commands]).toEqual([0, []]);
  // shift-↓ ↓ ↑: marks while moving; a plain move ends it and keeps the marks.
  view.sel = "src";
  view.key({ key: "down", modifiers: { shift: true } }, cx);
  view.key({ key: "down", modifiers: { shift: true } }, cx);
  expect([...view.marked]).toEqual(rows().slice(0, 3));
  view.key({ key: "up", modifiers: { shift: true } }, cx);
  expect([...view.marked]).toEqual(rows().slice(0, 2));
  view.key({ key: "down" }, cx);
  expect([view.range, view.marked.size]).toEqual([null, 2]);
  // The new keys are in ?.
  expect(logic.KEYS.map(([k]: [string]) => k)).toEqual(expect.arrayContaining(["t", "V", "⇧↑ ⇧↓"]));
});

test("a set: one question names the count and the first names; a marked folder covers what's in it; each row is tried and what failed is listed", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    view.folders.add("src"); view.folders.add("docs");
    view.refresh(cx); yield* settle; view.render(cx);
    // src, src/main.rs (inside it) and README.md.
    for (const p of ["src", "src/main.rs", "README.md"]) view.marked.add(p);
    view.sel = "README.md";
    view.key({ key: "d" }, cx);
    yield* settle;
    expect(view.ask.set.map((x: any) => x.path)).toEqual(["src", "README.md"]);
    expect(words(view.render(cx)).join(" ")).toContain("Move 2 items (“src/”, “README.md”) to the Trash?");
    view.key({ key: "y" }, cx);
    yield* settle;
    expect([exists(pjoin(box.trashDir, "src")), exists(pjoin(box.trashDir, "README.md")), exists(pjoin(box.trashDir, "main.rs"))]).toEqual([true, true, false]);
    expect(view.msg.text).toBe("Moved 2 items to the Trash");
    expect(changes()).toEqual([[pjoin(box.root, "src"), null], [pjoin(box.root, "README.md"), null]]);
    expect(view.marked.size).toBe(0);
    // A row that fails: docs can't be written, so its guide stays; the other goes, the reason is listed.
    writeFileSync(pjoin(box.root, "a.txt"), "a\n");
    view.refresh(cx); yield* settle; view.render(cx);
    chmodSync(pjoin(box.root, "docs"), 0o555);
    view.marked = new Set(["docs/guide.txt", "a.txt"]);
    view.sel = "a.txt";
    view.key({ key: "d" }, cx); yield* settle;
    view.key({ key: "enter" }, cx); yield* settle;
    chmodSync(pjoin(box.root, "docs"), 0o755);
    expect([exists(pjoin(box.root, "docs", "guide.txt")), exists(pjoin(box.root, "a.txt"))]).toEqual([true, false]);
    expect(view.msg.text).toMatch(/^Moved 1 item to the Trash; 1 failed: “guide.txt”: /);
    expect(view.msg.error).toBe(true);
    // The record: the earlier two, then a.txt alone (no entry for the failed one).
    expect(changes().map(([f]: [string]) => logic.base(f))).toEqual(["src", "README.md", "a.txt"]);
  } finally { box.done(); }
}));

test("a set: x cuts all of them, P moves them into the folder; y copies every path; the menu on a marked row acts on the set", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    view.folders.add("docs");
    view.refresh(cx); yield* settle; view.render(cx);
    view.marked = new Set(["docs/guide.txt", "README.md"]);
    view.sel = "README.md";
    clipboard.length = 0;
    view.key({ key: "y" }, cx);
    expect(clipboard.at(-1)).toBe(`${pjoin(box.root, "docs", "guide.txt")}\n${pjoin(box.root, "README.md")}`);
    // The menu on a marked row: the set's entries first.
    view.openMenu(row(view, "README.md"), cx);
    expect(view.menu.items.slice(0, 5).map((x: any) => x.label)).toEqual(["Delete 2 items…", "Cut 2 items", "Copy 2 paths", "Copy 2 relative paths", "Unmark all"]);
    view.key({ key: "x" }, cx);
    expect(logic.cutItems(world.shared["file-tree.cut"]).map((c: any) => c.name)).toEqual(["guide.txt", "README.md"]);
    // Both are drawn as cut.
    view.unmark();
    view.sel = "src";
    view.key({ key: "P", modifiers: { shift: true } }, cx);
    yield* settle;
    expect([exists(pjoin(box.root, "src", "guide.txt")), exists(pjoin(box.root, "src", "README.md"))]).toEqual([true, true]);
    expect(view.msg.text).toBe(`Moved 2 items to ${pjoin(box.root, "src")}`);
    expect(world.shared["file-tree.cut"]).toBeNull();
    expect(changes()).toEqual([
      [pjoin(box.root, "docs", "guide.txt"), pjoin(box.root, "src", "guide.txt")],
      [pjoin(box.root, "README.md"), pjoin(box.root, "src", "README.md")],
    ]);
    // A set that partly can't move: the one whose name is taken there stays, the other goes.
    writeFileSync(pjoin(box.root, "docs", "main.rs"), "other\n");
    writeFileSync(pjoin(box.root, "x.txt"), "x\n");
    view.refresh(cx); yield* settle; view.render(cx);
    view.moveSet([pjoin(box.root, "src", "main.rs"), pjoin(box.root, "x.txt")], pjoin(box.root, "docs"), cx);
    yield* settle;
    expect(view.msg.text).toBe(`Moved 1 item to ${pjoin(box.root, "docs")}; 1 failed: “main.rs”: already exists`);
    expect(readFileSync(pjoin(box.root, "docs", "main.rs"), "utf8")).toBe("other\n");
  } finally { box.done(); }
}));

test("the changes record: a rename, a folder's move, a delete; at most 50, ids growing", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    view.sel = "README.md";
    view.key({ key: "R", modifiers: { shift: true } }, cx);
    yield* name(view, "READ.md");
    view.sel = "docs";
    view.key({ key: "x" }, cx);
    view.sel = "src";
    view.key({ key: "P", modifiers: { shift: true } }, cx);
    yield* settle; view.render(cx);
    const list = world.shared["nocturne.files.changes"];
    expect(list.map((c: any) => [c.from, c.to, c.on])).toEqual([
      [pjoin(box.root, "README.md"), pjoin(box.root, "READ.md"), null],
      [pjoin(box.root, "docs"), pjoin(box.root, "src", "docs"), null],
    ]);
    expect(list[1].id).toBe(list[0].id + 1);
    expect(typeof list[0].at).toBe("number");
    // A failed rename leaves no entry.
    writeFileSync(pjoin(box.root, "taken.md"), "t\n");
    view.refresh(cx); yield* settle; view.render(cx);
    view.sel = "READ.md";
    view.key({ key: "R", modifiers: { shift: true } }, cx);
    yield* name(view, "taken.md");
    expect(world.shared["nocturne.files.changes"].length).toBe(2);
    view.endDraft(cx);
    // Capped at 50, newest last.
    const many = logic.withChanges(list, Array.from({ length: 60 }, (_, i) => ({ from: `/a${i}`, to: null })), "box", 1);
    expect([many.length, many.at(-1).from, many.at(-1).id - many[0].id, many.at(-1).on]).toEqual([50, "/a59", 49, "box"]);
  } finally { box.done(); }
}));

test("drag and drop: a row onto a folder, a set onto the root; refused drops stay put; esc, leaving and a still press don't move anything", () => run(function* () {
  const box = sandbox();
  try {
    const view = yield* realPane(box.root);
    view.folders.add("src");
    view.refresh(cx); yield* settle; view.render(cx);
    const m = mouse(view);
    // README.md onto docs (closed): docs lights; after a rest it unfolds.
    m.down("README.md");
    const readme = view.listed.findIndex((r: any) => r.path === "README.md");
    m.move({ y: logic.TREE_TOP + readme * logic.ROW_H + 11 + 2 }); // a couple of px: still a press
    expect(view.drag).toBeNull();
    m.move("docs");
    expect([view.drag.into, view.drag.ok]).toEqual(["docs", true]);
    expect(words(view.render(cx)).join(" ")).toContain("Drop: “README.md” into docs/");
    yield* flush;
    expect(view.folders.has("docs")).toBe(true);
    m.up("docs");
    yield* settle;
    expect(exists(pjoin(box.root, "docs", "README.md"))).toBe(true);
    expect(changes().at(-1)).toEqual([pjoin(box.root, "README.md"), pjoin(box.root, "docs", "README.md")]);
    view.refresh(cx); yield* settle; view.render(cx);
    // A set (pressed on one of them) onto the empty space below the rows: the root.
    view.marked = new Set(["docs/guide.txt", "src/main.rs"]);
    m.down("src/main.rs");
    m.move({ y: 480 });
    expect([view.drag.paths, view.drag.into, view.drag.ok]).toEqual([["docs/guide.txt", "src/main.rs"], "", true]);
    m.up();
    yield* settle;
    expect([exists(pjoin(box.root, "guide.txt")), exists(pjoin(box.root, "main.rs"))]).toEqual([true, true]);
    view.refresh(cx); yield* settle; view.render(cx);
    // A set partly in the target: the label and the hint count what moves; the one there stays.
    writeFileSync(pjoin(box.root, "src", "keep.rs"), "k\n");
    view.refresh(cx); yield* settle; view.render(cx);
    view.marked = new Set(["guide.txt", "main.rs", "src/keep.rs"]);
    m.down("guide.txt");
    m.move("src");
    expect([view.drag.ok, view.drag.moving]).toEqual([true, ["guide.txt", "main.rs"]]);
    const drawn = words(view.render(cx)).join(" ");
    expect(drawn).toContain("Drop: 2 items into src/ (1 already there)");
    expect(drawn).toContain("2 items");
    m.up("src");
    yield* settle;
    expect([exists(pjoin(box.root, "src", "guide.txt")), exists(pjoin(box.root, "src", "main.rs")), exists(pjoin(box.root, "src", "keep.rs"))]).toEqual([true, true, true]);
    expect(view.msg.text).toBe(`Moved 2 items to ${pjoin(box.root, "src")}`);
    // Back to the root for what follows.
    view.moveSet([pjoin(box.root, "src", "guide.txt"), pjoin(box.root, "src", "main.rs")], box.root, cx);
    yield* settle;
    view.refresh(cx); yield* settle; view.render(cx);
    // Refused: src into its own subfolder, src onto itself, docs where it already is; nothing moves.
    m.down("src");
    m.move("src/sub");
    expect([view.drag.ok, view.drag.why]).toEqual([false, "A folder can't go into its own folder"]);
    m.move("src");
    expect(view.drag.why).toBe("A folder can't go into itself");
    m.up("src");
    m.down("docs");
    m.move({ y: 480 });
    expect(view.drag.why).toBe("It's already there");
    m.up();
    yield* settle;
    expect(exists(pjoin(box.root, "src", "sub"))).toBe(true);
    // A file row isn't a target; esc cancels; leaving the pane cancels.
    m.down("guide.txt");
    m.move("main.rs");
    expect([view.drag.into, view.drag.ok]).toEqual([null, false]);
    m.move("docs");
    view.key({ key: "escape" }, cx);
    expect(view.drag).toBeNull();
    m.up("docs");
    m.down("guide.txt"); m.move("docs"); m.leave();
    expect(view.drag).toBeNull();
    m.up();
    yield* settle;
    expect(exists(pjoin(box.root, "guide.txt"))).toBe(true);
    // A press that doesn't move stays a click, and a double click still opens.
    commands.length = 0;
    m.click("guide.txt");
    expect([view.sel, commands]).toEqual(["guide.txt", []]);
    m.click("guide.txt");
    expect(commands.map(([c]) => c)).toEqual(["editor.open"]);
    // Near the bottom edge of a long list it scrolls a row at a time while the drag stays.
    for (let i = 0; i < 30; i++) writeFileSync(pjoin(box.root, `f${i}.txt`), "");
    view.refresh(cx); yield* settle; view.render(cx);
    scrolled.length = 0;
    view.size = { width: 400, height: 300 };
    m.down("docs");
    m.move({ y: 300 - 5 });
    expect(scrolled).toEqual([Math.floor((300 - (logic.TREE_TOP - 4)) / logic.ROW_H) - 1]);
    // While it stays there, the next step (90 ms on) scrolls on.
    yield* t.advance(90);
    expect(scrolled.length).toBe(2);
    view.key({ key: "escape" }, cx);
  } finally { box.done(); }
}));

test("a scrolled list maps the pointer to the row under it", () => {
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.render(cx);
  scrollTop.y = 2 * logic.ROW_H;
  expect(view.hitAt({ x: 40, y: logic.TREE_TOP + 5 })).toEqual({ row: view.listed[2] });
  scrollTop.y = 0;
  expect(view.hitAt({ x: 40, y: logic.TREE_TOP + 5 })).toEqual({ row: view.listed[0] });
  expect(view.hitAt({ x: 40, y: 20 })).toBeNull();
});

test("its menu stands at the pointer (flipped near the edges), under the selected row by m, in the middle for the root by m", () => {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: "/repo", slot: "s1" } }];
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.size = { width: 400, height: 600 };
  view.render(cx);
  const box = () => {
    const m = walk(view.render(cx)).find((e: any) => e.calls.some((c: any) => c[0] === "id" && c[1][0] === "nf-menu"));
    const arg = (k: string) => m.calls.find((c: any) => c[0] === k)?.[1][0];
    return { x: arg("left"), y: arg("top"), w: arg("w") };
  };
  const h = () => view.menu.items.length * 20 + 20;
  // A right click in the open: just past the press.
  view.openMenu(view.listed[1], cx, { x: 30, y: 90 });
  expect(box()).toMatchObject({ x: 32, y: 92 });
  // Near the right and bottom edges: flipped left of and above the press, never over it.
  view.openMenu(view.listed[1], cx, { x: 390, y: 590 });
  expect(box()).toEqual({ x: 390 - 2 - 240, y: 590 - 2 - h(), w: 240 });
  view.menu = null;
  // m on the selected row: under it at its left edge.
  view.sel = view.listed[2].path;
  view.key({ key: "m" }, cx);
  expect(view.menu.at).toEqual({ x: 0, y: logic.TREE_TOP + 2 * logic.ROW_H, w: 400, h: logic.ROW_H });
  expect(box()).toMatchObject({ x: 8, y: logic.TREE_TOP + 3 * logic.ROW_H });
  view.menu = null;
  // Scrolled: the row's place on screen; out of sight: the middle.
  scrollTop.y = logic.ROW_H;
  view.key({ key: "m" }, cx);
  expect(view.menu.at.y).toBe(logic.TREE_TOP + logic.ROW_H);
  view.menu = null;
  scrollTop.y = 40 * logic.ROW_H;
  view.key({ key: "m" }, cx);
  expect(view.menu.at).toBeNull();
  scrollTop.y = 0;
  view.menu = null;
  // Nothing selected: the root's menu, in the middle.
  view.sel = "";
  view.key({ key: "m" }, cx);
  expect(view.menu.row.path).toBe("");
  expect(box()).toMatchObject({ x: 80, y: Math.round((600 - h()) / 2.4) });
  view.menu = null;
  // A right-click: the press in the pane's layout px (its local place over the app's zoom), on the pressed row.
  world.settings = { zoom: 2 };
  const right = walk(view.render(cx)).flatMap((e: any) => e.calls).find((c: any) => c[0] === "on_mouse_down" && c[1][0] === "right")[1][1];
  view.pressed = view.listed[1];
  right({ local_position: { x: 60, y: 180 } }, cx);
  expect([view.menu.row.path, view.menu.at]).toEqual([view.listed[1].path, { x: 30, y: 90 }]);
  world.settings = { zoom: 1 };
});

// ---- the narrow panel's filter line: two rows

test("the filter line: one line while the filter keeps its placeholder; narrower, the filter gets a row of its own, the switches and chips the row under it", () => {
  const { lensLayout, chipsFit, treeTop, TREE_TOP, LENS_ROW } = logic;
  const cut = { hidden: 12, ignored: 3 };
  expect(lensLayout(500, { cut })).toMatchObject({ rows: 1, find: "filter files", chips: "full", add: "both" });
  expect(lensLayout(400, { cut })).toMatchObject({ rows: 1, find: "filter files" });
  // The docked panel (about 280 px): two rows; the chips keep their counts and "+ file".
  expect(lensLayout(280, { cut })).toMatchObject({ rows: 2, find: "filter files", chips: "short", cuts: true, add: "file" });
  expect(lensLayout(320, { cut })).toMatchObject({ rows: 2, chips: "full" });
  expect(lensLayout(150, { cut })).toMatchObject({ rows: 2, chips: "icon", add: "plus" });
  // Every width: the chips' row fits (CH px a character, as the one-line check).
  for (let w = 140; w <= 360; w += 2) {
    const fit = chipsFit(w, cut);
    const chip = (label: string, n: number) => 8 + 11 + (label ? 4 + label.length * logic.CH : 0) + (fit.cuts && n ? 4 + String(n).length * logic.CH : 0);
    const adds = ({ both: ["+ file", "+ folder"], file: ["+ file"], plus: ["+"] } as any)[fit.add].map((l: string) => 8 + l.length * logic.CH);
    const parts = [chip(fit.labels[0], cut.hidden), chip(fit.labels[1], cut.ignored), ...adds, 47];
    if (w >= 170) expect(16 + parts.reduce((a: number, b: number) => a + b, 0) + 6 * (parts.length - 1)).toBeLessThanOrEqual(w);
  }
  // The rows start one row lower.
  expect([TREE_TOP, treeTop(2)]).toEqual([treeTop(1), treeTop(1) + LENS_ROW]);
});

test("the narrow panel draws the filter on its own row at full width; a click anywhere on it starts the filter; typing, esc, tab into the list and the chips' ring work", () => run(function* () {
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { slot: "s1" } }];
  world.shared = {};
  const view = pane({ slot: "s1" }, TREE);
  view.size = { width: 280, height: 600 };
  const ids = (el: any) => walk(el).map((e: any) => e.calls.find(([k]: [string]) => k === "id")?.[1]?.[0]).filter(Boolean);
  let el = view.render();
  expect(ids(el)).toEqual(expect.arrayContaining(["nf-lens", "nf-lens-find", "nf-lens-chips", "nf-find", "nf-hidden", "nf-ignored", "nf-add-file", "nf-keys"]));
  const findRow = walk(el).find((e: any) => e.calls.some(([k, a]: [string, any]) => k === "id" && a?.[0] === "nf-lens-find"));
  // The filter's row holds the field (no switches beside it): its placeholder whole.
  const rowIds = ids(findRow);
  expect(rowIds).toContain("nf-find");
  expect(rowIds).not.toContain("nf-hidden");
  expect(JSON.stringify(walk(findRow).map((e: any) => e.nodes.filter((n: any) => typeof n === "string")).flat())).toContain("filter files");
  // A click on the row (not only the field): the input is drawn and focused.
  findRow.calls.find(([k]: [string]) => k === "on_mouse_down")[1][1]({}, cx);
  view.render();
  yield* flush;
  expect([view.input.focused, view.typing]).toEqual([true, true]);
  // Typing filters; the row then says esc clears; esc clears.
  view.input.set_value("main"); view.input.fire("change");
  expect(view.query).toBe("main");
  el = view.render();
  expect(JSON.stringify(walk(el).map((e: any) => e.nodes.filter((n: any) => typeof n === "string")).flat())).toContain("esc clears");
  view.key({ key: "escape", modifiers: {} }, cx);
  expect([view.query, view.finding]).toEqual(["", false]);
  // tab from the list rings the second row's chips, then back to the list.
  view.input.focused = false; view.typing = false;
  view.render();
  const seen: any[] = [];
  for (let i = 0; i < 5; i++) { view.key({ key: "tab", key_char: "\t", modifiers: { shift: false } }, cx); seen.push(view.stop); }
  expect(seen).toEqual(["hidden", "ignored", "add-file", "keys", null]);
  // The pointer: rows start under both lines.
  view.listed = view.shown();
  expect(view.hitAt({ x: 40, y: logic.treeTop(2) + 5 })).toEqual({ row: view.listed[0] });
  expect(view.hitAt({ x: 40, y: logic.treeTop(2) - 10 })).toBeNull();
  // Wide again: one line, no rows of their own.
  view.size = { width: 560, height: 600 };
  el = view.render();
  expect(ids(el)).not.toContain("nf-lens-find");
  expect(view.hitAt({ x: 40, y: logic.TREE_TOP + 5 })).toEqual({ row: view.listed[0] });
}));

// ---- file type marks (file-icons.ts, shared with the editor's tabs)

/** The mark drawn at element `id`: its svg and its tint. */
const markAt = (root: any, id: string) => {
  const box = walk(root).find((e: any) => e.calls.some(([k, a]: [string, any[]]) => k === "id" && a?.[0] === id));
  const svg = box?.nodes.find((n: any) => n?.kind === "svg");
  return { src: svg?.arg, color: svg?.calls.find(([k]: [string]) => k === "text_color")?.[1]?.[0] };
};
/** The rows shown, each drawn (the list draws them lazily). */
const drawnRows = (view: any) => { const box = new Element(); box.nodes.push(...view.shown().map((r: any) => view.row(herdr.theme(), r, true))); return box; };
/** Every svg drawn, by path. */
const svgs = (root: any) => walk(root).filter((e: any) => e.kind === "svg").map((e: any) => e.arg);

test("the tree's rows show a file's type mark in place of the generic file mark; folders keep theirs", () => {
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.filters = { hidden: true, ignored: true };
  view.folders.add("src");
  const drawn = drawnRows(view);
  const theme = herdr.theme();
  expect(markAt(drawn, "nf-icon-README.md")).toEqual({ src: "mods/file-tree/icons/markdown.svg", color: theme.ansi4 });
  expect(markAt(drawn, "nf-icon-src/main.rs")).toEqual({ src: "mods/file-tree/icons/code.svg", color: fileIcons.iconColor("code", theme) });
  expect(markAt(drawn, "nf-icon-.env").src).toBe("mods/file-tree/icons/config.svg");
  expect(markAt(drawn, "nf-icon-src/app.log").src).toBe("mods/file-tree/icons/text.svg");
  expect(svgs(drawn)).not.toContain("mods/files/file.svg");
  expect(svgs(drawn)).toContain("mods/files/folder.svg");
});

test("the search's hits show their type marks too", () => run(function* () {
  world.find = () => ({ files: [{ path: "src/main.rs", ranges: [[4, 8]], git: null }, { path: "docs/a.pdf", ranges: [[5, 6]], git: null }], scanning: false });
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  view.query = "a"; view.search(cx); yield* settle;
  const drawn = drawnRows(view);
  expect(markAt(drawn, "nf-icon-src/main.rs").src).toBe("mods/file-tree/icons/code.svg");
  expect(markAt(drawn, "nf-icon-docs/a.pdf").src).toBe("mods/file-tree/icons/pdf.svg");
  expect(svgs(drawn)).not.toContain("mods/files/file.svg");
  world.find = () => ({ files: [], scanning: false });
}));

test("a folder's look lists its files with their type marks", () => {
  const view = pane({ path: "/repo", slot: "s1" }, TREE);
  const drawn = view.folderView(herdr.theme(), { abs: "/repo/src", rel: "src", entries: [{ name: "sub", dir: true }, { name: "main.rs", dir: false }, { name: "pic.png", dir: false }] });
  expect(markAt(drawn, "nf-lk-icon-1").src).toBe("mods/file-tree/icons/code.svg");
  expect(markAt(drawn, "nf-lk-icon-2").src).toBe("mods/file-tree/icons/image.svg");
  expect(svgs(drawn).filter((p: string) => p.startsWith("mods/files/"))).toEqual(["mods/files/folder.svg"]);
});


// ---- copy path, copy relative path, reveal in the file manager

/** A files pane rooted at `root` in the shown space (its folder `folder`), the layout `layout`. */
function pathsPane(root: string, folder: string, { layout = "nocturne", on }: { layout?: string; on?: string } = {}) {
  world.spaces = [{ active: true, folder, machine: on ?? null, tabs: [{ id: "t1", active: true }] }];
  world.panes = [{ pane: "pf", tab: "t1", mod: "file-tree", props: { path: root, slot: "s1" } }];
  world.shared = { layout };
  const view = pane({ path: root, slot: "s1", ...(on ? { on } : null) }, TREE);
  view.folders.add("src");
  return view;
}
const entry = (view: any, path: string) => view.shown().find((r: any) => r.path === path);
const menuOf = (view: any, path: string) => {
  view.openMenu(path ? entry(view, path) : { path: "", name: view.root, dir: true }, cx);
  return view.menu.items.map((x: any) => `${x.key} ${x.label}`);
};

test("a file's and a folder's menu: copy path, copy relative path, the platform's reveal", () => {
  for (const [platform, label] of [["macos", "Reveal in Finder"], ["windows", "Reveal in Explorer"], ["linux", "Show in the file manager"]]) {
    world.platform = platform;
    const view = pathsPane("/repo", "/repo");
    for (const path of ["README.md", "src", "src/main.rs", ""]) {
      const items = menuOf(view, path);
      const at = items.indexOf("y Copy path");
      expect(at).toBeGreaterThan(-1);
      expect(items.slice(at, at + 3)).toEqual(["y Copy path", "Y Copy relative path", `f ${label}`]);
    }
  }
  world.platform = "linux";
});

test("Y and the menu's Copy relative path: relative to the space's folder, else to the tree's root", () => {
  const view = pathsPane("/repo", "/repo");
  clipboard.length = 0;
  view.openMenu(entry(view, "src/main.rs"), cx);
  view.menuKey({ key: "Y", modifiers: { shift: true } }, cx);
  expect(clipboard.at(-1)).toBe("src/main.rs");
  expect(view.menu).toBeNull();
  view.sel = "src";
  view.key({ key: "y", modifiers: { shift: true } }, cx);
  expect(clipboard.at(-1)).toBe("src");
  view.key({ key: "Y", modifiers: { shift: true } }, cx);
  expect(clipboard.at(-1)).toBe("src");
  // y stays the absolute path.
  view.key({ key: "y" }, cx);
  expect(clipboard.at(-1)).toBe("/repo/src");
  // The root (the empty space) in its own space's folder: ".".
  view.openMenu({ path: "", name: "/repo", dir: true }, cx);
  view.menuKey({ key: "Y", modifiers: { shift: true } }, cx);
  expect(clipboard.at(-1)).toBe(".");
  // A tree rooted below the space's folder: still the space's folder's path.
  const deep = pathsPane("/repo/src", "/repo");
  deep.sel = "README.md";
  deep.key({ key: "Y", modifiers: { shift: true } }, cx);
  expect(clipboard.at(-1)).toBe("src/README.md");
  // Outside the space's folder (or a space at home): relative to the tree's root.
  const other = pathsPane("/elsewhere/repo", "/repo");
  other.sel = "src/main.rs";
  other.key({ key: "Y", modifiers: { shift: true } }, cx);
  expect(clipboard.at(-1)).toBe("src/main.rs");
  const home = pathsPane("/home/me/repo", "/home/me");
  home.sel = "README.md";
  home.key({ key: "Y", modifiers: { shift: true } }, cx);
  expect(clipboard.at(-1)).toBe("README.md");
  // Paths with spaces and quotes are copied as they are.
  const odd = pathsPane("/my repo/it's \"here\"", "/my repo");
  odd.sel = "README.md";
  odd.key({ key: "Y", modifiers: { shift: true } }, cx);
  expect(clipboard.at(-1)).toBe(`it's "here"/README.md`);
  odd.key({ key: "y" }, cx);
  expect(clipboard.at(-1)).toBe(`/my repo/it's "here"/README.md`);
  // Marked rows: every relative path, one a line.
  view.marked = new Set(["src/main.rs", "README.md"]);
  view.sel = "README.md";
  view.key({ key: "Y", modifiers: { shift: true } }, cx);
  expect(clipboard.at(-1)).toBe("src/main.rs\nREADME.md");
  view.unmark();
});

test("f and the menu's reveal run nocturne.reveal with the absolute path; another layout opens the folder in the system's file manager", () => {
  world.platform = "macos";
  const view = pathsPane("/my repo", "/my repo");
  commands.length = 0;
  view.openMenu(entry(view, "README.md"), cx);
  view.menuKey({ key: "f", modifiers: {} }, cx);
  view.sel = "src";
  view.key({ key: "f" }, cx);
  expect(commands).toEqual([
    [`nocturne.reveal:${JSON.stringify({ path: "/my repo/README.md" })}`, undefined],
    [`nocturne.reveal:${JSON.stringify({ path: "/my repo/src" })}`, undefined],
  ]);
  // Without nocturne: the file's folder, or the folder itself, in the system's file manager.
  const plain = pathsPane("/my repo", "/my repo", { layout: "main" });
  commands.length = 0;
  plain.sel = "src/main.rs";
  plain.key({ key: "f" }, cx);
  plain.sel = "src";
  plain.key({ key: "f" }, cx);
  expect(commands).toEqual([["files.open", { path: "/my repo/src", in: "system" }], ["files.open", { path: "/my repo/src", in: "system" }]]);
  world.platform = "linux";
});

test("a row on another machine: copy path names the machine, relative path works, no reveal", () => {
  world.platform = "macos";
  const view = pathsPane("/srv/app", "/srv/app", { on: "box" });
  for (const path of ["README.md", "src"]) {
    const items = menuOf(view, path);
    expect(items).toContain("y Copy path");
    expect(items).toContain("Y Copy relative path");
    expect(items.some((x: string) => x.startsWith("f "))).toBe(false);
  }
  view.menu = null;
  commands.length = 0;
  clipboard.length = 0;
  view.sel = "src/main.rs";
  view.key({ key: "f" }, cx);
  view.key({ key: "y" }, cx);
  view.key({ key: "Y", modifiers: { shift: true } }, cx);
  expect(commands).toEqual([]);
  expect(clipboard).toEqual(["box:/srv/app/src/main.rs", "src/main.rs"]);
  // Its space on this computer: its folder is no base for another machine's paths.
  world.spaces[0].machine = null;
  world.spaces[0].folder = "/srv";
  view.key({ key: "Y", modifiers: { shift: true } }, cx);
  expect(clipboard.at(-1)).toBe("src/main.rs");
  world.platform = "linux";
});


// ---- the copy's runtime (fx.ts): its reads, watch, timers and loops are runs it ends on close

/** A pane on /w whose programs answer from `answer` (the listing: LIST's kind\0name\0 pairs), read once. */
function* readPane(answer: (cmd: string, args: string[]) => any) {
  // The panes before it close: their loops and timers would take its commands and run its programs.
  yield* t.closeAll;
  world.exec = answer;
  world.props = { path: "/w", slot: "rt" };
  world.panes = [{ pane: "pr", tab: "t1", mod: "file-tree", props: world.props }];
  const view: any = new Files();
  view.init.call(view, world.props, cx);
  yield* settle;
  return view;
}
const listing = (cmd: string, args: string[]) => (cmd === "sh" && args[2] === "files" ? { code: 0, stdout: args[3] === "/w" ? "d\0src\0f\0a.txt\0" : "f\0b.rs\0", stderr: "" } : { code: 1, stdout: "", stderr: "" });

test("a change under the root reads the tree again; closing the pane ends its watch, timers and command loop", () => run(function* () {
  const view = yield* readPane(listing);
  expect(view.shown().map((r: any) => r.path)).toEqual(["src", "a.txt"]);
  expect(view.watched).toBe("/w");
  world.exec = (cmd: string, args: string[]) => (cmd === "sh" && args[2] === "files" ? { code: 0, stdout: "d\0src\0f\0a.txt\0f\0new.md\0", stderr: "" } : { code: 1, stdout: "", stderr: "" });
  yield* t.changed("/w", ["/w/new.md"]);
  yield* settle;
  expect(view.shown().map((r: any) => r.path)).toEqual(["src", "a.txt", "new.md"]);
  expect(view.fx.running()).toBeGreaterThan(0);
  yield* t.close(view);
  expect(view.fx.running()).toBe(0);
  // Nothing of it runs on: a change, the poll's time.
  const before = world.execs.length;
  yield* t.changed("/w", ["/w/a.txt"]);
  yield* t.advance(60_000);
  expect(world.execs.length).toBe(before);
  world.exec = noExec;
}));

test("a key command reaches the pane through its loop: keys and look toggle, focus takes the keyboard", () => run(function* () {
  const view = yield* readPane(listing);
  yield* t.command("file-tree.keys");
  yield* settle;
  expect(view.keysShown).toBe(true);
  yield* t.command("file-tree.look");
  yield* settle;
  expect(view.lookState.on).toBe(true);
  view.sel = null;
  yield* t.command("file-tree.focus");
  yield* settle;
  expect(view.sel).toBe("src");
  world.exec = noExec;
}));

test("a folder that can't be listed says why; git missing leaves the tree without marks", () => run(function* () {
  const view = yield* readPane((cmd, args) => (cmd === "git" ? (() => { throw new Error("git: not found"); })() : cmd === "sh" && args[2] === "files" ? { code: 1, stdout: "", stderr: "" } : { code: 1, stdout: "", stderr: "" }));
  expect(view.error).toBe("Cannot list this folder");
  const ok = yield* readPane((cmd, args) => (cmd === "git" ? (() => { throw new Error("git: not found"); })() : listing(cmd, args)));
  expect([ok.error, ok.marks.size, ok.branch]).toEqual([null, 0, null]);
  expect(ok.shown().map((r: any) => r.path)).toEqual(["src", "a.txt"]);
  const denied = yield* readPane((cmd, args) => (cmd === "sh" && args[2] === "files" ? { code: 1, stdout: "", stderr: "ls: /w: Permission denied\n" } : { code: 1, stdout: "", stderr: "" }));
  expect(denied.error).toBe("ls: /w: Permission denied");
  world.exec = noExec;
}));

test("the Databases mod is offered for a database file once its mod.json is there", () => run(function* () {
  const db = "/home/me/.config/herdr-app/mods/databases/mod.json";
  world.files.delete(db);
  expect((yield* readPane(listing)).dbMod).toBe(false);
  world.files.set(db, "{}");
  expect((yield* readPane(listing)).dbMod).toBe(true);
  world.files.delete(db);
  world.exec = noExec;
}));

test("a trash probe that couldn't run asks permanently this time and probes again the next", () => run(function* () {
  let probes = 0;
  const view = yield* readPane((cmd, args) => {
    if (args[2] === "files-trash-probe") { probes++; if (probes === 1) throw new Error("sh: cannot run"); return { code: 0, stdout: "/usr/bin/trash\n", stderr: "" }; }
    return listing(cmd, args);
  });
  view.sel = "a.txt";
  view.key({ key: "d" }, cx);
  yield* settle;
  expect(view.ask).toMatchObject({ path: "a.txt", trash: "" });
  view.ask = null;
  view.key({ key: "d" }, cx);
  yield* settle;
  expect(view.ask).toMatchObject({ path: "a.txt", trash: "/usr/bin/trash" });
  expect(probes).toBe(2);
  view.ask = null;
  world.exec = noExec;
}));

test("opened without a folder (mod.open, pane.split {mod}): the shown space's folder and machine; with none, home", () => run(function* () {
  yield* t.closeAll;
  world.exec = listing;
  world.spaces = [{ active: true, attached: true, folder: "/proj", machine: null, tabs: [{ id: "t1", active: true }] }];
  world.panes = [];
  world.focused = null;
  // The app's props for each copy: none.
  world.props = {};
  const v: any = new Files();
  v.init.call(v, {}, cx);
  expect([v.root, v.on]).toEqual(["/proj", null]);
  world.spaces = [{ active: true, attached: true, folder: "/srv/app", machine: "box", tabs: [{ id: "t1", active: true }] }];
  world.props = { slot: "x" };
  const remote: any = new Files();
  remote.init.call(remote, { slot: "x" }, cx);
  expect([remote.root, remote.on]).toEqual(["/srv/app", "box"]);
  world.spaces = [];
  world.props = {};
  const bare: any = new Files();
  bare.init.call(bare, {}, cx);
  expect(bare.root).toBe("/home/me");
  // A folder given wins.
  world.spaces = [{ active: true, attached: true, folder: "/proj", machine: null, tabs: [{ id: "t1", active: true }] }];
  world.props = { folder: "/given", on: null };
  const given: any = new Files();
  given.init.call(given, { folder: "/given", on: null }, cx);
  expect(given.root).toBe("/given");
  yield* t.closeAll;
  world.exec = noExec;
}));
