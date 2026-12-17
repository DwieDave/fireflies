// The orchestra desk's window (defaults/mods/orchestra/main.ts and its
// panels) drawn and driven in every state of the concept: this session's
// batch working (09:58), a firefly blocked (10:07), a merge with a red test
// (10:31), all idle (12:40), and tier 0 (no labels, no log); in nocturne's
// look and in the plain one. herdr and gpui are stand-ins (orchestra-host.ts),
// the machine the kit's test layers: what a screenshot would show is checked
// as the draw calls that make it (the words, the colours, the cells).
// Its own process: it stands in for herdr, gpui-kit and gpui-base.

import { afterEach, expect, setSystemTime, test } from "bun:test";
import { byId, callOf, kids, texts, tree } from "./draw-record.ts";
import { BLOCKED, IDLE, INSTALLED, MAIN, RED, TIER0, context, key, newHost, services, standIn, theme, until, use } from "./orchestra-host.ts";
import type { Moment } from "./orchestra-host.ts";
import * as F from "./fixtures/orchestra.ts";

const host = newHost();

standIn(host);

const desk: typeof import("../defaults/mods/orchestra/main.ts") = require("../defaults/mods/orchestra/main.ts");
const state: typeof import("../defaults/mods/orchestra/state.ts") = require("../defaults/mods/orchestra/state.ts");
const { Schema } = require("effect");

afterEach(() => use(host, "nocturne"));

/** A desk opened at `m` (the clock at its time), read once and its [4] read. */
async function open(m: Moment, props: unknown = { overlay: "w1" }, extra: Record<string, string> = {}) {
  setSystemTime(new Date(F.ms(m.now)));
  host.props = props;
  host.store.clear();

  for (const list of [host.opened, host.closed, host.runs, host.notes, host.calls, host.hc, host.clip]) list.length = 0;

  const s = services({ ...m, files: { ...m.files, ...extra } }, host);

  desk.useServices(s.layer);

  const { cx, seen } = context(host);
  const v = new desk.default();

  v.init(undefined, cx);
  await until(() => host.store.has("orchestra.batch") && v.installed.size > 0);
  await until(() => v.detail !== null);

  return { v, cx, seen, s, draw: () => tree(v.render(cx)) };
}

/** Keys pressed in turn, each drawn after (the copy's reads finish before the next). */
async function press(d: Awaited<ReturnType<typeof open>>, ...keys: (string | [string, Record<string, boolean>])[]) {
  for (const k of keys) {
    d.v.key(Array.isArray(k) ? key(k[0], k[1]) : key(k), d.cx);
    d.v.render(d.cx);
    await until(() => d.v.fx?.running() === 2);
  }
}

const words = (v: unknown) => texts(v).join("\n");

/** The colour an element was given (its last text_color or bg). */
const colour = (el: unknown, how: "text_color" | "bg" = "text_color") => callOf(el, how).at(-1)?.[0];

/** A firefly's row, and its wait words' element. */
const waits = (drawn: unknown, name: string) => kids(kids(byId(drawn, `fly-${name}`))[0]).at(-1);

test("09:58: six fireflies by repository, their tracks, the bar running, the slot held, the disks", async () => {
  const d = await open(MAIN);
  const drawn = d.draw();
  const all = words(drawn);

  for (const w of ["Needs you", "Fireflies", "Log", "Integrate", "Builds", "BATCH", "orchestrator", "4 working", "2 need you", "· since 12-08 10:12"]) expect(all).toContain(w);

  expect(all).toContain("holds the simulator build · 14 min");
  expect(all).toContain("second in line for the simulator");
  expect(all).toContain("118 / 201 · running since 09:52");
  expect(all).toContain("12 GB free · floor 8");
  expect(all).toContain("fireflies-ios");
  expect(all).toContain("main ↓14 to push");
  expect(all).toContain("after the last working firefly (4 working)");
  // Whose move, by colour: ios-look holds the slot (yellow), brew waits on Developer.
  expect(colour(waits(drawn, "ios-look"))).toBe(theme.ansi3);
  expect(colour(waits(drawn, "brew"))).toBe(theme.blocked);
  // The track: past stages muted, the one it's at breathing in its state's colour, the rest hollow.
  expect(colour(byId(drawn, "track-ios-look-brief"), "bg")).toBe(theme.muted);
  expect(colour(byId(drawn, "track-ios-look-work"), "bg")).toBe(theme.working);
  expect(callOf(byId(drawn, "track-ios-look-work"), "loop")).toHaveLength(1);
  expect(callOf(byId(drawn, "track-ios-look-ship"), "border_color")).toHaveLength(1);
  // herdr-host shipped yesterday: every stage past, the last in its idle colour.
  expect(colour(byId(drawn, "track-herdr-host-bar"), "bg")).toBe(theme.muted);
  expect(colour(byId(drawn, "track-herdr-host-ship"), "bg")).toBe(theme.idle);
  // The running bar: 118 of 201 cells green, the next one breathing.
  const cells = kids(byId(drawn, "cells-fireflies-ios"));
  expect(cells).toHaveLength(72);
  expect(cells.filter((c) => colour(c, "bg") === theme.ansi2).length).toBe(Math.floor(118 / (201 / 72)));
  expect(cells.filter((c) => callOf(c, "loop").length > 0)).toHaveLength(1);
  // [4] on the first row (brew): its report tab, the report file named but not there.
  expect(d.v.shown()?.name).toBe("brew");
  expect(all).toContain("brew-report.md isn't there yet");
  // Other mods read the batch; the window says it's open.
  expect(Schema.decodeUnknownSync(state.BatchNoteSchema)(host.store.get("orchestra.batch")).fireflies).toHaveLength(6);
  expect(host.store.get("orchestra.window")).toMatchObject({ id: "w1", terminal: "t2d4" });
});

