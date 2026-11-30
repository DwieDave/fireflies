// The notifications views on a phone (docs/touch-mods.md): the overview as
// a sheet (requests as rows by group, a tap opens one in full with its
// answers in the bar, a hold its menu) and the question dialog as a sheet,
// drawn from the same state and acts as the desktop's at 393x852 with the
// phone's device, in both looks; and the desktop's draw unchanged (each
// state's element tree recorded before the phone layout existed; their
// hashes in scripts/notifications-touch.desktop.json). herdr is
// notifications-host.ts' one stand-in, with the device the test says.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// NT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.
import { test, expect, mock, setSystemTime } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Effect } from "effect";
import { DESKTOP } from "@fireflies/kit";
import { PHONE, PHONE_SIZE } from "@fireflies/kit/testing";
import { InputStandIn, byId, callOf, flat, handler, make, newHost, notificationsHerdr, texts } from "./notifications-host.ts";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");
setSystemTime(new Date(NOW));

const ROOT = `${import.meta.dir}/..`;
const layouts: Record<string, unknown> = { nocturne: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/nocturne.json`, "utf8")), main: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/main.json`, "utf8")) };
const theme: any = new Proxy({ background: "#080808", foreground: "#c6c6c6", accent: "#80a0ff", muted: "#949494", dim: "#5F6D6D", border: "#323437", input: "#323437", popover: "#101010", raised: "#181818", selected: "#1c1c1c", hover: "#1c1c1c", done: "#00ff00", blocked: "#ff0000", working: "#ffff00" }, { get: (o: any, k) => o[k] ?? "#808080" });
const host = newHost(theme);
let looks = 0;
/** Draws from the next turn in `name`'s look on `device` (a new layout name: the look library reads it again). */
const use = async (name: "nocturne" | "main", device = DESKTOP) => {
  host.layout = layouts[name];
  looks += 1;
  host.layoutName = `${name}-${looks}`;
  host.device = device;
  // The device is read once a turn: the next draw reads it again.
  await Promise.resolve();
};
mock.module("herdr", () => notificationsHerdr(host));
mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), image: make("image"), PathBuilder: { fill: () => make("path")() }, Background: { checkerboard: () => "checker" } }));
mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex"), InputState: { new: () => new InputStandIn() }, Input: { new: make("Input") } }));
(globalThis as any).window = { paint_path: (_p: unknown, bg: unknown) => make("paint_path")(bg), viewport_size: () => ({ width: 1600, height: 1000 }) };

const { default: Overview } = await import("../defaults/mods/notifications/overview.ts");
const { default: Bell } = await import("../defaults/mods/notifications/bell.ts");
const { default: Ask } = await import("../defaults/mods/notifications/ask-dialog.ts");
const { ITEMS } = await import("../defaults/mods/notifications/engine.ts");
const { touchOf: tc } = await import("../defaults/mods/notifications/phone.ts");

/** The timers a press starts (a hold's), run by the test. */
const timers: ((cx: any) => void)[] = [];
const cx: any = { focus_handle: () => ({ focus() {}, is_focused: () => true }), notify() {}, stop_propagation() {}, timer: { after(_ms: number, f: (cx: any) => void) { timers.push(f); return { cancel() {} }; }, every() {} } };

const ITEM = { machine: null, adapter: "claude", kind: null, msg: "", program: "Claude Code", app: "claude-code", space: "s1", spaceName: "fireflies", tab: "c1", tabName: "1", tabIndex: 1, tail: null, title: "", line: "", answerable: false, request: null, status: "blocked", since: NOW - 120_000 };
const PERM = { ...ITEM, id: "t2:perm", type: "permission", answerable: true, address: "t2", name: "claude", logo: "claude",
  request: { type: "permission", tool: "Bash", line: "ls -la", input: { command: "ls -la" }, description: "list", title: "", question: "", from: "hook", canAmend: true, options: [{ n: 1, label: "Yes", kind: "yes" }, { n: 2, label: "Yes, and don't ask again for ls commands in ~/src/fireflies", kind: "always" }, { n: 3, label: "No", kind: "no" }] } };
