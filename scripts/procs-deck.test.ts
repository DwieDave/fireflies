// The processes and ports manager as Developer drives it: the strip's tree
// mark and nocturne.procs / nocturne.ports open and close the deck
// (defaults/mods/nocturne/procs.ts); the deck's every key, its cursor across
// refreshes, the kill flow (ask, TERM, still there, KILL) and the port
// actions, against a fake exec that never signals a real process. herdr and
// gpui stand-ins (mock.module is process-wide: this file runs alone).
import { test, expect, mock, beforeEach, setSystemTime } from "bun:test";
import { Deferred, Effect } from "effect";
import { flush, newHost, procsServices, resetHost, standIn } from "./procs-host.ts";
import { COMM, PS, LSOF, TERMS, PANES, SPACES, SYS } from "./fixtures/procs.ts";

class El {
  kids: any[] = [];
  on: Record<string, Function> = {};
  text: string[] = [];
  css: Record<string, any[]> = {};
  constructor(public tag?: string) {
    return new Proxy(this, {
      get: (t, k: string, proxy) => k in t ? (t as any)[k] : k === "then" ? undefined : (...a: any[]) => {
        if (k === "id") ids[a[0]] = proxy;
        else if (k === "child") { t.kids.push(a[0]); if (typeof a[0] === "string") t.text.push(a[0]); }
        else if (k === "children") t.kids.push(...a[0]);
        else if (k === "when") { if (a[0]) a[1](proxy); }
        else if (k === "map") return a[0](proxy);
        else if (k === "on_mouse_down") t.on[`down:${a[0]}`] = a[1];
        else if (k === "on_mouse_up") t.on[`up:${a[0]}`] = a[1];
        else if (k === "on_click") t.on.click = a[0];
        else if (k.startsWith("on_")) t.on[k.slice(3)] = a.at(-1);
        else t.css[k] = a;
        return proxy;
      },
    });
  }
}
let ids: Record<string, any> = {};
/** Every string drawn under an element, in order. */
const words = (el: any): string[] => !el || typeof el !== "object" ? (typeof el === "string" ? [el] : []) : el.kids.flatMap(words);

let clip: string[] = [];
let timers: { ms: number; f: Function }[] = [];
const SEP = "@@procs@@";
const probe = (ps = PS, lsof = LSOF) => `dev\n${SEP}\n${COMM}${SEP}\n${ps}${SEP}\n${lsof}`;

/** herdr, the machine and the deck's services: procs-host.ts' one stand-in. */
const host = newHost();

// This file's theme names each tone by its key ("accent"): its assertions read those names.
standIn(host, { theme: () => theme }, { gpui: false });

/** A set's members put back to `items`. */
const refill = (set: Set<number>, items: Iterable<number>) => {
  set.clear();
  for (const p of items) set.add(p);
};

mock.module("gpui-kit", () => ({ View: class {}, div: () => new El(), svg: (p: string) => new El(`svg:${p}`), image: () => new El(), PathBuilder: { fill: () => path(), stroke: () => path() }, Background: { checkerboard: (c: string) => bg({ dither: c }), solid: (c: string) => bg({ solid: c }) } }));
function bg(b: any) { b.opacity = (o: number) => ({ ...b, opacity: o }); return b; }
// Input: the phone's find field (procs/phone.ts), never drawn here.
mock.module("gpui-base", () => ({ h_flex: () => new El(), v_flex: () => new El(), Input: { new: () => new El() }, InputState: { new: () => ({ on: () => true, value: () => "" }) } }));
/** A path that counts its polygons (a graph's bars are one path a layer). */
const path = () => { const p: any = { polys: [] as any[], ops: [] as any[] }; p.add_polygon = (pts: any) => { p.polys.push(pts); return p; }; for (const k of ["move_to", "line_to", "close", "dash_array"]) p[k] = (...a: any[]) => { p.ops.push([k, ...a]); return p; }; p.build = () => p; return p; };
(globalThis as any).window = { paint_path: (p: any, fill: any) => { const e: any = new El("dither"); e.path = p; e.fill = fill; return e; } };
/** A graph's bars: the polygons of its dithered layer (the first under its baseline). */
const barsOf = (id: string) => ids[id].kids.filter((k: any) => k?.tag === "dither" && k.fill?.dither).flatMap((k: any) => k.path.polys);
const theme: any = new Proxy({}, { get: (_t, k) => String(k) });
const cx: any = {
  notify() {}, stop_propagation() {}, bind_keys() {},
  focus_handle: () => ({ focus() {}, is_focused: () => true }),
  timer: { every() {}, after: (ms: number, f: Function) => { const t = { ms, f }; timers.push(t); return { cancel() { timers = timers.filter((x) => x !== t); } }; } },
  write_to_clipboard: (s: string) => { clip.push(s); },
};
/** Runs the timers waiting this long (the kill flow's grace): the sleeps on the copy's clock wake. */
const elapse = (ms: number) => Effect.andThen(Effect.sync(() => {
  const due = timers.filter((x) => x.ms === ms);
  timers = timers.filter((x) => x.ms !== ms);
  for (const x of due) x.f(cx);
}), flush);

const procs: typeof import("../defaults/mods/nocturne/procs.ts") = require("../defaults/mods/nocturne/procs.ts");
const { default: Deck, useServices }: typeof import("../defaults/mods/procs/main.ts") = require("../defaults/mods/procs/main.ts");
const { REFRESH, GRACE, ROW, PROW, LIST_H, PORTS_H }: typeof import("../defaults/mods/procs/state.ts") = require("../defaults/mods/procs/state.ts");

beforeEach(() => {
  resetHost(host);
  ids = {}; clip = []; timers = [];
  host.props = { overlay: "o1", tab: "procs" };
  host.focused = { tab: "tB", pane: "p2", terminal: "t7" };
  refill(host.alive, [50112, 50118, 50121, 52214, 52391, 41872]);
  useServices(procsServices(host).layer);
});

const key = (k: string, extra: any = {}) => ({ key: k, key_char: extra.char ?? (k.length === 1 ? k : undefined), modifiers: { shift: false, control: false, alt: false, platform: false, ...(extra.mods ?? {}) } });
const deck = (tab = "procs") => Effect.gen(function* () {
  host.props = { overlay: "o1", tab };
  const d: any = new Deck();
  d.init({}, cx);
  yield* flush;
  return {
    d,
    draw: () => { ids = {}; return d.render(); },
    press: (k: string, extra: any = {}) => Effect.andThen(Effect.sync(() => d.onKey(key(k, extra), cx)), flush),
    cur: () => { const items = d.list(); return items[d.at(items)]?.key; },
  };
});

