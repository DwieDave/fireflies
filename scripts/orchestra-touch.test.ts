// The orchestra desk on a phone (docs/touch-mods.md): its window's desktop
// trees pinned (every state of orchestra-view.test.ts' batch, both looks,
// recorded before the phone form existed; their hashes in
// scripts/orchestra-touch.desktop.json), then the phone's sheet drawn from
// the same batch, state and acts at 393x852 with the phone's device.
// herdr and gpui are orchestra-host.ts' stand-ins, the machine the kit's
// test layers. Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// OT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, setSystemTime, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import { PHONE, PHONE_SIZE } from "@fireflies/kit/testing";
import { byId, callOf, kids, texts, tree } from "./draw-record.ts";
import { handler } from "./views-record.ts";
import { BLOCKED, IDLE, MAIN, RED, TIER0, context, key, newHost, services, standIn, theme, until, use } from "./orchestra-host.ts";
import type { Moment } from "./orchestra-host.ts";
import * as F from "./fixtures/orchestra.ts";

const host = newHost();

standIn(host);

const desk: typeof import("../defaults/mods/orchestra/main.ts") = require("../defaults/mods/orchestra/main.ts");
const ph: typeof import("../defaults/mods/orchestra/phone.ts") = require("../defaults/mods/orchestra/phone.ts");
const acts: typeof import("../defaults/mods/orchestra/phone-acts.ts") = require("../defaults/mods/orchestra/phone-acts.ts");
const keys: typeof import("../defaults/mods/orchestra/keytable.ts") = require("../defaults/mods/orchestra/keytable.ts");

/** A desk opened at `m` (the clock at its time) on the device the host says, read once and its [4] read. */
async function open(m: Moment, props: unknown = { overlay: "w1" }) {
  setSystemTime(new Date(F.ms(m.now)));
  host.props = props;
  host.store.clear();

  for (const list of [host.opened, host.closed, host.runs, host.notes, host.calls, host.hc, host.clip]) list.length = 0;

  const s = services(m, host);

  desk.useServices(s.layer);

  const { cx, seen } = context(host);
  const v = new desk.default();

  v.init(undefined, cx);
  await until(() => host.store.has("orchestra.batch") && v.installed.size > 0);

  // The phone reads a firefly's tab only while it is shown in full.
  if (host.device.form === "desktop") await until(() => v.detail !== null);

  return { v, cx, seen, s };
}

/** Keys pressed in turn, the copy's reads finished after each. */
async function press(d: Awaited<ReturnType<typeof open>>, ...keys: string[]) {
  for (const k of keys) {
    d.v.key(key(k), d.cx);
    d.v.render(d.cx);
    await until(() => d.v.fx?.running() === 2);
  }
}

type Opened = Awaited<ReturnType<typeof open>>;

/** The desktop states drawn, by name: each opens a desk and puts it in its state. */
const STATES: Record<string, () => Promise<Opened>> = {
  working: () => open(MAIN),
  workingDiff: async () => { const d = await open(MAIN); await press(d, "j", "j", "j", "d"); await until(() => d.v.detail?.tab === "diff"); return d; },
  workingLog: async () => { const d = await open(MAIN); await press(d, "l"); await until(() => d.v.detail?.tab === "log"); return d; },
  blocked: () => open(BLOCKED),
  blockedScreen: async () => { const d = await open(BLOCKED); await press(d, "tab", "s"); await until(() => d.v.detail?.tab === "screen"); return d; },
  red: () => open(RED),
  idle: () => open(IDLE),
  idleAsks: async () => { const d = await open(IDLE); await press(d, "1"); return d; },
  tier0: () => open(TIER0),
  keys: async () => { const d = await open(MAIN); await press(d, "?"); return d; },
  follow: async () => { const d = await open(MAIN); await press(d, "f"); return d; },
};

const hash = (drawn: unknown) => createHash("sha256").update(JSON.stringify(tree(drawn))).digest("hex").slice(0, 16);

