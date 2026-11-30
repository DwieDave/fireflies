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
import { agentsHerdr, flat, make, newHost } from "./agent-graph-host.ts";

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
