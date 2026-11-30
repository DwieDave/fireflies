// The Markdown viewer on a phone (docs/touch-mods.md): drawn from the same
// state as the desktop's at 393x852 with the phone test layer, in both looks;
// and the desktop's draw unchanged (each state below recorded before the
// phone layout existed, in both looks; their hashes in
// scripts/markdown-touch.desktop.json). herdr is markdown-host.ts' one
// stand-in, with the look and the device the test says; gpui records.
// Its own process: mock.module is process-wide.
//
// MDT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, mock, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { PHONE, PHONE_SIZE } from "@fireflies/kit/testing";
import { byId, callOf, handler, layouts, texts, theme, tree } from "./draw-record.ts";
import { hostContext, markdownHerdr, newHost, recordingGpui } from "./markdown-host.ts";

const host = newHost();

mock.module("herdr", () => markdownHerdr(host, theme));
recordingGpui();

const M: typeof import("../defaults/mods/markdown/main.ts") = require("../defaults/mods/markdown/main.ts");
const { cx } = hostContext();

const TEXT = [
  "# Notes", "", "Some *text* with a [link](other.md), a [table](data.csv) and https://example.com.", "",
  "- [ ] one task", "- [x] a done one", "", "![pic](pic.png)", "", "## Code", "", "```ts", "const a = 1;", "```", "",
].join("\n");

let looks = 0;

/** Draws from the next turn in `name`'s look on `d`. */
const use = async (name: "nocturne" | "main", d: DeviceInfo = DESKTOP) => {
  looks += 1;
  host.layout = layouts[name];
  host.shared.layout = `${name}-${looks}`;
  host.device = d;
  await Promise.resolve();
};

/** A viewer showing `text` from /d/notes.md (no runs: what a render reads is set here), then `extra`. */
const viewer = (text: string | null = TEXT, extra: Record<string, unknown> = {}): any => {
  const v: any = new M.default();

  v.path = "/d/notes.md";
  v.show({ text, error: null });
  Object.assign(v, extra);

  return v;
};

/** The desktop states drawn, by name. */
const STATES: Record<string, () => any> = {
  doc: () => viewer(),
  raw: () => viewer(TEXT, { raw: true }),
  back: () => viewer(TEXT, { history: [{ path: "/d/index.md", scrollY: 40 }] }),
  link: () => viewer(TEXT, { sel: 1 }),
  keys: () => viewer(TEXT, { keysShown: true }),
  gone: () => viewer(null, { error: "It isn't there (moved or deleted?)" }),
  reading: () => viewer(null),
  remote: () => viewer(TEXT, { on: "box" }),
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

  if (process.env.MDT_RECORD !== undefined) {
    writeFileSync(process.env.MDT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.MDT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/markdown-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});