const QUEST = { ...ITEM, id: "t3:q", type: "question", answerable: true, address: "t3", name: "claude", logo: "claude",
  request: { type: "question", from: "hook", questions: [
    { header: "Color", question: "Which color?", multiSelect: false, options: [{ label: "Red", description: "warm" }, { label: "Blue", description: "cool" }] },
    { header: "Sides", question: "Which sides?", multiSelect: true, options: [{ label: "Left", description: "" }, { label: "Right", description: "" }] },
  ] } };
const ERR = { ...ITEM, id: "t4:e", type: "other", status: "error", address: "t4", name: "codex", logo: "codex", msg: "it failed", tail: "line 1\nline 2", machine: "studio" };
const LOOK = { ...ITEM, id: "t5:p", type: "permission", address: "t5", name: "pi", logo: "pi", program: "pi", adapter: "generic", msg: "waits for a permission", tail: "Allow? (y/n)" };
const ALL = [PERM, QUEST, ERR, LOOK];

/** An overview over `items`, on `sel`, its parts measured. */
function overview(items: readonly unknown[], sel: string | null, state: Record<string, unknown> = {}): any {
  host.shared = { [ITEMS]: items };
  host.props = { overlay: "o1", most: 580 };
  const v: any = new Overview();
  v.init({}, cx);
  // On a phone the overview runs the engine (phone.ts): its first read finds no terminals here; the test's items stand.
  v.fx.run(Effect.void, { key: "phone-engine", redraw: false });
  host.shared = { [ITEMS]: items };
  if (sel !== null) v.sel = sel;
  v.sizes = new Map([["list", 200], ["bar", 800], ["empty", 150], ["top", 70], ["detail", 190]]);
  return Object.assign(v, state);
}
/** A question dialog on t3's block, in `state` (ask.ts AskState fields). */
function ask(items: readonly unknown[], state: Record<string, unknown> = {}): any {
  host.shared = { [ITEMS]: items };
  host.props = { terminal: "t3", overlay: "o2" };
  const a: any = new Ask();
  a.init({ terminal: "t3", overlay: "o2" }, cx);
  if (a.s !== null) a.s = { ...a.s, ...state };
  return a;
}

/** The desktop states drawn, by name: each gives what to render. */
const STATES: Record<string, () => () => unknown> = {
  empty: () => { const v = overview([], null); return () => v.render(cx); },
  permission: () => { const v = overview(ALL, "t2:perm"); return () => v.render(cx); },
  keys: () => { const v = overview(ALL, "t2:perm", { keysShown: true }); return () => v.render(cx); },
  menu: () => { const v = overview(ALL, "t2:perm"); v.key({ key: "m", modifiers: {} }, cx); return () => v.render(cx); },
  but: () => { const v = overview(ALL, "t2:perm"); v.openBut("no", v.current(v.list())); return () => v.render(cx); },
  busy: () => { const v = overview(ALL, "t2:perm", { busy: { id: "t2:perm", text: "answering" }, note: null }); return () => v.render(cx); },
  refused: () => { const v = overview(ALL, "t2:perm", { note: { id: "t2:perm", text: "it changed", bad: true } }); return () => v.render(cx); },
  question: () => { const v = overview(ALL, "t3:q"); return () => v.render(cx); },
  error: () => { const v = overview(ALL, "t4:e"); return () => v.render(cx); },
  generic: () => { const v = overview(ALL, "t5:p"); return () => v.render(cx); },
  bell: () => { host.shared = { [ITEMS]: [] }; host.props = null; const b: any = new Bell(); return () => b.render(cx); },
  bellBusy: () => { host.shared = { [ITEMS]: ALL }; host.props = null; const b: any = new Bell(); return () => b.render(cx); },
  ask: () => { const a = ask(ALL); return () => a.render(cx); },
  askMulti: () => { const a = ask(ALL, { q: 1, picked: [[0], [1]] }); return () => a.render(cx); },
  askOther: () => { const a = ask(ALL, { cursor: [2, 0], editing: true }); return () => a.render(cx); },
  review: () => { const a = ask(ALL, { q: 2, picked: [[1], [0, 1]] }); return () => a.render(cx); },
  gone: () => { const a = ask([]); return () => a.render(cx); },
};