// ---- the strip and the commands

test("the tree mark: a press opens the deck under it, a press on the lit mark closes it and it stays closed", () => {
  const e = { position: { x: 1500, y: 18 }, local_position: { x: 10, y: 6 }, bounds: { width: 40, height: 24 } };
  procs.toggleProcs({ at: { x: 1, y: 2 } });
  expect(host.opened[0]).toMatchObject({ mod: "procs", kind: "popup", frame: "none", width: procs.DECK_W, height: procs.DECK_H, at: { x: 1, y: 2 }, props: { tab: "procs" } });
  expect(procs.procsOpen()).toBe("o1");
  procs.toggleProcs({ wasOpen: true });
  expect(host.closed).toEqual(["o1"]);
  expect(procs.procsOpen()).toBe(null);
  // The app host.closed the popup on the press already: the click finds nothing open and leaves it so.
  procs.toggleProcs({ wasOpen: true });
  expect(host.opened.length).toBe(1);
  void e;
});

test("nocturne.procs opens it centered, again closes it; nocturne.ports on an open deck switches it to its ports", () => {
  procs.toggleProcs({ centered: true });
  expect(host.opened[0]).toMatchObject({ kind: "dialog", props: { tab: "procs" } });
  expect(host.opened[0].at).toBeUndefined();
  procs.toggleProcs({ centered: true, tab: "ports" });
  expect(host.closed).toEqual([]);
  expect((host.store.get("procs.deck") as any).want).toBe("ports");
  procs.toggleProcs({ centered: true });
  expect(host.closed).toEqual(["o1"]);
  procs.toggleProcs({ centered: true, tab: "ports" });
  expect(host.opened[1]).toMatchObject({ kind: "dialog", props: { tab: "ports" } });
});

test("the mark's count: ports whose process runs in one of this app's terminals", () => {
  const text = `${PS.split("\n").map((l) => l.trim().split(/\s+/).slice(0, 2).join(" ")).join("\n")}\n${SEP}\n${LSOF}`;
  expect(procs.countPorts(text, TERMS)).toBe(2); // :5173 (vite in t7), :8080 (claude in t4)
  expect(procs.countPorts(text, [TERMS[1]])).toBe(1);
  expect(procs.countPorts(`${SEP}\n`, TERMS)).toBe(0);
});

test("the strip control: the tree mark, lit while open, and the count in teal", () => {
  const tool = (_t: any, id: string, on: boolean, tip: string, act: Function, ...kids: any[]) => ({ id, on, tip, act, kids });
  host.store.set("procs.count", { at: Date.now(), n: 2 });
  let c: any = procs.procsControl(theme, tool);
  expect(c).toMatchObject({ id: "tab-procs", on: false, tip: "Processes and ports · 2 listening" });
  expect(c.kids[0].tag).toBe("svg:mods/nocturne/art/tree.svg");
  expect(words(c.kids[1])).toEqual([":2"]);
  procs.toggleProcs({});
  c = procs.procsControl(theme, tool);
  expect(c.on).toBe(true);
  expect(c.tip).toBe(null);
});

// ---- the deck

test("it reads once on open and every 2 s; the tree shows space › tab › terminal › processes", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw } = yield* deck();
  expect(host.calls[0][0]).toBe("sh");
  expect(REFRESH).toBe(2000);
  const keys = d.rows().map((r: any) => r.key);
  expect(keys.slice(0, 4)).toEqual(["s:s1", "t:tA", "x:t4", "p:1467"]);
  expect(keys).toContain("p:52391");
  draw();
  expect(words(ids["tab-procs"])).toEqual(["processes", "8"]);
  expect(words(ids["tab-ports"])).toEqual(["ports", "2"]);
  // The count for the strip, from what the deck read.
  expect((host.store.get("procs.count") as any).n).toBe(2);
})));

test("the cursor stays on its pid across refreshes, though rows come and go above it", () => Effect.runPromise(Effect.gen(function* () {
  const { d, press, cur } = yield* deck();
  while (cur() !== "p:50118") yield* press("j");
  // A new process appears above it (under claude), and one under it goes.
  host.probeText = probe(PS.replace(" 52210 41872", " 52210 41872").replace("50121 50118 50112 dev                     38:09   0.0  21504 esbuild --service=0.21.5 --ping\n", "")
    + "52500 41872 52500 dev                     00:01   0.0   1000 /bin/sleep 9\n");
  d.refresh();
  yield* flush;
  expect(d.rows().some((r: any) => r.key === "p:52500")).toBe(true);
  expect(cur()).toBe("p:50118");
})));

test("keys: j k move, g G first / last, h l fold and step, space toggles, tab 1 2 switch, a all", () => Effect.runPromise(Effect.gen(function* () {
  const { d, press, cur } = yield* deck();
  expect(cur()).toBe("s:s1");
  yield* press("j"); expect(cur()).toBe("t:tA");
  yield* press("k"); expect(cur()).toBe("s:s1");
  yield* press("down"); yield* press("up"); expect(cur()).toBe("s:s1");
  yield* press("g", { char: "G", mods: { shift: true } }); expect(cur()).toBe(d.rows().at(-1).key);
  yield* press("g"); expect(cur()).toBe("s:s1");
  yield* press("pagedown"); expect(d.list().findIndex((r: any) => r.key === cur())).toBeGreaterThan(5);
  yield* press("home");
  // l on an open group steps in; h on a leaf steps to its parent; h on an open group folds it.
  yield* press("l"); expect(cur()).toBe("t:tA");
  yield* press("h"); expect(d.folds.get("t:tA")).toBe(true);
  expect(d.rows().some((r: any) => r.key === "x:t4")).toBe(false);
  yield* press("l"); expect(d.folds.get("t:tA")).toBe(false);
  yield* press("space"); expect(d.folds.get("t:tA")).toBe(true);
  yield* press("space"); expect(d.folds.get("t:tA")).toBe(false);
  yield* press("l"); expect(cur()).toBe("x:t4");
  yield* press("h"); expect(d.folds.get("x:t4")).toBe(true);
  expect(cur()).toBe("x:t4");
  yield* press("h"); expect(cur()).toBe("t:tA");
  // enter on a group folds it too.
  yield* press("enter"); expect(d.folds.get("t:tA")).toBe(true);
  yield* press("tab"); expect(d.tab).toBe("ports");
  yield* press("1"); expect(d.tab).toBe("procs");
  yield* press("2"); expect(d.tab).toBe("ports");
  // No system tab (its graphs sit over the lists): 3 does nothing, tab goes round the two.
  yield* press("3"); expect(d.tab).toBe("ports");
  yield* press("tab"); expect(d.tab).toBe("procs");
  yield* press("tab", { mods: { shift: true } }); expect(d.tab).toBe("ports");
  yield* press("tab", { mods: { shift: true } }); expect(d.tab).toBe("procs");
  yield* press("2");
  expect((host.store.get("procs.deck") as any).tab).toBe("ports");
  yield* press("1");
  yield* press("a"); expect(d.all).toBe(true);
  expect(d.rows()[0]).toMatchObject({ key: "p:21416", kind: "proc" });
  yield* press("a"); expect(d.all).toBe(false);
})));

