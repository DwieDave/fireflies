// The agent graph on a phone (docs/touch-mods.md): the graph fitted to the
// phone's width under the sessions as chips, a tap on a node opens its
// details as a sheet (‹ back to the graph), a hold its menu at the foot, ⋯
// the session's acts; drawn from the same state and acts as the desktop's at
// 393x852 with the phone's device, in both looks; and the desktop's draw
// unchanged (each state's element tree recorded before the phone layout
// existed; their hashes in scripts/agent-graph-touch.desktop.json). herdr is
// agent-graph-host.ts' one stand-in, with the device the test says.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// AGT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.
import { test, expect, mock, setSystemTime } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import { PHONE, PHONE_SIZE } from "@fireflies/kit/testing";
import { agentsHerdr, byId, callOf, flat, handler, make, newHost, texts } from "./agent-graph-host.ts";

const ROOT = `${import.meta.dir}/..`;
const layouts: Record<string, unknown> = { nocturne: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/nocturne.json`, "utf8")), main: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/main.json`, "utf8")) };
const theme: any = new Proxy({ background: "#080808", foreground: "#c6c6c6", accent: "#80a0ff", muted: "#949494", dim: "#5F6D6D", border: "#323437", input: "#323437", popover: "#101010", raised: "#181818", selected: "#1c1c1c", hover: "#1c1c1c", canvas: "#050505", done: "#00ff00", blocked: "#ff0000", working: "#ffff00" }, { get: (o: any, k) => o[k] ?? "#808080" });
const host = newHost(theme);
let looks = 0;
/** Draws from the next turn in `name`'s look on `device` (a new layout name: the look library reads it again). */
const use = async (name: "nocturne" | "main", device = DESKTOP) => {
  host.layout = layouts[name];
  looks += 1;
  host.layoutName = `${name}-${looks}`;
  host.device = device;
  await Promise.resolve();
};

(globalThis as any).window = { paint_path: make("paint_path"), viewport_size: () => ({ width: 1200, height: 800 }) };
mock.module("herdr", () => agentsHerdr(host));
mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), image: make("image"), PathBuilder: { fill: () => ({ move_to: () => ({ line_to: () => ({ line_to: () => ({ line_to: () => ({ close: () => ({ build: () => "rect" }) }) }) }) }) }) }, Background: { checkerboard: (c: string, n: number) => `checker(${c},${n})` } }));
mock.module("gpui-base", () => ({
  h_flex: make("h_flex"), v_flex: make("v_flex"),
  // The feed's rows drawn as the list would draw them all.
  v_virtual_list: (id: string, n: number, _h: unknown, _k: unknown, rows: (r: { start: number; end: number }) => unknown[]) => make("v_virtual_list")(id, n).children(rows({ start: 0, end: n })),
  VirtualListScrollHandle: { new: () => ({ scroll_to_bottom() {}, scroll_to_item() {} }) },
}));

const NOW = Date.parse("2026-11-23T12:00:00.000Z");
setSystemTime(new Date(NOW));
const { default: Agents } = await import("../defaults/mods/agent-graph/main.ts");

const agent = (id: string, x: Record<string, unknown>) => ({
  id, run: null, file: `/d/s1/subagents/agent-${id}.jsonl`, changed: NOW - 60_000, started: NOW - 300_000, rel: `agent-${id}.jsonl`, label: id, type: "Explore",
  depth: 1, toolUseId: null, phase: null, model: "claude-opus-5-5", background: false, status: "done", parent: "main", ...x,
});
const agents = new Map(Object.entries({
  a1: agent("a1", { label: "explore the code", status: "working" }),
  a2: agent("a2", { label: "dig", parent: "a1", depth: 2 }),
  b1: agent("b1", { run: "wf_1", parent: "wf_1", label: "plan it", phase: "Plan", type: "workflow" }),
  b2: agent("b2", { run: "wf_1", parent: "wf_1", label: "build it", phase: "Build", status: "working", started: NOW - 100_000 }),
}));
const runs = [{ id: "wf_1", name: "review", summary: "a careful review", phases: ["Plan", "Build", "Ship"], agents: ["b1", "b2"], status: "running", started: NOW - 300_000, ended: null }];
const data = { dir: "/d/s1", main: "/d/s1.jsonl", mainChanged: NOW - 5000, mainStarted: NOW - 3_600_000, agents, runs };
const usage = new Map<string, any>([["/d/s1.jsonl", { input: 1000, output: 200, cache5m: 0, cache1h: 0, cacheRead: 5000, tokens: 6200, cost: 0.12, unpriced: false }], ["/d/s1/subagents/agent-a1.jsonl", { input: 50_000, output: 1000, cache5m: 0, cache1h: 0, cacheRead: 0, tokens: 51_000, cost: 0.4, unpriced: true }]]);
const feed = { task: "explore the code and report", model: "claude-opus-5-5", items: [{ kind: "text", text: "Looking." }, { kind: "tool", name: "Bash", text: "ls" }, { kind: "result", text: "", error: false }, { kind: "result", text: "boom", error: true }, { kind: "prompt", text: "go on" }] };

