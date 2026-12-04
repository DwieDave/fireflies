// The confirm dialog on a phone (docs/touch-mods.md): the question as a sheet
// at the foot at 393x852 with the phone device, in both looks, its buttons and
// veil pressed through the recorded handlers; every key's place; and the
// desktop's draw
// unchanged (scripts/dialogs-states.ts' states, recorded before the phone
// form existed, in both looks; their hashes in scripts/confirm-touch.desktop.json).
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

const mod: typeof import("../defaults/mods/confirm/main.js") = require("../defaults/mods/confirm/main.js");

test("the desktop draws as before the phone form, in both looks (element trees recorded then)", async () => {
  const { now, pinned } = await desktopPins(host, "confirm", mod.default as any);

  expect(Object.keys(now).sort()).toEqual(Object.keys(pinned).sort());
  for (const k of Object.keys(pinned)) expect([k, now[k]]).toEqual([k, pinned[k]]);
});

// ---- the phone

const P: typeof import("../defaults/mods/confirm/phone.ts") = require("../defaults/mods/confirm/phone.ts");

const open = (look: string, state: string, device = undefined as typeof DESKTOP | undefined) => openIn(host, "confirm", mod.default as any, look, state, device);

for (const look of ["nocturne", "main"]) {
  test(`${look} on the phone: the question at the foot over the veil, cancel and the yes (named by the title) 48 tall, no Esc`, async () => {
    const { d, cx } = await open(look, "full");
    const drawn = d.render(cx);
    const box = byId(drawn, "confirm-sheet-box");

    expect(byId(drawn, "confirm")).toBeUndefined();
    expect(words(box)).toEqual(["Close space?", "fireflies has 3 terminals; they end.", "cancel", "close space"]);
    expect(callOf(box, "bottom")).toEqual([[8 + 34]]);
    expect(callOf(byId(drawn, "confirm-yes"), "h")).toEqual([[48]]);
    expect(callOf(byId(drawn, "confirm-yes"), "text_color")).toEqual([["#808080"]]); // the blocked tone
    expect(words(drawn)).not.toContain("Esc");
    expect(byId(drawn, "confirm-sheet-veil")).toBeDefined();
    expect(JSON.stringify(tree(drawn)).includes('"rounded"')).toBe(look === "main");
  });
}

test("without a title it asks the desktop's words; without a detail the line is left out", async () => {
  const { d, cx } = await open("nocturne", "bare");

  expect(words(byId(d.render(cx), "confirm-sheet-box"))).toEqual(["Are you sure?", "cancel", "confirm"]);
});

test("the yes says what it does: the opener's yes, else the title as an act (its first word when long), confirm only without a title", () => {
  const q = (title: string, yes: string | null = null, titled = true) => P.yesWord({ title, detail: "", yes, titled });

  expect(q("main.rs changed on disk", "keep mine")).toBe("keep mine");
  expect(q("Close space?")).toBe("close space");
  expect(q("Delete every stopped terminal?")).toBe("delete");
  expect(q("Are you sure?", null, false)).toBe("confirm");
  expect(q("Drop it", " ")).toBe("drop it");
});

test("confirm runs the command and closes; cancel and the veil only close", async () => {
  const yes = await open("main", "full");

  handler(byId(yes.d.render(yes.cx), "confirm-yes"), "on_click")({}, yes.cx);
  expect(host.ran).toEqual([["space.close", { id: "s1" }]]);
  expect(host.closed).toEqual(["ov2"]);

  const no = await open("main", "full");

  handler(byId(no.d.render(no.cx), "confirm-no"), "on_click")({}, no.cx);
  expect([host.ran, host.closed]).toEqual([[], ["ov2"]]);

  const veil = await open("nocturne", "full");
  const drawn = veil.d.render(veil.cx);

  mouseDown(byId(drawn, "confirm-sheet-box"))({}, veil.cx);
  expect(host.closed).toEqual([]);
  mouseDown(byId(drawn, "confirm-sheet-veil"))({}, veil.cx);
  expect([host.ran, host.closed]).toEqual([[], ["ov2"]]);
});

test("a hardware keyboard still works: enter confirms", async () => {
  const { d, cx } = await open("nocturne", "full");

  handler(d.render(cx), "on_key_down")(key("enter"), cx);
  expect(host.ran).toEqual([["space.close", { id: "s1" }]]);
});

test("every key the desktop's dialog acts on has a place on the phone, and each drawn place is drawn", async () => {
  const acting: string[] = [];

  for (const k of CANDIDATES) {
    const { d, cx, seen } = await open("nocturne", "full", DESKTOP);

    handler(d.render(cx), "on_key_down")(key(k), cx);
    if (seen.stopped > 0 || host.closed.length > 0 || host.ran.length > 0) acting.push(k);
  }

  expect(acting.sort()).toEqual([...P.PLACES.keys()].sort());

  const { d, cx } = await open("nocturne", "full");
  const drawn = d.render(cx);

  for (const [k, at] of P.PLACES) if (at.where === "sheet") expect([k, byId(drawn, at.id) !== undefined]).toEqual([k, true]);
});

test("mod.json says the phone", () => {
  expect(require("../defaults/mods/confirm/mod.json").forms).toEqual(["desktop", "phone"]);
});
