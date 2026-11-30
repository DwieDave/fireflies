// The dialog mods' stand-in (menu, confirm, prompt, toast, help): one for
// the five, as they read the same few things of herdr. herdr, gpui-kit and
// gpui-base recorded (scripts/draw-record.ts), the window a test sets
// (props, keys, spaces, panes, terminals, the device) and what a dialog did
// there (the commands it ran, the overlays it closed and opened).
// mock.module is process-wide: a test file calls standIn() once, then loads
// the mods with require.

import { mock } from "bun:test";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { layouts, make, theme } from "./draw-record.ts";

export { byId, callOf, handler, idOf, kids, make, texts, tree } from "./draw-record.ts";
export type { Rec } from "./draw-record.ts";

/** What the window shows and what a dialog did there: a test sets and reads these. */
export interface Host {
  props: unknown;
  layout: unknown;
  layoutName: string;
  device: DeviceInfo;
  keys: unknown[];
  commands: unknown[];
  spaces: unknown[];
  panes: unknown[];
  terminals: unknown[];
  readonly closed: unknown[];
  readonly opened: unknown[];
  readonly ran: [string, unknown][];
}

export const newHost = (): Host => ({
  props: null, layout: layouts.nocturne, layoutName: "nocturne", device: DESKTOP,
  keys: [], commands: [], spaces: [], panes: [], terminals: [], closed: [], opened: [], ran: [],
});

let looks = 0;

/** Draws from here on in `name`'s look on `device` (a new layout name: the look library reads it again). */
export const use = (host: Host, name: string, device: DeviceInfo = DESKTOP) => {
  looks += 1;
  host.layout = layouts[name];
  host.layoutName = `${name}-${looks}`;
  host.device = device;
};

/** gpui-base's text field: its value and the handlers a dialog gave it. */
export class InputState {
  text: string;
  focused = 0;
  readonly handlers = new Map<string, (...a: unknown[]) => unknown>();
  constructor(o: { value?: string } = {}) { this.text = o.value ?? ""; }
  static new(o?: { value?: string; placeholder?: string }) { return new InputState(o); }
  on(ev: string, f: (...a: unknown[]) => unknown) { this.handlers.set(ev, f); }
  focus() { this.focused += 1; }
  value() { return this.text; }
  set_value(v: string) { this.text = v; }
  set_selected_range() {}
  /** Types `v` as a person would: the value and its change. */
  type(v: string, cx: unknown) { this.text = v; this.handlers.get("change")?.({}, cx); }
}

/** herdr, gpui-kit and gpui-base as stand-ins over `host` (once per test file). */
export function standIn(host: Host) {
  mock.module("herdr", () => ({
    theme: () => theme,
    props: () => host.props,
    layout: () => host.layout,
    settings: () => ({ zoom: 0.9, ui_font_family: "Departure Mono" }),
    window: () => ({ platform: "macos" }),
    shared: (k: string) => (k === "layout" ? host.layoutName : null),
    device: () => host.device,
    keys: () => host.keys,
    commands: () => host.commands,
    spaces: () => host.spaces,
    panes: () => host.panes,
    terminals: () => host.terminals,
    home: () => "/Users/dev",
    exec: () => new Promise(() => {}),
    pickFolder: () => new Promise(() => {}),
    closeOverlay: (id: unknown) => { host.closed.push(id); return null; },
    openOverlay: (spec: unknown) => { host.opened.push(spec); return "ov-opened"; },
    run: (name: string, args: unknown) => { host.ran.push([name, args]); return null; },
    notify: () => null,
  }));
  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), image: make("image"), PathBuilder: { fill: make("path") }, Background: { checkerboard: (c: string, px: number) => ({ checker: c, px }) } }));
  mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex"), InputState, Input: { new: () => make("Input")() } }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}

/** A context: redraws, stops, spawns and timers counted; the clipboard kept. */
export function context() {
  const seen = { redraws: 0, stopped: 0, spawned: 0, focused: 0, clipboard: null as string | null, timers: [] as [number, (cx: unknown) => void][] };
  const cx: any = {
    notify() { seen.redraws += 1; },
    stop_propagation() { seen.stopped += 1; },
    focus_handle: () => ({ focus() { seen.focused += 1; } }),
    spawn() { seen.spawned += 1; },
    timer: { after(ms: number, f: (cx: unknown) => void) { seen.timers.push([ms, f]); } },
    write_to_clipboard(s: string) { seen.clipboard = s; },
  };

  return { cx, seen };
}

/** A key event as gpui gives it. */
export const key = (name: string) => ({ key: name, keystroke: name, key_char: name.length === 1 ? name : null, modifiers: { shift: false, control: false, alt: false, platform: false } });

// ---- the window the dialogs are opened over

/** Two spaces (one on a machine), their tabs, three panes (two in t1), terminals with a kept sub-agent. */
export const SPACES = [
  { id: "s1", name: "fireflies", machine: null, folder: "/Users/dev/fireflies", attached: true, tabs: [{ id: "t1", name: "code" }, { id: "t2", name: "logs" }] },
  { id: "s2", name: "box", machine: "box", folder: "/srv", attached: false, tabs: [{ id: "t3", name: "shell" }, { id: "t4", name: "done", settled: true }] },
];

export const PANES = [
  { pane: "p1", tab: "t1", cwd: "/Users/dev/fireflies", parked: false },
  { pane: "p2", tab: "t1", cwd: "/Users/dev/fireflies/src", parked: false },
  { pane: "p3", tab: "t2", cwd: "/Users/dev", parked: false },
];

export const TERMINALS = [
  { address: "w1:p1", name: "claude", labels: {} },
  { address: "w1:p2", name: "reviewer", parent: "w1:p1", labels: { "herdr.right-click": "program" } },
];

export const KEYS = [
  { section: "global", keys: "cmd-t", action: "tab.new" },
  { section: "global", keys: "cmd-shift-d", action: "pane.split:down" },
  { section: "global", keys: "cmd-w", action: "pane.close" },
  { section: "global", keys: "prefix ?", action: "app.help" },
  { section: "terminal", keys: "ctrl-l", action: "send:clear" },
  { section: "global", keys: "cmd-1", action: "space.focus:1" },
  { section: "global", keys: "cmd-shift-a", action: "agent.next" },
];

export const COMMANDS = [
  { name: "tab.new", about: "Opens a new tab in the space. Takes a space." },
  { name: "pane.split", about: "Splits a pane: right or down." },
  { name: "app.help", about: "Shows the keybinds" },
];

/** Sets the window the dialogs open over. */
export function seat(host: Host) {
  host.spaces = SPACES;
  host.panes = PANES;
  host.terminals = TERMINALS;
  host.keys = KEYS;
  host.commands = COMMANDS;
}
