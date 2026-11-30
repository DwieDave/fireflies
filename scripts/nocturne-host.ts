// Nocturne's tests, in one place: the one stand-in for herdr (plain values a
// test sets, sync reads, every call counted), recording stand-ins for gpui
// (every element's calls, filed by id), and a view context whose timers never
// fire on their own. A test mocks the modules with them before it imports
// nocturne (mock.module is process-wide: such a file runs alone):
//
//   const host = newHost();
//   mock.module("herdr", () => nocturneHerdr(host));
//   mock.module("gpui-kit", () => gpuiKit(host));
//   mock.module("gpui-base", () => gpuiBase(host));
//   const { default: Sky } = await import("../defaults/mods/nocturne/sky.ts");

/** What the herdr stand-in answers, each field read when asked: a test sets the ones it needs. */
export interface Host {
  shared: Record<string, unknown>;
  props: unknown;
  spaces: unknown[];
  panes: unknown[];
  agents: unknown[];
  terminals: unknown[];
  machines: unknown[];
  focused: unknown;
  layout: unknown;
  zoom: number;
  platform: string;
  /** Every run(name, args) and overlay opened. */
  readonly commands: [string, unknown][];
  readonly opened: unknown[];
  /** How often each herdr function was called (a draw's cost), and each shared key read. */
  readonly calls: Record<string, number>;
  readonly reads: Record<string, number>;
  /** Elements drawn, by their id(). */
  byId: Record<string, Drawn>;
}

/** A drawn element: its calls (name, arguments) and its children. */
export interface Drawn {
  readonly kind: string;
  readonly calls: [string, unknown[]][];
  readonly kids: unknown[];
}

export const newHost = (): Host => ({
  shared: {}, props: null, spaces: [], panes: [], agents: [], terminals: [], machines: [{ name: null, layout: "ready" }], focused: null,
  layout: { id: "sidebar", type: "block", content: { mod: "nocturne", props: { role: "sky" } } }, zoom: 0.9, platform: "macos",
  commands: [], opened: [], calls: {}, reads: {}, byId: {},
});

/** A promise that never settles: what an app call a test doesn't answer leaves pending (nextCommand, exec). */
const pending = <A>(): Promise<A> => Promise.race<A>([]);

/** The herdr stand-in over `host` (mock.module("herdr", () => nocturneHerdr(host))). */
export function nocturneHerdr(host: Host): Record<string, (...a: any[]) => unknown> {
  const theme = new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : `#${String(k)}`) });
  const fns: Record<string, (...a: any[]) => unknown> = {
    agents: () => host.agents, spaces: () => host.spaces, panes: () => host.panes, terminals: () => host.terminals, machines: () => host.machines,
    focused: () => host.focused, layout: () => host.layout, layouts: () => ["nocturne"], props: () => host.props,
    shared: (k: string) => { host.reads[k] = (host.reads[k] ?? 0) + 1; return host.shared[k] ?? null; }, setShared: (k: string, v: unknown) => { host.shared[k] = v; },
    settings: () => ({ zoom: host.zoom }), window: () => ({ platform: host.platform, active: true }), theme: () => theme,
    home: () => "/home/a", appHome: () => "/home/a/.config/fireflies/app", keys: () => [], commands: () => [],
    run: (name: string, args: unknown) => { host.commands.push([name, args]); return null; },
    openOverlay: (spec: unknown) => { host.opened.push(spec); return `o${host.opened.length}`; }, closeOverlay: () => {},
    setAgentOrder: () => {}, notify: () => {}, presentUpdateNotes: () => {},
    updates: () => ({ app: { version: "1.0.0", ready: null }, core: { version: "0.1.5", ready: null, managed: null, error: null, updating: false }, checks: true, notes: [] }),
    nextCommand: () => pending(), exec: () => pending(), hc: () => pending(), knownAgents: () => pending(), pickFolder: () => pending(),
    readTextFile: () => pending(), writeTextFile: () => pending(), watchFolder: () => pending(),
  };

  return Object.fromEntries(Object.entries(fns).map(([k, f]) => [k, (...a: any[]) => { host.calls[k] = (host.calls[k] ?? 0) + 1; return f(...a); }]));
}

/** A recording element (filed under host.byId by its id()). */
function drawn(host: Host, kind: string): any {
  const d: Drawn = { kind, calls: [], kids: [] };
  const p: any = new Proxy(d, {
    get: (_t, k) => {
      if (k === "calls" || k === "kids" || k === "kind") return d[k];
      if (k === "then") return undefined;

      return (...a: unknown[]) => {
        d.calls.push([String(k), a]);
        if (k === "id" && typeof a[0] === "string") host.byId[a[0]] = p;
        if (k === "when") return a[0] === true || (a[0] !== false && a[0] != null && a[0] !== 0 && a[0] !== "") ? ((a[1] as (x: unknown) => unknown)(p) ?? p) : p;
        if (k === "map") return (a[0] as (x: unknown) => unknown)(p);
        if (k === "child") d.kids.push(a[0]);
        if (k === "children") d.kids.push(...[a[0] ?? []].flat());

        return p;
      };
    },
  });

  return p;
}

export const gpuiKit = (host: Host) => ({
  View: class {}, div: () => drawn(host, "div"), svg: () => drawn(host, "svg"), image: () => drawn(host, "image"),
  PathBuilder: { fill: () => drawn(host, "path") }, Background: { checkerboard: () => drawn(host, "checker") },
});

class Input { v = ""; on() { return true; } value() { return this.v; } set_value(v: string) { this.v = v; } focus() {} set_selected_range() {} }

export const gpuiBase = (host: Host) => ({
  h_flex: () => drawn(host, "h_flex"), v_flex: () => drawn(host, "v_flex"), v_virtual_list: () => drawn(host, "list"), Scrollbar: { new: () => drawn(host, "scrollbar") },
  InputState: { new: () => new Input() }, Input: { new: () => drawn(host, "input") },
  ScrollHandle: { new: () => ({ scroll_to_item() {} }) }, VirtualListScrollHandle: { new: () => ({ scroll_to_item() {} }) },
});

/** A view's context: notify counted, timers that never fire by themselves (a test that needs one fires it). */
export function viewContext(): any {
  const cx: any = {
    notified: 0, notify() { cx.notified++; }, stop_propagation() {}, spawn: () => {}, bind_keys() {}, write_to_clipboard() {},
    focus_handle: () => ({ focus() {}, is_focused: () => false }), new: () => ({ set_props() {} }),
    timer: { every: () => ({ cancel() {} }), after: () => ({ cancel() {} }) },
  };

  return cx;
}

/** The fireflies' lanes drawn (their ids, lane-<address>). */
export const lanes = (host: Host): string[] => Object.keys(host.byId).filter((k) => k.startsWith("lane-"));

/** Every element under one, itself first. */
export const all = (el: any): any[] => (el != null && typeof el === "object" && Array.isArray(el.calls) ? [el, ...el.kids.flatMap(all)] : []);

/** The words drawn under an element. */
export const words = (el: any): string[] => all(el).flatMap((e: any) => e.kids.filter((k: unknown) => typeof k === "string"));