test("the desktop draws as before the phone form, in both looks (element trees recorded then)", async () => {
  const now: Record<string, unknown> = {};
  const hashes: Record<string, string> = {};

  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      use(host, look);
      host.device = DESKTOP;

      const d = await state();
      const drawn = d.v.render(d.cx);

      now[`${look}:${name}`] = tree(drawn);
      hashes[`${look}:${name}`] = hash(drawn);
      await d.v.close();
    }
  }

  use(host, "nocturne");

  if (process.env.OT_RECORD !== undefined) {
    writeFileSync(process.env.OT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.OT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/orchestra-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());

  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});

// ---- the phone

/** A hold's timers (the press's), run by the test. */
const timers: ((cx: unknown) => void)[] = [];

/** A desk on the phone in `look` at `m`, its sheet's size given. */
async function onPhone(m: Moment, look: "nocturne" | "main" = "nocturne") {
  use(host, look);
  host.device = PHONE;

  const d = await open(m);

  d.cx.timer = { after: (_ms: number, f: (cx: unknown) => void) => { timers.push(f); return { cancel() {} }; }, every: () => ({ cancel() {} }) };
  handler(byId(d.v.render(d.cx), "orch-phone"), "on_size_change")({ ...PHONE_SIZE }, d.cx);

  return d;
}

const draw = (d: Opened) => d.v.render(d.cx);
const words = (v: unknown) => texts(v).filter((w) => w !== "");
const said = (v: unknown) => words(v).join("\n");

/** A finger down on `id` and up again, on the sheet as drawn now. */
function tap(d: Opened, id: string) {
  const drawn = draw(d);
  const el = byId(drawn, id);

  expect(el).toBeDefined();
  handler(el, "on_mouse_down")({ position: { x: 30, y: 200 } }, d.cx);
  handler(byId(drawn, "orch-phone"), "on_mouse_up")({}, d.cx);
}

/** A finger resting on `id` past the hold's time. */
function hold(d: Opened, id: string) {
  timers.length = 0;
  handler(byId(draw(d), id), "on_mouse_down")({ position: { x: 30, y: 200 } }, d.cx);

  for (const f of timers) f(d.cx);

  handler(byId(draw(d), "orch-phone"), "on_mouse_up")({}, d.cx);
}

/** A button pressed (the look's buttons and chips are clicks). */
const click = (d: Opened, id: string) => {
  const el = byId(draw(d), id);

  expect(el).toBeDefined();
  handler(el, "on_click")({}, d.cx);
};

