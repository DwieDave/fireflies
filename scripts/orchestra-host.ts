// The orchestra desk's tests, in one place: the machine as it answered at a
// moment of this session's batch (fixtures/orchestra.ts) as the kit's test
// layers (git's probes, df, bin/orchestra and git's log / diff through Exec;
// hc read and send through Hc; the log, reports, settings and the mods folder
// through Files; shared state; the terminals and agents), and a stand-in for
// herdr and gpui (draw-record.ts' recorders) for the desk's view.
// mock.module is process-wide: a test file calls standIn() once, then loads
// the mod with require.

import { mock } from "bun:test";
import { Effect, Layer, Queue } from "effect";
import type { Schema } from "effect";
import { Commands, Notify } from "@fireflies/kit";
import { execTest, filesTest, hcTest, sharedTest, workspaceTest } from "@fireflies/kit/testing";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { layouts, make } from "./draw-record.ts";
import * as F from "./fixtures/orchestra.ts";

type Status = "working" | "blocked" | "done" | "idle";

/** A moment of the batch: its log, each firefly's status, what else the machine holds. */
export interface Moment {
  readonly events: Record<string, unknown>[];
  readonly status: Readonly<Record<string, Status>>;
  readonly labelled?: boolean | "by";
  readonly notes?: unknown[];
  readonly now: string;
  readonly files?: Record<string, string>;
  /** The terminals herdr-core lists, in place of the batch's (an empty machine). */
  readonly terms?: unknown[];
}

export const MAIN: Moment = { events: F.MAIN, status: F.AT_MAIN, now: "09:58", files: { [F.BAR_LOG]: F.BAR_RUNNING } };
export const BLOCKED: Moment = { events: F.BLOCKED, status: F.AT_BLOCKED, now: "10:07", notes: [F.IROH_NOTE] };
export const RED: Moment = { events: F.RED, status: F.AT_RED, now: "10:31" };
export const IDLE: Moment = { events: F.IDLE, status: F.AT_IDLE, now: "12:40" };
export const TIER0: Moment = { events: [], status: F.AT_BLOCKED, labelled: false, now: "10:07", notes: [F.IROH_NOTE] };

/** The mods installed beside the desk (its hand-offs are offered for these). */
export const INSTALLED = ["editor", "git", "markdown", "notifications", "orchestra", "preview"];

/** What the window shows and what the desk did: a test sets and reads these. */
export interface Host {
  props: unknown;
  layout: unknown;
  layoutName: string;
  readonly store: Map<string, Schema.Json>;
  terminals: unknown[];
  focused: unknown;
  readonly opened: Record<string, unknown>[];
  readonly closed: unknown[];
  /** run(name, args): herdr's and the kit's Commands, in one list. */
  readonly runs: [string, unknown][];
  readonly notes: unknown[];
  /** Every program run: its argv (bin/orchestra's appends among them). */
  readonly calls: string[][];
  /** hc's calls (read, send). */
  readonly hc: string[][];
  readonly clip: string[];
  /** What herdr's device() answers (a phone in the touch tests). */
  device: DeviceInfo;
}

export const newHost = (): Host => ({
  props: { overlay: "w1" }, layout: layouts.nocturne, layoutName: "nocturne", store: new Map(), terminals: [], focused: { terminal: "t2d4" },
  opened: [], closed: [], runs: [], notes: [], calls: [], hc: [], clip: [], device: DESKTOP,
});

/** Every status its own colour, so a test can tell whose move a colour says. */
export const theme: Record<string, string> = new Proxy({
  background: "#080808", foreground: "#c6c6c6", accent: "#80a0ff", muted: "#949494", dim: "#5f6d6d", border: "#323437", input: "#323437",
  canvas: "#080808", popover: "#101010", raised: "#181818", selected: "#1c1c1c", hover: "#1c1c1c",
  working: "#a0c060", blocked: "#ff5189", done: "#40a0f0", idle: "#707070", ansi1: "#ff5d5d", ansi2: "#8cc85f", ansi3: "#e3c78a", ansi4: "#80a0ff", ansi5: "#cf87e8", ansi6: "#79dac8",
}, { get: (o: any, k) => o[k] ?? "#808080" });

let looks = 0;

