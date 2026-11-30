// The picker's mode switch as the keys drive it, on finder-host.ts'
// stand-ins (finder/main.ts and its opener nocturne/picker.ts): tab reaches
// the picker as an action bound in its own key context (the base's Root binds
// tab to focus cycling, and actions run before any on_key_down), and
// cmd-shift-f / cmd-p while it's open switch it in place. Every switch keeps
// the query. Its own process: mock.module is process-wide.
import { test, expect, mock, beforeEach, afterEach } from "bun:test";
import { Effect } from "effect";
import { finderHerdr, finderServices, hostContext, newHost, resetHost, settle } from "./finder-host.ts";

const host = newHost();
const theme = new Proxy({}, { get: () => "#808080" });
mock.module("herdr", () => finderHerdr(host, theme));

// Every element method chains; `when` runs its branch. The root's handlers and
// key context are kept, as GPUI would hold them.
const drawn: string[] = [];
let root: { context?: string; actions: Record<string, Function>; keyDown?: Function } = { actions: {} };
const el: any = new Proxy(function () {}, {
  get: (_t, k) => {
    if (k === "then") return undefined;
    if (k === "when") return (c: any, f: Function) => (c ? f(el) : el);
    if (k === "key_context") return (c: string) => { root.context = c; return el; };
    if (k === "on_action") return (a: string, f: Function) => { root.actions[a] = f; return el; };
    if (k === "on_key_down") return (f: Function) => { root.keyDown = f; return el; };
    if (k === "child") return (c: any) => { if (typeof c === "string") drawn.push(c); return el; };
    return () => el;
  },
  apply: () => el,
});
mock.module("gpui-kit", () => ({ div: () => el, svg: () => el, View: class {}, PathBuilder: { fill: () => el }, Background: { checkerboard: () => el } }));
// One text box: its value survives the box being made again (as set_value would).
const box = { v: "", placeholder: "", handlers: {} as Record<string, Function>, on(e: string, f: Function) { this.handlers[e] = f; return true; }, value() { return this.v; }, focus() {}, release() { return true; } };
mock.module("gpui-base", () => ({
  h_flex: () => el, v_flex: () => el, Input: { new: () => el }, Scrollbar: { vertical: () => el },
  v_virtual_list: () => el,
  VirtualListScrollHandle: { new: () => ({ scroll_to_item() {} }) },
  InputState: { new: (o: any) => { box.placeholder = o?.placeholder ?? ""; box.v = o?.value ?? ""; return box; } },
}));
(globalThis as any).window = { paint_path: () => el };

const bindings: any[] = [];
const { cx, reset } = hostContext({ bind_keys: (b: any[]) => { bindings.push(...b); return b.length; } });
const { default: Picker } = await import("../defaults/mods/finder/main.ts");
const { togglePicker } = await import("../defaults/mods/nocturne/picker.ts");
const { runtime, useServices } = await import("../defaults/mods/finder/fx.ts");
useServices(finderServices(host, await import("../defaults/mods/finder/search.ts")));

/** A test's body, run on the picker's runtime (bun waits for it). */
const run = <A, E>(e: Effect.Effect<A, E, any>): Promise<A> => runtime.managed().runPromise(e);

const open: any[] = [];
beforeEach(() => {
  resetHost(host);
  reset();
  host.keys = [
    { section: "layout:nocturne", keys: "cmd-p", action: "nocturne.picker" },
    { section: "layout:nocturne", keys: "cmd-shift-f", action: "nocturne.grep" },
  ];
  host.spaces = [{ id: "sp1", active: true, attached: true, folder: "/src", machine: null, tabs: [] }];
  root = { actions: {} }; box.v = "";
});
afterEach(() => run(Effect.gen(function* () {
  for (const p of open.splice(0)) p.close();
  yield* settle;
})));

/** The opener's overlay, mounted: the picker it asked for, with a query typed. */
const openWith = (mode: "files" | "grep", query: string) => Effect.gen(function* () {
  togglePicker(mode);
  host.props = { ...host.opened.at(-1).props, overlay: `o${host.opened.length}` };
  const p: any = new Picker();
  open.push(p);
  p.init({}, cx);
  yield* settle;
  box.v = query;
  p.render(cx);
  return p;
});

const searched = () => host.searched.at(-1);

