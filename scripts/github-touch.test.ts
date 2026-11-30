// The GitHub window on a phone (docs/touch-mods.md, concept A's GitHub
// sheet, a-panes.html): drawn from the same state, reads and actions as the
// desktop's at 393x852 with the phone test layer, in both looks; and the
// desktop's draw unchanged (every state of github-states.ts recorded in
// both looks before the phone layout existed; their hashes in
// scripts/github-touch.desktop.json). herdr is github-host.ts' one
// stand-in with the device the test says, gpui the recorders of
// github-states.ts. Its own process: it stands in for herdr and gpui.
//
// GHT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp.
import { test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { Effect } from "effect";
import { DESKTOP } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, deviceTest } from "@fireflies/kit/testing";
import { layouts, theme, byId, callOf, texts } from "./draw-record.ts";
import { standIn } from "./github-host.ts";
import { fakeGithub, githubStates, recordGpui, tree } from "./github-states.ts";

const NOW = Date.parse("2026-11-22T12:00:00Z");
const stand = standIn({ start: NOW, appHome: "/home/me/.config/herdr-app" });
const { h, cx, call, services, run, tabHost, settled } = stand;
recordGpui(cx);
const dev = deviceTest(DESKTOP);
h.device = () => dev.device();
h.zoom = 0.9;
h.platform = "macos";
fakeGithub(h);

let looks = 0;
/** Draws from here on in `name`'s look on `d` (a new layout name: the look library reads it again). */
const use = (name: "nocturne" | "main", d = DESKTOP) => { h.layout = layouts[name]; looks += 1; h.shared.layout = `${name}-${looks}`; dev.set(d); };

const fx = await import("../defaults/mods/github/fx.ts");
fx.useServices(services);
const { default: GitHub } = await import("../defaults/mods/github/main.ts");
const { default: Prs } = await import("../defaults/mods/github/prs.ts");
const { default: Actions } = await import("../defaults/mods/github/actions.ts");
const { default: Projects } = await import("../defaults/mods/github/projects.ts");
const { splitLog } = await import("../defaults/mods/github/model.ts");
const S = githubStates({ h, cx, call, tabHost, settled, runtime: fx.runtime, GitHub, Prs, Actions, Projects, splitLog, theme, tree });

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
const RECORDED = `${import.meta.dir}/github-touch.desktop.json`;

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", () => run(Effect.gen(function* () {
  const now: Record<string, unknown> = {};
  for (const look of ["nocturne", "main"] as const) {
    use(look);
    yield* Effect.yieldNow; // the look library reads the layout once a turn
    const drawn = yield* S.states();
    for (const [k, v] of Object.entries(drawn)) now[`${look}:${k}`] = v;
  }
  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));
  const out = process.env.GHT_RECORD;
  if (out !== undefined) {
    writeFileSync(out, JSON.stringify(now, null, 1));
    writeFileSync(`${out}.hashes`, JSON.stringify(hashes, null, 1));
    return;
  }
  const before: Record<string, string> = JSON.parse(readFileSync(RECORDED, "utf8"));
  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
})));
