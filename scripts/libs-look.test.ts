// The libraries' own fills and pictures by layout (docs/plain-look.md):
// @fireflies/keyhelp (the bar's rule, the overview's chosen row),
// @fireflies/toolground (the toolbar's plate and ledge) and @fireflies/viewer
// (its checker, the empty page) draw through @fireflies/look. In nocturne what
// integrate drew, call for call (scripts/fixtures/libs/nocturne.json, recorded
// from integrate's libraries); in main no checker but a picture's
// transparency, and no moon.
// Stand-ins for gpui and herdr (mock.module is process-wide: this file runs alone).
// With no fixture it records one from the code as it is and fails: record on
// integrate's code only.

import { expect, mock, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { layouts, make, theme, tree } from "./draw-record.ts";

const FIXTURE = `${import.meta.dir}/fixtures/libs/nocturne.json`;
let layout: unknown = layouts.nocturne;
let name = "nocturne-0";
let looks = 0;

/** Draws from here on in `look`'s layout (a new layout name: the look library reads it again). */
const use = (look: string) => {
  looks += 1;
  layout = layouts[look];
  name = `${look}-${looks}`;
};

mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), image: make("image"), PathBuilder: { fill: make("path") }, Background: { checkerboard: (c: string, px: number) => ({ checker: c, px }) } }));
mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex"), TextView: { new: make("TextView") } }));
mock.module("herdr", () => ({
  theme: () => theme, layout: () => layout, shared: (k: string) => (k === "layout" ? name : null),
  settings: () => ({ zoom: 0.9, ui_font_family: "Departure Mono", font_family: "Departure Mono" }), window: () => ({ platform: "macos" }),
  home: () => "/h", nativeViewCapabilities: () => ({ available: false }),
  // What the libraries import but these draws never call.
  ...Object.fromEntries(["appHome", "highlight", "languageOf", "panes", "watchFolder", "props", "run", "agents", "device", "exec", "focused", "hc", "nativeView", "nativeViewCall",
    "nextCommand", "nextNativeViewEvent", "notify", "openOverlay", "closeOverlay", "readTextFile", "setShared", "spaces", "terminals", "writeTextFile"].map((k) => [k, () => null])),
}));
(globalThis as any).window = { paint_path: make("paint_path") };

const keyhelp = await import("@fireflies/keyhelp");
const toolground = await import("@fireflies/toolground");
const state = await import("../defaults/lib/@fireflies/viewer/viewer-state.ts");
const bars = await import("../defaults/lib/@fireflies/viewer/viewer-bars.ts");

const plain = (v: unknown) => JSON.parse(JSON.stringify(tree(v)));
const t: any = theme;
const VIEW = { kind: "image", path: "/p/logo.png", on: null } as any;

/** Every drawing this test pins, by name. */
function drawn(): Record<string, unknown> {
  return {
    hintBar: plain(keyhelp.hintBar(t, "hb", [["a", "add"], ["d", "drop"]], { right: make("div")("a note") })),
    keysView: plain(keyhelp.keysView(t, { id: "kv", title: "test", list: [["a", "add", () => {}], ["d", "drop", () => {}]], cursor: 1, close: () => {} })),
    keysHint: plain(keyhelp.keysHint(t, "kh", true, () => {})),
    plate: plain(toolground.toolGround(t, "plate")),
    ledge: plain(toolground.toolGround(t, "ledge")),
    dither: plain([toolground.dither(t.muted, 1), toolground.dither(t.muted, 2), toolground.dither(t.muted, 4)]),
    checker: plain([state.checker(t.muted, 1), state.checker(t.muted, 2), state.checker(t.muted, 8)]),
    empty: plain(bars.emptyView(VIEW, t, "Reading…", "~/p/logo.png")),
  };
}

test("nocturne draws what integrate drew: keyhelp's bar and overview, the toolbar's ground, the viewer's checker and empty page", () => {
  use("nocturne");
  const now = drawn();

  if (!existsSync(FIXTURE)) {
    mkdirSync(`${import.meta.dir}/fixtures/libs`, { recursive: true });
    writeFileSync(FIXTURE, JSON.stringify(now));
    throw new Error(`recorded ${FIXTURE}: run again`);
  }

  const before = JSON.parse(readFileSync(FIXTURE, "utf8"));

  for (const key of Object.keys(before)) expect([key, now[key]]).toEqual([key, before[key]]);
});

test("main: no checker but the viewer's coarse one (a picture's transparency), the horizon a 1 px line, no moon", () => {
  use("main");
  const now = drawn();

  for (const key of ["hintBar", "keysView", "keysHint", "plate", "ledge", "empty"]) expect([key, JSON.stringify(now[key]).includes("paint_path")]).toEqual([key, false]);
  // The checker at 1 and 2 px is flat; at 8 px it is a picture's transparency and stays.
  expect(JSON.stringify(now.checker).split("paint_path").length - 1).toBe(1);
  expect(JSON.stringify(now.dither).split("paint_path").length - 1).toBe(1);
  // The plate's foot: look's rule, a 1 px line in the border tone.
  expect(JSON.stringify(now.plate)).toContain(`["bg",["${theme.border}"]]`);
  expect(JSON.stringify(now.empty)).not.toContain("moon-8");
  expect(JSON.stringify(now.empty)).toContain("Reading…");
  use("nocturne");
});