test("keys: / finds (letters type, enter keeps it, esc clears then leaves), ? keys, q and esc close", () => Effect.runPromise(Effect.gen(function* () {
  const { d, press, draw } = yield* deck();
  yield* press("/", { char: "/" });
  expect(d.typing).toBe(true);
  for (const c of "vite") yield* press(c);
  expect(d.query).toBe("vite");
  expect(d.rows().map((r: any) => r.key)).toEqual(["s:s1", "t:tB", "x:t7", "p:50112", "p:50118"]);
  yield* press("backspace"); expect(d.query).toBe("vit");
  yield* press("enter"); expect(d.typing).toBe(false);
  expect(d.query).toBe("vit");
  yield* press("escape"); expect(d.query).toBe("");
  yield* press("/", { char: "/" }); yield* press("x");
  yield* press("escape"); expect(d.query).toBe("");
  yield* press("escape"); expect(d.typing).toBe(false);
  yield* press("/", { char: "?", mods: { shift: true } });
  expect(d.help).toBe(true);
  draw();
  expect(ids["procs-help"]).toBeTruthy();
  yield* press("escape"); expect(d.help).toBe(false);
  expect(host.closed).toEqual([]);
  yield* press("q"); expect(host.closed).toEqual(["o1"]);
  yield* press("escape"); expect(host.closed).toEqual(["o1", "o1"]);
})));

test("enter on a process shows its terminal's pane and closes; c copies its command line", () => Effect.runPromise(Effect.gen(function* () {
  const { press, cur } = yield* deck();
  while (cur() !== "p:52391") yield* press("j");
  yield* press("c");
  expect(clip).toEqual(["/nix/store/abc-rustc/bin/rustc --crate-name herdr_app --edition=2021 src/main.rs"]);
  yield* press("enter");
  expect(host.runs).toEqual([["pane.focus", { terminal: "t4" }]]);
  expect(host.closed).toEqual(["o1"]);
})));

test("the kill flow: x asks, enter sends TERM, two seconds on the one still there is named, K kills it", () => Effect.runPromise(Effect.gen(function* () {
  refill(host.stubborn, [50118]);
  const { d, press, cur, draw } = yield* deck();
  while (cur() !== "p:50118") yield* press("j");
  yield* press("x");
  expect(d.ask).toMatchObject({ phase: "ask", pids: [50118], name: "node", ports: [5173] });
  draw();
  expect(words(ids["confirm"])).toContain("End node (50118)?");
  expect(host.calls.some((c) => c[0] === "kill")).toBe(false);
  yield* press("enter");
  expect(host.calls.find((c) => c[0] === "kill")).toEqual(["kill", "-TERM", "50118"]);
  expect(d.ask.phase).toBe("ending");
  yield* elapse(GRACE);
  expect(d.ask).toMatchObject({ phase: "held", left: [50118] });
  draw();
  expect(words(ids["confirm"])).toContain("node (50118) is still running.");
  yield* press("k", { char: "K", mods: { shift: true } });
  yield* flush;
  expect(host.calls.filter((c) => c[0] === "kill").at(-1)).toEqual(["kill", "-KILL", "50118"]);
  expect(d.ask).toBe(null);
  expect(host.alive.has(50118)).toBe(false);
})));

test("X ends the process and everything under it; one that ends on TERM needs no more; esc keeps it", () => Effect.runPromise(Effect.gen(function* () {
  const { d, press, cur } = yield* deck();
  while (cur() !== "p:50112") yield* press("j");
  yield* press("x", { char: "X", mods: { shift: true } });
  expect(d.ask.pids).toEqual([50112, 50118, 50121]);
  yield* press("escape");
  expect(d.ask).toBe(null);
  expect(host.calls.some((c) => c[0] === "kill")).toBe(false);
  yield* press("x", { char: "X", mods: { shift: true } });
  yield* press("y");
  yield* elapse(GRACE);
  expect(host.calls.find((c) => c[0] === "kill")).toEqual(["kill", "-TERM", "50112", "50118", "50121"]);
  expect(d.ask).toBe(null);
  expect(d.note.text).toBe("ended bun and 2 under it");
})));

test("the app, the core and its holders carry a shield: x says why and sends nothing", () => Effect.runPromise(Effect.gen(function* () {
  const { d, press, cur } = yield* deck();
  yield* press("a");
  expect(cur()).toBe("p:21416"); // Fireflies
  yield* press("x");
  expect(d.ask).toBe(null);
  expect(d.note.text).toBe("Fireflies: the app itself, not ended from here");
  yield* press("j"); // herdr-core
  yield* press("x", { char: "X", mods: { shift: true } });
  expect(d.ask).toBe(null);
  expect(host.calls.some((c) => c[0] === "kill")).toBe(false);
})));

test("ports: enter opens a new tab in the focused tab's web pane, c copies the address, x asks to end its process", () => Effect.runPromise(Effect.gen(function* () {
  const { d, press, cur, draw } = yield* deck("ports");
  expect(d.tab).toBe("ports");
  expect(d.list().map((x: any) => x.port)).toEqual([5173, 8080]);
  expect(cur()).toBe("5173:50118");
  draw();
  expect(words(ids["port-0"])).toContain("fireflies › 2 api › t7 · 127.0.0.1 [::1]");
  yield* press("c");
  expect(clip).toEqual(["http://localhost:5173"]);
  yield* press("x");
  expect(d.ask).toMatchObject({ pids: [50118], tab: "ports" });
  yield* press("n");
  yield* press("enter");
  expect(host.runs).toEqual([[`browser.open:${JSON.stringify({ url: "http://localhost:5173", slot: "s9" })}`]]);
  expect(host.closed).toEqual(["o1"]);
})));

