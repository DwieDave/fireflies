// The equalize-panes popup's draw and key tests, in one place:
// - the one stand-in for herdr: what the popup reads in a render (theme,
//   props, layout, keys) and the overlay it closes;
// - its services from @fireflies/kit/testing (the panes a test sets, the
//   commands it ran), given to the mod with useServices.
// mock.module is process-wide: a test file calls standIn() once, then loads
// the mod with require.

import { mock } from "bun:test";
import { Layer } from "effect";
import { commandsTest, workspaceTest } from "@fireflies/kit/testing";
import { layouts, make, theme } from "./draw-record.ts";

export { byId, handler, make, texts, tree } from "./draw-record.ts";

/** What the window shows and what the popup did there: a test sets and reads these. */
export interface Host {
  props: unknown;
  layout: unknown;
  layoutName: string;
  panes: unknown[];
  keys: unknown[];
  readonly closed: string[];
  /** run(name, args) through herdr (integrate's popup ran its command so). */
  readonly ran: [string, unknown][];
}

export const newHost = (): Host => ({ props: null, layout: layouts.nocturne, layoutName: "nocturne", panes: [], keys: [], closed: [], ran: [] });

let looks = 0;

/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
export const use = (host: Host, name: string) => {
  looks += 1;
  host.layout = layouts[name];
  host.layoutName = `${name}-${looks}`;
};

/** herdr, gpui-kit and gpui-base as stand-ins over `host` (once per test file). */
export function standIn(host: Host) {
  mock.module("herdr", () => ({
    theme: () => theme,
    props: () => host.props,
    layout: () => host.layout,
    settings: () => ({ zoom: 0.9, ui_font_family: "Departure Mono" }),
    window: () => ({ platform: "macos" }),
    shared: (k: string) => (k === "layout" ? host.layoutName : null),
    keys: () => host.keys,
    panes: () => host.panes,
    closeOverlay: (id: string) => { host.closed.push(id); return null; },
    run: (name: string, args: unknown) => { host.ran.push([name, args]); return null; },
    notify: () => null,
  }));
  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), PathBuilder: { fill: make("path") }, Background: { checkerboard: (c: string, px: number) => ({ checker: c, px }) } }));
  mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex") }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}

/** The popup's services: the panes `host` shows, the commands it runs recorded. */
export function equalizeServices(host: Host) {
  const commands = commandsTest();
  const layer = Layer.mergeAll(commands.layer, workspaceTest({ panes: () => host.panes as any }).layer);

  return { layer, commands };
}

/** A copy's context: redraws counted, a focus handle that says when it took the keyboard. */
export function context() {
  const seen = { redraws: 0, focused: 0, stopped: 0 };
  const cx: any = {
    notify() { seen.redraws += 1; },
    stop_propagation() { seen.stopped += 1; },
    focus_handle: () => ({ focus() { seen.focused += 1; } }),
  };

  return { cx, seen };
}

/** A tab of three panes (p1 p2 side by side, p3 below) and another tab's; p2 has the keyboard. */
export const PANES = [
  { pane: "p1", tab: "t1", focused: false, mod: null },
  { pane: "p2", tab: "t1", focused: true, mod: null },
  { pane: "p3", tab: "t1", focused: false, mod: null },
  { pane: "p9", tab: "t2", focused: false, mod: null },
];

export const KEYS = [{ section: "layout:nocturne", keys: "cmd-alt-e", action: "pane.equalize:all" }, { section: "terminal", keys: "ctrl-r", action: "pane.equalize:row" }];