const PANES = [{ pane: "p1", tab: "tab1", terminal: "t1", app: "claude-code", program: { name: "Claude Code" }, status: "working", cwd: "/src/app" }, { pane: "p2", tab: "tab1", terminal: "t2", app: "claude-code", program: { name: "Claude Code" }, status: null, cwd: "/src/b" }];
host.spaces = [{ id: "sp1", active: true, machine: null, tabs: [{ id: "tab1", active: true, index: 0 }] }];
host.terminals = [{ address: "t1", foreground: { pid: 1 }, labels: { "nocturne.name": "login" } }, { address: "t2" }];

/** A copy showing t1 in `state`. */
function view(state: Record<string, unknown>): any {
  host.panes = PANES;
  const v: any = new Agents();
  Object.assign(v, { terminal: "t1", pinned: true, session: { pid: 1, id: "s1", name: "fix login", cwd: "/src/app" }, data, usage, open: new Set(), now: NOW }, state);
  return v;
}

/** The desktop states drawn, by name. */
const STATES: Record<string, () => any> = {
  none: () => { const v = view({}); v.terminal = "t9"; host.panes = []; return v; },
  reading: () => view({ data: null }),
  error: () => view({ data: null, error: "No transcript for this session yet." }),
  graph: () => view({}),
  agent: () => view({ selected: "a1", detail: feed, follow: true }),
  feedless: () => view({ selected: "main", detail: null, follow: false, detailH: 200 }),
  run: () => view({ selected: "wf_1" }),
  phase: () => view({ selected: "wf_1/Build" }),
  stats: () => view({ selected: "@stats" }),
  help: () => view({ help: true }),
  moved: () => view({ zoom: 0.7, pan: { x: 40, y: -20 }, drag: { x: 1, y: 1, from: { x: 0, y: 0 } }, resizing: { y: 1, from: 200 } }),
  folded: () => view({ open: new Set(["-wf_1"]), zoom: 1.4 }),
  menu: () => { const v = view({ selected: "a1" }); v.render(); v.openMenu(v.layout.find((n: any) => n.key === "a1"), null); return v; },
};

