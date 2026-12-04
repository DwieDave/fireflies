// The editor on a phone (docs/touch-mods.md, the editor's row): drawn from
// the same pane (its tabs, text, find, problems, card and commands) at
// 393x852 with the phone test layer, in both looks; and the desktop's draw
// unchanged (every state editor-look knows, in both looks, recorded before
// the phone layout existed; their hashes in scripts/editor-touch.desktop.json).
// Elements record what they're asked to draw; herdr and the pane's services
// are editor-host.ts' stand-ins with the device the test says.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// ET_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.
import { test, expect, mock, beforeEach, afterEach } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Effect } from "effect";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, deviceTest } from "@fireflies/kit/testing";
import { Element, drawBase, drawGlobals, drawKit, drawnStates, editorHerdr, editorServices, hostContext, newHost, paneOpener, seedHost, settle, shape } from "./editor-host.ts";
import { layouts } from "./draw-record.ts";

// A theme whose every color is its own (the tones the mod picks are seen).
const tone = (k: string) => `#${createHash("md5").update(k).digest("hex").slice(0, 6)}`;
const theme: any = new Proxy({}, { get: (_t, k: string) => (k === "name" ? "test" : tone(k)) });

const dev = deviceTest(DESKTOP);
const host = newHost();
mock.module("herdr", () => ({ ...editorHerdr(host, theme), device: () => dev.device() }));
mock.module("gpui-kit", drawKit);
mock.module("gpui-base", drawBase);
drawGlobals();

const { default: EditorPane } = await import("../defaults/mods/editor/main.ts");
const { runtime: editorRuntime, useServices } = await import("../defaults/mods/editor/fx.ts");
useServices(editorServices(host, await import("../defaults/mods/editor/lsp.ts")).layer);
const run = <A, E>(e: Effect.Effect<A, E, any>): Promise<A> => editorRuntime.managed().runPromise(e);
const { cx: hostCx, drain, reset } = hostContext({ new: (C: unknown, props: unknown) => ({ C, props, set_props() {} }) });
const cx = (): any => hostCx;

let looks = 0;
/** Draws from here on in `name`'s look on `d` (a new layout name: the look library reads it again). */
const use = (name: "nocturne" | "main", d: DeviceInfo = DESKTOP) => { host.layout = layouts[name]; looks += 1; host.shared.layout = `${name}-${looks}`; dev.set(d); };

const open: any[] = [];
afterEach(() => run(Effect.gen(function* () {
  for (const p of open.splice(0)) p.close();
  yield* settle;
})));
beforeEach(() => {
  seedHost(host);
  reset();
  dev.set(DESKTOP);
});

const deps = { EditorPane, host, cx, drain, open };
const STATES = drawnStates(deps);
const pane = paneOpener(deps);

// ---- the desktop, pinned

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** Every state drawn in `look` on the desktop: "look:name" -> its tree as text. */
const drawDesktop = (look: "nocturne" | "main") => Effect.gen(function* () {
  const out: Record<string, string> = {};
  for (const name of Object.keys(STATES)) {
    seedHost(host);
    reset();
    use(look);
    yield* settle;
    const p = yield* STATES[name]!();
    // The rendered view measures on its first draw: draw twice, keep the second.
    p.render(cx());
    out[`${look}:${name}`] = JSON.stringify(shape(p.render(cx())));
    for (const q of open.splice(0)) q.close();
    yield* settle;
  }
  return out;
});

