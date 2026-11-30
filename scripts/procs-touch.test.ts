// The process deck on a phone (docs/touch-mods.md): drawn from the same
// state and acts as the desktop's at 393x852 with the phone test layer, in
// both looks; and the desktop's draw unchanged (each state's element tree
// recorded before the phone layout existed; their hashes in
// scripts/procs-touch.desktop.json). herdr, gpui-kit and gpui-base are
// procs-host.ts' one stand-in, with the device the test says.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// PT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, setSystemTime, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, deviceTest } from "@fireflies/kit/testing";
import { SYS } from "./fixtures/procs.ts";
import { byId, callOf, context, newHost, probe, procsServices, standIn, texts, tree, use } from "./procs-host.ts";

setSystemTime(new Date(1_700_000_000_000));

const host = newHost();
const dev = deviceTest(DESKTOP);

standIn(host, { device: () => dev.device() });

const deck: typeof import("../defaults/mods/procs/main.ts") = require("../defaults/mods/procs/main.ts");
const L: typeof import("../defaults/mods/procs/logic.ts") = require("../defaults/mods/procs/logic.ts");
const S: typeof import("../defaults/mods/procs/sys.ts") = require("../defaults/mods/procs/sys.ts");
const V: typeof import("../defaults/mods/procs/vitals.ts") = require("../defaults/mods/procs/vitals.ts");

const key = (k: string, shift = false) => ({ key: k, key_char: k.length === 1 ? k : null, keystroke: k, modifiers: { shift, control: false, alt: false, platform: false, function: false } }) as any;

/** A deck opened with `props`, the fake machine's reading and two system readings set; `setup` then. */
function open(props: unknown, setup: (d: InstanceType<typeof deck.default>, cx: any) => void = () => {}) {
  host.props = props;
  host.store.clear();
  deck.useServices(procsServices(host).layer);

  const made = context(host);
  const d = new deck.default();

  d.init(undefined, made.cx);
  d.snap = L.parseProbe(probe());
  d.ix = L.index(d.snap.procs);
  d.track(d.snap.procs);

  const r1 = S.parseSys(SYS, 1_700_000_000_000 - 1000);
  const r2 = S.parseSys(SYS, 1_700_000_000_000);

  d.now = S.measure(r2, r1);
  d.sys = V.record(V.record(V.emptyHistory(), S.measure(r1, null)), d.now);
  d.render();
  setup(d, made.cx);

  return Object.assign(d, { test: made });
}

/** The desktop states drawn, by name. */
const STATES: Record<string, () => any> = {
  procs: () => open({ overlay: "w1" }),
  detail: () => open({ overlay: "w1" }, (d) => { d.cur.procs = { key: null, at: 4 }; }),
  ports: () => open({ overlay: "w1", tab: "ports" }),
  help: () => open({ overlay: "w1" }, (d) => { d.help = true; }),
  menu: () => open({ overlay: "w1" }, (d, cx) => { d.cur.procs = { key: null, at: 4 }; d.render(); d.onKey(key("m"), cx); }),
  ask: () => open({ overlay: "w1" }, (d, cx) => { d.cur.procs = { key: null, at: 4 }; d.render(); d.onKey(key("x"), cx); }),
  filter: () => open({ overlay: "w1" }, (d, cx) => { d.onKey(key("/"), cx); d.onKey(key("n"), cx); d.onKey(key("o"), cx); }),
  pane: () => open({ tab: "procs", slot: "s1" }),
  all: () => open({ overlay: "w1" }, (d, cx) => { d.onKey(key("a"), cx); }),
  portMenu: () => open({ overlay: "w1", tab: "ports" }, (d, cx) => { d.render(); d.onKey(key("m"), cx); }),
  failed: () => open({ overlay: "w1" }, (d) => { d.snap = L.parseProbe(""); d.ix = L.index([]); d.failed = "ps: not permitted"; }),
};

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", async () => {
  const now: Record<string, string> = {};

  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      use(host, look);
      dev.set(DESKTOP);
      // The look and the device are read once a turn: the next state draws in a fresh one.
      await Promise.resolve();
      now[`${look}:${name}`] = JSON.stringify(tree(state().render()));
    }
  }

  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));

  if (process.env.PT_RECORD !== undefined) {
    writeFileSync(process.env.PT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.PT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/procs-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});