const hash = (tree: string[]) => createHash("sha256").update(tree.join("\n")).digest("hex").slice(0, 16);

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", async () => {
  const now: Record<string, string[]> = {};
  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      await use(look);
      now[`${look}:${name}`] = flat(state().render());
    }
  }
  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));
  if (process.env.AGT_RECORD !== undefined) {
    writeFileSync(process.env.AGT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.AGT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));
    return;
  }
  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/agent-graph-touch.desktop.json`, "utf8"));
  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});

// ---- the phone

const P: typeof import("../defaults/mods/agent-graph/phone.ts") = await import("../defaults/mods/agent-graph/phone.ts");
const ACTS: typeof import("../defaults/mods/agent-graph/phone-acts.ts") = await import("../defaults/mods/agent-graph/phone-acts.ts");
const { KEYS } = await import("../defaults/mods/agent-graph/main.ts");

/** The timers a press starts (a hold's), run by the test. */
const timers: ((cx: any) => void)[] = [];
const cx: any = { notify() {}, stop_propagation() {}, timer: { after(_ms: number, f: (cx: any) => void) { timers.push(f); return { cancel() {} }; } } };
const words = (v: unknown) => texts(v).filter((w) => w !== "");
const click = (drawn: unknown, id: string) => handler(byId(drawn, id), "on_click")({}, cx);

/** A copy on the phone in `look` at 393x852, its graph measured at the phone's width. */
const onPhone = async (look: "nocturne" | "main", state: Record<string, unknown> = {}) => {
  await use(look, PHONE);
  const v = view(state);
  v.poll = () => {};
  v.view = { width: PHONE_SIZE.width, height: 520 };
  P.touchOf(v).size = { ...PHONE_SIZE };
  return v;
};
/** The press's own mouse-down on node `key` (the node's first one only keeps the press from the sky's drag). */
const pressDown = (drawn: unknown, key: string) => callOf(byId(drawn, `node-${key}`), "on_mouse_down").filter((a) => a[0] === "left").at(-1)![1] as (e: unknown, cx: unknown) => void;
/** A finger down on node `key` and up again. */
const tapNode = (v: any, key: string) => {
  const drawn = v.render();
  pressDown(drawn, key)({ position: { x: 30, y: 200 } }, cx);
  handler(byId(drawn, "agent-graph-phone"), "on_mouse_up")({}, cx);
};
/** A finger resting on node `key` past the hold's time. */
const holdNode = (v: any, key: string) => {
  timers.length = 0;
  pressDown(v.render(), key)({ position: { x: 30, y: 200 } }, cx);
  for (const f of timers) f(cx);
  handler(byId(v.render(), "agent-graph-phone"), "on_mouse_up")({}, cx);
};

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the session in the head, the sessions as chips, the totals in a line, the graph fitted to the width, no keys`, async () => {
    const v = await onPhone(look);
    const d = v.render();
    expect(byId(d, "agent-graph-phone")).toBeDefined();
    expect(byId(d, "ag-toolbar")).toBeUndefined();
    expect(byId(d, "ag-hints")).toBeUndefined();
    expect(words(byId(d, "agp-head")).filter((w) => w !== "⋯")).toEqual(["login", "fix login · working · 2 working"]);
    expect(callOf(byId(d, "agp-head-more"), "size")).toEqual([[44]]);
    expect(words(byId(d, "agp-sessions"))).toEqual(["login", "Claude Code"]);
    expect(words(byId(d, "agp-totals"))).toEqual(["4 agents · 2 working · 2 done · Σ 14m 40s · 57k tok · ≈$0.52"]);
    expect(callOf(byId(d, "agp-totals"), "min_h")).toEqual([[44]]);
    // Four columns at 100% are wider than the phone: fitted down to 75%.
    expect(v.zoom).toBe(P.FIT_MIN);
    expect(byId(d, "node-a1")).toBeDefined();
    expect(words(d).some((w) => /^(hjkl|enter|esc|\?|\[ \])$/.test(w))).toBe(false);
    expect(flat(d).some((c) => c.includes("stars.svg"))).toBe(look === "nocturne");
    expect(flat(d).some((c) => c.startsWith("rounded(") && c !== "rounded([0])")).toBe(look === "main");
  });

  test(`${look} on the phone: a tap on an agent opens its steps as a sheet, follow, the terminal and ask in the bar, ‹ back`, async () => {
    const v = await onPhone(look);
    tapNode(v, "a1");
    expect(v.selected).toBe("a1");
    v.detail = feed;
    const d = v.render();
    expect(byId(d, "agp-graph")).toBeUndefined();
    expect(words(byId(d, "agp-detail-head")).filter((w) => !/^[‹⋯]$/.test(w))).toEqual(["explore the code", "agent · working · opus-5-5 · for 5m 00s · 51k tok · ≈$0.40"]);
    expect(words(byId(d, "agp-detail"))).toContain("explore the code and report");
    expect(words(byId(d, "agp-bar"))).toEqual(["● follow", "terminal", "ask"]);
    expect(callOf(byId(d, "agp-bar"), "pb")).toEqual([[12 + 34]]);
    click(d, "agp-follow");
    expect(v.follow).toBe(false);
    click(v.render(), "agp-detail-head-back");
    expect(v.selected).toBe(null);
    expect(byId(v.render(), "agp-graph")).toBeDefined();
  });
}

