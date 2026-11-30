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
