// The script runner on a phone (docs/touch-mods.md): drawn from the same
// state and acts as the desktop's at 393x852 with the phone test layer, in
// both looks; and the desktop's draw unchanged (each state's element tree
// recorded before the phone layout existed; their hashes in
// scripts/scripts-touch.desktop.json). herdr, gpui-kit and gpui-base are
// scripts-host.ts' one stand-in, with the device the test says.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// ST_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, setSystemTime, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, deviceTest } from "@fireflies/kit/testing";
import { Effect } from "effect";
import { SCRIPTS, TERMINALS, byId, callOf, context, handler, made, newHost, scriptsServices, standIn, texts, tree, until, use } from "./scripts-host.ts";

setSystemTime(new Date(1_700_000_000_000));

const host = newHost();
const dev = deviceTest(DESKTOP);

standIn(host, { device: () => dev.device() });

const deck: typeof import("../defaults/mods/scripts/main.ts") = require("../defaults/mods/scripts/main.ts");
const menu: typeof import("../defaults/mods/scripts/run-menu.ts") = require("../defaults/mods/scripts/run-menu.ts");

/** A deck opened with `props` over `terminals`, its scripts found, `extra` set as a test needs. */
function open(props: unknown, terminals: unknown[] = [], extra: Record<string, unknown> = {}) {
  host.props = props;
  host.terminals = terminals;
  deck.useServices(scriptsServices(host).layer);

  const made = context();
  const d = new deck.default();

  d.init(undefined, made.cx);
  d.scripts = SCRIPTS;
  d.looking = false;
  Object.assign(d, extra);

  return Object.assign(d, { test: made });
}