/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
export const use = (host: Host, name: "nocturne" | "main") => {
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
    device: () => host.device,
    settings: () => ({ zoom: 0.9, ui_font_family: "Departure Mono" }),
    window: () => ({ platform: "macos" }),
    shared: (k: string) => (k === "layout" ? host.layoutName : host.store.get(k) ?? null),
    setShared: (k: string, v: any) => { host.store.set(k, v); return null; },
    openOverlay: (spec: any) => { const id = `o${host.opened.length + 1}`; host.opened.push({ ...spec, id }); return id; },
    closeOverlay: (id: unknown) => { host.closed.push(id); return null; },
    run: (name: string, args: unknown) => { host.runs.push([name, args ?? {}]); return null; },
    terminals: () => host.terminals,
    focused: () => host.focused,
    agents: () => [],
    keys: () => [],
    home: () => F.HOME,
    appHome: () => F.APP_HOME,
    notify: (note: unknown) => { host.notes.push(note); return null; },
    exec: () => Promise.resolve({ code: 1, stdout: "", stderr: "" }),
    hc: () => Promise.resolve({ code: 1, stdout: "", stderr: "" }),
  }));
  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), PathBuilder: { fill: make("fill"), stroke: make("stroke") }, Background: { checkerboard: make("checkerboard"), solid: make("solid") } }));
  mock.module("gpui-base", () => ({
    h_flex: make("h_flex"), v_flex: make("v_flex"), Input: { new: make("Input") },
    InputState: { new: () => new FakeInput() },
    ScrollHandle: { new: () => ({ scrolled: [] as number[], scroll_to_item(i: number) { this.scrolled.push(i); } }) },
  }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}

/** A text field's state: its value, its handlers; `submit` is enter in it. */
export class FakeInput {
  text = "";
  focused = 0;
  readonly handlers = new Map<string, (e: unknown, cx: unknown) => void>();
  value() { return this.text; }
  set_value(next: string) { this.text = next; }
  on(event: string, handler: (e: unknown, cx: unknown) => void) { this.handlers.set(event, handler); return true; }
  focus() { this.focused += 1; }
  /** Typed, then enter. */
  submit(text: string, cx: unknown) { this.text = text; this.handlers.get("submit")?.({}, cx); }
}

/** The services as the machine answered at that moment; `host` records what the desk ran. */
export function services(m: Moment, host: Host = newHost()) {
  const terms = m.terms ?? F.terminals({ ...m.status }, m.labelled ?? true, { iroh: F.ms("10:05") });

  host.terminals = terms;

  const exec = execTest((command, args) => {
    host.calls.push([command, ...args]);

    if (command === "sh" && args[1] !== undefined && args[1].startsWith('cd "$1" 2>/dev/null || exit 3\ntop=')) {
      const out = F.GIT[args[3] ?? ""];

      return out === undefined ? { code: 4, stdout: "", stderr: "not a git repository" } : { code: 0, stdout: out, stderr: "" };
    }

    if (command === "sh" && args[1] !== undefined && args[1].startsWith('cd "$1" 2>/dev/null || exit 3\ndef=')) return { code: 0, stdout: F.REPOS[args[3] ?? ""] ?? "", stderr: "" };

    if (command === "df") return { code: 0, stdout: F.DF, stderr: "" };

    if (command === "sh" && args[0]?.endsWith("/bin/orchestra")) return { code: 0, stdout: "", stderr: "" };

    if (command === "git" && args.includes("log")) return { code: 0, stdout: "5d02e9a pane map: three-way split\n", stderr: "" };

    if (command === "git" && args.includes("diff")) return { code: 0, stdout: " src/pane_map.rs | 42 +++++---\n 1 file changed, 30 insertions(+), 12 deletions(-)\n", stderr: "" };

    return { code: 1, stdout: "", stderr: `${command}: not faked` };
  });
  const installed = Object.fromEntries(INSTALLED.map((m) => [`${F.APP_HOME}/mods/${m}/mod.json`, "{}"]));
  const files = filesTest(new Map(Object.entries({
    [F.LOG]: F.logText(m.events), [`${F.APP_HOME}/settings.json`]: F.SETTINGS, "/Volumes/data/coding/fireflies-ios-wt/ios-look-report.md": F.REPORT, ...installed, ...m.files,
  })));
  const shared = sharedTest(host.store);

  if (m.notes !== undefined) host.store.set("notifications.items", m.notes as any);

  const ws = workspaceTest({ terminals: () => terms, agents: () => F.agentsOf(terms) as any });
  const hc = hcTest((args) => {
    host.hc.push([...args]);

    return args[0] === "read" ? { code: 0, stdout: F.IROH_SCREEN, stderr: "" } : { code: 0, stdout: "", stderr: "" };
  });
  const said = Effect.runSync(Queue.unbounded<string>());
  const commands = Layer.succeed(Commands, Commands.of({ run: (name, args) => Effect.sync(() => { host.runs.push([name, args ?? {}]); }), next: Queue.take(said) }));
  const notify = Layer.succeed(Notify, Notify.of({ post: (note) => Effect.sync(() => { host.notes.push(note); }) }));

  return { layer: Layer.mergeAll(exec.layer, files.layer, shared.layer, ws.layer, hc.layer, commands, notify), files, say: (c: string) => Queue.offerUnsafe(said, c) };
}

/** A copy's context: redraws counted, a focus handle, the clipboard, timers that wait (a test reads again by hand). */
export function context(host: Host) {
  const seen = { redraws: 0, focused: 0, stopped: 0 };
  const handle = { focus() { seen.focused += 1; }, is_focused: () => true };
  const cx: any = {
    notify() { seen.redraws += 1; },
    stop_propagation() { seen.stopped += 1; },
    focus_handle: () => handle,
    write_to_clipboard(text: string) { host.clip.push(text); },
    timer: { after: () => ({ cancel() {} }), every: () => ({ cancel() {} }) },
  };

  return { cx, seen };
}

/** Until `done()` holds (the copy's reads are promises): at most a second. */
export async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !done(); i++) await new Promise((r) => setTimeout(r, 2));
}

/** A key as GPUI sends it. */
export const key = (k: string, mods: Record<string, boolean> = {}) => ({
  key: k.length === 1 ? k.toLowerCase() : k, key_char: k.length === 1 ? k : undefined, keystroke: k,
  modifiers: { shift: false, control: false, alt: false, platform: false, function: false, ...mods },
});
