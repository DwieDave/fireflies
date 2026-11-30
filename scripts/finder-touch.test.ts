// The finder (the files / grep picker) on a phone (docs/touch-mods.md): drawn
// from the same state as the desktop's at 393x852 with the phone test layer,
// in both looks; and the desktop's draw unchanged (each state below recorded
// before the phone layout existed, in both looks, every row of its list drawn;
// their hashes in scripts/finder-touch.desktop.json). herdr is finder-host.ts'
// one stand-in, with the look and the device the test says; gpui records.
// Its own process: mock.module is process-wide.
//
// FDT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, mock, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { PHONE } from "@fireflies/kit/testing";
import { byId, callOf, handler, layouts, texts, theme, tree } from "./draw-record.ts";
import { finderHerdr, hostContext, newHost, recordingGpui } from "./finder-host.ts";

const host = newHost();

/** The one text box every picker here holds (its value is what's typed). */
const input = { v: "", value() { return this.v; }, on() { return true; }, focus() {}, release() { return true; } };

mock.module("herdr", () => finderHerdr(host, theme));
recordingGpui(input);

const F: typeof import("../defaults/mods/finder/main.ts") = require("../defaults/mods/finder/main.ts");
const L: typeof import("../defaults/mods/finder/logic.ts") = require("../defaults/mods/finder/logic.ts");
const { cx } = hostContext();

let looks = 0;

/** Draws from the next turn in `name`'s look on `d`. */
const use = async (name: "nocturne" | "main", d: DeviceInfo = DESKTOP) => {
  looks += 1;
  host.layout = layouts[name];
  host.shared.layout = `${name}-${looks}`;
  host.device = d;
  await Promise.resolve();
};

const FILES = [
  { path: "src/main.rs", git: "M", ranges: [[4, 8]] }, { path: "src/lib/mod.rs", git: null, ranges: [[0, 3]] },
  { path: "README.md", git: "A", ranges: [] }, { path: "docs/manual/main.md", git: "?", ranges: [[12, 16]] },
] as const;

const MATCHES = [
  { path: "src/main.rs", line: 3, col: 4, text: "fn main() {", ranges: [[3, 7]] }, { path: "src/main.rs", line: 9, col: 0, text: "    main_loop();", ranges: [[4, 8]] },
  { path: "README.md", line: 1, col: 2, text: "# main", ranges: [[2, 6]] },
] as const;

/** A picker in /repo (no runs: what a render reads is set here), `typed` in its box, then `extra`. */
const picker = (mode: "files" | "grep", typed: string, extra: Record<string, unknown> = {}): any => {
  const p: any = new F.default();

  input.v = typed;
  p.input = input;
  p.mode = mode;
  p.root = "/home/me/repo";
  p.finding = false;
  p.ms = 12;

  if (mode === "files") {
    p.rows = FILES.map((f) => ({ head: false, path: f.path, file: f }));
    p.total = 214;
  } else {
    p.rows = L.grepRows(MATCHES);
    p.total = MATCHES.length;
    p.files = 2;
  }

  p.at = L.first(p.rows);
  Object.assign(p, extra);

  return p;
};

const PREVIEW = { path: "/home/me/repo/src/main.rs", line: 3, count: 3, from: 2, lines: ["", "fn main() {", "}"], runs: [[], [["fn main() {", null]], [["}", null]]], lang: "rust", note: null };

/** The desktop states drawn, by name. */
const STATES: Record<string, () => any> = {
  files: () => picker("files", "main"),
  grep: () => picker("grep", "main"),
  regex: () => picker("grep", "ma.n", { regex: true }),
  fuzzy: () => picker("grep", "main", { fuzzy: true }),
  scanning: () => picker("files", "main", { note: "indexing the folder… (results grow)" }),
  nothing: () => picker("files", "zzz", { rows: [], total: 0, at: -1 }),
  greptyped: () => picker("grep", "", { rows: [], total: 0, at: -1 }),
  gone: () => picker("files", "", { rows: [], root: null, note: "~/gone isn't there any more" }),
  preview: () => picker("grep", "main", { size: { width: 1100, height: 640 }, preview: PREVIEW }),
  picked: () => picker("files", "main", { at: 2 }),
};

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", async () => {
  const now: Record<string, string> = {};

  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      await use(look);
      now[`${look}:${name}`] = JSON.stringify(tree(state().render(cx)));
    }
  }

  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));

  if (process.env.FDT_RECORD !== undefined) {
    writeFileSync(process.env.FDT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.FDT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/finder-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});

// ---- the phone

const P: typeof import("../defaults/mods/finder/phone.ts") = require("../defaults/mods/finder/phone.ts");