test("ports: o on a port with no web pane in the focused tab opens one beside the focused pane", () => Effect.runPromise(Effect.gen(function* () {
  host.focused = { tab: "tA", pane: "p1", terminal: "t4" };
  try {
    const { press } = yield* deck("ports");
    yield* press("j");
    yield* press("o");
    expect(host.runs).toEqual([["app.open_url", { url: "http://localhost:8080", in: "app" }]]);
  } finally { host.focused = { tab: "tB", pane: "p2", terminal: "t7" }; }
})));

test("ports: x on a port whose process ps didn't list (it started between ps and lsof) says so and asks nothing", () => Effect.runPromise(Effect.gen(function* () {
  host.probeText = probe(PS, `p77777\ncdeno\nf3\nn*:3000\n`);
  const { d, press, cur } = yield* deck("ports");
  expect(cur()).toBe("3000:77777");
  yield* press("x");
  expect(d.ask).toBe(null);
  expect(d.note.text).toBe("deno (77777): not in the last reading, r reads again");
  expect(host.calls.some((c) => c[0] === "kill")).toBe(false);
})));

test("ports: none listening shows the empty note; the deck says so and the count is 0", () => Effect.runPromise(Effect.gen(function* () {
  host.probeText = probe(PS, "");
  const { d, draw } = yield* deck("ports");
  const el = draw();
  expect(d.list()).toEqual([]);
  expect(words(el)).toContain("Nothing of yours listens on a port.");
  expect((host.store.get("procs.count") as any).n).toBe(0);
})));

test("the foot names the cursor's row and its keys", () => Effect.runPromise(Effect.gen(function* () {
  const { press, draw, cur } = yield* deck();
  while (cur() !== "p:50118") yield* press("j");
  expect(words(draw())).toEqual(expect.arrayContaining(["↳", "node", "x", "end", "/", "find", "m", "menu", "?", "keys"]));
  yield* press("x");
  expect(words(draw())).toEqual(expect.arrayContaining(["end node", "enter", "esc", "keep"]));
})));

// ---- the readings strip: Developer: "instead of the system tab show the most important graphs
// as dithered line graphs not balken in the top of the tooltip pane"

/** A graph's paths: its fills (dithered) and its lines (solid), each one path. */
const fillsOf = (id: string) => ids[id].kids.filter((k: any) => k?.tag === "dither" && k.fill?.dither && k.path?.polys?.length);
const linesOf = (id: string) => ids[id].kids.filter((k: any) => k?.tag === "dither" && k.fill?.solid);

test("the graphs sit at the top over either list: CPU, memory, network, disk with their numbers; no system tab", () => Effect.runPromise(Effect.gen(function* () {
  const { d, press, draw } = yield* deck();
  // A second reading a second later (the runtime's clock), so the network has a rate.
  host.sysText = SYS.replace("12944968792", "12946968792");
  setSystemTime(new Date(Date.now() + 1000));
  d.sample();
  yield* flush;
  setSystemTime();
  for (const tab of ["1", "2"]) {
    yield* press(tab);
    const w = words(draw());
    expect(w).toEqual(expect.arrayContaining(["CPU", "80%", "MEM", "82%", "NET", "DISK", "28.7M/s"]));
    // In per second between the two readings, out unchanged.
    expect(w.some((x) => /^↓[\d.]+[KMG]? ↑0$/.test(x))).toBe(true);
    for (const k of ["cpu", "mem", "net", "disk"]) expect(ids[`vital-${k}`]).toBeDefined();
  }
  expect(ids["tab-system"]).toBeUndefined();
  expect(d.sys.cpu).toEqual([80, 80]);
  expect(d.sys.rx.length).toBe(2);
  expect(d.sys.rx[0]).toBe(null); // the first reading has no rate yet
  // A line and its dithered fill, one path each; the network's out a dotted line over it.
  expect(fillsOf("g-cpu").length).toBe(1);
  expect(linesOf("g-cpu").length).toBe(1);
  expect(linesOf("g-net").length).toBe(2);
  expect(fillsOf("g-net").length).toBe(1);
  // The props' "system" (an old strip's ask) opens the processes.
  host.props = { overlay: "o1", tab: "system" };
  const old: any = new Deck();
  old.init({}, cx);
  expect(old.tab).toBe("procs");
})));

test("the graphs: the memory line takes the pressure's colour and its word; a source this machine lacks says none", () => Effect.runPromise(Effect.gen(function* () {
  host.sysText = SYS.replace("16384\n1\n", "16384\n2\n");
  const { draw } = yield* deck();
  expect(words(draw())).toEqual(expect.arrayContaining(["MEM", "WARN"]));
  expect(linesOf("g-mem")[0].fill.solid).toBe("working");
  host.sysText = SYS.replace('"Device Utilization %"=53', "").replace(/Mach Virtual Memory Statistics/, "nothing");
  const { draw: draw2 } = yield* deck();
  draw2();
  expect(words(ids["vital-mem"])).toEqual(["MEM", "none"]);
  expect(linesOf("g-mem")).toEqual([]);
})));

test("the graphs: the pointer on one puts its whole reading in the foot (the GPU's among the CPU's); off it, the row's again", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw } = yield* deck();
  draw();
  ids["vital-cpu"].on.hover(true, cx);
  expect(d.hoverVital).toBe("cpu");
  expect(words(draw())).toContain("cpu 80%: user 62% · system 18% · 10 cores · gpu 53%");
  ids["vital-cpu"].on.hover(false, cx);
  expect(d.hoverVital).toBe(null);
  expect(words(draw())).not.toContain("cpu 80%: user 62% · system 18% · 10 cores · gpu 53%");
})));

test("the graphs cost no work when nothing changed: a frame without a new reading reuses each line", () => Effect.runPromise(Effect.gen(function* () {
  const { d } = yield* deck();
  const a = d.points(d.sys.cpu, { max: 100, h: 22 });
  expect(d.points(d.sys.cpu, { max: 100, h: 22 })).toBe(a);
  d.sampling = false; d.sample(); yield* flush;
  expect(d.points(d.sys.cpu, { max: 100, h: 22 })).not.toBe(a);
})));

test("a narrow deck: the graphs go two by two and the lists give up the row they take", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw } = yield* deck();
  draw();
  const wide = d.listH();
  expect(wide).toBe(LIST_H);
  // The strip measures 300 layout px (270 device px at zoom 0.9).
  ids["vitals"].on.size_change({ width: 270, height: 60 }, cx);
  expect(d.width).toBe(300);
  draw();
  expect(ids["vitals"].kids.filter((k: any) => k?.css).length).toBeGreaterThanOrEqual(2);
  expect(d.listH()).toBe(wide - 48);
})));

