// The preview on a phone (docs/touch-mods.md): the pane (preview/main.ts over
// @fireflies/viewer) drawn from the same state as the desktop's at 393x852
// with the phone test layer, in both looks; and the desktop's draw unchanged
// (each of preview-host.ts' STATES recorded before the phone layout existed,
// in both looks; their hashes in scripts/preview-touch.desktop.json). herdr is
// preview-host.ts' one stand-in, with the look and the device the test says;
// gpui records. Its own process: mock.module is process-wide.
//
// PVT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { STATES, newHost, standIn, theme, tree, use } from "./preview-host.ts";
import type { State } from "./preview-host.ts";

const host = newHost();

standIn(host, theme);

const Pane: typeof import("../defaults/mods/preview/main.ts") = require("../defaults/mods/preview/main.ts");
const Table: typeof import("../defaults/lib/@fireflies/viewer/table.ts") = require("../defaults/lib/@fireflies/viewer/table.ts");
const Diff: typeof import("../defaults/lib/@fireflies/viewer/diff.ts") = require("../defaults/lib/@fireflies/viewer/diff.ts");

/** A context whose timers wait (a render asks none here). */
const cx: any = { notify() {}, stop_propagation() {}, write_to_clipboard(t: string) { cx.clip = t; }, timer: { after: () => ({ cancel() {} }) } };

/** A preview pane in `state` (its slot p1), as a read leaves it. */
const pane = (state: State): any => {
  const v: any = new Pane.default();

  v.slot = "p1";
  Object.assign(v, state.set);

  if (state.table !== undefined) v.grid = Table.table(state.table, { header: true });

  if (state.patch !== undefined) v.patch = Diff.parse(state.patch);

  return v;
};

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", async () => {
  const now: Record<string, string> = {};

  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      use(host, look);
      await Promise.resolve();
      now[`${look}:${name}`] = JSON.stringify(tree(pane(state).render(cx)));
    }
  }

  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));

  if (process.env.PVT_RECORD !== undefined) {
    writeFileSync(process.env.PVT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.PVT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/preview-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});