/** A picker on the phone in `look`, 393x852. */
const onPhone = async (look: "nocturne" | "main", mode: "files" | "grep" = "files", typed = "main", extra: Record<string, unknown> = {}) => {
  await use(look, PHONE);

  return picker(mode, typed, { size: { width: 393, height: 852 }, ...extra });
};
const words = (v: unknown) => texts(v).filter((w) => w !== "" && w !== "‹" && w !== "⋯");
const press = (p: any, id: string) => handler(byId(p.render(cx), id), "on_click")({}, cx);
/** Every recorded element under `v`, in drawing order. */
const all = (v: unknown, out: any[] = []): any[] => {
  if (Array.isArray(v)) {
    for (const x of v) all(x, out);

    return out;
  }

  if (v === null || typeof v !== "object" || !("calls" in v)) return out;

  out.push(v);
  for (const [, a] of (v as any).calls) all(a, out);

  return out;
};
/** The list (a virtual list: its id is its first argument) and its drawn rows (all of them here). */
const listOf = (drawn: unknown) => all(drawn).find((e) => e.kind.startsWith('v_virtual_list(["fd-rows"'));
const rowsOf = (drawn: unknown) => callOf(listOf(drawn), "rows")[0]?.[0] as any[];

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the mode over the folder and the count, the chips, rows of 56, the query at the foot clear of the home indicator, no keys`, async () => {
    const p = await onPhone(look);
    const drawn = p.render(cx);

    expect(byId(drawn, "finder-phone")).toBeDefined();
    expect(byId(drawn, "finder")).toBeUndefined();
    expect(words(byId(drawn, "fd-head"))).toEqual(["find a file", "~/repo · 4 of 214"]);
    expect(byId(drawn, "fd-head-more")).toBeUndefined();
    expect(JSON.stringify(callOf(byId(drawn, "fd-head-back"), "size"))).toBe("[[44]]");
    expect(words(byId(drawn, "fd-modes"))).toEqual(["files", "grep"]);
    expect(typeof callOf(listOf(drawn), "on_item_click")[0]?.[0]).toBe("function");
    expect(callOf(byId(drawn, "fd-file-0"), "min_h")).toEqual([[56]]);
    expect(words(byId(drawn, "fd-file-0"))).toEqual(["M", "main", ".rs", "src"]);
    expect(byId(drawn, "picker-preview")).toBeUndefined();
    expect(byId(byId(drawn, "fd-bar"), "fd-query")).toBeDefined();
    expect(callOf(byId(drawn, "fd-bar"), "pb")).toEqual([[12 + 34]]);
    expect(words(drawn).some((w) => /^(esc|enter|tab|ctrl-[a-z]|cmd-p|pgup pgdn)$/.test(w))).toBe(false);
    expect(JSON.stringify(tree(drawn)).includes('"rounded"')).toBe(look === "main");
    expect(rowsOf(drawn).length).toBe(4);
  });
}

test("grep: each file's name over its lines, each line with its number; ⋯ holds regex and fuzzy lines", async () => {
  const p = await onPhone("nocturne", "grep");
  const drawn = p.render(cx);

  expect(words(byId(drawn, "fd-head"))).toEqual(["grep", "~/repo · 3 lines in 2 files"]);
  expect(words(byId(drawn, "fd-head-0"))).toEqual(["main.rs", "src", "2"]);
  expect(callOf(byId(drawn, "fd-head-0"), "h")).toEqual([[44]]);
  expect(words(byId(drawn, "fd-line-1"))).toContain("3");
  expect(byId(drawn, "fd-head-more")).toBeDefined();

  let queried = 0;

  p.query = () => { queried += 1; };
  press(p, "fd-head-more");
  expect(words(byId(p.render(cx), "fd-held-box"))).toEqual(["grep", "regex", "off", "fuzzy lines", "off"]);
  press(p, "fd-x-regex");
  expect([p.regex, p.fuzzy, queried]).toEqual([true, false, 1]);
  expect(byId(p.render(cx), "fd-held-box")).toBeUndefined();
  expect(words(byId(p.render(cx), "fd-head"))[0]).toBe("grep (regex)");
  press(p, "fd-head-more");
  press(p, "fd-x-fuzzy");
  expect([p.regex, p.fuzzy, queried]).toEqual([false, true, 2]);
});

test("a tap on a row opens it, as enter does; a chip switches the mode; ‹ closes the picker", async () => {
  host.props = { mode: "files", folder: "/home/me/repo", overlay: "o7" };

  const p = await onPhone("main");
  let opened = -1;

  p.open = () => { opened = p.at; };
  handler(listOf(p.render(cx)), "on_item_click")(`${p.gen}:2`);
  expect(opened).toBe(2);

  const modes: string[] = [];

  p.setMode = (m: string) => { modes.push(m); };
  press(p, "fd-mode-grep");
  expect(modes).toEqual(["grep"]);
  press(p, "fd-head-back");
  expect(host.closed).toContain("o7");
});

test("what the search says shows under the chips; an empty list says why", async () => {
  const p = await onPhone("nocturne", "files", "zzz", { rows: [], total: 0, at: -1 });

  expect(words(byId(p.render(cx), "fd-list"))).toEqual(["No file matches."]);

  const q = await onPhone("nocturne", "files", "main", { note: "indexing the folder… (results grow)" });

  expect(words(q.render(cx))).toContain("indexing the folder… (results grow)");
});

test("every key the picker takes has a place on the phone: the head, a chip, ⋯ or a finger's own", async () => {
  host.props = { overlay: "o1" };

  const tried = ["down", "up", "ctrl-n", "ctrl-p", "pagedown", "pageup", "tab", "shift-tab", "ctrl-r", "ctrl-t", "escape", "enter", "a", "ctrl-x", "left", "space"];
  const taken: string[] = [];

  for (const k of tried) {
    const p = picker("grep", "main");
    let stopped = false;
    const closed = host.closed.length;

    p.query = () => {};
    p.onKey({ keystroke: k }, { notify() {}, stop_propagation() { stopped = true; } });
    if (stopped || host.closed.length > closed) taken.push(k);
  }

  // enter is the box's: its submit opens the picked row.
  expect([...taken, "enter"].sort()).toEqual([...P.PLACES.keys()].sort());

  const p = await onPhone("nocturne", "grep");
  const drawn = p.render(cx);
  const more = new Set(P.moreItems(p).map((x) => x.id));

  for (const [k, at] of P.PLACES) {
    if (at.where === "more") expect([k, more.has(at.id)]).toEqual([k, true]);
    else if (at.where !== "finger") expect([k, byId(drawn, at.id) !== undefined]).toEqual([k, true]);
  }
});