const hash = (tree: string[]) => createHash("sha256").update(tree.join("\n")).digest("hex").slice(0, 16);

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", async () => {
  const now: Record<string, string[]> = {};
  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      await use(look);
      const draw = state();
      now[`${look}:${name}`] = flat(draw());
    }
  }
  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));
  if (process.env.NT_RECORD !== undefined) {
    writeFileSync(process.env.NT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.NT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));
    return;
  }
  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/notifications-touch.desktop.json`, "utf8"));
  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});

// ---- the phone

const ACTS: typeof import("../defaults/mods/notifications/phone-acts.ts") = await import("../defaults/mods/notifications/phone-acts.ts");
const { KEYS } = await import("../defaults/mods/notifications/overview.ts");
const { COMMAND_KEYS } = await import("../defaults/mods/notifications/open.ts");

const words = (v: unknown) => texts(v).filter((w) => w !== "");
const click = (drawn: unknown, id: string) => handler(byId(drawn, id), "on_click")({}, cx);
/** A finger down on `id` and up again, on the view as drawn now. */
const tap = (v: any, id: string) => {
  const drawn = v.render(cx);
  handler(byId(drawn, id), "on_mouse_down")({ position: { x: 30, y: 200 } }, cx);
  handler(byId(drawn, "notify-phone"), "on_mouse_up")({}, cx);
};
/** A finger resting on `id` past the hold's time (the press's timer run). */
const hold = (v: any, id: string) => {
  timers.length = 0;
  handler(byId(v.render(cx), id), "on_mouse_down")({ position: { x: 30, y: 200 } }, cx);
  for (const f of timers) f(cx);
  handler(byId(v.render(cx), "notify-phone"), "on_mouse_up")({}, cx);
};
/** An overview on the phone in `look`, at 393x852. */
const onPhone = async (look: "nocturne" | "main", items: readonly unknown[] = ALL, sel: string | null = null) => {
  await use(look, PHONE);
  const v = overview(items, sel);
  handler(v.render(cx), "on_size_change")({ ...PHONE_SIZE }, cx);
  return v;
};

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: what waits in the head, the groups as chips, the requests as rows of 56 by group, no keys`, async () => {
    const v = await onPhone(look);
    const d = v.render(cx);
    expect(byId(d, "notify-phone")).toBeDefined();
    expect(byId(d, "ov-bar")).toBeUndefined();
    expect(words(byId(d, "np-head")).filter((w) => w !== "⋯")).toEqual(["waiting on you", "2 permissions · 1 question · 1 to look at"]);
    expect(callOf(byId(d, "np-head-more"), "size")).toEqual([[44]]);
    expect(words(byId(d, "np-chips"))).toEqual(["all 4", "permissions 2", "questions 1", "needs a look 1"]);
    const said = words(d);
    const heads = look === "nocturne" ? ["PERMISSIONS", "QUESTIONS", "NEEDS A LOOK"] : ["Permissions", "Questions", "Needs a look"];
    expect(heads.map((h) => said.indexOf(h)).every((i, n, all) => i >= 0 && (n === 0 || i > all[n - 1]!))).toBe(true);
    expect(words(byId(d, "np-t2:perm"))).toEqual(["◆", "claude wants to run a command", "Bash · ls -la · fireflies / 1 1", "2m"]);
    expect(words(byId(d, "np-t4:e"))).toEqual(["◆", "codex stopped with an error", "it failed · fireflies / 1 1", "studio"]);
    expect(callOf(byId(d, "np-t2:perm"), "min_h")).toEqual([[56]]);
    expect(said).toContain("tap: answer it in full · hold: its menu · swipe left: put an error away");
    expect(said.some((w) => /^(esc|enter|j k|\?)$/.test(w))).toBe(false);
    expect(flat(d).some((c) => c.startsWith("paint_path"))).toBe(look === "nocturne");
    expect(flat(d).some((c) => c.startsWith("rounded(") && c !== "rounded([0])")).toBe(look === "main");
  });

  test(`${look} on the phone: a tap opens a permission in full, its answers in the bar (a button per option, yes / no, but…), ‹ back`, async () => {
    const v = await onPhone(look);
    tap(v, "np-t2:perm");
    expect(v.sel).toBe("t2:perm");
    const d = v.render(cx);
    expect(words(byId(d, "np-head")).filter((w) => !/^[‹⋯]$/.test(w))).toEqual(["claude wants to run a command", "Claude Code · fireflies / 1 1 · waiting 2m"]);
    expect(words(byId(d, "np-detail"))).toContain("ls -la");
    expect(words(byId(d, "np-bar"))).toEqual(["1  Yes", "2  Yes, and don't ask again for ls c…", "3  No", "yes, but…", "no, but…"]);
    expect(callOf(byId(d, "np-bar"), "pb")).toEqual([[12 + 34]]);
    expect(callOf(byId(d, "np-opt-1"), "h")).toEqual([[48]]);
    expect(callOf(byId(d, "np-opt-1"), "bg")).toEqual([[theme.accent]]);
    click(d, "np-head-back");
    expect(byId(v.render(cx), "np-list")).toBeDefined();
  });
}

