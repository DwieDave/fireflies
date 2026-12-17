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
import { Effect } from "effect";
import { SYS } from "./fixtures/procs.ts";
import { byId, callOf, context, flush, handler, made, newHost, probe, procsServices, resetHost, standIn, texts, tree, until, use } from "./procs-host.ts";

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

// ---- the phone

const P: typeof import("../defaults/mods/procs/phone.ts") = require("../defaults/mods/procs/phone.ts");
const A: typeof import("../defaults/mods/procs/phone-acts.ts") = require("../defaults/mods/procs/phone-acts.ts");
const M: typeof import("../defaults/mods/procs/menu.ts") = require("../defaults/mods/procs/menu.ts");
const ST: typeof import("../defaults/mods/procs/state.ts") = require("../defaults/mods/procs/state.ts");

/** A deck on the phone in `look`, drawn at 393x852 (`props`: a pane, as the iOS app opens it). */
const onPhone = async (look: "nocturne" | "main", props: Record<string, unknown> = { tab: "procs", slot: "s1" }) => {
  resetHost(host);
  use(host, look);
  dev.set(PHONE);
  await Promise.resolve();

  const d = open(props);

  P.touchOf(d).size = { ...PHONE_SIZE };

  return d;
};
const json = (v: unknown) => JSON.stringify(tree(v));
const click = (d: any, id: string) => handler(byId(d.render(), id), "on_click")({}, d.test.cx);
/** A row's left press handler (on_mouse_down("left", …)). */
const down = (el: unknown) => callOf(el, "on_mouse_down")[0]![1] as (e: unknown, cx: unknown) => void;
/** A finger down on `id` and up again (a tap), on the deck as drawn now. */
const tap = (d: any, id: string) => {
  const drawn = d.render();

  down(byId(drawn, id))({ position: { x: 30, y: 300 } }, d.test.cx);
  (callOf(byId(drawn, "procs-phone"), "on_mouse_up")[0]![1] as any)({}, d.test.cx);
};
/** A finger held on `id` past the hold's time. */
const hold = (d: any, id: string) => {
  down(byId(d.render(), id))({ position: { x: 30, y: 300 } }, d.test.cx);
  d.test.advance(450);
};
const run = (e: Effect.Effect<void>) => Effect.runPromise(e);

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: whose processes, the readings in a line, the chips, rows of 56 by depth, the find field at the foot, no keys`, async () => {
    const d = await onPhone(look);
    const drawn = d.render();
    const words = texts(drawn);

    expect(byId(drawn, "procs-phone")).toBeDefined();
    expect(byId(drawn, "procs-deck")).toBeUndefined();
    expect(words.filter((w) => w !== "")[0]).toBe("fireflies");
    expect(texts(byId(drawn, "pp-readings"))[0]).toMatch(/^cpu \d+% · mem \d+%/);
    expect(words).toContain("processes 8");
    expect(words).toContain("ports 2");
    expect(JSON.stringify(callOf(byId(drawn, "pp-row-p:52391"), "min_h"))).toBe("[[56]]");
    expect(texts(byId(drawn, "pp-row-p:52391"))).toEqual(["rustc", "--crate-name herdr_app --edition=2021 src/main.rs", "98.2% · 1.9G"]);
    expect(JSON.stringify(callOf(byId(drawn, "pp-row-p:52391")?.calls.find(([k]) => k === "child")?.[1][0], "pl"))).toBe(`[[${20 + 16 * 7}]]`);
    expect(byId(drawn, "pp-find")).toBeDefined();
    expect(JSON.stringify(callOf(byId(drawn, "pp-bar"), "pb"))).toBe(`[[${12 + 34}]]`);
    expect(JSON.stringify(callOf(byId(drawn, "pp-head-more"), "size"))).toBe("[[44]]");
    expect(words.some((w) => /^(esc|enter|space|\? keys|x|X|K)$/.test(w))).toBe(false);
    expect(json(drawn).includes("checkerboard")).toBe(look === "nocturne");
    expect(json(drawn).includes('"rounded"')).toBe(look === "main");
  });
}

test("a tap folds a space or a tab; on a process it picks it: its whole command and pid under it, end… and its terminal in the bar", async () => {
  const d = await onPhone("nocturne");

  tap(d, "pp-row-s:s1");
  expect(byId(d.render(), "pp-row-p:52391")).toBeUndefined();
  tap(d, "pp-row-s:s1");
  tap(d, "pp-row-p:41872");

  const drawn = d.render();

  expect(texts(byId(drawn, "pp-detail-41872"))).toEqual(["claude --model claude-opus-5-5 --effort high", "pid 41872 · parent zsh 1467 · up 1:12:04"]);
  expect(texts(byId(drawn, "pp-bar")).filter((w) => w !== "")).toEqual(["end…", "its terminal"]);
  click(d, "pp-bar-go");
  expect(host.runs).toContainEqual(["pane.focus", { terminal: "t4" }]);
});

test("a hold opens the row's menu at the foot, the row named first, no keys; an entry runs", async () => {
  const d = await onPhone("main");

  hold(d, "pp-row-p:52391");
  expect(d.menu?.key).toBe("p:52391");

  const box = byId(d.render(), "pp-menu-box");
  const words = texts(box).filter((w) => w !== "");

  expect(words[0]).toBe("rustc 52391");
  for (const w of ["open its folder", "copy pid", "copy command line", "end (TERM)", "force end (KILL)"]) expect(words).toContain(w);
  expect(words).not.toContain("p");
  const [height] = callOf(box, "h")[0] as number[];
  expect((callOf(box, "top")[0] as number[])[0]).toBe(852 - 34 - 8 - height!);
  click(d, "pp-mi-2");
  expect(host.clip).toEqual(["52391"]);
  expect(d.menu).toBe(null);
});

test("end… asks in a sheet at the foot; end it sends TERM; keep it lets it be", async () => {
  const d = await onPhone("nocturne");

  host.alive.add(52391);
  tap(d, "pp-row-p:52391");
  click(d, "pp-bar-end");
  expect(texts(byId(d.render(), "pp-ask-box")).filter((w) => w !== "")).toEqual(["End rustc (52391)?", "TERM first: it can clean up.", "keep it", "end it"]);
  click(d, "pp-ask-no");
  expect(d.ask).toBe(null);
  click(d, "pp-bar-end");
  click(d, "pp-ask-yes");
  await run(until(() => host.calls.some((c) => c[0] === "kill")));
  expect(host.calls).toContainEqual(["kill", "-TERM", "52391"]);
});

test("the ports chip: each port with its process and where it runs; open ↗ opens a web pane, copy the address", async () => {
  const d = await onPhone("main");

  click(d, "pp-tab-ports");
  expect(d.tab).toBe("ports");

  const drawn = d.render();

  expect(texts(byId(drawn, "pp-row-5173:50118"))).toContain(":5173");
  expect(texts(byId(drawn, "pp-bar")).filter((w) => w !== "")).toEqual(["copy address", "end…", "open ↗"]);
  click(d, "pp-bar-copy");
  expect(host.clip).toEqual(["http://localhost:5173"]);
  click(d, "pp-bar-open");
  expect(JSON.stringify(host.runs)).toContain("5173");
});

test("a tap on a port opens it (a web pane on http://localhost, the deck closes); a hold's menu opens it over https too", async () => {
  // From home, as the iOS app opens it: an overlay of its own.
  const d = await onPhone("nocturne", { overlay: "w1" });

  click(d, "pp-tab-ports");
  expect(texts(d.render()).filter((w) => w.startsWith("tap: "))).toEqual(["tap: open it · hold: its menu (https, copy, end)"]);
  host.runs.length = 0;
  tap(d, "pp-row-5173:50118");
  // As enter opens it: the focused tab's web pane if it has one (browser.open), else app.open_url.
  expect(host.runs).toHaveLength(1);
  expect(host.runs[0]![0]).toMatch(/^(app\.open_url$|browser\.open:)/);
  expect(JSON.stringify(host.runs)).toContain("http://localhost:5173");
  expect(host.closed).toContain("w1");

  host.runs.length = 0;
  hold(d, "pp-row-5173:50118");

  const words = texts(byId(d.render(), "pp-menu-box")).filter((w) => w !== "");

  expect(words.slice(1, 3)).toEqual(["open in a web pane", "open over https"]);
  click(d, "pp-mi-https");
  expect(host.runs).toContainEqual(["app.open_url", { url: "https://localhost:5173", in: "app" }]);
  expect(d.menu).toBe(null);
});

test("on the processes chip a tap still only picks a row: no page opens", async () => {
  const d = await onPhone("main");

  host.runs.length = 0;
  tap(d, "pp-row-p:52391");
  expect(host.runs.some(([n]) => n === "app.open_url")).toBe(false);
});

test("⋯: whose processes, the sort by each column, read again; the find field filters as it's typed", async () => {
  const d = await onPhone("nocturne");

  click(d, "pp-head-more");

  const words = texts(byId(d.render(), "pp-held-box")).filter((w) => w !== "");

  expect(words.slice(0, 3)).toEqual(["processes", "every process of dev", "sort by name"]);
  expect(words).toContain("read again now");
  click(d, "pp-x-sort-cpu");
  expect(d.sorts.procs).toEqual({ col: "cpu", dir: "desc" });
  expect(P.touchOf(d).held).toBe(null);
  (P.touchOf(d).find as any).type("vite", d.test.cx);
  expect(d.query).toBe("vite");
  expect(byId(d.render(), "pp-row-p:52391")).toBeUndefined();
  expect(byId(d.render(), "pp-row-p:50118")).toBeDefined();
});

test("every key of the deck has a place on the phone: a row's hold menu, ⋯, the bar, or a finger's own", async () => {
  const d = await onPhone("nocturne");

  d.all = true;
  d.render();
  await run(flush);

  const rows = [...d.rows(), ...(d.tab = "ports", d.list())];
  const entries = new Set(rows.flatMap((x: any) => M.menuEntries(d, x).map((e) => e.key)));

  d.tab = "procs";
  d.sorts = { procs: { col: "cpu", dir: "desc" }, ports: null, flat: false };

  const more = new Set(A.moreItems(d).map((x) => x.id));

  d.tab = "ports";
  d.cur.ports = { key: null, at: 0 };

  const bar = d.render();
  const missing: string[] = [];

  for (const [keys] of ST.deckKeys()) {
    const p = A.PLACES.get(keys);

    if (p === undefined) missing.push(`${keys}: no place`);
    else if (p.where === "hold" && !entries.has(p.entry)) missing.push(`${keys}: no ${p.entry} in a row's menu`);
    else if (p.where === "more" && !more.has(p.id)) missing.push(`${keys}: no ${p.id} in ⋯`);
    else if (p.where === "bar" && byId(bar, p.id) === undefined) missing.push(`${keys}: no ${p.id} in the bar`);
  }

  expect(missing).toEqual([]);
});

test("on a phone the find field is made in init, and a draw makes no engine state (the app refuses it during a render)", async () => {
  const d = await onPhone("nocturne");
  expect(P.touchOf(d).find).not.toBeNull();
  const before = made.n;
  d.render();
  d.render();
  expect(made.n).toBe(before);
});
