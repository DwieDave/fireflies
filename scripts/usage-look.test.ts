// The usage pane by layout (defaults/mods/usage, docs/plain-look.md): in
// nocturne it draws what integrate drew, call for call
// (scripts/fixtures/usage/nocturne.json, recorded from integrate's pane at a
// fixed clock in every state of usage-host.ts' STATES: side by side, stacked,
// at 2x, a burnt-out candle, a drowsy sheep, no reset time, a short and a tiny
// pane, asking, no login, rate limited, failed, an expired login over the last
// read, Codex picked, the keys); in main's plain look cards on the canvas, no
// checker, no sky, no candle, moon or sheep.
// Its own process: it stands in for herdr, gpui-kit and gpui-base (usage-host.ts).

import { expect, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { NOW, STATES, byId, drawState, newHost, standIn, texts, use } from "./usage-host.ts";

setSystemTime(new Date(NOW));

const host = newHost();

standIn(host);

const pane: typeof import("../defaults/mods/usage/main.ts") = require("../defaults/mods/usage/main.ts");
const BEFORE = JSON.parse(readFileSync(`${import.meta.dir}/fixtures/usage/nocturne.json`, "utf8"));

test("nocturne draws what integrate drew, in every state", () => {
  use(host, "nocturne");

  for (const [name, state] of Object.entries(STATES)) expect([name, drawState(host, pane.default, state)]).toEqual([name, BEFORE[name]]);
});

test("main's plain look: cards on the canvas, no checker, no art, the providers as a segmented control", () => {
  use(host, "main");

  for (const [name, state] of Object.entries(STATES)) {
    const text = JSON.stringify(drawState(host, pane.default, state));

    expect([name, text.includes("paint_path")]).toEqual([name, false]);
    expect([name, text.includes("mods/nocturne/art/")]).toEqual([name, false]);
    expect([name, text.includes("mods/usage/art/")]).toEqual([name, false]);
  }

  const side = drawState(host, pane.default, STATES.side);
  const text = JSON.stringify(side);

  expect(text).toContain('"rounded",[8]'); // the cards
  expect(text).toContain("mods/nocturne/plain/refresh-cw.svg");
  expect(byId(side, "us-provider-claude")).toBeDefined();
  expect(texts(side)).toContain("Tonight's candle");
  expect(byId(side, "us-provider-codex")).toBeDefined();
  expect(texts(side)).toContain("Claude");
  expect(texts(side)).toContain("Codex");
  expect(texts(side)).not.toContain("USAGE");
  // No sheep in the meadow: its words aren't drawn.
  expect(texts(side).some((x) => x.startsWith("baa"))).toBe(false);
  expect(JSON.stringify(drawState(host, pane.default, STATES.asking))).toContain("mods/nocturne/plain/loader-circle.svg");
  use(host, "nocturne");
});