test("09:58: j moves down [2] in drawn order; [4] reads the report, the diff and the log; o hands each to its mod", async () => {
  const d = await open(MAIN);

  await press(d, "j", "j", "j");
  expect(d.v.shown()?.name).toBe("ios-look");
  expect(d.v.scrolls?.flies).toMatchObject({ scrolled: [2, 4, 5] });
  expect(words(d.draw())).toContain("- verified: host test for the ranges; look-proof l14: eza --icons, a powerline prompt");
  await press(d, "o");
  expect(host.runs.at(-1)).toEqual(["markdown.open", { path: "/Volumes/data/coding/fireflies-ios-wt/ios-look-report.md" }]);
  expect(host.closed).toEqual(["w1"]);
  await press(d, "d");
  await until(() => d.v.detail?.tab === "diff");
  expect(words(d.draw())).toContain("● 5d02e9a pane map: three-way split");
  expect(host.calls).toContainEqual(["git", "-C", "/Volumes/data/coding/fireflies-ios-wt/ios-look", "diff", "--stat=80", "integrate...HEAD"]);
  await press(d, "o");
  expect(host.opened.at(-1)).toMatchObject({ mod: "git", kind: "window", props: { folder: "/Volumes/data/coding/fireflies-ios-wt/ios-look", review: true, scope: "branch", base: "integrate" } });
  await press(d, "l");
  await until(() => d.v.detail?.tab === "log");
  expect(d.v.detail?.lines[0]).toBe("09:53  send  → ios-look Item 4: the pane map");
  await press(d, "p");
  expect(host.runs.at(-1)).toEqual(["terminal.peek", { terminal: "t2dx" }]);
  await press(d, "enter");
  expect(host.runs.at(-1)).toEqual(["agent.focus", { terminal: "t2dx" }]);
});

test("09:58: v opens the shots' first picture in preview; f sends a follow-up and logs it", async () => {
  const d = await open(MAIN, { overlay: "w1" }, { "/Volumes/data/coding/fireflies-ios-wt/ios-look-shots/nerd/l14.png": "png" });

  await press(d, "j", "j", "j", "v");
  await until(() => host.runs.some(([n]) => n === "preview.open"));
  expect(host.runs.at(-1)).toEqual(["preview.open", { path: "/Volumes/data/coding/fireflies-ios-wt/ios-look-shots/nerd/l14.png" }]);

  await press(d, "f");
  expect(d.v.composing).toBe("ios-look");
  expect(words(d.draw())).toContain("to ios-look:");
  // Keys go to the field while it's open, esc leaves it.
  d.v.key(key("j"), d.cx);
  expect(d.v.sel.flies).toBe(3);
  (d.v.input as any).submit("Item 4b: the split's last pixel", d.cx);
  await until(() => host.hc.some((c) => c[0] === "send"));
  expect(host.hc).toContainEqual(["send", "t2dx", "Item 4b: the split's last pixel"]);
  await until(() => host.calls.some((c) => c[1]?.endsWith("/bin/orchestra")));
  expect(host.calls.find((c) => c[1]?.endsWith("/bin/orchestra"))).toEqual(["sh", `${F.APP_HOME}/mods/orchestra/bin/orchestra`, "--log", F.LOG, "send", "to=ios-look", "by=Developer", "text=Item 4b: the split's last pixel"]);
  expect(d.v.composing).toBeNull();
});