test("an option's button answers with that option; yes, but… takes a line in the bar and sends it with the answer", async () => {
  const v = await onPhone("nocturne");
  const sent: unknown[] = [];
  v.answerWith = (_cx: unknown, o: unknown) => { sent.push(o); };
  tap(v, "np-t2:perm");
  click(v.render(cx), "np-opt-3");
  expect(sent).toEqual([{ option: 3 }]);
  expect(v.cursor).toBe(2);
  click(v.render(cx), "np-but-yes");
  expect(v.but).toBe("yes");
  const d = v.render(cx);
  expect(byId(d, "np-but-line")).toBeDefined();
  expect(words(byId(d, "np-bar"))).toEqual(["yes, but…: Yes, and this line for the agent", "cancel", "send"]);
  v.input.set_value("only in src");
  click(d, "np-but-send");
  expect(sent[1]).toEqual({ amend: "only in src" });
  click(v.render(cx), "np-but-cancel");
  expect(v.but).toBe(null);
});

test("a hold opens the request's menu at the foot, the menu's entries without keys; Peek peeks", async () => {
  const v = await onPhone("main");
  hold(v, "np-t2:perm");
  expect(v.menu?.id).toBe("t2:perm");
  const box = byId(v.render(cx), "np-menu-box");
  expect(words(box)).toEqual(["claude wants to run a command", "Yes", "Yes, and don't ask again for ls commands in ~/src/fireflies", "No", "Yes, but…", "No, but…", "Peek", "Go to"]);
  const top = (callOf(box, "top")[0] as number[])[0]!;
  const h = (callOf(box, "h")[0] as number[])[0]!;
  expect(top + h).toBe(852 - 34 - 8);
  click(v.render(cx), "np-mi-5");
  expect(host.commands.at(-1)).toEqual(["terminal.peek", { terminal: "t2" }]);
  expect(v.menu).toBe(null);
});

test("a menu's yes, but… opens the line in the request's own sheet", async () => {
  const v = await onPhone("nocturne");
  hold(v, "np-t2:perm");
  click(v.render(cx), "np-mi-3");
  expect(byId(v.render(cx), "np-but-line")).toBeDefined();
});

