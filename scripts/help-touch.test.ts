// The keybind list on a phone (docs/touch-mods.md): a sheet at 393x852 with
// the phone device, in both looks (the head, the groups, a row per key, the
// filter in the bar), filtered and closed through the recorded handlers;
// every key's place; and the desktop's draw
// unchanged (scripts/dialogs-states.ts' states, recorded before the phone
// form existed, in both looks; their hashes in scripts/help-touch.desktop.json).
// Its own process: scripts/dialogs-host.ts stands in for herdr, gpui-kit and
// gpui-base.
//
// DT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, test } from "bun:test";
import { DESKTOP } from "@fireflies/kit";
import { byId, callOf, handler, key, newHost, standIn, tree } from "./dialogs-host.ts";
import { CANDIDATES, desktopPins, openIn, words } from "./dialogs-states.ts";

const host = newHost();

standIn(host);

const mod: typeof import("../defaults/mods/help/main.js") = require("../defaults/mods/help/main.js");

test("the desktop draws as before the phone form, in both looks (element trees recorded then)", async () => {
  const { now, pinned } = await desktopPins(host, "help", mod.default as any);

  expect(Object.keys(now).sort()).toEqual(Object.keys(pinned).sort());
  for (const k of Object.keys(pinned)) expect([k, now[k]]).toEqual([k, pinned[k]]);
});

// ---- the phone

const P: typeof import("../defaults/mods/help/phone.ts") = require("../defaults/mods/help/phone.ts");

const open = (look: string, state: string, device = undefined as typeof DESKTOP | undefined) => openIn(host, "help", mod.default as any, look, state, device);

for (const look of ["nocturne", "main"]) {
  test(`${look} on the phone: the head, the groups, a row 56 tall per key with its keys at the end, the filter in the bar`, async () => {
    const { d, cx } = await open(look, "all");
    const drawn = d.render(cx);

    expect(byId(drawn, "help")).toBeUndefined();
    expect(words(byId(drawn, "help-head")).filter((w) => w !== "‹")).toEqual(["Keybinds", "7 keys · for a hardware keyboard"]);
    expect(callOf(byId(drawn, "help-head-back"), "size")).toEqual([[44]]);
    const said = words(byId(drawn, "help-list"));
    expect(said.slice(0, 7)).toEqual([look === "nocturne" ? "SPACES" : "Spaces", "space focus 1", "cmd-1", look === "nocturne" ? "TABS" : "Tabs", "Opens a new tab in the space", "cmd-t", look === "nocturne" ? "PANES" : "Panes"]);
    expect(said).toContain("terminal"); // a key's section, when not global
    expect(callOf(byId(drawn, "help-k-tabs-0"), "min_h")).toEqual([[56]]);
    expect(byId(byId(drawn, "help-bar"), "help-filter")).toBeDefined();
    expect(callOf(byId(drawn, "help-bar"), "pb")).toEqual([[12 + 34]]);
    expect(JSON.stringify(tree(drawn)).includes('"rounded"')).toBe(look === "main");
  });
}

test("on a phone the field isn't focused at open (the list shows first); on the desktop it is", async () => {
  const onPhone = await open("nocturne", "all");

  expect(onPhone.d.input.focused).toBe(0);
  expect(onPhone.seen.timers).toEqual([]);

  const desk = await open("nocturne", "all", DESKTOP);

  expect(desk.d.input.focused).toBe(1);
  expect(desk.seen.timers.map(([ms]) => ms)).toEqual([600]);
});

test("typing in the field filters the rows; nothing matched says so", async () => {
  const one = await open("main", "filtered");

  expect(words(byId(one.d.render(one.cx), "help-head")).at(-1)).toBe("1 keys · for a hardware keyboard");

  const none = await open("main", "none");

  expect(words(byId(none.d.render(none.cx), "help-list"))[0]).toBe("no key matches “zzz”");
});

test("‹ closes it; a hardware keyboard's escape too", async () => {
  const { d, cx } = await open("nocturne", "all");
  const drawn = d.render(cx);

  handler(byId(drawn, "help-head-back"), "on_click")({}, cx);
  expect(host.closed).toEqual(["help"]);
  handler(drawn, "on_key_down")(key("escape"), cx);
  expect(host.closed).toEqual(["help", "help"]);
});

test("every key the desktop's list acts on has a place on the phone, and each drawn place is drawn", async () => {
  // Typing is the field's: its change filters.
  const acting: string[] = (await open("nocturne", "all", DESKTOP)).d.input.handlers.has("change") ? ["typing"] : [];

  for (const k of CANDIDATES) {
    const { d, cx, seen } = await open("nocturne", "all", DESKTOP);

    handler(d.render(cx), "on_key_down")(key(k), cx);
    if (seen.redraws > 0 || host.closed.length > 0) acting.push(k);
  }

  expect(acting.sort()).toEqual([...P.PLACES.keys()].sort());

  const { d, cx } = await open("nocturne", "all");
  const drawn = d.render(cx);

  for (const [k, at] of P.PLACES) if (at.where === "sheet") expect([k, byId(drawn, at.id) !== undefined]).toEqual([k, true]);
});

test("mod.json says the phone", () => {
  expect(require("../defaults/mods/help/mod.json").forms).toEqual(["desktop", "phone"]);
});