const RECORDED = `${import.meta.dir}/editor-touch.desktop.json`;

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", () => run(Effect.gen(function* () {
  const now = { ...(yield* drawDesktop("nocturne")), ...(yield* drawDesktop("main")) };
  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));
  if (process.env.ET_RECORD !== undefined) {
    writeFileSync(process.env.ET_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.ET_RECORD}.hashes`, JSON.stringify(hashes, null, 1));
    return;
  }
  const before: Record<string, string> = JSON.parse(readFileSync(RECORDED, "utf8"));
  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
})), 60_000);

// ---- the phone

const { LEADER } = await import("../defaults/mods/editor/vim.ts");
const { COMMANDS } = await import("../defaults/mods/editor/mdedit.ts");
const { MD_IMAGE } = await import("../defaults/mods/editor/md-pane.ts");
const { MORE_ITEMS } = await import("../defaults/mods/editor/scratch-bar.ts");
const { ANSWERS } = await import("../defaults/mods/editor/pane-lines.ts");
const { LOOK_COMMAND, MENU_COMMAND, PLACES } = await import("../defaults/mods/editor/phone-acts.ts");
const { touchOf } = await import("../defaults/mods/editor/phone.ts");

/** Every element of a drawn tree. */
const all = (el: any): any[] => (el instanceof Element ? [el, ...el.nodes.flatMap(all)] : []);
const idOf = (el: any): string | null => el.calls.find(([k]: [string]) => k === "id")?.[1][0] ?? null;
const byId = (el: any, id: string): any => all(el).find((e) => idOf(e) === id);
const ids = (el: any): Set<string> => new Set(all(el).map(idOf).filter((x): x is string => x !== null));
const texts = (el: any): string[] => (el instanceof Element ? el.nodes.flatMap((n: any) => (typeof n === "string" ? [n] : texts(n))) : []);
const callOf = (el: any, name: string): any[][] => el.calls.filter(([k]: [string]) => k === name).map(([, a]: [string, any[]]) => a);
/** A finger's tap on `id` in the pane as drawn now (its on_click). */
const tap = (p: any, id: string) => {
  const el = byId(p.render(cx()), id);
  if (el === undefined) throw new Error(`no ${id} drawn`);
  callOf(el, "on_click")[0]![0]({}, cx());
};
const json = (el: any) => JSON.stringify(shape(el));

/** A pane on the phone in `look`: `path` at 393x852. */
const onPhone = (look: "nocturne" | "main", path = "/p/src/a.rs", view = "text") => Effect.gen(function* () {
  use(look, PHONE);
  yield* settle;
  return yield* pane(path, { view, vim: false, ...PHONE_SIZE });
});

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the head names the file, the code at 12.5 px, find · undo · save in the bar at the foot, no key hints`, () => run(Effect.gen(function* () {
    const p = yield* onPhone(look);
    const d = p.render(cx());
    expect(byId(d, "editor-phone")).toBeDefined();
    expect(byId(d, "editor-bar")).toBeUndefined(); // the desktop's bar
    expect(byId(d, "editor-hints")).toBeUndefined();
    const head = texts(byId(d, "ep-head"));
    expect(head[0]).toBe("a.rs");
    expect(head[1]).toBe("/p/src · rust 1:1");
    expect(JSON.stringify(callOf(byId(d, "ep-head-more"), "size"))).toBe("[[44]]");
    expect(texts(byId(d, "ep-bar"))).toEqual(["find", "undo", "save"]);
    expect(JSON.stringify(callOf(byId(d, "ep-bar"), "pb"))).toBe(`[[${12 + 34}]]`);
    expect(JSON.stringify(callOf(byId(d, "ep-save"), "h"))).toBe("[[48]]");
    const editor = all(d).find((e) => e.kind === "editor");
    expect(JSON.stringify(callOf(editor, "text_size"))).toBe("[[12.5]]");
    expect(byId(d, "ep-tabs")).toBeUndefined(); // one file: no chips
    expect(texts(d).some((w) => /^(esc|enter|cmd-.*|space .*|\? keys)$/.test(w))).toBe(false);
    // nocturne's square, edged bar; main's rounded buttons and the theme's border
    expect(callOf(byId(d, "ep-bar"), "border_color")[0]![0] === theme.border).toBe(look === "main");
    expect(/\\"rounded\\"/.test(json(d))).toBe(look === "main");
  })));
}

test("unsaved: the head says so, save is solid and writes", () => run(Effect.gen(function* () {
  const p = yield* onPhone("nocturne");
  p.editor.v += "// more\n";
  p.editor.handlers.change?.({}, cx());
  const d = p.render(cx());
  expect(texts(byId(d, "ep-head"))[1]).toStartWith("● unsaved · ");
  expect(json(byId(d, "ep-save")).includes(`"bg`)).toBe(true);
  tap(p, "ep-save");
  yield* drain;
  expect(host.writes.at(-1)?.[0]).toBe("/p/src/a.rs");
  expect(json(byId(p.render(cx()), "ep-save")).includes(`"bg`)).toBe(false);
})));