test("a swipe left puts an error away; a permission doesn't slide", async () => {
  const v = await onPhone("nocturne");
  let d = v.render(cx);
  handler(byId(d, "np-t4:e"), "on_mouse_down")({ position: { x: 300, y: 400 } }, cx);
  handler(byId(d, "notify-phone"), "on_mouse_move")({ position: { x: 190, y: 402 } }, cx);
  expect(words(byId(v.render(cx), "np-t4:e"))).toContain("put away");
  handler(byId(v.render(cx), "notify-phone"), "on_mouse_up")({}, cx);
  expect((host.shared["notifications.dismissed"] as Record<string, unknown>)["t4:e"]).toBe(true);
  d = v.render(cx);
  expect(byId(d, "np-t4:e")).toBeUndefined();
  handler(byId(d, "np-t2:perm"), "on_mouse_down")({ position: { x: 300, y: 200 } }, cx);
  handler(byId(d, "notify-phone"), "on_mouse_move")({ position: { x: 150, y: 200 } }, cx);
  handler(byId(d, "notify-phone"), "on_mouse_up")({}, cx);
  expect(v.sel).toBe("t2:perm");
});

test("a chip shows one group; ⋯ reads again; nothing waiting says so", async () => {
  const v = await onPhone("nocturne");
  click(v.render(cx), "np-chip-question");
  let d = v.render(cx);
  expect(byId(d, "np-t3:q")).toBeDefined();
  expect(byId(d, "np-t2:perm")).toBeUndefined();
  click(d, "np-head-more");
  d = v.render(cx);
  expect(words(byId(d, "np-more-box"))).toEqual(["waiting on you", "read again now"]);
  click(d, "np-x-read");
  expect(byId(v.render(cx), "np-more-box")).toBeUndefined();
  const empty = await onPhone("main", []);
  expect(words(empty.render(cx))).toContain("Nothing waits on you");
});

test("a question block in full: answer… opens the question dialog; an error: put away and go to; one this mod can't answer: peek and go to", async () => {
  const v = await onPhone("nocturne");
  tap(v, "np-t3:q");
  let d = v.render(cx);
  expect(words(byId(d, "np-detail"))).toContain("Which color?");
  expect(words(byId(d, "np-bar"))).toEqual(["answer…"]);
  click(d, "np-answer");
  expect(host.opened.at(-1).props).toEqual({ role: "ask", terminal: "t3" });
  click(v.render(cx), "np-head-back");
  tc(v).open = "t4:e";
  d = v.render(cx);
  expect(words(byId(d, "np-bar"))).toEqual(["put away", "go to"]);
  expect(words(byId(d, "np-detail"))).toContain("line 2");
  tc(v).open = "t5:p";
  d = v.render(cx);
  expect(words(byId(d, "np-bar"))).toEqual(["peek", "go to"]);
  click(d, "np-goto");
  expect(host.commands.at(-1)).toEqual(["agent.focus", { terminal: "t5" }]);
});

test("a toast's request for one terminal opens it in full", async () => {
  await use("nocturne", PHONE);
  const v = overview(ALL, null, { want: "t3" });
  expect(byId(v.render(cx), "np-answer")).toBeDefined();
});

test("on a phone the overview runs the engine itself (no bell does); on the desktop it doesn't", async () => {
  await use("nocturne");
  const desk = overview(ALL, null);
  await use("nocturne", PHONE);
  host.props = { overlay: "o1", most: 580 };
  const ph: any = new Overview();
  ph.init({}, cx);
  expect(ph.fx.running()).toBe(desk.fx.running() + 1);
  await desk.closing();
  await ph.closing();
});

// ---- the question dialog