test("a run's sheet lists its agents (a tap opens one) and folds it from the bar; the session's has no ask", async () => {
  const v = await onPhone("nocturne");
  tapNode(v, "wf_1");
  let d = v.render();
  expect(words(byId(d, "agp-run"))).toContain("build it");
  expect(words(byId(d, "agp-bar"))).toEqual(["fold the run", "terminal", "ask"]);
  click(d, "agp-fold");
  expect(v.open.has("-wf_1")).toBe(true);
  click(v.render(), "agp-r-b2");
  expect(v.selected).toBe("b2");
  v.selected = null;
  tapNode(v, "main");
  d = v.render();
  expect(words(byId(d, "agp-bar"))).toEqual(["● follow", "terminal"]);
});

test("a hold on a node opens its menu at the foot, its entries without keys; a pick runs it", async () => {
  const v = await onPhone("main");
  holdNode(v, "wf_1");
  expect(v.menu?.node).toBe("wf_1");
  const box = byId(v.render(), "agp-menu-box");
  expect(words(box)).toEqual(["review", "Fold the run", "Ask how it's doing", "Focus the terminal"]);
  const top = (callOf(box, "top")[0] as number[])[0]!;
  const h = (callOf(box, "h")[0] as number[])[0]!;
  expect(top + h).toBe(852 - 34 - 8);
  click(v.render(), "agp-mi-0");
  expect(v.open.has("-wf_1")).toBe(true);
  expect(v.menu).toBe(null);
  // The hold opened no details under the menu.
  expect(P.touchOf(v).detail).toBe(false);
});

test("⋯ holds the pane's own acts: the session's steps, the next working agent, every agent's share, the terminal, the zoom", async () => {
  const v = await onPhone("nocturne");
  click(v.render(), "agp-head-more");
  const d = v.render();
  expect(words(byId(d, "agp-more-box"))).toEqual(["login", "The session's own steps", "Next working agent", "Every agent's time, tokens and cost", "Focus the terminal", "Zoom in", "Zoom out", "Fit the width"]);
  click(d, "agp-x-in");
  expect(v.zoom).toBeGreaterThan(P.FIT_MIN);
  click(v.render(), "agp-head-more");
  click(v.render(), "agp-x-fit");
  v.render();
  expect(v.zoom).toBe(P.FIT_MIN);
  click(v.render(), "agp-head-more");
  click(v.render(), "agp-x-stats");
  const stats = v.render();
  expect(words(byId(stats, "agp-detail-head"))).toContain("Every agent");
  expect(words(stats)).toContain("in 51k · out 1.2k · cache write 0 · cache read 5.0k");
});

test("the totals line opens every agent's share; a chip shows the other session; no session: a note", async () => {
  const v = await onPhone("nocturne");
  click(v.render(), "agp-totals");
  expect(v.selected).toBe("@stats");
  v.selected = null;
  click(v.render(), "agp-s-t2");
  expect(v.terminal).toBe("t2");
  await use("main", PHONE);
  const none = view({});
  none.terminal = "t9";
  host.panes = [];
  expect(words(none.render())).toContain("No Claude Code in this space");
});

test("a small graph keeps 100%: fitting never zooms in", async () => {
  const v = await onPhone("nocturne", { data: { ...data, agents: new Map(), runs: [] } });
  v.render();
  expect(v.zoom).toBe(1);
});

test("every key of the pane has a place on the phone, and it is drawn", async () => {
  const missing: string[] = [];
  for (const [k] of KEYS) if (!ACTS.PLACES.has(k)) missing.push(k);
  expect(missing).toEqual([]);

  const v = await onPhone("nocturne");
  v.render();
  const labels = new Set<string>();
  for (const key of ["a1", "wf_1", "main"]) {
    v.openMenu(v.layout.find((n: any) => n.key === key), null);
    for (const w of words(byId(v.render(), "agp-menu-box"))) labels.add(w);
    v.closeMenu();
  }
  const more = new Set(P.moreItems(v, P.touchOf(v), PANES[0] as any).map((x) => x.label));
  tapNode(v, "a1");
  const sheet = v.render();
  const absent: string[] = [];
  for (const places of ACTS.PLACES.values()) {
    for (const p of places) {
      if (p.where === "hold" && !labels.has(p.label)) absent.push(p.label);
      if (p.where === "more" && !more.has(p.label)) absent.push(p.label);
      if (p.where === "bar" && byId(sheet, p.id) === undefined) absent.push(p.id);
    }
  }
  expect(absent).toEqual([]);
});
