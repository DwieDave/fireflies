// A notification on a phone (docs/touch-mods.md): a line in the look's frame
// with the phone device, in both looks, tapped and its login copied through
// the recorded handlers; every pointer act's place; and the desktop's draw
// unchanged (scripts/dialogs-states.ts' states, recorded before the phone
// form existed, in both looks; their hashes in scripts/toast-touch.desktop.json).
// Its own process: scripts/dialogs-host.ts stands in for herdr, gpui-kit and
// gpui-base.
//
// DT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, test } from "bun:test";
import { DESKTOP } from "@fireflies/kit";
import { byId, callOf, handler, newHost, standIn, tree } from "./dialogs-host.ts";
import { desktopPins, openIn, words } from "./dialogs-states.ts";

const host = newHost();

standIn(host);

const mod: typeof import("../defaults/mods/toast/main.js") = require("../defaults/mods/toast/main.js");

test("the desktop draws as before the phone form, in both looks (element trees recorded then)", async () => {
  const { now, pinned } = await desktopPins(host, "toast", mod.default as any);

  expect(Object.keys(now).sort()).toEqual(Object.keys(pinned).sort());
  for (const k of Object.keys(pinned)) expect([k, now[k]]).toEqual([k, pinned[k]]);
});

// ---- the phone

const P: typeof import("../defaults/mods/toast/phone.ts") = require("../defaults/mods/toast/phone.ts");

const open = (look: string, state: string, device = undefined as typeof DESKTOP | undefined) => openIn(host, "toast", mod.default as any, look, state, device);

const has = (el: unknown, name: string) => callOf(el, name).length > 0;

for (const look of ["nocturne", "main"]) {
  test(`${look} on the phone: a line 56 tall in the look's frame, the level's dot, title over body, no hover`, async () => {
    const { d, cx } = await open(look, "error");
    const drawn = d.render(cx);
    const json = JSON.stringify(tree(drawn));

    expect(callOf(drawn, "id")).toEqual([["toast-phone"]]);
    expect(callOf(drawn, "min_h")).toEqual([[56]]);
    expect(words(drawn)).toEqual(["Build failed", "cargo test: 3 failed"]);
    expect(json.includes('"hover"') || json.includes('"tooltip"')).toBe(false);
    expect(json.includes('"rounded"')).toBe(look === "main");
    expect(json.includes("pip.svg")).toBe(look === "nocturne"); // nocturne's dot is its pip
    expect(callOf(drawn, "border_color")).toEqual([[look === "nocturne" ? "#80a0ff" : "#323437"]]);
  });
}

test("an icon instead of the dot; a tap runs its action and dismisses it", async () => {
  const { d, cx } = await open("nocturne", "icon");
  const drawn = d.render(cx);

  expect(JSON.stringify(tree(drawn)).includes("moon-6.svg")).toBe(true);
  handler(drawn, "on_click")({}, cx);
  expect(host.ran).toEqual([["terminal.focus", { terminal: "w1:p1" }]]);
  expect(host.closed).toEqual(["t1"]);
});

test("a login line: the whole command (the desktop's tooltip), copy as a button 48 tall that runs nothing else", async () => {
  const { d, cx, seen } = await open("main", "login");
  const drawn = d.render(cx);
  const command = byId(drawn, "toast-login-command");

  expect(words(drawn)).toEqual(["box needs a login: run", "hc machine login box", "copy"]);
  expect(has(command, "truncate")).toBe(false);
  expect(callOf(byId(drawn, "toast-login-copy"), "h")).toEqual([[48]]);
  handler(byId(drawn, "toast-login-copy"), "on_click")({}, cx);
  expect(seen.clipboard).toBe("hc machine login box");
  expect(seen.stopped).toBe(1);
  expect([host.ran, host.closed]).toEqual([[], []]);
  expect(words(byId(d.render(cx), "toast-login-copy"))).toEqual(["copied"]);
});

test("the login line of a window on fireflies-core: its own command, on the desktop and the phone", async () => {
  for (const device of [undefined, DESKTOP]) {
    const { d, cx, seen } = await open("main", "login", device);

    host.props = { title: "box", body: "box needs login; run ffc machine login box", level: "warning", overlay: "t1" };

    const drawn = d.render(cx);

    expect(words(drawn).slice(0, 2)).toEqual(["box needs a login: run", "ffc machine login box"]);
    handler(byId(drawn, "toast-login-copy"), "on_click")({}, cx);
    expect(seen.clipboard).toBe("ffc machine login box");
  }
});

test("sized to its text (fitHeight) every line shows whole; else one line each, cut", async () => {
  const fit = await open("nocturne", "fit");
  const fitted = fit.d.render(fit.cx);

  expect(has(fitted, "size_full")).toBe(false);
  expect(words(fitted)).toEqual(["A long agent message that goes past one line", "first line\nsecond line"]);

  const cut = await open("nocturne", "error");
  const drawn = cut.d.render(cut.cx);

  expect(has(drawn, "size_full")).toBe(true);
  expect(words(drawn)[1]).toBe("cargo test: 3 failed");
});

test("the toast has no keys; every act the desktop's reaches by pointer has a place on the phone, drawn", async () => {
  const desk = await open("nocturne", "login", DESKTOP);

  expect(callOf(desk.d.render(desk.cx), "on_key_down")).toEqual([]);

  const { d, cx } = await open("nocturne", "login");
  const drawn = d.render(cx);

  for (const [k, at] of P.PLACES) if (at.where === "sheet") expect([k, at.id === "toast-phone" ? callOf(drawn, "id")[0]?.[0] === at.id : byId(drawn, at.id) !== undefined]).toEqual([k, true]);
});

test("mod.json says the phone", () => {
  expect(require("../defaults/mods/toast/mod.json").forms).toEqual(["desktop", "phone"]);
});