test("the selected process's detail carries its own CPU and memory over the refreshes", () => Effect.runPromise(Effect.gen(function* () {
  const { d, press, cur, draw } = yield* deck();
  while (cur() !== "p:52391") yield* press("j");
  d.refresh(); yield* flush;
  d.refresh(); yield* flush;
  expect(d.hist.get(52391)).toEqual({ cpu: [98.2, 98.2, 98.2], rss: [1992294, 1992294, 1992294] });
  draw();
  expect(barsOf("sp-cpu").length).toBe(3);
  expect(barsOf("sp-mem").length).toBe(3);
})));

// ---- by pointer: Developer: "all stuff needs to be mouse and keyboard first"

// Forty sleeps under vite (t7) and as many ports, so both lists overflow.
const MANY = Array.from({ length: 40 }, (_, i) => 70000 + i);
const longPs = () => PS + MANY.map((p, i) => `${p} 50118 50112 dev                     00:10   0.0   1000 /bin/sleep ${i}\n`).join("");
const longLsof = () => LSOF + MANY.map((p, i) => `p${p}\ncsleep\nf9\nn127.0.0.1:${6000 + i}\n`).join("");
/** A cx that counts stop_propagation. */
const spy = () => { const c: any = { ...cx, stopped: 0 }; c.stop_propagation = () => { c.stopped++; }; return c; };
const mouseWheel = (lines: number) => ({ delta: { x: 0, y: lines * 18 }, delta_lines: { x: 0, y: lines }, touch_phase: "moved", position: { x: 0, y: 0 }, modifiers: {} });
const trackpad = (px: number) => ({ delta: { x: 0, y: px }, touch_phase: "moved", position: { x: 0, y: 0 }, modifiers: {} });
const slotOf = (key: string) => ids[`slot-${key}`];

test("the wheel scrolls the processes, a mouse's lines by rows, a trackpad's pixels unzoomed (0.9), and it stays scrolled", () => Effect.runPromise(Effect.gen(function* () {
  host.probeText = probe(longPs(), longLsof());
  const { d, draw, cur, press } = yield* deck();
  draw();
  expect(cur()).toBe("s:s1");
  const c = spy();
  // Down three notches: three rows. This used to snap back: each frame pulled the scroll to the cursor.
  ids["procs-list"].on.scroll_wheel(mouseWheel(-3), c);
  expect(c.stopped).toBe(1);
  draw();
  expect(d.scroll.procs).toBe(3 * ROW);
  expect(cur()).toBe("s:s1"); // the cursor stays on its row
  // A trackpad: 45 window px at zoom 0.9 are 50 layout px.
  ids["procs-list"].on.scroll_wheel(trackpad(-45), c);
  draw();
  expect(d.scroll.procs).toBe(3 * ROW + 50);
  // A refresh keeps the scroll.
  d.refresh(); yield* flush; draw();
  expect(d.scroll.procs).toBe(3 * ROW + 50);
  // Up past the top stops at 0.
  ids["procs-list"].on.scroll_wheel(mouseWheel(40), c);
  draw();
  expect(d.scroll.procs).toBe(0);
  // Far down stops where the last row ends at the list's foot.
  ids["procs-list"].on.scroll_wheel(trackpad(-100000), c);
  draw();
  const last = d.rows().at(-1).key;
  expect(slotOf(last).css.top[0] + slotOf(last).css.h[0]).toBe(LIST_H);
  // A key brings the cursor back into sight: j moves it to the second row, now the top one.
  yield* press("j");
  draw();
  expect(d.scroll.procs).toBe(ROW);
})));

test("the last process stays reachable with its detail block open: G scrolls to its block's foot, the wheel can't pass it", () => Effect.runPromise(Effect.gen(function* () {
  host.probeText = probe(longPs(), longLsof());
  const { d, draw, press, cur } = yield* deck();
  yield* press("a"); // every process of dev's: the last row is one
  yield* press("g", { char: "G", mods: { shift: true } });
  draw();
  const last = d.rows().at(-1).key;
  expect(last).toMatch(/^p:/);
  expect(cur()).toBe(last);
  const slot = slotOf(last);
  expect(slot.css.h[0]).toBeGreaterThan(ROW); // the row and its block
  expect(slot.css.top[0] + slot.css.h[0]).toBe(LIST_H);
  const at = d.scroll.procs;
  ids["procs-list"].on.scroll_wheel(mouseWheel(-5), spy());
  draw();
  expect(d.scroll.procs).toBe(at);
})));

test("the wheel scrolls the ports too", () => Effect.runPromise(Effect.gen(function* () {
  host.probeText = probe(longPs(), longLsof());
  const { d, draw } = yield* deck("ports");
  draw();
  ids["ports-list"].on.scroll_wheel(mouseWheel(-2), spy());
  draw();
  expect(d.scroll.ports).toBe(2 * PROW);
  ids["ports-list"].on.scroll_wheel(trackpad(-9), spy());
  draw();
  expect(d.scroll.ports).toBe(2 * PROW + 10);
  ids["ports-list"].on.scroll_wheel(trackpad(1e6), spy());
  draw();
  expect(d.scroll.ports).toBe(0);
})));

test("the wheel over a long command scrolls the command; at its end the list takes the wheel", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw, press, cur } = yield* deck();
  while (cur() !== "p:52391") yield* press("j");
  draw();
  // As drawn: 108 window px at 0.9, eight lines of 15.
  ids["cmd-text"].on.size_change({ width: 396, height: 108 }, cx);
  expect(d.cmd).toMatchObject({ pid: 52391, h: 120 });
  draw();
  const c = spy();
  ids["cmd"].on.scroll_wheel(mouseWheel(-1), c);
  expect(d.cmd.y).toBe(15);
  expect(c.stopped).toBe(1);
  ids["cmd"].on.scroll_wheel(trackpad(-1000), c);
  draw();
  const room = d.cmd.h - ids["cmd"].css.h[0];
  expect(d.cmd.y).toBe(room);
  expect(ids["cmd-text"].css.top[0]).toBe(-room);
  // At the end: not stopped, so the list under it scrolls.
  ids["cmd"].on.scroll_wheel(mouseWheel(-1), c);
  expect(c.stopped).toBe(2);
  // Another process starts at its top.
  yield* press("k");
  draw();
  expect(d.cmd.y).toBe(0);
})));

