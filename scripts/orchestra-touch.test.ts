// The orchestra desk on a phone (docs/touch-mods.md): its window's desktop
// trees pinned (every state of orchestra-view.test.ts' batch, both looks,
// recorded before the phone form existed; their hashes in
// scripts/orchestra-touch.desktop.json), then the phone's sheet drawn from
// the same batch, state and acts at 393x852 with the phone's device.
// herdr and gpui are orchestra-host.ts' stand-ins, the machine the kit's
// test layers. Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// OT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, setSystemTime, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import { tree } from "./draw-record.ts";
import { BLOCKED, IDLE, MAIN, RED, TIER0, context, key, newHost, services, standIn, until, use } from "./orchestra-host.ts";
import type { Moment } from "./orchestra-host.ts";
import * as F from "./fixtures/orchestra.ts";

const host = newHost();

standIn(host);

const desk: typeof import("../defaults/mods/orchestra/main.ts") = require("../defaults/mods/orchestra/main.ts");

/** A desk opened at `m` (the clock at its time) on the device the host says, read once and its [4] read. */
async function open(m: Moment, props: unknown = { overlay: "w1" }) {
  setSystemTime(new Date(F.ms(m.now)));
  host.props = props;
  host.store.clear();

  for (const list of [host.opened, host.closed, host.runs, host.notes, host.calls, host.hc, host.clip]) list.length = 0;

  const s = services(m, host);

  desk.useServices(s.layer);

  const { cx, seen } = context(host);
  const v = new desk.default();

  v.init(undefined, cx);
  await until(() => host.store.has("orchestra.batch") && v.installed.size > 0);
  await until(() => v.detail !== null);

  return { v, cx, seen, s };
}

/** Keys pressed in turn, the copy's reads finished after each. */
async function press(d: Awaited<ReturnType<typeof open>>, ...keys: string[]) {
  for (const k of keys) {
    d.v.key(key(k), d.cx);
    d.v.render(d.cx);
    await until(() => d.v.fx?.running() === 2);
  }
}

type Opened = Awaited<ReturnType<typeof open>>;

/** The desktop states drawn, by name: each opens a desk and puts it in its state. */
const STATES: Record<string, () => Promise<Opened>> = {
  working: () => open(MAIN),
  workingDiff: async () => { const d = await open(MAIN); await press(d, "j", "j", "j", "d"); await until(() => d.v.detail?.tab === "diff"); return d; },
  workingLog: async () => { const d = await open(MAIN); await press(d, "l"); await until(() => d.v.detail?.tab === "log"); return d; },
  blocked: () => open(BLOCKED),
  blockedScreen: async () => { const d = await open(BLOCKED); await press(d, "tab", "s"); await until(() => d.v.detail?.tab === "screen"); return d; },
  red: () => open(RED),
  idle: () => open(IDLE),
  idleAsks: async () => { const d = await open(IDLE); await press(d, "1"); return d; },
  tier0: () => open(TIER0),
  keys: async () => { const d = await open(MAIN); await press(d, "?"); return d; },
  follow: async () => { const d = await open(MAIN); await press(d, "f"); return d; },
};

const hash = (drawn: unknown) => createHash("sha256").update(JSON.stringify(tree(drawn))).digest("hex").slice(0, 16);

test("the desktop draws as before the phone form, in both looks (element trees recorded then)", async () => {
  const now: Record<string, unknown> = {};
  const hashes: Record<string, string> = {};

  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      use(host, look);
      host.device = DESKTOP;

      const d = await state();
      const drawn = d.v.render(d.cx);

      now[`${look}:${name}`] = tree(drawn);
      hashes[`${look}:${name}`] = hash(drawn);
      await d.v.close();
    }
  }

  use(host, "nocturne");

  if (process.env.OT_RECORD !== undefined) {
    writeFileSync(process.env.OT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.OT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/orchestra-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());

  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});
