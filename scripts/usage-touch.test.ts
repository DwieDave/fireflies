// The usage pane on a phone (docs/touch-mods.md): drawn from the same state
// as the desktop's at 393x852 with the phone test layer, in both looks; and
// the desktop's draw unchanged (each of usage-host.ts' STATES recorded before
// the phone layout existed, in both looks; their hashes in
// scripts/usage-touch.desktop.json). herdr, gpui-kit and gpui-base are
// usage-host.ts' one stand-in, with the device the test says.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// UT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, setSystemTime, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, deviceTest } from "@fireflies/kit/testing";
import { NOW, STATES, byId, callOf, drawState, handler, newHost, standIn, texts, tree, use } from "./usage-host.ts";

setSystemTime(new Date(NOW));

const host = newHost();
const dev = deviceTest(DESKTOP);

standIn(host, { device: () => dev.device() });

const pane: typeof import("../defaults/mods/usage/main.ts") = require("../defaults/mods/usage/main.ts");

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", async () => {
  const now: Record<string, string> = {};

  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      use(host, look);
      dev.set(DESKTOP);
      // The look and the device are read once a turn: the next state draws in a fresh one.
      await Promise.resolve();
      now[`${look}:${name}`] = JSON.stringify(drawState(host, pane.default, state));
    }
  }

  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));

  if (process.env.UT_RECORD !== undefined) {
    writeFileSync(process.env.UT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.UT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/usage-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});

// ---- the phone

const P: typeof import("../defaults/mods/usage/phone.ts") = require("../defaults/mods/usage/phone.ts");

/** A pane on the phone in `look`, in `state`'s store, 393x852. */
const onPhone = async (look: "nocturne" | "main", state = STATES.side!) => {
  use(host, look);
  dev.set(PHONE);
  await Promise.resolve();
  host.store.clear();

  for (const [k, v] of Object.entries(state.store)) host.store.set(k, v);

  const p = new pane.default();

  p.size = { ...PHONE_SIZE };

  return p;
};
const json = (v: unknown) => JSON.stringify(tree(v));
const words = (v: unknown) => texts(v).filter((w) => w !== "");
const cx = { notify() {}, stop_propagation() {} };
const click = (p: any, id: string) => handler(byId(p.render(), id), "on_click")({}, cx);

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the sky as the head, the provider over its plan and read, the providers as chips, the candle over the moon, no keys`, async () => {
    const p = await onPhone(look);
    const drawn = p.render();
    const said = words(drawn);

    expect(byId(drawn, "usage-phone")).toBeDefined();
    expect(byId(drawn, "us-toolbar")).toBeUndefined();
    expect(words(byId(drawn, "us-head")).slice(0, 2)).toEqual(["Claude", "max · read 1m ago"]);
    expect(words(byId(drawn, "us-providers"))).toEqual(["Claude", "Codex"]);
    expect(JSON.stringify(callOf(byId(drawn, "us-head-more"), "size"))).toBe("[[44]]");
    expect(byId(drawn, "candle")).toBeDefined();
    expect(byId(drawn, "moon")).toBeDefined();
    expect(said.indexOf(look === "nocturne" ? "TONIGHT'S CANDLE" : "Tonight's candle")).toBeLessThan(said.indexOf(look === "nocturne" ? "THIS WEEK'S MOON" : "This week's moon"));
    expect(said.some((w) => /^(r|p|esc|\?)$/.test(w))).toBe(false);
    expect(json(drawn).includes("mods/nocturne/art/stars.svg")).toBe(look === "nocturne");
    expect(json(drawn).includes("sheep")).toBe(look === "nocturne");
    expect(json(drawn).includes('"rounded"')).toBe(look === "main");
  });
}

test("each card is as tall as it needs at the phone's width, at the scale that fits", async () => {
  const p = await onPhone("nocturne");
  const body = byId(p.render(), "us-body");
  const boxes = (body?.calls ?? []).filter(([k]) => k === "children").flatMap(([, a]) => a[0] as any[]).filter((x) => callOf(x, "h").length > 0);
  const heights = boxes.map((b) => (callOf(b, "h")[0] as number[])[0]!);

  expect(heights.length).toBe(3);
  for (const h of heights.slice(0, 2)) expect(h).toBeGreaterThan(200);
  expect(heights[2]).toBe(70);
});

test("a chip shows the other provider; ⋯ reads again", async () => {
  const p = await onPhone("main", STATES.codex);

  expect(words(byId(p.render(), "us-head"))[0]).toBe("Codex");
  click(p, "us-provider-claude");
  expect(host.store.get("usage.provider")).toBe("claude");

  let read = 0;

  p.read = () => { read += 1; };
  click(p, "us-head-more");
  expect(words(byId(p.render(), "us-held-box"))).toEqual(["usage", "read again now"]);
  click(p, "us-x-read");
  expect(read).toBe(1);
  expect(byId(p.render(), "us-held-box")).toBeUndefined();
});

test("with no answer the phone says why, under the head (no login, asking)", async () => {
  const p = await onPhone("nocturne", STATES.nologin);

  expect(words(p.render())).toContain("no Claude login on this machine");
});

test("every key of the pane has a place on the phone: ⋯ or a finger's own", async () => {
  const p = await onPhone("nocturne");
  const more = new Set(P.moreItems(p).map((x) => x.id));
  const missing: string[] = [];

  for (const [k] of pane.KEYS) {
    const at = P.PLACES.get(k);

    if (at === undefined) missing.push(`${k}: no place`);
    else if (at.where === "more" && !more.has(at.id)) missing.push(`${k}: no ${at.id} in ⋯`);
  }

  expect(missing).toEqual([]);
});
