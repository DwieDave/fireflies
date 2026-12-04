// The menu dialog on a phone (docs/touch-mods.md): a hold's menu at the foot
// of the screen at 393x852 with the phone device, in both looks, its entries
// tapped and its veil pressed through the recorded handlers; every key's
// place; and the desktop's draw
// unchanged (scripts/dialogs-states.ts' states, recorded before the phone
// form existed, in both looks; their hashes in scripts/menu-touch.desktop.json).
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

const mod: typeof import("../defaults/mods/menu/main.js") = require("../defaults/mods/menu/main.js");

test("the desktop draws as before the phone form, in both looks (element trees recorded then)", async () => {
  const { now, pinned } = await desktopPins(host, "menu", mod.default as any);

  expect(Object.keys(now).sort()).toEqual(Object.keys(pinned).sort());
  for (const k of Object.keys(pinned)) expect([k, now[k]]).toEqual([k, pinned[k]]);
});

// ---- the phone

const P: typeof import("../defaults/mods/menu/phone.ts") = require("../defaults/mods/menu/phone.ts");

/** A menu opened in `state` (dialogs-states.ts) on the phone (or `device`) in `look`. */
const open = async (look: string, state: string, device = undefined as typeof DESKTOP | undefined) => {
  const { d, cx, seen } = await openIn(host, "menu", mod.default as any, look, state, device);

  return { m: d, cx, seen };
};

for (const look of ["nocturne", "main"]) {
  test(`${look} on the phone: the window's menu at the foot across the screen, named, its entries 56 tall, no keys`, async () => {
    const { m, cx } = await open(look, "global");
    const drawn = m.render(cx);
    const box = byId(drawn, "menu-held-box");

    expect(byId(drawn, "menu")).toBeUndefined();
    // Only what works on a phone: a new terminal (no new space, keybinds or themes: phone.ts' PHONE_GLOBAL).
    expect(words(box)).toEqual(["Fireflies", "+", "New terminal"]);
    // At the foot, across the phone less 8 each side, above the home indicator.
    expect(callOf(box, "left")).toEqual([[8]]);
    expect(callOf(box, "w")).toEqual([[393 - 16]]);
    const h = (callOf(box, "h")[0] as number[])[0]!;
    expect((callOf(box, "top")[0] as number[])[0]! + h).toBe(852 - 34 - 8);
    expect(callOf(byId(drawn, "menu-held-0"), "min_h")).toEqual([[56]]);
    expect(words(drawn).some((w) => w.startsWith("cmd-") || w.includes("prefix"))).toBe(false);
    expect(JSON.stringify(tree(drawn)).includes('"rounded"')).toBe(look === "main");
  });
}

test("its first line names what it is for: the pane's terminal, the tab, the space", async () => {
  for (const [state, title] of [["pane-first", "pane · claude"], ["pane-alone", "pane"], ["tab", "tab · code"], ["space", "space · fireflies"]]) {
    const { m, cx } = await open("nocturne", state!);

    expect(words(byId(m.render(cx), "menu-held-box"))[0]).toBe(title);
  }
});

test("the pane's menu: the desktop's entries, what closes marked ✕ in the blocked tone", async () => {
  const { m, cx } = await open("main", "pane-sub-agent");
  const drawn = m.render(cx);
  const said = words(byId(drawn, "menu-held-box"));

  expect(said).toEqual(["pane · reviewer", "Rename", "Split right", "Split down", "Zoom", "Park pane", "Use Fireflies right-click menu", "Send back to claude", "Move to logs", "Move to a new tab", "✕", "Close pane"]);
  const last = byId(drawn, `menu-held-${said.length - 3}`);
  expect(callOf(last, "text_color")).toContainEqual(["#808080"]); // the theme's blocked (the stand-in's other tones are #808080)
});