/** The desktop states drawn, by name. */
const STATES: Record<string, () => any> = {
  list: () => open({ overlay: "d1", folder: "/src" }),
  runs: () => open({ overlay: "d1", folder: "/src" }, TERMINALS, { cursor: 0 }),
  ended: () => open({ overlay: "d1", folder: "/src" }, TERMINALS, { cursor: 1 }),
  help: () => open({ overlay: "d1", folder: "/src" }, [], { help: true }),
  filter: () => open({ overlay: "d1", folder: "/src" }, [], { typing: true, query: "te" }),
  output: () => {
    const o = open({ overlay: "d1", folder: "/src" }, TERMINALS);

    o.render();
    o.output = { r: (o.items[1] as any).r, lines: ["one", "two", "\x1b[31mred\x1b[0m"], back: 0, grant: true, shown: null, placed: true };

    return o;
  },
  menu: () => {
    const o = open({ overlay: "d1", folder: "/src" }, TERMINALS, { cursor: 0 });

    o.render();
    menu.openRunMenu(o, 0);

    return o;
  },
  asking: () => open({ overlay: "d1", folder: "/src" }, TERMINALS, { cursor: 0, asking: { what: "stop", address: "w1:t1", until: 1_700_000_003_000 } }),
  pane: () => open({ folder: "/src", slot: "s1" }, TERMINALS),
  empty: () => open({ overlay: "d1", folder: "/src" }, [], { scripts: [] }),
  password: () => open({ password: "w1:t3", name: "switch mac", overlay: "o5" }),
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

  if (process.env.ST_RECORD !== undefined) {
    writeFileSync(process.env.ST_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.ST_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/scripts-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});

// ---- the phone

const P: typeof import("../defaults/mods/scripts/phone.ts") = require("../defaults/mods/scripts/phone.ts");
const A: typeof import("../defaults/mods/scripts/phone-acts.ts") = require("../defaults/mods/scripts/phone-acts.ts");

/** A deck on the phone in `look` over `terminals`, drawn at 393x852 (a pane, as the iOS app opens it). */
const onPhone = async (look: "nocturne" | "main", terminals: unknown[] = TERMINALS, extra: Record<string, unknown> = {}) => {
  host.runs.length = 0;
  host.closed.length = 0;
  host.store.clear();
  use(host, look);
  dev.set(PHONE);
  await Promise.resolve();

  const d = open({ overlay: "d1", folder: "/src" }, terminals, extra);

  P.touchOf(d).size = { ...PHONE_SIZE };

  return d;
};
const json = (v: unknown) => JSON.stringify(tree(v));
const words = (v: unknown) => texts(v).filter((w) => w !== "");
const click = (d: any, id: string) => handler(byId(d.render(), id), "on_click")({}, d.test.cx);
/** A row's left press handler (on_mouse_down("left", …)). */
const down = (el: unknown) => callOf(el, "on_mouse_down")[0]![1] as (e: unknown, cx: unknown) => void;
/** A finger down on `id` and up again (a tap), on the deck as drawn now. */
const tap = (d: any, id: string) => {
  const drawn = d.render();

  down(byId(drawn, id))({ position: { x: 30, y: 300 } }, d.test.cx);
  (callOf(byId(drawn, "scripts-phone"), "on_mouse_up")[0]![1] as any)({}, d.test.cx);
};
/** A finger held on `id` past the hold's time. */
const hold = (d: any, id: string) => {
  down(byId(d.render(), id))({ position: { x: 30, y: 300 } }, d.test.cx);
  d.test.advance(450);
};

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the folder's sheet, the runs then the scripts by manifest in rows of 56, the filter and run at the foot, no keys`, async () => {
    const d = await onPhone(look);
    const drawn = d.render();
    const said = words(drawn);

    expect(byId(drawn, "scripts-phone")).toBeDefined();
    expect(byId(drawn, "scripts-deck")).toBeUndefined();
    expect(said.slice(0, 2)).toEqual(["scripts", "/src"]);
    expect(said).toContain(look === "nocturne" ? "RUNS · 2" : "Runs · 2");
    expect(JSON.stringify(callOf(byId(drawn, "sp-run-0"), "min_h"))).toBe("[[56]]");
    expect(words(byId(drawn, "sp-run-1"))).toEqual(["●", "test", "bun · exit 1", "0:10"]);
    expect(words(byId(drawn, "sp-script-justfile#lint"))).toEqual(["lint", "just"]);
    expect(words(byId(drawn, "sp-script-nix-darwin#switch mac"))).toEqual(["switch mac", "asks for a password · darwin-rebuild switch --flake .#mac", "nix"]);
    expect(byId(drawn, "sp-filter")).toBeDefined();
    expect(words(byId(drawn, "sp-bar"))).toEqual(["run and watch", "run dev"]);
    expect(JSON.stringify(callOf(byId(drawn, "sp-bar"), "pb"))).toBe(`[[${12 + 34}]]`);
    expect(said.some((w) => /^(esc|enter|⇧enter|w|R|x|\? keys)$/.test(w))).toBe(false);
    expect(json(drawn).includes("checker")).toBe(look === "nocturne");
    expect(json(drawn).includes('"rounded"')).toBe(look === "main");
  });
}

test("a tap on a script picks it (nothing runs); the bar runs it: the deck closes, the start queued", async () => {
  const d = await onPhone("nocturne");

  tap(d, "sp-script-package.json#test");
  expect(host.closed).toEqual([]);
  expect(words(byId(d.render(), "sp-bar"))).toEqual(["run and watch", "run test"]);
  click(d, "sp-run");
  expect(host.closed).toEqual(["d1"]);
  expect(JSON.stringify(host.store.get("scripts.jobs"))).toContain("test");
});

test("a tap on an ended run shows its output in the sheet (scrolled to its end), ‹ back; again asks nothing", async () => {
  host.hc = (args) => (args[0] === "read" ? { code: 0, stdout: "one\ntwo\nfailed\n", stderr: "" } : { code: 1, stdout: "", stderr: "" });

  const d = await onPhone("main");

  tap(d, "sp-run-1");
  await Effect.runPromise(until(() => d.output?.lines !== null));

  const drawn = d.render();

  expect(words(byId(drawn, "sp-head"))).toContain("test");
  expect(words(byId(drawn, "sp-output"))).toEqual(["one", "two", "failed"]);
  expect((P.touchOf(d).output as any).scrolled.at(-1)).toBe(2);
  expect(words(byId(drawn, "sp-bar"))).toEqual(["run it again"]);
  click(d, "sp-head-back");
  expect(d.output).toBe(null);
  host.hc = () => ({ code: 1, stdout: "", stderr: "" });
});

