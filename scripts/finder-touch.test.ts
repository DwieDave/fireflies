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
