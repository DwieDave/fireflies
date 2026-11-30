// The process deck by layout (defaults/mods/procs, docs/plain-look.md): in
// nocturne it draws what integrate drew, call for call
// (scripts/fixtures/procs/nocturne.json, recorded from integrate's deck at a
// fixed clock over the fake machine's reading: processes, a process's detail,
// ports, the keys, the row menu, the end-it question, the find line typing, as
// a pane, a reading that failed); in main's plain look no checker, upstream's
// popover for the menu and its frame.
// Its own process: it stands in for herdr, gpui-kit and gpui-base (procs-host.ts).

import { expect, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { SYS } from "./fixtures/procs.ts";
import { context, newHost, probe, procsServices, standIn, tree, use } from "./procs-host.ts";

setSystemTime(new Date(1_700_000_000_000));

const host = newHost();

standIn(host);

const deck: typeof import("../defaults/mods/procs/main.ts") = require("../defaults/mods/procs/main.ts");
const L: typeof import("../defaults/mods/procs/logic.ts") = require("../defaults/mods/procs/logic.ts");
const S: typeof import("../defaults/mods/procs/sys.ts") = require("../defaults/mods/procs/sys.ts");
const V: typeof import("../defaults/mods/procs/vitals.ts") = require("../defaults/mods/procs/vitals.ts");
const BEFORE = JSON.parse(readFileSync(`${import.meta.dir}/fixtures/procs/nocturne.json`, "utf8"));

const key = (k: string) => ({ key: k, key_char: k.length === 1 ? k : null, keystroke: k, modifiers: { shift: false, control: false, alt: false, platform: false, function: false } }) as any;

/** A deck opened with `props`, its reading and two system readings set as integrate's recording had them; `setup` then. */
function open(props: unknown, setup: (d: InstanceType<typeof deck.default>, cx: any) => void = () => {}) {
  host.props = props;
  host.store.clear();
  deck.useServices(procsServices(host).layer);

  const { cx } = context(host);
  const d = new deck.default();

  d.init(undefined, cx);
  d.snap = L.parseProbe(probe());
  d.ix = L.index(d.snap.procs);
  d.track(d.snap.procs);

  const r1 = S.parseSys(SYS, 1_700_000_000_000 - 1000);
  const r2 = S.parseSys(SYS, 1_700_000_000_000);

  d.now = S.measure(r2, r1);
  d.sys = V.record(V.record(V.emptyHistory(), S.measure(r1, null)), d.now);
  d.render();
  setup(d, cx);

  return d;
}

const plain = (v: unknown) => JSON.parse(JSON.stringify(tree(v)));

test("nocturne draws what integrate drew: processes, detail, ports, keys, menu, question, find, pane, failed", () => {
  use(host, "nocturne");
  expect(plain(open({ overlay: "w1" }).render())).toEqual(BEFORE.procs);
  expect(plain(open({ overlay: "w1" }, (d) => { d.cur.procs.at = 4; d.render(); d.cur.procs.at = 4; }).render())).toEqual(BEFORE.detail);
  expect(plain(open({ overlay: "w1", tab: "ports" }).render())).toEqual(BEFORE.ports);
  expect(plain(open({ overlay: "w1" }, (d) => { d.help = true; }).render())).toEqual(BEFORE.help);
  expect(plain(open({ overlay: "w1" }, (d, cx) => { d.cur.procs.at = 4; d.render(); d.onKey(key("m"), cx); }).render())).toEqual(BEFORE.menu);
  expect(plain(open({ overlay: "w1" }, (d, cx) => { d.cur.procs.at = 4; d.render(); d.onKey(key("x"), cx); }).render())).toEqual(BEFORE.ask);
  expect(plain(open({ overlay: "w1" }, (d, cx) => { d.onKey(key("/"), cx); d.onKey(key("n"), cx); d.onKey(key("o"), cx); }).render())).toEqual(BEFORE.filter);
  expect(plain(open({ tab: "procs", slot: "s1" }).render())).toEqual(BEFORE.pane);
  expect(plain(open({ overlay: "w1" }, (d) => { d.snap = L.parseProbe(""); d.ix = L.index([]); d.failed = "ps: not permitted"; }).render())).toEqual(BEFORE.failed);
});

test("main's plain look: no checker, upstream's popover frame and menu, line icons for the art", () => {
  use(host, "main");

  const drawn = JSON.stringify(plain(open({ overlay: "w1" }, (d, cx) => { d.cur.procs.at = 4; d.render(); d.onKey(key("m"), cx); }).render()));

  expect(drawn).not.toContain('"kind":"checkerboard');
  expect(drawn).toContain('"rounded",[10]');
  expect(drawn).toContain('"rounded",[8]');
  expect(drawn).toContain("mods/nocturne/plain/list-tree.svg");
  expect(drawn).not.toContain("mods/nocturne/art/");
  use(host, "nocturne");
});
