// The usage pane on a phone (docs/touch-mods.md): drawn from the same state
// as the desktop's at 393x852 with the phone test layer, in both looks; and
// the desktop's draw unchanged (each of usage-host.ts' STATES recorded before
// the phone layout existed, in both looks; their hashes in
// scripts/usage-touch.desktop.json). herdr, gpui-kit and gpui-base are
// usage-host.ts' one stand-in, with the device the test says.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// UT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, setSystemTime, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import { deviceTest } from "@fireflies/kit/testing";
import { NOW, STATES, drawState, newHost, standIn, use } from "./usage-host.ts";

setSystemTime(new Date(NOW));

const host = newHost();
const dev = deviceTest(DESKTOP);

standIn(host, { device: () => dev.device() });

const pane: typeof import("../defaults/mods/usage/main.ts") = require("../defaults/mods/usage/main.ts");

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", async () => {
  const now: Record<string, string> = {};

  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      use(host, look);
      dev.set(DESKTOP);
      // The look and the device are read once a turn: the next state draws in a fresh one.
      await Promise.resolve();
      now[`${look}:${name}`] = JSON.stringify(drawState(host, pane.default, state));
    }
  }

  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));

  if (process.env.UT_RECORD !== undefined) {
    writeFileSync(process.env.UT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.UT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/usage-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});