test("a tap on a running run watches it (its terminal floats, the deck closes)", async () => {
  const d = await onPhone("nocturne");

  tap(d, "sp-run-0");
  expect(host.runs).toContainEqual(["terminal.peek", { terminal: "w1:t1", float: true }]);
  expect(host.closed).toEqual(["d1"]);
});

test("a hold on a running run opens its menu at the foot; stop asks in a sheet first, then stops it", async () => {
  const d = await onPhone("main");

  hold(d, "sp-run-0");

  const box = byId(d.render(), "sp-held-box");

  expect(words(box)).toEqual(["dev", "Watch it", "Run it again (stops this one first)", "Stop it…"]);
  const [height] = callOf(box, "h")[0] as number[];
  expect((callOf(box, "top")[0] as number[])[0]).toBe(852 - 34 - 8 - height!);
  click(d, "sp-mi-2");
  expect(P.touchOf(d).held).toBe(null);
  expect(words(byId(d.render(), "sp-ask-box"))).toEqual(["Stop dev?", "It is still running.", "cancel", "stop it"]);
  expect(host.store.get("scripts.jobs")).toBeUndefined();
  click(d, "sp-ask-yes");
  expect(P.touchOf(d).ask).toBe(null);
  expect(JSON.stringify(host.store.get("scripts.jobs"))).toContain("w1:t1");
});

test("a hold on a script: run it, or run it and watch it; the filter narrows the list as it's typed", async () => {
  const d = await onPhone("nocturne", []);

  hold(d, "sp-script-justfile#lint");
  expect(words(byId(d.render(), "sp-held-box"))).toEqual(["lint", "Run it", "Run it and watch it"]);
  P.touchOf(d).held = null;
  (P.touchOf(d).filter as any).type("lint", d.test.cx);
  expect(d.query).toBe("lint");

  const drawn = d.render();

  expect(byId(drawn, "sp-script-justfile#lint")).toBeDefined();
  expect(byId(drawn, "sp-script-package.json#dev")).toBeUndefined();
});

test("every key of the runner has a place on the phone: a row's hold menu, the bar, or a finger's own", async () => {
  const d = await onPhone("nocturne");
  const live = { live: true } as any;
  const ended = { live: false } as any;
  const entries = new Set([...menu.runEntries(live), ...menu.runEntries(ended)].map((e) => e.key).concat(A.SCRIPT_ENTRIES.map((e) => e.key)));

  // The list's bar, then an ended run's output's (with the setting it asks for).
  const listBar = json(byId(d.render(), "sp-bar"));

  d.output = { r: (d.items[1] as any).r, lines: ["x"], back: 0, grant: true, shown: null, placed: true };

  const bars = listBar + json(byId(d.render(), "sp-bar"));
  const missing: string[] = [];

  for (const [keys] of deck.deckKeys(A.CMD)) {
    const p = A.PLACES.get(keys);

    if (p === undefined) missing.push(`${keys}: no place`);
    else if (p.where === "hold" && !entries.has(p.entry)) missing.push(`${keys}: no ${p.entry} in a hold menu`);
    else if (p.where === "bar" && !bars.includes(`"${p.id}"`)) missing.push(`${keys}: no ${p.id} in a bar`);
  }

  expect(missing).toEqual([]);
});

test("on a phone the filter field and the output's scroll are made in init, and a draw makes no engine state (the app refuses it during a render)", async () => {
  const d = await onPhone("nocturne");
  expect(P.touchOf(d).filter).not.toBeNull();
  const before = made.n;
  d.render();
  d.render();
  expect(made.n).toBe(before);
});