test("tabs as chips: a tap shows a tab; on the shown one its menu at the foot, without the panes' entries", () => run(Effect.gen(function* () {
  const p = yield* onPhone("main");
  p.openFile("/p/src/b.rs", cx());
  yield* drain;
  p.openFile("/p/docs/n.md", cx());
  yield* drain;
  p.docs[0].dirty = true;
  const d = p.render(cx());
  expect(texts(byId(d, "ep-tabs"))).toEqual(["a.rs ●", "b.rs", "n.md"]);
  expect(JSON.stringify(callOf(byId(d, "ep-tab-0"), "h"))).toBe("[[44]]");
  tap(p, "ep-tab-1");
  expect(p.shown().path).toBe("/p/src/b.rs");
  tap(p, "ep-tab-1");
  const menu = byId(p.render(cx()), "ep-tabmenu-box");
  const words = texts(menu);
  expect(words[0]).toBe("b.rs");
  expect(words).toEqual(expect.arrayContaining(["Move left", "Move right", "Copy its path", "Close", "Close the others"]));
  expect(words.some((w) => /pop out|beside/i.test(w))).toBe(false);
  tap(p, "ep-tab-move-right");
  expect(p.docs.map((x: any) => x.path)).toEqual(["/p/src/a.rs", "/p/docs/n.md", "/p/src/b.rs"]);
  expect(touchOf(p).held).toBe(null);
})));

test("find in the bar: its field and count, case, previous, next, done; ‹ in the head closes it too", () => run(Effect.gen(function* () {
  const p = yield* onPhone("nocturne");
  tap(p, "ep-find");
  expect(p.mode).toBe("find");
  const d = p.render(cx());
  for (const id of ["ep-find-field", "ep-case", "ep-prev", "ep-next", "ep-find-done", "ep-head-back"]) expect([id, byId(d, id) !== undefined]).toEqual([id, true]);
  tap(p, "ep-case");
  expect(p.caseSensitive).toBe(true);
  expect(texts(byId(p.render(cx()), "ep-case"))).toEqual(["Aa ✓"]);
  tap(p, "ep-head-back");
  expect(p.mode).toBe(null);
  p.command("replace", cx());
  expect(ids(byId(p.render(cx()), "ep-bar"))).toEqual(expect.objectContaining({}));
  for (const id of ["ep-with-field", "ep-replace-one", "ep-replace-all"]) expect([id, byId(p.render(cx()), id) !== undefined]).toEqual([id, true]);
  tap(p, "ep-find-done");
  expect(p.mode).toBe(null);
  p.command("line", cx());
  expect(texts(byId(p.render(cx()), "ep-bar"))).toEqual(["cancel", "go"]);
})));

test("⋯: the commands at the foot across the view; the problems as a menu, a tap goes there and opens its card as a sheet", () => run(Effect.gen(function* () {
  const p = yield* STATES.problems!();
  use("nocturne", PHONE);
  p.size = { ...PHONE_SIZE };
  tap(p, "ep-head-more");
  const box = byId(p.render(cx()), "ep-more-box");
  const words = texts(box);
  expect(words[0]).toBe("a.rs");
  for (const w of ["problems", "1 error, 1 warning", "find and replace", "go to a line", "what's under the caret", "go to the definition", "word wrap", "vim keys (a keyboard's)", "read again from disk", "copy its path"]) expect(words).toContain(w);
  expect(callOf(box, "top")[0]![0] + callOf(box, "h")[0]![0]).toBe(852 - 34 - 8);
  tap(p, "ep-x-problems");
  const list = texts(byId(p.render(cx()), "ep-problems-box"));
  expect(list).toEqual(expect.arrayContaining(["✕", "no method named `frob`", "line 3:5 · E0599 · rustc", "!", "unused variable"]));
  tap(p, "ep-pr-0");
  yield* drain;
  expect(p.editor.caret).toEqual({ line: 2, col: 4 });
  const card = byId(p.render(cx()), "ep-card-box");
  expect(card).toBeDefined();
  expect(texts(card)).toContain("close");
  tap(p, "ep-card-close");
  expect(p.card).toBe(null);
})));

test("a TypeScript card: − less and + more step the type's depth", () => run(Effect.gen(function* () {
  use("main", PHONE);
  const p = yield* STATES.tsCard!();
  p.size = { ...PHONE_SIZE };
  const d = p.render(cx());
  expect(texts(byId(d, "ep-card-box"))).toEqual(expect.arrayContaining(["− less", "+ more", "definition", "close"]));
  tap(p, "ep-card-more");
  yield* drain;
  expect(p.card.level).toBe(1);
})));

test("closing an edited tab asks in a sheet at the foot: keep open, discard (red), save and close", () => run(Effect.gen(function* () {
  use("nocturne", PHONE);
  const p = yield* STATES.asking!();
  p.size = { ...PHONE_SIZE };
  const box = byId(p.render(cx()), "ep-ask-box");
  expect(texts(box)).toEqual(["a.rs has unsaved changes. Close it?", "keep open", "discard", "save and close"]);
  expect(JSON.stringify(callOf(box, "bottom"))).toBe(`[[${8 + 34}]]`);
  tap(p, "ep-ask-keep");
  expect(p.asking).toBe(null);
  expect(p.docs.length).toBe(3);
})));