/** The question dialog on the phone in `look`. */
const askOnPhone = async (look: "nocturne" | "main", state: Record<string, unknown> = {}) => {
  await use(look, PHONE);
  return ask(ALL, state);
};

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the question dialog as a sheet, the questions as chips, the options as rows of 56, submit in the bar`, async () => {
    const a = await askOnPhone(look);
    const d = a.render(cx);
    expect(byId(d, "notify-ask-phone")).toBeDefined();
    expect(words(byId(d, "na-head")).filter((w) => w !== "‹")).toEqual(["claude asks", "fireflies / 1 1"]);
    expect(words(byId(d, "na-chips"))).toEqual(["Color", "Sides", "review"]);
    expect(words(byId(d, "na-q0-row-0"))).toEqual(["Red", "warm"]);
    expect(callOf(byId(d, "na-q0-row-1"), "min_h")).toEqual([[56]]);
    expect(words(byId(d, "na-bar"))).toEqual(["submit answers"]);
    expect(callOf(byId(d, "na-bar"), "pb")).toEqual([[12 + 34]]);
    expect(words(d).some((w) => /^(esc|⇥|⌘↵)/.test(w))).toBe(false);
  });
}

test("a tap picks and goes on; other takes a typed answer in the bar; the review lists them; submit sends", async () => {
  const a = await askOnPhone("nocturne");
  let sent = 0;
  a.submit = () => { sent += 1; };
  click(a.render(cx), "na-q0-row-1");
  expect(a.s.picked[0]).toEqual([1]);
  expect(a.s.q).toBe(1);
  expect(words(byId(a.render(cx), "na-chips"))).toEqual(["✓ Color", "Sides", "review"]);
  click(a.render(cx), "na-q1-row-2");
  expect(a.s.editing).toBe(true);
  let d = a.render(cx);
  expect(byId(d, "na-other")).toBeDefined();
  a.input.set_value("both");
  click(d, "na-other-keep");
  expect(a.s.other[1]).toBe("both");
  click(a.render(cx), "na-chip-review");
  d = a.render(cx);
  expect(words(byId(d, "na-body"))).toContain("Blue");
  click(d, "na-submit");
  expect(sent).toBe(1);
  click(a.render(cx), "na-rv-0");
  expect(a.s.q).toBe(0);
});

test("‹ goes back to the request in the overview; questions gone: a close in the bar", async () => {
  const a = await askOnPhone("main");
  click(a.render(cx), "na-head-back");
  expect(host.closed).toContain("o2");
  expect(host.opened.at(-1).props.terminal).toBe("t3");
  await use("main", PHONE);
  const gone = ask([]);
  const d = gone.render(cx);
  expect(words(d)).toContain("These questions are gone: answered or withdrawn.");
  expect(words(byId(d, "na-bar"))).toEqual(["close"]);
});

// ---- every key has a place

test("every key of the overview and every command has a place on the phone, and it is drawn", async () => {
  const missing: string[] = [];
  for (const [k] of KEYS) if (!ACTS.KEY_PLACES.has(k)) missing.push(`key ${k}`);
  for (const c of [...Object.keys(COMMAND_KEYS), ..."123456789"]) if (!ACTS.COMMAND_PLACES.has(c)) missing.push(`command ${c}`);
  expect(missing).toEqual([]);

  // Each bar control and hold entry named is drawn: a permission with nine options, a question, an error.
  const nine = { ...PERM, request: { ...PERM.request, options: [...Array.from({ length: 8 }, (_, i) => ({ n: i + 1, label: `go ${i + 1}`, kind: "yes" })), { n: 9, label: "No", kind: "no" }] } };
  const v = await onPhone("nocturne", [nine, QUEST, ERR]);
  tc(v).open = "t2:perm";
  const bar = v.render(cx);
  const labels = new Set<string>();
  for (const id of ["t2:perm", "t4:e"]) {
    v.openMenu([nine, ERR].find((x) => x.id === id), null);
    for (const w of words(byId(v.render(cx), "np-menu-box"))) labels.add(w);
    v.closeMenu();
  }
  const absent: string[] = [];
  for (const p of [...ACTS.KEY_PLACES.values(), ...ACTS.COMMAND_PLACES.values()]) {
    if (p.where === "bar" && byId(bar, p.id) === undefined) absent.push(p.id);
    if (p.where === "hold" && !labels.has(p.label)) absent.push(p.label);
  }
  const a = await askOnPhone("nocturne", { cursor: [2, 0], editing: true });
  const asked = a.render(cx);
  a.s = { ...a.s, editing: false };
  const asking = a.render(cx);
  for (const p of ACTS.ASK_PLACES.values()) if (p.where === "bar" && byId(asked, p.id) === undefined && byId(asking, p.id) === undefined) absent.push(p.id);
  expect(absent).toEqual([]);
});
