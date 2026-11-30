// The confirm dialog on a phone (docs/touch-mods.md): the desktop's draw
// unchanged (scripts/dialogs-states.ts' states, recorded before the phone
// form existed, in both looks; their hashes in scripts/confirm-touch.desktop.json).
// Its own process: scripts/dialogs-host.ts stands in for herdr, gpui-kit and
// gpui-base.
//
// DT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, test } from "bun:test";
import { newHost, standIn } from "./dialogs-host.ts";
import { desktopPins } from "./dialogs-states.ts";

const host = newHost();

standIn(host);

const mod: typeof import("../defaults/mods/confirm/main.js") = require("../defaults/mods/confirm/main.js");

test("the desktop draws as before the phone form, in both looks (element trees recorded then)", async () => {
  const { now, pinned } = await desktopPins(host, "confirm", mod.default as any);

  expect(Object.keys(now).sort()).toEqual(Object.keys(pinned).sort());
  for (const k of Object.keys(pinned)) expect([k, now[k]]).toEqual([k, pinned[k]]);
});
