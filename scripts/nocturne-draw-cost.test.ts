// One sidebar draw's cost (draw.ts oneDraw): three spaces on two machines and
// a dozen and more labelled agents (an agent started with a brief carries
// kilobytes of argv), the jar, the shelf. A draw asks herdr for the terminal
// listing once and decodes it in one call, and decodes each shared key at most
// once, however many agents there are: on 2026-11-16 a conversion that asked
// per row (labels per agent and per sort comparison, a decode in every
// dither) ran every draw past the render's 50 ms budget. One space and no
// agents proves nothing, so this draws 14 agents, then 28: the counts must not
// grow with the rows. Stand-ins: scripts/nocturne-host.ts (this file runs alone).
import { test, expect, mock } from "bun:test";
import { gpuiBase, gpuiKit, lanes, newHost, nocturneHerdr, viewContext } from "./nocturne-host.ts";

const host = newHost();
mock.module("herdr", () => nocturneHerdr(host));
mock.module("gpui-kit", () => gpuiKit(host));
mock.module("gpui-base", () => gpuiBase(host));
(globalThis as any).window = { paint_path: () => gpuiKit(host).div() };

const { default: Sky } = await import("../defaults/mods/nocturne/sky.ts");
const { decoded } = await import("../defaults/mods/nocturne/draw.ts");

const STATUSES = ["working", "blocked", "done", "idle"];

/** Three spaces (two here, one on "mini"), `n` agents spread over them, every terminal labelled, two pinned, a web pane on the shelf. */
function world(n: number): void {
  host.machines = [{ name: null, layout: "ready" }, { name: "mini", layout: "ready" }];
  host.spaces = [
    { id: "s1", name: "one", active: true, machine: null, folder: "/home/a/one", attached: true, tabs: [{ id: "t1", index: 1, active: true, name: "1" }] },
    { id: "s2", name: "two", active: false, machine: null, folder: "/home/a/two", attached: true, tabs: [{ id: "t2", index: 1, active: true, name: "1" }] },
    { id: "mini/s3", name: "three", active: false, machine: "mini", folder: "/srv/three", attached: true, tabs: [{ id: "mini/t3", index: 1, active: true, name: "1" }] },
  ];
  const where = (i: number) => [["s1", "t1", "one"], ["s2", "t2", "two"], ["mini/s3", "mini/t3", "three"]][i % 3]!;
  host.agents = Array.from({ length: n }, (_, i) => {
    const [space, tab, space_name] = where(i);
    return { address: space.startsWith("mini") ? `mini/a/${i}` : `a/${i}`, status: STATUSES[i % 4], tab, space, space_name, pane: `p${i}`,
      focused: i === 0, seq: i, pinned: i === 1 || i === 4, command: false, app: "claude-code", title: "claude", pane_name: null,
      program: { key: "claude", name: "Claude Code", agent: true } };
  });
  host.terminals = host.agents.map((a: any, i: number) => ({ address: a.address, state: "live", argv: ["claude", "x".repeat(4000)],
    labels: { "nocturne.name": `agent ${i}`, "herdr.pinned": a.pinned ? "1" : "", "nocturne.pinned-at": a.pinned ? String(i) : "" } }));
  host.panes = [{ pane: "w1", tab: "t1", terminal: null, mod: "browser", props: { slot: "s-w1", url: "https://example.com/" } }];
  host.shared = { "nocturne.panes": [{ pane: "w1", mod: "browser", props: { slot: "s-w1" }, at: 1 }], "browser.titles": { "s-w1": "Docs" } };
  host.focused = { space: "s1", tab: "t1", pane: "p0", terminal: "a/0", block: null };
}

/** The sidebar, drawn `times` times after a first draw: its herdr calls and decodes per draw, and the lanes drawn. */
function cost(n: number, times = 20) {
  world(n);

  const cx = viewContext();
  const s: any = new Sky();
  s.init({ role: "sky" }, cx);
  s.size = { width: 252, height: 2400 };
  s.field = { width: 252 * 0.9, height: 2000 * 0.9 };
  s.render(cx);

  for (const k of Object.keys(host.calls)) delete host.calls[k];
  for (const k of Object.keys(host.reads)) delete host.reads[k];
  decoded.listings = 0;
  decoded.keys = 0;
  host.byId = {};

  for (let i = 0; i < times; i++) s.render(cx);

  const per = (x: number | undefined) => (x ?? 0) / times;

  // Every key, the layout's name too (the look library's lookNow keeps it for the engine's turn: once a render, or less).
  const reads = Object.fromEntries(Object.entries(host.reads).map(([k, v]) => [k, per(v)]));

  return { terminals: per(host.calls.terminals), reads, listings: per(decoded.listings), keys: per(decoded.keys), lanes: lanes(host).length };
}

test("a draw reads the listing once and each shared key at most once, however many agents", () => {
  const dozen = cost(14);
  const more = cost(28);

  expect(dozen.lanes).toBe(14);
  expect(more.lanes).toBe(28);
  // The listing: one terminals() and one decode a draw.
  expect([dozen.terminals, dozen.listings]).toEqual([1, 1]);
  expect([more.terminals, more.listings]).toEqual([1, 1]);
  // Shared keys: each read decoded once a draw; twice the agents, not one more.
  expect(more.keys).toBe(dozen.keys);
  expect(more.reads).toEqual(dozen.reads);
  for (const [k, v] of Object.entries(dozen.reads)) expect([k, v <= 4]).toEqual([k, true]);
  expect((dozen.reads.layout ?? 0) <= 1).toBe(true);
  expect(dozen.keys).toBeLessThan(40);
});