test("clicks: a row selects, a double click shows its terminal, the fold arrow folds, the tabs and the scope switch", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw, cur } = yield* deck();
  draw();
  const keys = d.rows().map((r: any) => r.key);
  const i = keys.indexOf("p:41872");
  ids[`row-${i}`].on.click({ click_count: 1 }, cx);
  expect(cur()).toBe("p:41872");
  expect(host.runs).toEqual([]);
  draw();
  ids[`row-${i}`].on.click({ click_count: 2 }, cx);
  expect(host.runs).toEqual([["pane.focus", { terminal: "t4" }]]);
  expect(host.closed).toEqual(["o1"]);
  // The fold arrow of tab A folds it (and selects it); a second click unfolds.
  draw();
  const c = spy();
  ids["fold-1"].on.click({ click_count: 1 }, c);
  expect(c.stopped).toBe(1);
  expect(cur()).toBe("t:tA");
  expect(d.folds.get("t:tA")).toBe(true);
  expect(d.rows().some((r: any) => r.key === "x:t4")).toBe(false);
  draw();
  ids["fold-1"].on.click({ click_count: 1 }, c);
  expect(d.folds.get("t:tA")).toBe(false);
  // A double click on a group folds it, as enter does.
  draw();
  ids["row-1"].on.click({ click_count: 2 }, cx);
  expect(d.folds.get("t:tA")).toBe(true);
  // The tabs and "fireflies" / "all of dev".
  draw();
  ids["tab-ports"].on.click({}, cx); expect(d.tab).toBe("ports");
  draw();
  ids["tab-procs"].on.click({}, cx); expect(d.tab).toBe("procs");
  draw();
  ids["scope"].on.click({}, cx); expect(d.all).toBe(true);
  draw();
  expect(words(ids["scope"])).toEqual(["all of dev"]);
})));

test("clicks: the foot's keys are buttons: end asks, enter ends, find opens the field and a click on the field keeps it", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw, press, cur } = yield* deck();
  while (cur() !== "p:50112") yield* press("j");
  draw();
  ids["k-tree"].on.click({}, cx);
  expect(d.ask.pids).toEqual([50112, 50118, 50121]);
  draw();
  ids["k-no"].on.click({}, cx);
  expect(d.ask).toBe(null);
  draw();
  ids["k-end"].on.click({}, cx);
  expect(d.ask).toMatchObject({ phase: "ask", pids: [50112] });
  draw();
  ids["k-yes"].on.click({}, cx);
  yield* flush;
  expect(host.calls.find((x) => x[0] === "kill")).toEqual(["kill", "-TERM", "50112"]);
  d.ask = null;
  draw();
  ids["k-find"].on.click({}, cx);
  expect(d.typing).toBe(true);
  yield* press("b");
  draw();
  ids["k-enter"].on.click({}, cx);
  expect(d.typing).toBe(false);
  expect(d.query).toBe("b");
  draw();
  ids["find-query"].on.click({}, cx);
  expect(d.typing).toBe(true);
  draw();
  ids["find-field"].on.click({}, cx);
  expect(d.typing).toBe(true);
  ids["k-esc"].on.click({}, cx);
  expect(d.query).toBe("");
  draw();
  ids["k-help"].on.click({}, cx);
  expect(d.help).toBe(true);
})));

test("clicks on ports: a row selects, a double click opens it; open / copy / end show on the selected and the hovered row", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw, cur } = yield* deck("ports");
  draw();
  expect(ids["o-0"]).toBeTruthy(); // the cursor's row
  expect(ids["o-1"]).toBeUndefined();
  ids["port-1"].on.hover(true, cx);
  draw();
  expect(ids["o-1"]).toBeTruthy(); // hovered
  ids["c-1"].on.click({}, cx);
  expect(clip).toEqual(["http://localhost:8080"]);
  ids["x-1"].on.click({}, cx);
  expect(cur()).toBe("8080:41872");
  expect(d.ask).toMatchObject({ pids: [41872], tab: "ports" });
  d.ask = null;
  draw();
  ids["port-0"].on.click({ click_count: 1 }, cx);
  expect(cur()).toBe("5173:50118");
  ids["port-0"].on.click({ click_count: 2 }, cx);
  expect(host.runs).toEqual([[`browser.open:${JSON.stringify({ url: "http://localhost:5173", slot: "s9" })}`]]);
})));

test("the scrollbar: a thumb while the rows overflow; dragging it scrolls, a press beside it jumps there", () => Effect.runPromise(Effect.gen(function* () {
  host.probeText = probe(longPs(), longLsof());
  const { d, draw } = yield* deck();
  draw();
  const bar = ids["bar-procs"];
  expect(bar).toBeTruthy();
  const root = ids["procs-deck"];
  // Pressed on the thumb (at the top) and dragged 90 window px (100 layout px) down.
  const c = spy();
  bar.on["down:left"]({ position: { x: 470, y: 200 }, local_position: { x: 4, y: 4 }, click_count: 1 }, c);
  expect(c.stopped).toBe(1);
  expect(d.scroll.procs).toBe(0);
  root.on.mouse_move({ position: { x: 470, y: 290 } }, cx);
  const moved = d.scroll.procs;
  expect(moved).toBeGreaterThan(100); // the thumb moves less than the rows: they're longer than the list
  draw();
  expect(d.scroll.procs).toBe(moved); // not pulled back to the cursor
  root.on["up:left"]({}, cx);
  expect(d.drag).toBe(null);
  root.on.mouse_move({ position: { x: 470, y: 400 } }, cx);
  expect(d.scroll.procs).toBe(moved);
  // A press at the strip's foot: the end.
  draw();
  ids["bar-procs"].on["down:left"]({ position: { x: 470, y: 600 }, local_position: { x: 4, y: LIST_H * 0.9 }, click_count: 1 }, cx);
  root.on["up:left"]({}, cx);
  draw();
  const last = d.rows().at(-1).key;
  expect(slotOf(last).css.top[0] + slotOf(last).css.h[0]).toBe(LIST_H);
  // A short list has none.
  host.probeText = probe();
  d.refresh(); yield* flush;
  draw();
  expect(ids["bar-procs"]).toBeUndefined();
})));

// ---- the readings' pace: Developer: "when system tab is active refresh every second" (the graphs always show now)

