// The script runner's deck by layout (defaults/mods/scripts, docs/plain-look.md):
// in nocturne it draws what integrate drew, call for call
// (scripts/fixtures/scripts/nocturne.json, recorded from integrate's deck at a
// fixed clock: the list, a running and an ended run under the cursor, the
// keys, the filter typing, an ended run's output with the App Management
// hint, the deck as a pane, a switch's password bar); in main's plain look the
// shared title bar, no checker, keys as chips.
// Its own process: it stands in for herdr, gpui-kit and gpui-base (scripts-host.ts).

import { expect, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { SCRIPTS, TERMINALS, context, newHost, scriptsServices, standIn, texts, tree, use } from "./scripts-host.ts";

setSystemTime(new Date(1_700_000_000_000));

const host = newHost();

standIn(host);

const deck: typeof import("../defaults/mods/scripts/main.ts") = require("../defaults/mods/scripts/main.ts");
const BEFORE = JSON.parse(readFileSync(`${import.meta.dir}/fixtures/scripts/nocturne.json`, "utf8"));

/** A deck opened with `props` over `terminals`, its scripts found, `extra` set as a test needs. */
function open(props: unknown, terminals: unknown[] = [], extra: Record<string, unknown> = {}) {
  host.props = props;
  host.terminals = terminals;
  deck.useServices(scriptsServices(host).layer);

  const { cx } = context();
  const d = new deck.default();

  d.init(undefined, cx);
  d.scripts = SCRIPTS;
  d.looking = false;
  Object.assign(d, extra);

  return d;
}

const plain = (v: unknown) => JSON.parse(JSON.stringify(tree(v)));

test("nocturne draws what integrate drew: the list, runs, keys, filter, output, as a pane, the password bar", () => {
  use(host, "nocturne");
  expect(plain(open({ overlay: "d1", folder: "/src" }).render())).toEqual(BEFORE.list);
  expect(plain(open({ overlay: "d1", folder: "/src" }, TERMINALS, { cursor: 0 }).render())).toEqual(BEFORE.runs);
  expect(plain(open({ overlay: "d1", folder: "/src" }, TERMINALS, { cursor: 1 }).render())).toEqual(BEFORE.ended);
  expect(plain(open({ overlay: "d1", folder: "/src" }, [], { help: true }).render())).toEqual(BEFORE.help);
  expect(plain(open({ overlay: "d1", folder: "/src" }, [], { typing: true, query: "te" }).render())).toEqual(BEFORE.filter);

  const o = open({ overlay: "d1", folder: "/src" }, TERMINALS);

  o.render();
  o.output = { r: (o.items[1] as any).r, lines: ["one", "two", "\x1b[31mred\x1b[0m"], back: 0, grant: true, shown: null, placed: true };
  expect(plain(o.render())).toEqual(BEFORE.output);
  expect(plain(open({ folder: "/src", slot: "s1" }, TERMINALS).render())).toEqual(BEFORE.pane);
  expect(plain(open({ password: "w1:t3", name: "switch mac", overlay: "o5" }).render())).toEqual(BEFORE.password);
});

test("main's plain look: the shared title bar with the folder, no checker anywhere, the keys as chips", () => {
  use(host, "main");

  const drawn = plain(open({ overlay: "d1", folder: "/src" }, TERMINALS, { cursor: 0 }).render());
  const text = JSON.stringify(drawn);

  expect(text).not.toContain("paint_path");
  expect(text).toContain("scripts-head");
  expect(texts(drawn)).toContain("Scripts");
  expect(texts(drawn)).toContain("Runs");
  // In a pane, main's pane header names it: no title bar of its own.
  expect(JSON.stringify(plain(open({ folder: "/src", slot: "s1" }).render()))).not.toContain("scripts-head");
  use(host, "nocturne");
});
