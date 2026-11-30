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
import { deviceTest } from "@fireflies/kit/testing";
import { SCRIPTS, TERMINALS, context, newHost, scriptsServices, standIn, tree, use } from "./scripts-host.ts";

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