test("readings: a second apart while the deck is open, never two at once", () => Effect.runPromise(Effect.gen(function* () {
  const sys: typeof import("../defaults/mods/procs/sys.ts") = require("../defaults/mods/procs/sys.ts");
  expect(sys.STEP).toBe(1000);
  const { d, press } = yield* deck();
  const reads = () => host.calls.filter((c) => c[0] === "sh" && c[2].includes("nocturne-sys")).length;
  const n0 = reads();
  d.tick(d.sampled + 999); yield* flush;
  expect(reads()).toBe(n0);
  d.tick(d.sampled + 1000); yield* flush;
  expect(reads()).toBe(n0 + 1);
  // On the ports tab alike.
  yield* press("2");
  d.tick(d.sampled + 1000); yield* flush;
  expect(reads()).toBe(n0 + 2);
  // A slow source: while a reading runs, no other starts, however late it is.
  const gate = yield* Deferred.make<void>();
  host.sysGate = gate;
  try {
    d.tick(d.sampled + 1000); yield* flush;
    expect(reads()).toBe(n0 + 3);
    for (const late of [1000, 5000, 60000]) { d.tick(d.sampled + late); yield* flush; }
    expect(reads()).toBe(n0 + 3);
    yield* Deferred.succeed(gate, undefined); yield* flush;
    expect(d.sampling).toBe(false);
  } finally { host.sysGate = null; }
})));

test("the graphs hold 90 readings: the line runs the box's width, the newest at the right edge", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw } = yield* deck();
  for (let i = 0; i < 95; i++) { d.sampling = false; d.sample(); yield* flush; }
  expect(d.sys.cpu.length).toBe(90);
  draw();
  // The baseline, the fill, the line: one element each.
  expect(ids["g-cpu"].kids.length).toBe(3);
  const line = linesOf("g-cpu")[0].path;
  expect(line.ops.length).toBe(90);
  expect(line.ops[0]).toEqual(["move_to", "0%", expect.any(String)]);
  expect(line.ops.at(-1)).toEqual(["line_to", "100%", expect.any(String)]);
})));

// ---- room around the selected row: Developer: "give the selected item some whitespace"

test("the selected row's block: air above and below, a ground and a rule of its own, facts apart from the command", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw, press, cur } = yield* deck();
  while (cur() !== "p:52391") yield* press("j"); // rustc
  draw();
  const block = ids["block"];
  expect(block.css.pt[0]).toBeGreaterThanOrEqual(8); // air between the row and the command
  expect(ids["facts"].css.mt[0]).toBeGreaterThanOrEqual(8); // the facts apart from the command
  const slot = slotOf("p:52391");
  // The ground stops short of the next row: air under the rule.
  expect(block.css.bottom[0]).toBeGreaterThan(0);
  expect(slot.css.h[0]).toBe(ROW + ids["detail-52391"].css.h[0]);
  // Before it's drawn, its lines are guessed from its length (82 characters: two).
  expect(ids["cmd"].css.h[0]).toBe(30);
  // As drawn: one line makes a short block; a long command grows it to three lines, and no more.
  ids["cmd-text"].on.size_change({ width: 396, height: 13.5 }, cx);
  draw();
  const short = ids["detail-52391"].css.h[0];
  expect(ids["cmd"].css.h[0]).toBe(15);
  ids["cmd-text"].on.size_change({ width: 396, height: 27 }, cx); // two lines, at 0.9
  draw();
  expect(ids["detail-52391"].css.h[0]).toBe(short + 15);
  ids["cmd-text"].on.size_change({ width: 396, height: 108 }, cx);
  draw();
  expect(ids["detail-52391"].css.h[0]).toBe(short + 30);
  expect(ids["cmd"].css.h[0]).toBe(45);
  // Its facts and its buttons.
  expect(words(ids["facts"])).toEqual(expect.arrayContaining(["pid", "52391", "parent", "cargo 52214", "show", "copy", "end"]));
  expect(words(ids["live"])).toEqual(expect.arrayContaining(["cpu", "98.2%", "mem", "1.9G"]));
})));

test("the block's buttons: show focuses its terminal, copy its command line, end and end tree ask", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw, press, cur } = yield* deck();
  while (cur() !== "p:50112") yield* press("j"); // bun, with vite and esbuild under it
  draw();
  ids["d-copy"].on.click({}, cx);
  expect(clip).toEqual(["bun run dev"]);
  ids["d-tree"].on.click({}, cx);
  expect(d.ask.pids).toEqual([50112, 50118, 50121]);
  d.ask = null;
  draw();
  ids["d-end"].on.click({}, cx);
  expect(d.ask.pids).toEqual([50112]);
  d.ask = null;
  draw();
  ids["d-show"].on.click({}, cx);
  expect(host.runs).toEqual([["pane.focus", { terminal: "t7" }]]);
  // A shielded process has no end in its block.
  yield* press("a");
  yield* press("g"); // the app itself, first of all of dev's
  draw();
  expect(cur()).toBe("p:21416");
  expect(ids["d-end"]).toBeUndefined();
  expect(words(ids["live"])).toContain("the app itself");
})));

test("moving the selection keeps every row above it where it was", () => Effect.runPromise(Effect.gen(function* () {
  host.probeText = probe(longPs(), longLsof());
  const { draw, press, cur, d } = yield* deck();
  // A row whose block and the next row's still fit under the strip without a scroll.
  const pick = d.rows().map((r: any) => r.key)[d.rows().findIndex((r: any) => r.key === "p:70000") - 3];
  while (cur() !== pick) yield* press("j");
  expect(d.scroll.procs).toBe(0);
  draw();
  const keys = d.rows().map((r: any) => r.key);
  const at = keys.indexOf(pick);
  const before = Object.fromEntries(keys.slice(0, at + 1).map((k: string) => [k, slotOf(k)?.css.top[0]]));
  const scroll = d.scroll.procs;
  yield* press("j");
  draw();
  expect(d.scroll.procs).toBe(scroll);
  const shown = keys.slice(0, at + 1).filter((k: string) => before[k] != null);
  expect(shown.length).toBeGreaterThan(5);
  for (const k of shown) expect([k, slotOf(k)?.css.top[0]]).toEqual([k, before[k]]);
  // The row it left is a plain row again, and the next starts right under it.
  expect(slotOf(pick).css.h[0]).toBe(ROW);
  expect(slotOf(keys[at + 1]).css.top[0]).toBe(slotOf(pick).css.top[0] + ROW);
})));

