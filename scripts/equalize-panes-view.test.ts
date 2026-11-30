// The equalize-panes popup (defaults/mods/equalize-panes): nocturne draws
// what integrate drew (scripts/fixtures/equalize-panes/nocturne.json, recorded
// from it: three panes, the cursor moved, a lone pane); main's plain look
// (upstream's popover, the selected fill, keys as chips, no checker); the
// keys move, run and close; a row runs its command through the kit's
// Commands and closes the overlay first.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { KEYS, PANES, byId, context, equalizeServices, handler, newHost, standIn, texts, tree, use } from "./equalize-panes-host.ts";

const host = newHost();

standIn(host);

const eq: typeof import("../defaults/mods/equalize-panes/main.ts") = require("../defaults/mods/equalize-panes/main.ts");

const BEFORE = JSON.parse(readFileSync(`${import.meta.dir}/fixtures/equalize-panes/nocturne.json`, "utf8"));

/** A popup opened with `props` over `panes`, its cursor at `cursor`; its services and context. */
function open(props: unknown, panes: unknown[] = PANES, cursor = 0) {
  host.props = props;
  host.panes = panes;
  host.keys = KEYS;
  host.closed.length = 0;
  host.ran.length = 0;

  const services = equalizeServices(host);

  eq.useServices(services.layer);

  const { cx, seen } = context();
  const v = new eq.default();

  v.init(undefined, cx);
  v.cursor = cursor;

  return { v, cx, seen, services };
}

const plain = (v: unknown) => JSON.parse(JSON.stringify(tree(v)));

const key = (k: string, mods: Record<string, boolean> = {}) => ({ key: k, modifiers: { shift: false, control: false, alt: false, platform: false, ...mods } }) as any;

/** Presses `k` on a fresh render of the popup, as gpui hands the key down. */
function press(p: ReturnType<typeof open>, k: string, mods: Record<string, boolean> = {}) {
  handler(p.v.render(), "on_key_down")(key(k, mods), p.cx);
}

test("nocturne draws what integrate drew: three panes, the cursor moved, a lone pane", () => {
  use(host, "nocturne");
  expect(plain(open({ pane: "p1", overlay: "o4" }).v.render())).toEqual(BEFORE.three);
  expect(plain(open({ overlay: "o4" }, PANES, 2).v.render())).toEqual(BEFORE.cursor2);
  expect(plain(open({ pane: "p9" }).v.render())).toEqual(BEFORE.lone);
});

test("main's plain look: upstream's popover, the selected fill, keys as chips, no checker", () => {
  use(host, "main");

  const drawn = plain(open({ pane: "p1", overlay: "o4" }).v.render());
  const text = JSON.stringify(drawn);

  expect(text).not.toContain("paint_path");
  expect(text).toContain('"rounded",[10]');
  expect(text).toContain('"bg",["#1c1c1c"]');
  expect(texts(drawn)).toEqual(["Even out", "3 panes", "All panes", "cmd-alt-e", "This row", "r", "This column", "c", "As a grid", "g", "fixed widths stay"]);
  use(host, "nocturne");
});

test("the pane it was opened on, else the focused one; its tab's count", () => {
  expect(texts(plain(open({ pane: "p9" }).v.render()))).toContain("one pane");
  expect(texts(plain(open({}).v.render()))).toContain("3 panes");
  expect(texts(plain(open({ pane: "nope" }, PANES.map((p) => ({ ...p, focused: false }))).v.render()))).toContain("one pane");
});

test("a row's letter runs pane.equalize on the popup's pane through Commands, the overlay closed", () => {
  const p = open({ pane: "p1", overlay: "o4" });

  press(p, "r");
  expect(host.closed).toEqual(["o4"]);
  expect(p.services.commands.ran).toEqual([{ name: "pane.equalize", args: { scope: "row", pane: "p1" } }]);
  // Nothing goes through herdr's run any more.
  expect(host.ran).toEqual([]);
});

test("↓ j tab move (wrapping), ↑ k shift-tab back; enter runs the row under the cursor: the grid row gridifies", () => {
  const p = open({ overlay: "o4" });

  for (const k of ["down", "j", "tab"]) press(p, k);
  expect(p.v.cursor).toBe(3);
  expect(p.seen.stopped).toBe(3);
  press(p, "down");
  expect(p.v.cursor).toBe(0);
  press(p, "up");
  press(p, "k");
  press(p, "tab", { shift: true });
  expect(p.v.cursor).toBe(1);
  press(p, "up");
  press(p, "up");
  expect(p.v.cursor).toBe(3);
  press(p, "enter");
  expect(p.services.commands.ran).toEqual([{ name: "nocturne.gridify", args: {} }]);
});

test("esc and q close it; a key with ctrl, cmd or alt is left alone; a lone pane runs nothing", () => {
  const p = open({ overlay: "o4" });

  press(p, "a", { control: true });
  press(p, "a", { platform: true });
  expect(host.closed).toEqual([]);
  press(p, "escape");
  press(p, "q");
  expect(host.closed).toEqual(["o4", "o4"]);
  expect(p.services.commands.ran).toEqual([]);

  const lone = open({ pane: "p9", overlay: "o5" });

  press(lone, "a");
  press(lone, "enter");
  expect(lone.services.commands.ran).toEqual([]);
  expect(host.closed).toEqual([]);
});

test("the pointer over a row moves the cursor there; a click runs it", () => {
  const p = open({ pane: "p3" });
  const row = byId(p.v.render(), "eq-column");

  handler(row, "on_hover")(true, p.cx);
  expect(p.v.cursor).toBe(2);
  handler(byId(p.v.render(), "eq-all"), "on_click")();
  expect(p.services.commands.ran).toEqual([{ name: "pane.equalize", args: { scope: "all", pane: "p3" } }]);
});