test("read again over unsaved changes asks first; keep them leaves the text", () => run(Effect.gen(function* () {
  const p = yield* onPhone("main");
  p.editor.v += "// mine\n";
  p.editor.handlers.change?.({}, cx());
  tap(p, "ep-head-more");
  tap(p, "ep-x-reload");
  expect(texts(byId(p.render(cx()), "ep-confirm-box"))).toEqual(["Drop your changes to a.rs and read it again from disk?", "keep them", "drop and read"]);
  tap(p, "ep-confirm-no");
  expect(p.dirty).toBe(true);
  expect(byId(p.render(cx()), "ep-confirm-box")).toBeUndefined();
})));

test("a Markdown file: format in the bar opens the Markdown commands; ⋯ holds its views, the shown one said", () => run(Effect.gen(function* () {
  const p = yield* onPhone("nocturne", "/p/docs/n.md", "text");
  expect(texts(byId(p.render(cx()), "ep-bar"))).toEqual(["find", "format", "undo", "save"]);
  tap(p, "ep-format");
  const md = texts(byId(p.render(cx()), "ep-md-box"));
  expect(md).toEqual(expect.arrayContaining(["text", "heading 1", "bold", "**", "task box", "image from a file", "paste an image"]));
  touchOf(p).held = null;
  tap(p, "ep-head-more");
  const more = texts(byId(p.render(cx()), "ep-more-box"));
  expect(more).toEqual(expect.arrayContaining(["view: rendered", "view: split with the preview", "view: preview only", "view: text only", "shown"]));
  tap(p, "ep-x-view-rendered");
  yield* drain;
  expect(p.view).toBe("rendered");
})));

test("a drawn tab (a table): as text and close in the bar, the system's app in ⋯", () => run(Effect.gen(function* () {
  host.files.set("/p/data/rows.csv", "a,b\n1,2\n");
  use("main", PHONE);
  const p = yield* pane("/p/data/rows.csv", { view: "text", vim: false, ...PHONE_SIZE });
  p.openFile("/p/data/rows.csv", cx(), { look: true });
  yield* drain;
  if (!p.look) p.command("preview", cx());
  expect(p.look).toBe(true);
  expect(texts(byId(p.render(cx()), "ep-bar"))).toEqual(["as text", "close"]);
  tap(p, "ep-head-more");
  expect(texts(byId(p.render(cx()), "ep-more-box"))).toContain("open in the system's app");
  touchOf(p).held = null;
  tap(p, "ep-as-text");
  expect(p.look).toBe(false);
})));

test("a conflict: reload theirs and keep mine above the bar's buttons", () => run(Effect.gen(function* () {
  const p = yield* onPhone("nocturne");
  p.conflict = true;
  const words = texts(byId(p.render(cx()), "ep-bar"));
  expect(words.slice(0, 3)).toEqual(["Changed on disk while you edited it.", "reload theirs", "keep mine"]);
  tap(p, "ep-mine");
  expect(p.conflict).toBe(false);
})));

test("a stale save on a phone asks in the app's confirm: yes (editor.keep-mine) writes mine over theirs; the desktop only marks the conflict", () => run(Effect.gen(function* () {
  const p = yield* onPhone("nocturne");
  const path = p.docs[0].path;
  p.editor.set_value("mine\n");
  p.docs[0].dirty = true;
  host.files.set(path, "theirs\n");
  host.opened.length = 0;
  p.command("save", cx());
  yield* drain;
  expect(p.conflict).toBe(true);
  expect(host.opened.length).toBe(1);
  expect(host.opened[0]).toMatchObject({ mod: "confirm", kind: "dialog", props: { command: { name: "editor.keep-mine" }, yes: "keep mine" } });
  expect(host.opened[0].props.title).toContain("changed on disk");
  host.writes.length = 0;
  p.command("keep-mine", cx());
  yield* drain;
  expect(p.conflict).toBe(false);
  expect(host.writes.at(-1)).toEqual([path, "mine\n"]);
  // The desktop asks nothing: the conflict line is its answer.
  use("nocturne");
  yield* settle;
  const desk = yield* pane("/p/src/b.rs", { view: "text", vim: false });
  desk.editor.set_value("mine\n");
  desk.docs[0].dirty = true;
  host.files.set(desk.docs[0].path, "theirs\n");
  host.opened.length = 0;
  desk.command("save", cx());
  yield* drain;
  expect(desk.conflict).toBe(true);
  expect(host.opened).toEqual([]);
})));

