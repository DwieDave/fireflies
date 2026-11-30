// The prompt dialog on a phone (docs/touch-mods.md): the field as a sheet at
// the foot at 393x852 with the phone device, in both looks, typed into, its
// buttons and veil pressed through the recorded handlers; every key's place;
// and the desktop's draw
// unchanged (scripts/dialogs-states.ts' states, recorded before the phone
// form existed, in both looks; their hashes in scripts/prompt-touch.desktop.json).
// Its own process: scripts/dialogs-host.ts stands in for herdr, gpui-kit and
// gpui-base.
//
// DT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, test } from "bun:test";
import { DESKTOP } from "@fireflies/kit";
import { byId, callOf, handler, key, newHost, standIn, tree } from "./dialogs-host.ts";
import { CANDIDATES, desktopPins, mouseDown, openIn, words } from "./dialogs-states.ts";

const host = newHost();

standIn(host);

const mod: typeof import("../defaults/mods/prompt/main.js") = require("../defaults/mods/prompt/main.js");

test("the desktop draws as before the phone form, in both looks (element trees recorded then)", async () => {
  const { now, pinned } = await desktopPins(host, "prompt", mod.default as any);

  expect(Object.keys(now).sort()).toEqual(Object.keys(pinned).sort());
  for (const k of Object.keys(pinned)) expect([k, now[k]]).toEqual([k, pinned[k]]);
});

// ---- the phone

const P: typeof import("../defaults/mods/prompt/phone.ts") = require("../defaults/mods/prompt/phone.ts");

const open = (look: string, state: string, device = undefined as typeof DESKTOP | undefined) => openIn(host, "prompt", mod.default as any, look, state, device);

for (const look of ["nocturne", "main"]) {
  test(`${look} on the phone: the title, the field, the hint and cancel / save at the foot over the veil, no Esc`, async () => {
    const { d, cx } = await open(look, "rename");
    const drawn = d.render(cx);
    const box = byId(drawn, "prompt-sheet-box");

    expect(byId(drawn, "prompt")).toBeUndefined();
    expect(words(box)).toEqual(["Rename tab", "empty: its number", "cancel", "save"]);
    expect(byId(box, "prompt-field")).toBeDefined();
    expect(callOf(byId(drawn, "prompt-field"), "min_h")).toEqual([[48]]);
    expect(callOf(byId(drawn, "prompt-save"), "bg")).toEqual([["#80a0ff"]]); // solid: the main act
    expect(callOf(box, "bottom")).toEqual([[8 + 34]]);
    expect(words(drawn)).not.toContain("Esc");
    expect(JSON.stringify(tree(drawn)).includes('"rounded"')).toBe(look === "main");
  });
}

test("without a hint the line is left out", async () => {
  const { d, cx } = await open("nocturne", "empty");

  expect(words(byId(d.render(cx), "prompt-sheet-box"))).toEqual(["cancel", "save"]);
});

test("save runs the command with what was typed and closes; cancel and the veil only close", async () => {
  const save = await open("main", "typed");

  handler(byId(save.d.render(save.cx), "prompt-save"), "on_click")({}, save.cx);
  expect(host.ran).toEqual([["pane.rename", { pane: "p1", name: "logs" }]]);
  expect(host.closed).toEqual(["rename"]);

  const cancel = await open("main", "typed");

  handler(byId(cancel.d.render(cancel.cx), "prompt-cancel"), "on_click")({}, cancel.cx);
  expect([host.ran, host.closed]).toEqual([[], ["rename"]]);

  const veil = await open("nocturne", "typed");

  mouseDown(byId(veil.d.render(veil.cx), "prompt-sheet-veil"))({}, veil.cx);
  expect([host.ran, host.closed]).toEqual([[], ["rename"]]);
});

test("the keyboard's return saves (the field's submit), as enter on the desktop", async () => {
  const { d } = await open("nocturne", "rename");

  d.input.handlers.get("submit")();
  expect(host.ran).toEqual([["tab.rename", { id: "t1", name: "code" }]]);
});

test("every key the desktop's prompt acts on has a place on the phone, and each drawn place is drawn", async () => {
  // Enter is the field's: its submit.
  const acting: string[] = (await open("nocturne", "rename", DESKTOP)).d.input.handlers.has("submit") ? ["enter"] : [];

  for (const k of CANDIDATES) {
    const { d, cx, seen } = await open("nocturne", "rename", DESKTOP);

    handler(d.render(cx), "on_key_down")(key(k), cx);
    if (seen.stopped > 0 || host.closed.length > 0 || host.ran.length > 0) acting.push(k);
  }

  expect(acting.sort()).toEqual([...P.PLACES.keys()].sort());

  const { d, cx } = await open("nocturne", "rename");
  const drawn = d.render(cx);

  for (const [k, at] of P.PLACES) if (at.where === "sheet") expect([k, byId(drawn, at.id) !== undefined]).toEqual([k, true]);
});

test("mod.json says the phone", () => {
  expect(require("../defaults/mods/prompt/mod.json").forms).toEqual(["desktop", "phone"]);
});