test("10:07: iroh blocked tops [1] in red; its screen shows the prompt; enter answers it through the notifications mod", async () => {
  const d = await open(BLOCKED);
  const drawn = d.draw();

  expect(words(byId(drawn, "ask-0"))).toContain("iroh asks: Bash: security find-identity -v -p codesigning");
  expect(colour(kids(byId(drawn, "ask-0"))[1])).toBe(theme.blocked);
  expect(words(drawn)).toContain("1 blocked");
  expect(colour(byId(drawn, "track-iroh-work"), "bg")).toBe(theme.blocked);
  expect(colour(waits(drawn, "iroh"))).toBe(theme.blocked);

  await press(d, "1", "s");
  await until(() => d.v.detail?.tab === "screen");
  expect(d.v.shown()?.name).toBe("iroh");
  expect(host.hc).toContainEqual(["read", "t2j6", "--lines", "0"]);
  expect(words(d.draw())).toContain(" Do you want to proceed?");

  await press(d, "enter");
  expect(host.store.get("notifications.open")).toEqual({ terminal: "t2j6", at: F.ms("10:07") });
  expect(host.runs.at(-1)).toEqual(["notifications.open", {}]);
  expect(host.closed).toEqual([]);
});

test("10:07 without the notifications mod: enter on the prompt goes to iroh's tab instead", async () => {
  const d = await open(BLOCKED);

  d.v.installed = new Set(INSTALLED.filter((m) => m !== "notifications"));
  await press(d, "1", "enter");
  expect(host.runs.at(-1)).toEqual(["agent.focus", { terminal: "t2j6" }]);
  expect(host.closed).toEqual(["w1"]);
  expect(host.store.has("notifications.open")).toBe(false);
});

test("10:31: the red cell, the held merge, the held ship gate; ios-look's follow-up is its move", async () => {
  const d = await open(RED);
  const drawn = d.draw();
  const all = words(drawn);
  const cells = kids(byId(drawn, "cells-fireflies-ios"));

  expect(cells.filter((c) => colour(c, "bg") === theme.ansi1)).toHaveLength(1);
  expect(cells.filter((c) => colour(c, "bg") === theme.ansi2).length).toBe(Math.floor(217 / (218 / 72)));
  expect(all).toContain("1 red of 218 · pane_map::three_way_split_keeps_proportions");
  expect(all).toContain("red: integrate held");
  expect(all).toContain("held: fireflies-ios integrate is red at 5d02e9a");
  expect(colour(waits(drawn, "ios-look"))).toBe(theme.ansi5);
  expect(all).toContain("4a: fix the three-way split's rounding");
  expect(all).toContain("holds the simulator build · 19 min");
});

test("12:40: all idle; y sends the push's yes to the orchestrator and logs it; c copies, o opens, x marks done", async () => {
  const d = await open(IDLE);
  const all = words(d.draw());

  expect(all).toContain("0 working");
  expect(all).toContain("4 need you");
  expect(all).toContain("your pick: concept A or B");
  expect(all).toContain("fireflies-ios: ready, the orchestrator ships");

  await press(d, "2", "y");
  await until(() => host.hc.some((c) => c[0] === "send"));
  expect(host.calls).toContainEqual(["sh", `${F.APP_HOME}/mods/orchestra/bin/orchestra`, "--log", F.LOG, "answer", "id=push-ios", "by=Developer", "yes:=true"]);
  expect(host.hc).toContainEqual(["send", "t2d4", "Developer: yes to push-ios (Push fireflies-ios integrate to main)"]);
  expect(d.v.note).toBe("yes sent to orchestrator");

  await press(d, "4", "c");
  expect(host.clip).toEqual(["sudo darwin-rebuild switch --flake /private/etc/nix-darwin"]);
  await press(d, "3", "o");
  expect(host.runs.at(-1)).toEqual(["markdown.open", { path: "/Volumes/data/coding/fireflies-wt/orch-concept-out/README.md" }]);
  await press(d, "x");
  await until(() => host.calls.some((c) => c.includes("done")));
  expect(host.calls).toContainEqual(["sh", `${F.APP_HOME}/mods/orchestra/bin/orchestra`, "--log", F.LOG, "done", "id=pick-orch", "by=Developer"]);
  // A push's no: n, said to the orchestrator as "not now".
  await press(d, "2", "n");
  await until(() => host.hc.some((c) => c[2]?.startsWith("Developer: not now")));
  expect(host.hc).toContainEqual(["send", "t2d4", "Developer: not now to push-ios (Push fireflies-ios integrate to main)"]);
});