/** Every command a key reaches: keys.json's mod:editor, the leader's map, the editor's own undo and redo, a drawn
 *  tab's keys, the tab menu, the Markdown commands, the scratchpad's more menu, the close question, a conflict. */
const keyed = (): string[] => {
  const keys = JSON.parse(readFileSync(`${import.meta.dir}/../defaults/keys.macos.json`, "utf8"))["mod:editor"] as Record<string, string>;
  const leader = (n: any): string[] => [...n.keys.values()].flatMap((s: any) => (Array.isArray(s) ? [s[0]] : leader(s)));
  const MORE: Record<string, string> = { "copy-path": "copy-path", rendered: "preview-rendered", text: "preview-text", split: "preview-split", wrap: "wrap", vim: "vim" };
  return [...new Set([
    ...Object.values(keys).map((c) => c.replace(/^editor\./, "")), ...leader(LEADER), "undo", "redo",
    ...Object.values(LOOK_COMMAND), ...Object.values(MENU_COMMAND),
    ...Object.keys(COMMANDS).map((n) => `md-${n}`), ...[...MD_IMAGE.keys()].map((n) => `md-${n}`), "md-heading-0", "md-heading-1", "md-heading-2", "md-heading-3",
    ...MORE_ITEMS.map((m: any) => MORE[m.id] ?? `more:${m.id}`), ...ANSWERS.map((a: string) => `ask-${a}`), "conflict-reload", "conflict-keep",
  ])];
};

test("every key's command has a place on the phone, and each place is drawn: the bar, ⋯, a sheet, the chips, or a finger's own", () => run(Effect.gen(function* () {
  // What is drawn where, over the states that show each: the bar's ids, ⋯'s, each sheet's.
  const drawn = new Map<string, Set<string>>();
  const add = (where: string, el: any) => { for (const id of ids(el)) (drawn.get(where) ?? drawn.set(where, new Set()).get(where)!).add(id); };
  const open = (p: any, sheet: string, go: () => void) => { go(); add(sheet, byId(p.render(cx()), `${sheet}-box`)); touchOf(p).held = null; };
  const scenes: (() => Effect.Effect<any, never, any>)[] = [
    () => STATES.problems!(), () => STATES.tabs!(), () => STATES.conflict!(), () => STATES.tsCard!(), () => STATES.asking!(),
    () => pane("/p/docs/n.md", { view: "text", vim: false }),
    () => Effect.gen(function* () { host.files.set("/p/data/rows.csv", "a,b\n1,2\n"); const p = yield* pane("/p/data/rows.csv", { vim: false }); p.openFile("/p/data/rows.csv", cx(), { look: true }); yield* drain; if (!p.look) p.command("preview", cx()); return p; }),
    () => Effect.gen(function* () { const p = yield* STATES.tabs!(); p.select(p.docs[0], cx()); yield* drain; return p; }),
  ];
  for (const scene of scenes) {
    use("nocturne", PHONE);
    const p = yield* scene();
    p.size = { ...PHONE_SIZE };
    if (p.server?.status !== "ready") p.server = { status: "ready", id: 7, name: "srv", caps: { textDocumentSync: 2 } };
    const d = p.render(cx());
    add("bar", byId(d, "ep-bar"));
    add("chips", byId(d, "ep-tabs") ?? new Element());
    for (const sheet of ["ep-card", "ep-ask"]) if (byId(d, `${sheet}-box`) !== undefined) add(sheet, byId(d, `${sheet}-box`));
    if (p.asking !== null) continue;
    open(p, "ep-more", () => tap(p, "ep-head-more"));
    if (p.problems.length > 0) open(p, "ep-problems", () => { tap(p, "ep-head-more"); tap(p, "ep-x-problems"); });
    open(p, "ep-tabmenu", () => { tap(p, "ep-head-more"); tap(p, "ep-x-tab"); });
    if (byId(d, "ep-format") !== undefined) open(p, "ep-md", () => tap(p, "ep-format"));
  }
  const missing: string[] = [];
  for (const c of keyed()) {
    const place = PLACES.get(c);
    const found = place === undefined ? false
      : place.where === "finger" ? place.how !== ""
      : place.where === "chips" ? (drawn.get("chips")?.size ?? 0) > 0
      : place.where === "sheet" ? drawn.get(place.sheet)?.has(place.id) === true
      : drawn.get(place.where === "bar" ? "bar" : "ep-more")?.has(place.id) === true;
    if (!found) missing.push(`${c} -> ${JSON.stringify(place ?? null)}`);
  }
  expect(missing).toEqual([]);
})));