test("tab is bound in the picker's own key context, and the action switches mode keeping the query", () => run(Effect.gen(function* () {
  const p = yield* openWith("files", "main.rs");
  const tab = bindings.find((b) => b.keystroke === "tab");
  const back = bindings.find((b) => b.keystroke === "shift-tab");
  expect(tab?.context).toBe("NocturnePicker");
  expect(back?.action).toBe(tab.action);
  expect(root.context).toBe("NocturnePicker");
  // GPUI dispatches the bound action to the root's on_action.
  root.actions[tab.action]({ action: tab.action }, cx);
  yield* settle;
  expect(p.mode).toBe("grep");
  expect(p.input.value()).toBe("main.rs");
  expect(box.placeholder).toBe("grep");
  expect(searched()).toBe("grep:main.rs");
  // The opener's note follows: cmd-shift-f now closes it.
  expect((host.shared["nocturne.picker-open"] as any).mode).toBe("grep");
  root.actions[back.action]({ action: back.action }, cx);
  yield* settle;
  expect(p.mode).toBe("files");
  expect(p.input.value()).toBe("main.rs");
})));

test("tab still switches through the key handler when no binding took it", () => run(Effect.gen(function* () {
  const p = yield* openWith("files", "x");
  root.keyDown!({ keystroke: "tab", key: "tab", modifiers: {} }, cx);
  yield* settle;
  expect(p.mode).toBe("grep");
  expect(p.input.value()).toBe("x");
})));

test("cmd-shift-f in an open file picker switches it to grep in place, and cmd-p back, the query kept", () => run(Effect.gen(function* () {
  const p = yield* openWith("files", "needle");
  togglePicker("grep"); // cmd-shift-f: nocturne.grep
  yield* settle;
  expect(host.closed).toEqual([]);
  expect(host.opened.length).toBe(1);
  expect(p.mode).toBe("grep");
  expect(p.input.value()).toBe("needle");
  expect(searched()).toBe("grep:needle");
  togglePicker("files"); // cmd-p: nocturne.picker
  yield* settle;
  expect(host.opened.length).toBe(1);
  expect(p.mode).toBe("files");
  expect(p.input.value()).toBe("needle");
  expect(searched()).toBe("files:needle");
})));

test("the same key again closes the picker, also after a switch", () => run(Effect.gen(function* () {
  yield* openWith("files", "a");
  togglePicker("files");
  expect(host.closed).toEqual(["o1"]);
  expect(host.shared["nocturne.picker-open"]).toBeNull();
  const p = yield* openWith("files", "b");
  root.actions[bindings.find((b) => b.keystroke === "tab").action]({}, cx); // tab: grep
  yield* settle;
  expect(p.mode).toBe("grep");
  togglePicker("grep"); // cmd-shift-f in grep: closes
  expect(host.closed.at(-1)).toBe("o2");
})));

test("the picker opens over most of the window", () => {
  togglePicker("files");
  const spec = host.opened[0];
  expect(spec.width).toBeGreaterThanOrEqual(0.85);
  expect(spec.width).toBeLessThanOrEqual(1);
  expect(spec.height).toBeGreaterThanOrEqual(0.8);
  expect(spec.height).toBeLessThanOrEqual(1);
});

test("the hint bar names every key, the switch's two side by side; each chip carries its key", () => run(Effect.gen(function* () {
  const p = yield* openWith("files", "");
  drawn.length = 0;
  p.render(cx);
  // Hint bar: ↑↓ / ctrl-p ctrl-n pick, pgup pgdn page, enter edit, tab / cmd-shift-f grep, esc close.
  const at = drawn.indexOf("tab");
  expect(drawn.slice(at, at + 4)).toEqual(["tab", "/", "cmd-shift-f", "grep"]);
  for (const k of ["↑↓", "ctrl-p ctrl-n", "pgup pgdn", "enter", "esc"]) expect(drawn).toContain(k);
  // Chips: "files cmd-p", "grep cmd-shift-f".
  expect(drawn.slice(drawn.indexOf("files"), drawn.indexOf("files") + 2)).toEqual(["files", "cmd-p"]);
  expect(drawn.filter((d) => d === "cmd-shift-f").length).toBe(2);
  p.setMode("grep");
  drawn.length = 0;
  p.render(cx);
  const back = drawn.indexOf("tab");
  expect(drawn.slice(back, back + 4)).toEqual(["tab", "/", "cmd-p", "files"]);
  for (const k of ["ctrl-r", "ctrl-t"]) expect(drawn).toContain(k);
})));

test("the opener's note names the open picker, and only that picker's close clears it", () => run(Effect.gen(function* () {
  const p = yield* openWith("files", "");
  expect(host.shared["nocturne.picker-open"]).toEqual({ id: "o1", mode: "files" });
  // A note about another picker stays (a reload's old copy closing late).
  host.shared["nocturne.picker-open"] = { id: "o7", mode: "grep" };
  p.close();
  expect(host.shared["nocturne.picker-open"]).toEqual({ id: "o7", mode: "grep" });
  host.shared["nocturne.picker-open"] = { id: "o1", mode: "files" };
  p.close(); // esc
  expect(host.shared["nocturne.picker-open"]).toBeNull();
})));