test("an answered ask says it was sent, without keys; another mod's request answers through the desk", async () => {
  const answered = { ...IDLE, events: [...F.IDLE, { t: F.at("12:39"), ev: "answer", id: "push-ios", by: "Developer", yes: true }] };
  const d = await open(answered);

  expect(words(byId(d.draw(), "ask-1"))).toContain("sent 12:39 · waiting for t2d4");
  await press(d, "2", "y");
  expect(host.hc.filter((c) => c[0] === "send")).toEqual([]);

  // shared("orchestra.request") and the command of the same name, as a toast's action would.
  const fresh = await open(IDLE);

  host.store.set("orchestra.request", { kind: "answer", id: "switch", yes: true, at: F.ms("12:40") });
  fresh.v.command("answer");
  await until(() => host.hc.some((c) => c[0] === "send"));
  expect(host.hc).toContainEqual(["send", "t2d4", "Developer: yes to switch (darwin-rebuild switch, then restart Fireflies)"]);
  // Read again, the same request is not answered twice.
  fresh.v.command("answer");
  await until(() => fresh.v.fx?.running() === 2);
  expect(host.hc.filter((c) => c[0] === "send")).toHaveLength(1);

  // A desk opening on a request (mod.open after it): it waits for the batch, then selects the firefly.
  host.store.clear();
  setSystemTime(new Date(F.ms("12:40")));
  const s = services(IDLE, host);
  desk.useServices(s.layer);
  host.store.set("orchestra.request", { kind: "focus", name: "iroh", terminal: "t2d4", at: F.ms("12:40") });
  const { cx } = context(host);
  const opened = new desk.default();
  opened.init(undefined, cx);
  await until(() => opened.batch.fireflies.length > 0 && opened.focus === "flies" && opened.shown()?.name === "iroh");
  expect(opened.shown()?.name).toBe("iroh");
});

test("tier 0: no labels and no log: every agent in a linked worktree, from herdr-core and git alone", async () => {
  const d = await open(TIER0);
  const all = words(d.draw());

  expect(d.v.batch.tier).toBe(0);
  expect(all).toContain("every agent in a worktree · no orchestrator labels");
  expect(all).toContain("No batch log: bin/orchestra start makes one.");
  expect(all).toContain("Build slots come from the batch log.");
  expect(all).toContain("iroh asks: Bash: security find-identity -v -p codesigning");
  for (const name of ["ios-look", "iroh", "ios-connect", "herdr-host", "orch-concept", "brew"]) expect(all).toContain(name);
  expect(all).toContain("merges and ships: the orchestrator");
  // Nothing to answer to: y says so.
  await press(d, "y");
  expect(host.hc.filter((c) => c[0] === "send")).toEqual([]);
});

test("? shows the keys, q closes them, q again closes the desk; tab and shift-tab change panels; ] with one orchestrator stays", async () => {
  const d = await open(MAIN);

  await press(d, "?");
  expect(byId(d.draw(), "orch-keys")).toBeDefined();
  expect(words(byId(d.draw(), "orch-keys"))).toContain("its diff against integrate");
  await press(d, "q");
  expect(byId(d.draw(), "orch-keys")).toBeUndefined();
  await press(d, "tab");
  expect(d.v.focus).toBe("log");
  await press(d, ["tab", { shift: true }], ["tab", { shift: true }]);
  expect(d.v.focus).toBe("asks");
  await press(d, "]");
  expect(d.v.batch.orchestrator?.address).toBe("t2d4");
  await press(d, "q");
  expect(host.closed).toEqual(["w1"]);
  await d.v.close();
  expect(host.store.get("orchestra.window")).toBeNull();
});

test("the plain look: no checker, cards with rounded corners, line icons in place of the art", async () => {
  use(host, "main");

  const d = await open(RED);
  const drawn = JSON.stringify(d.draw());

  expect(drawn).not.toContain('"kind":"checkerboard');
  expect(drawn).toContain('"rounded",[8]');
  expect(drawn).toContain("mods/nocturne/plain/list-checks.svg");
  expect(drawn).not.toContain("mods/nocturne/art/");
  expect(words(d.draw())).toContain("1 red of 218 · pane_map::three_way_split_keeps_proportions");
});