/** The reads finished (the copy's effects are promises). */
const settle = (d: Opened) => until(() => d.v.fx?.running() === 2);

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone 09:58: one column in whose move it is: needs you, the fireflies by repository, integrate, builds, the log`, async () => {
    const d = await onPhone(MAIN, look);
    const drawn = draw(d);
    const all = words(drawn);
    const order = (look === "nocturne" ? ["NEEDS YOU · 2", "FIREFLIES-IOS · INTEGRATE", "INTEGRATE", "BUILDS", "LOG · "] : ["Needs you · 2", "Fireflies-ios · integrate", "Integrate", "Builds", "Log · "]).map((h) => all.findIndex((w) => w.startsWith(h)));

    expect(order.every((i, n) => i >= 0 && (n === 0 || i > order[n - 1]!))).toBe(true);
    expect(byId(drawn, "orch-root")).toBeUndefined();
    expect(words(byId(drawn, "op-head")).filter((w) => w !== "⋯")).toEqual(["Batch", "orchestrator", "· 4 working", "· 2 need you"]);
    expect(callOf(byId(drawn, "op-head-more"), "size")).toEqual([[44]]);
    // A firefly: its name and track, what it waits for in whose colour, its item and last report.
    const look_ = byId(drawn, "op-fly-ios-look");

    expect(callOf(look_, "min_h")).toEqual([[56]]);
    expect(words(look_)).toContain("holds the simulator build · 14 min");
    expect(byId(look_, "track-ios-look-work")).toBeDefined();
    expect(said(drawn)).toContain("118 / 201 · running since 09:52");
    expect(said(drawn)).toContain("12 GB free · floor 8");
    expect(said(drawn)).toContain("simulator · ios-look holds it · then iroh, ios-connect");
    expect(said(drawn)).toContain("ship · after the last working firefly (4 working)");
    expect(said(drawn)).toContain("tap: answer it · open a firefly · hold: its acts · ⋯: read again");
    // No keys by finger, no desktop panels.
    expect(all.some((w) => /^\[[1-6]\]$|^(esc|enter|j k|\?)$/.test(w))).toBe(false);
    expect(callOf(byId(drawn, "op-list"), "pb")).toEqual([[12 + 34]]);
    expect(JSON.stringify(tree(drawn)).includes('"kind":"checkerboard')).toBe(false);
    await d.v.close();
  });
}

test("10:07 on the phone: the blocked firefly heads needs you; a tap opens the notifications overview on its terminal", async () => {
  const d = await onPhone(BLOCKED);
  const all = words(draw(d));
  const first = all.findIndex((w) => w.startsWith("iroh asks"));

  expect(first).toBeGreaterThan(all.indexOf("NEEDS YOU · 2"));
  expect(first).toBeLessThan(all.findIndex((w) => w.startsWith("Push") || w.startsWith("Pick")) >>> 0);
  expect(callOf(byId(draw(d), "op-ask-blocked:t2j6"), "min_h")).toEqual([[56]]);
  tap(d, "op-ask-blocked:t2j6");
  expect(host.runs.at(-1)).toEqual(["mod.open", { mod: "notifications", props: { role: "overview", terminal: "t2j6" } }]);
  // A hold: its acts (the prompt, the firefly in full, its terminal).
  hold(d, "op-ask-blocked:t2j6");
  expect(words(byId(draw(d), "op-held"))).toEqual(expect.arrayContaining(["answer its prompt", "iroh in full", "its terminal"]));
  click(d, "op-h-terminal");
  expect(host.runs.at(-1)).toEqual(["agent.focus", { terminal: "t2j6" }]);
  // A phone's hand-off keeps the desk: the terminal's pane shows over it, ‹ comes back.
  expect(host.closed).toEqual([]);
  await d.v.close();
});

test("12:40 on the phone: a tap on the push opens its answers at the foot; yes goes to the orchestrator and into the log", async () => {
  const d = await onPhone(IDLE);

  tap(d, "op-ask-push-ios");

  const sheet = byId(draw(d), "oa-sheet");

  expect(words(sheet)).toEqual(expect.arrayContaining(["Push fireflies-ios integrate to main", "git push origin integrate:main", "not now", "yes: push", "copy command"]));
  expect(callOf(byId(sheet, "oa-yes"), "bg")).toEqual([[theme.accent]]);
  expect(callOf(byId(sheet, "oa-yes"), "h")).toEqual([[48]]);
  click(d, "oa-yes");
  await settle(d);
  expect(host.hc).toContainEqual(["send", "t2d4", "Developer: yes to push-ios (Push fireflies-ios integrate to main)"]);
  expect(host.calls).toContainEqual(["sh", `${F.APP_HOME}/mods/orchestra/bin/orchestra`, "--log", F.LOG, "answer", "id=push-ios", "by=Developer", "yes:=true"]);
  expect(byId(draw(d), "oa-sheet")).toBeUndefined();
  expect(words(byId(draw(d), "op-said"))).toEqual(["yes sent to orchestrator"]);
  // copy and done on Developer's own ask.
  tap(d, "op-ask-switch");
  click(d, "oa-copy");
  expect(host.clip.at(-1)).toBe("sudo darwin-rebuild switch --flake /private/etc/nix-darwin");
  tap(d, "op-ask-switch");
  click(d, "oa-done");
  await settle(d);
  expect(host.hc).toContainEqual(["send", "t2d4", "Developer: done with switch (darwin-rebuild switch, then restart Fireflies)"]);
  // A file to open: the report in markdown, over the desk.
  tap(d, "op-ask-pick-orch");
  click(d, "oa-open");
  expect(host.runs.at(-1)?.[0]).toBe("markdown.open");
  expect(host.closed).toEqual([]);
  await d.v.close();
});

test("10:31 on the phone: the red cell, the held merge, the held ship gate in red", async () => {
  const d = await onPhone(RED);
  const drawn = draw(d);

  expect(said(drawn)).toContain("1 red of 218 · pane_map::three_way_split_keeps_proportions");
  expect(byId(drawn, "op-cells-fireflies-ios")).toBeDefined();
  expect(said(drawn)).toMatch(/held ios-look .* 5d02e9a/);
  expect(callOf(byId(drawn, "op-ship"), "text_color")).toEqual([[theme.ansi1]]);
  expect(words(byId(drawn, "op-ship"))[0]).toStartWith("ship · held: fireflies-ios integrate is red");
  await d.v.close();
});

test("every line on the phone is drawn whole: lines keep their height in the scrolling list, the head's parts wrap, an ask's title wraps, a prompt without a time ends on its words", async () => {
  // iroh's prompt with no time on its terminal and no note: its words alone, no dangling dot.
  const terms = F.terminals({ ...F.AT_BLOCKED }).map((x) => (x.labels?.["nocturne.name"] === "iroh" ? { ...x, status_ms: null } : x));
  const d = await onPhone({ ...BLOCKED, notes: [], terms });
  const drawn = draw(d);
  const list = byId(drawn, "op-list");

  // A line with no height of its own (truncate: overflow hidden) would shrink to a sliver as the list overflows.
  for (const el of kids(list)) expect(callOf(el, "flex_none").length + callOf(el, "min_h").length).toBeGreaterThan(0);
  expect(words(byId(drawn, "op-fly-iroh"))).toContain("a prompt on its screen");
  expect(words(drawn).some((w) => /·\s*$/.test(w))).toBe(false);
  // The head's counts wrap as whole parts on a narrow phone.
  expect(JSON.stringify(tree(byId(drawn, "op-head")))).toContain('["flex_wrap",[]]');
  // A question is read in full: its title wraps (no ellipsis), a firefly's name stays one line.
  expect(JSON.stringify(tree(byId(drawn, "op-ask-push-ios") ?? byId(drawn, "op-ask-blocked:t2j6")))).toContain('["whitespace_normal",[]]');
  expect(JSON.stringify(tree(byId(drawn, "op-fly-iroh")))).not.toContain('["whitespace_normal",[]]');
  // Taller than a row (three lines, a wrapped question): room above and under the lines, off the hairlines.
  for (const id of ["op-fly-iroh", "op-ask-push-ios"]) expect(JSON.stringify(tree(byId(drawn, id)))).toContain('["py",[8]]');
  // integrate's and builds' lines wrap: the ship gate's words in full.
  expect(callOf(byId(drawn, "op-ship"), "whitespace_normal")).toEqual([[]]);
  expect(callOf(byId(drawn, "op-ship"), "truncate")).toEqual([]);
  await d.v.close();
});

test("an empty batch on the phone: nothing waits, no fireflies, nothing to ship", async () => {
  const d = await onPhone({ events: [], status: {}, labelled: false, now: "10:07", terms: [] });
  const all = said(draw(d));

  expect(all).toContain("Nothing waits on you that the desk can see: asks come from the batch log.");
  expect(all).toContain("No fireflies: no agent in a worktree, no orchestrator's labels.");
  expect(all).toContain("ship · nothing to ship yet");
  expect(words(byId(draw(d), "op-head"))).toContain("no orchestrator");
  await d.v.close();
});

test("a firefly in full on the phone: its tab read, the chips switch tabs, the terminal, a follow-up typed in the bar, ‹ back", async () => {
  const d = await onPhone(MAIN);
  const calls = host.calls.length;

  // On the list nothing reads a firefly's tab.
  expect(d.v.detail).toBeNull();
  tap(d, "op-fly-ios-look");
  await until(() => d.v.detail?.name === "ios-look");

  let drawn = draw(d);

  expect(byId(drawn, "op-list")).toBeUndefined();
  expect(words(byId(drawn, "od-head")).filter((w) => !/^[‹⋯]$/.test(w))).toEqual(["ios-look", "feat/ios-look · ↑1 ↓0 · working"]);
  expect(words(byId(drawn, "od-chips"))).toEqual(["report", "brief", "diff", "screen", "log"]);
  expect(said(byId(drawn, "od-lines"))).toContain("- verified: host test for the ranges; look-proof l14: eza --icons, a powerline prompt");
  expect(words(byId(drawn, "od-bar"))).toEqual(["follow-up…", "terminal"]);
  expect(callOf(byId(drawn, "od-bar"), "pb")).toEqual([[12 + 34]]);
  click(d, "od-chip-diff");
  await until(() => d.v.detail?.tab === "diff");
  expect(said(byId(draw(d), "od-lines"))).toContain("● 5d02e9a pane map: three-way split");
  expect(host.calls.slice(calls)).toContainEqual(["git", "-C", "/Volumes/data/coding/fireflies-ios-wt/ios-look", "diff", "--stat=80", "integrate...HEAD"]);
  click(d, "od-chip-screen");
  await until(() => d.v.detail?.tab === "screen");
  expect(host.hc).toContainEqual(["read", "t2dx", "--lines", "0"]);
  // The terminal: the phone's pane on it (agent.focus), the desk kept under it.
  click(d, "od-terminal");
  expect(host.runs.at(-1)).toEqual(["agent.focus", { terminal: "t2dx" }]);
  expect(host.closed).toEqual([]);
  // A follow-up: typed in the bar, sent to the firefly and logged.
  click(d, "od-follow");
  drawn = draw(d);
  expect(byId(drawn, "od-follow-field")).toBeDefined();
  expect(words(byId(drawn, "od-bar"))).toEqual(expect.arrayContaining(["a follow-up to ios-look, logged", "cancel", "send"]));
  (d.v.input as any).submit("rebase on integrate first", d.cx);
  await settle(d);
  expect(host.hc).toContainEqual(["send", "t2dx", "rebase on integrate first"]);
  expect(host.calls).toContainEqual(["sh", `${F.APP_HOME}/mods/orchestra/bin/orchestra`, "--log", F.LOG, "send", "to=ios-look", "by=Developer", "text=rebase on integrate first"]);
  expect(words(byId(draw(d), "od-bar"))).toEqual(["follow-up…", "terminal"]);
  // ⋯: the tab in its mod, its diff in git's review, its shots, read again.
  click(d, "od-head-more");
  expect(words(byId(draw(d), "op-more"))).toEqual(expect.arrayContaining(["its screen: shown here", "its diff in git's review", "read again now"]));
  click(d, "od-x-diff");
  expect(host.opened.at(-1)).toMatchObject({ mod: "git", kind: "window", props: { folder: "/Volumes/data/coding/fireflies-ios-wt/ios-look", review: true, base: "integrate" } });
  // ‹ back to the batch.
  click(d, "od-head-back");
  expect(byId(draw(d), "op-list")).toBeDefined();
  await d.v.close();
});

test("a hold on a firefly: its acts at the foot; ⋯ on the list: read again, the log in the editor; a log line opens its firefly", async () => {
  const d = await onPhone(MAIN);

  hold(d, "op-fly-brew");
  expect(words(byId(draw(d), "op-held"))).toEqual(expect.arrayContaining(["open it in full", "its terminal", "a follow-up…", "its diff in git's review"]));
  click(d, "op-h-follow");
  expect(d.v.composing).toBe("brew");
  expect(byId(draw(d), "od-follow-field")).toBeDefined();
  click(d, "od-follow-cancel");
  click(d, "od-head-back");
  click(d, "op-head-more");
  expect(words(byId(draw(d), "op-more"))).toEqual(expect.arrayContaining(["read again now", "the batch log in the editor"]));
  click(d, "op-x-log");
  expect(host.runs.at(-1)).toEqual(["editor.open", { path: F.LOG }]);
  // The newest line is the orchestrator's send to ios-look: a tap opens ios-look.
  expect(words(byId(draw(d), "op-log-0"))).toEqual(["09:53", "send", "→ ios-look Item 4: the pane map"]);
  tap(d, "op-log-0");
  expect(ph.phoneOpen(d.v)?.name).toBe("ios-look");
  await d.v.close();
});

test("every key's action has a place on the phone, and each drawn place is there", async () => {
  const actions = new Set(keys.BINDINGS.map((r) => r[2]));

  expect([...actions].filter((a) => !acts.PLACES.has(a))).toEqual([]);

  const d = await onPhone(IDLE);
  const found = new Set<string>();
  const look = () => { const s = JSON.stringify(tree(draw(d))); for (const p of acts.PLACES.values()) if (p.where !== "finger" && s.includes(`"id",["${p.id}"]`)) found.add(p.id); };

  // The list's ⋯ (one orchestrator: no next or previous batch to step to).
  click(d, "op-head-more");
  look();
  click(d, "op-more-veil");
  // An ask's answers: the push's yes and not now, the switch's copy and done.
  tap(d, "op-ask-push-ios");
  look();
  tap(d, "op-ask-switch");
  look();
  handler(byId(draw(d), "oa-sheet-veil"), "on_mouse_down")({}, d.cx);
  // A firefly in full: its chips, its bar, its ⋯.
  tap(d, "op-fly-ios-look");
  look();
  click(d, "od-head-more");
  look();

  const missing = [...acts.PLACES.values()].filter((p) => p.where !== "finger" && !found.has(p.id) && !p.id.startsWith("op-x-next") && !p.id.startsWith("op-x-prev")).map((p) => (p.where === "finger" ? "" : p.id));

  expect(missing).toEqual([]);
  await d.v.close();
});

test("two orchestrators: ⋯ steps to the next batch and back", async () => {
  const terms = [...F.terminals({ ...F.AT_MAIN }, true), { address: "t9zz", state: "live", status: "working", cwd: "/tmp", name: "second", labels: { "nocturne.name": "second", "orchestra.log": "/tmp/none.jsonl" } }];
  const d = await onPhone({ ...MAIN, terms });

  expect(d.v.orchs.length).toBe(2);
  click(d, "op-head-more");
  click(d, "op-x-next");
  await until(() => d.v.batch.orchestrator?.address === "t9zz");
  click(d, "op-head-more");
  click(d, "op-x-prev");
  await until(() => d.v.batch.orchestrator?.address === "t2d4");
  await d.v.close();
});

test("the phone's pace: git's facts kept 30 s, read again after; no read while the desk wasn't drawn since the last", async () => {
  const d = await onPhone(MAIN);
  const tc = ph.touchOf(d.v);
  const probes = () => host.calls.filter((c) => c[0] === "sh" && (c[2] ?? "").startsWith('cd "$1" 2>/dev/null || exit 3\ntop=')).length;
  const first = probes();

  expect(first).toBeGreaterThan(0);
  // A read 10 s on: the log again, git's facts kept.
  setSystemTime(new Date(F.ms(MAIN.now) + 10_000));
  await new Promise<void>((r) => { d.v.fx?.run(d.v.refresh()); setTimeout(r, 30); });
  await settle(d);
  expect(probes()).toBe(first);
  // 31 s on: git again.
  setSystemTime(new Date(F.ms(MAIN.now) + 31_000));
  await new Promise<void>((r) => { d.v.fx?.run(d.v.refresh()); setTimeout(r, 30); });
  await settle(d);
  expect(probes()).toBe(first * 2);
  // Drawn since the last read began: due; not drawn since: not.
  tc.readAt = 1000;
  tc.drawnAt = 999;
  expect(ph.due(tc)).toBe(false);
  draw(d);
  expect(ph.due(tc)).toBe(true);
  await d.v.close();
});