test("the depth guides: one dithered path for the rows in sight, a 1 px line a level a row", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw } = yield* deck();
  draw();
  const guides = ids["procs-list"].kids.filter((k: any) => k?.tag === "dither" && k.fill?.dither);
  expect(guides.length).toBe(1);
  const want = d.rows().reduce((n: number, r: any) => n + r.depth, 0); // every row fits
  expect(guides[0].path.polys.length).toBe(want);
  // No row draws its own.
  expect(ids["row-3"].kids.filter((k: any) => k?.tag === "dither").length).toBe(0);
})));

// ---- sorting: Developer: "make the processes sortable by the columns too (cpu,mem,etc)"

/** The process rows' pids, in order. */
const procOrder = (d: any) => d.rows().filter((r: any) => r.kind === "proc").map((r: any) => r.node.pid);

test("a click on a column's head sorts by it, a second turns it; the head carries the arrow, the foot what sorts", () => Effect.runPromise(Effect.gen(function* () {
  const { d, draw } = yield* deck();
  const before = procOrder(d);
  draw();
  expect(words(ids["h-cpu"])).toEqual(["CPU"]);
  ids["h-cpu"].on.click({}, cx);
  expect(d.sorts.procs).toEqual({ col: "cpu", dir: "desc" });
  draw();
  expect(words(ids["h-cpu"])).toEqual(["CPU ↓"]);
  expect(ids["h-cpu"].css.text_color[0]).toBe("accent");
  expect(ids["h-mem"].css.text_color[0]).toBe("muted");
  expect(words(ids["k-sort"])).toContain("cpu ↓");
  // In the tree: tA (rustc's 98 %) before tB; inside t4's chain nothing to reorder.
  expect(d.rows().filter((r: any) => r.kind === "tab").map((r: any) => r.key)).toEqual(["t:tA", "t:tB"]);
  ids["h-cpu"].on.click({}, cx);
  expect(d.sorts.procs).toEqual({ col: "cpu", dir: "asc" });
  draw();
  expect(words(ids["h-cpu"])).toEqual(["CPU ↑"]);
  expect(d.rows().filter((r: any) => r.kind === "tab").map((r: any) => r.key)).toEqual(["t:tB", "t:tA"]);
  ids["h-name"].on.click({}, cx);
  expect(d.sorts.procs).toEqual({ col: "name", dir: "asc" });
  expect(procOrder(d)).not.toEqual(before);
})));

test("s steps through the columns and back to the tree's order, S turns it; v shows every process flat while a number sorts", () => Effect.runPromise(Effect.gen(function* () {
  const { d, press, draw } = yield* deck();
  const tree = procOrder(d);
  const seen: any[] = [];
  for (let i = 0; i < 6; i++) { yield* press("s"); seen.push(d.sorts.procs?.col ?? null); }
  expect(seen).toEqual(["name", "cpu", "mem", "up", "pid", null]);
  expect(procOrder(d)).toEqual(tree);
  yield* press("s"); yield* press("s"); // cpu
  yield* press("s", { char: "S", mods: { shift: true } });
  expect(d.sorts.procs).toEqual({ col: "cpu", dir: "asc" });
  yield* press("s", { char: "S", mods: { shift: true } });
  draw();
  expect(ids["h-flat"]).toBeDefined();
  yield* press("v");
  expect(d.sorts.flat).toBe(true);
  // Every process at one level, the busiest first; the head says so.
  expect(d.rows().every((r: any) => r.kind === "proc" && r.depth === 0)).toBe(true);
  expect(procOrder(d)).toEqual([52391, 41872, 50118, 52214, 50112, 1467, 52210, 50121]);
  draw();
  expect(words(ids["h-name"])).toEqual(["EVERY PROCESS"]);
  // Each carries the terminal it runs in, which the tree said before.
  expect(words(ids["row-0"])).toEqual(expect.arrayContaining(["rustc", "t4"]));
  expect(words(ids["row-2"])).toEqual(expect.arrayContaining(["node", "t7"]));
  // By name the tree comes back (flat is offered for the numbers only), and the switch goes.
  ids["h-name"].on.click({}, cx);
  draw();
  expect(ids["h-flat"]).toBeUndefined();
  expect(d.rows()[0].kind).toBe("space");
  // A click on the switch turns it back to the tree.
  ids["h-cpu"].on.click({}, cx);
  draw();
  ids["h-flat"].on.click({}, cx);
  expect(d.sorts.flat).toBe(false);
  expect(d.rows()[0].kind).toBe("space");
})));

test("the ports' heads sort them: port, process, where, each both ways", () => Effect.runPromise(Effect.gen(function* () {
  host.probeText = probe(PS, LSOF + "p60000\ncupsd\nf3\nn127.0.0.1:631\n");
  const { d, press, draw } = yield* deck("ports");
  const ports = () => d.list().map((x: any) => x.port);
  expect(ports()).toEqual([5173, 8080, 631]); // this app's first
  draw();
  ids["h-port"].on.click({}, cx);
  expect(ports()).toEqual([631, 5173, 8080]);
  ids["h-port"].on.click({}, cx);
  expect(ports()).toEqual([8080, 5173, 631]);
  draw();
  expect(words(ids["h-port"])).toEqual(["PORT ↓"]);
  ids["h-name"].on.click({}, cx);
  expect(d.list().map((x: any) => x.name)).toEqual(["claude", "cupsd", "node"]);
  yield* press("s"); // the next column: where
  expect(d.sorts.ports).toEqual({ col: "where", dir: "asc" });
  expect(ports().at(-1)).toBe(631); // not from this app: last
  // The processes keep their own.
  expect(d.sorts.procs).toBe(null);
})));

test("the sort is kept while the deck lives and across its opens", () => Effect.runPromise(Effect.gen(function* () {
  const { press } = yield* deck();
  yield* press("s"); yield* press("s");
  expect((host.store.get("procs.sort") as any)).toEqual({ procs: { col: "cpu", dir: "desc" }, ports: null, flat: false });
  const again = yield* deck();
  expect(again.d.sorts.procs).toEqual({ col: "cpu", dir: "desc" });
  expect(again.d.rows().filter((r: any) => r.kind === "tab").map((r: any) => r.key)).toEqual(["t:tA", "t:tB"]);
  // A record in another shape is ignored.
  host.store.set("procs.sort", { procs: { col: "gpu" } });
  expect((yield* deck()).d.sorts).toEqual({ procs: null, ports: null, flat: false });
})));

test("the cursor stays on its row as the order changes", () => Effect.runPromise(Effect.gen(function* () {
  const { d, press, cur } = yield* deck();
  while (cur() !== "p:50118") yield* press("j");
  yield* press("s"); yield* press("s"); yield* press("v");
  expect(cur()).toBe("p:50118");
})));