test("a tap on an entry runs it and closes the menu; a worktree entry opens git's worktrees", async () => {
  const { m, cx } = await open("nocturne", "tab");

  handler(byId(m.render(cx), "menu-held-1"), "on_click")({}, cx);
  expect(host.ran).toEqual([["tab.new", { space: "s1" }]]);
  expect(host.closed).toEqual(["ov1"]);

  const linked = await open("nocturne", "space-linked");
  const drawn = linked.m.render(linked.cx);
  const said = words(byId(drawn, "menu-held-box"));
  const at = said.filter((w) => w !== "+" && w !== "✕").indexOf("Remove worktree") - 1;

  handler(byId(drawn, `menu-held-${at}`), "on_click")({}, linked.cx);
  expect((host.opened[0] as any).mod).toBe("git");
  expect((host.opened[0] as any).props.worktrees).toEqual({ action: "remove", space: "s1" });
});

test("Change folder… keeps the menu open while the folder picker is up", async () => {
  const { m, cx, seen } = await open("nocturne", "space");
  const drawn = m.render(cx);
  const before = seen.spawned;

  handler(byId(drawn, "menu-held-1"), "on_click")({}, cx);
  expect(seen.spawned).toBe(before + 1);
  expect(host.closed).toEqual([]);
});

test("the window's menu: a phone's New terminal runs terminal.open; the desktop keeps its five (new space, keybinds, the themes)", async () => {
  const { m, cx } = await open("nocturne", "global");

  handler(byId(m.render(cx), "menu-held-0"), "on_click")({}, cx);
  expect(host.ran).toEqual([["terminal.open", {}]]);

  const desk = await open("nocturne", "global", DESKTOP);

  expect(words(desk.m.render(desk.cx))).toEqual(expect.arrayContaining(["New space", "Keybinds", "Theme: moonfly", "Theme: graphite (herdr-app default)", "Theme: paper (light)"]));
});

test("a press on the veil closes the menu; a press in its box doesn't reach the veil", async () => {
  const { m, cx, seen } = await open("main", "global");
  const drawn = m.render(cx);

  mouseDown(byId(drawn, "menu-held-box"))({}, cx);
  expect(seen.stopped).toBe(1);
  mouseDown(byId(drawn, "menu-held"))({}, cx);
  expect(host.closed).toEqual(["ov1"]);
  expect(host.ran).toEqual([]);
});

test("the menu stands in the view's own size once it is known (a bigger phone, landscape)", async () => {
  const { m, cx, seen } = await open("nocturne", "global");

  handler(m.render(cx), "on_size_change")({ width: 852, height: 393 }, cx);
  expect(seen.redraws).toBe(1);
  expect(callOf(byId(m.render(cx), "menu-held-box"), "w")).toEqual([[852 - 16]]);
});

test("a hardware keyboard still works: ↓ and enter run the entry, escape closes", async () => {
  const { m, cx } = await open("nocturne", "tab");
  const keyDown = handler(m.render(cx), "on_key_down");

  keyDown(key("down"), cx);
  keyDown(key("enter"), cx);
  expect(host.ran).toEqual([["tab.new", { space: "s1" }]]);
  keyDown(key("escape"), cx);
  expect(host.closed).toEqual(["ov1", "ov1"]);
});

test("every key the desktop's menu acts on has a place on the phone, and each drawn place is drawn", async () => {
  const acting: string[] = [];

  for (const k of CANDIDATES) {
    const { m, cx, seen } = await open("nocturne", "global", DESKTOP);

    handler(m.render(cx), "on_key_down")(key(k), cx);
    if (seen.redraws > 0 || host.closed.length > 0 || host.ran.length > 0) acting.push(k);
  }

  expect(acting.sort()).toEqual([...P.PLACES.keys()].sort());

  const { m, cx } = await open("nocturne", "global");
  const drawn = m.render(cx);

  for (const [k, at] of P.PLACES) if (at.where === "sheet") expect([k, byId(drawn, at.id) !== undefined]).toEqual([k, true]);
});

test("mod.json says the phone", () => {
  expect(require("../defaults/mods/menu/mod.json").forms).toEqual(["desktop", "phone"]);
});
