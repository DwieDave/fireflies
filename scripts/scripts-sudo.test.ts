// A nix switch's password window, the whole way: the deck starts the switch
// (scripts/runs.ts start, a job), the tab strip runs the job (nocturne/jobs.ts)
// and watches the run's terminal (nocturne/prompt.ts watchPrompts); sudo's
// prompt on its screen opens the small window, whose bar is the scripts mod
// with { password, name } (scripts/bars.ts passwordBar) over the run's own
// terminal. A fake core stands in for hc: its terminals carry the fields the
// app's terminals() really gives a script run (status null: no agent reports
// one), and a "typed" password is only ever on that fake terminal. No sudo runs.
// mock.module is process-wide: this file runs in its own `bun test`.
import { test, expect, beforeEach } from "bun:test";
import { Effect } from "effect";
import { find, texts, cx as mkcx } from "./dialog-stubs.ts";
import { newHost, scriptsServices, standIn, turns } from "./scripts-host.ts";

const SECRET = "hunter2-not-a-real-password";

const host = newHost();

standIn(host, {}, { gpui: false });

/** The fake core's screens and what was typed into them. */
const fake: { screens: Record<string, string>; typed: [string, string][] } = { screens: {}, typed: [] };

// ---- the fake core: `hc run` makes a terminal, `hc read` shows its screen,
// `hc keys` presses keys in it, `hc kill` / `hc rm` end it.

let next = 0;
function core(a: readonly string[]) {
  const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });

  if (a[0] === "run") {
    const labels: Record<string, string> = {};

    for (let i = 0; i < a.length; i++) if (a[i] === "--label") { const [k, ...v] = a[i + 1].split("="); labels[k] = v.join("="); }

    const address = `t${++next}`;
    const line = a[a.indexOf("--") + 1];
    // As the app's terminals() lists it: core's `hc get` fields, then status as a
    // plain word (null: no agent), program, report and the float marks.
    host.terminals.push({
      address, argv: ["sh", "-c", line], cols: 200, rows: 120, created_ms: Date.now(), cwd: a[a.indexOf("--cwd") + 1] ?? null,
      die_with_parent: false, exit_code: null, finished_ms: null, identity: "ghostty", keep: false, labels, name: null, notify: false,
      parent: null, pid: 4242, reason: null, reported: false, rm: false, screen: "exact", signal: null, state: "live",
      status: null, status_ms: null, template: null, title: "", turn: 0,
      program: { key: "program", name: "sh", icon: null, tint: false, tile: null, color: null, shell: false, agent: false },
      report: null, floating: false, floating_view: null, float_views: null,
    });
    fake.screens[address] = "building\n";

    return ok(JSON.stringify({ address, agent: "sh", state: "live", turn: 0 }));
  }

  if (a[0] === "read") return ok(fake.screens[a[1]] ?? "");

  if (a[0] === "keys") {
    if (a.includes("ctrl+c")) fake.screens[a[1]] = `${fake.screens[a[1]]}^C\n`;

    return ok();
  }

  if (a[0] === "kill" || a[0] === "rm") { host.terminals = host.terminals.filter((t: any) => t.address !== a[1]); return ok(); }

  return { code: 1, stdout: "", stderr: `unknown ${a[0]}` };
}

/** What the person does in the small window: types into the run's own terminal (the app's terminal block). */
function type(address: string, text: string) {
  fake.typed.push([address, text]);

  if (text.endsWith("\n")) fake.screens[address] = `${fake.screens[address]}\nsetting up /etc...\n`;
}

beforeEach(() => {
  host.props = {};
  host.store.clear();
  host.runs.length = 0;
  host.opened.length = 0;
  host.closed.length = 0;
  host.notes.length = 0;
  host.terminals = [];
  host.panes = [];
  host.hcs.length = 0;
  host.hc = core;
  fake.screens = {};
  fake.typed = [];
});

const { start, restart, runs, runArgs }: typeof import("../defaults/mods/scripts/runs.ts") = require("../defaults/mods/scripts/runs.ts");
const { nixScripts, SUDO_PROMPT }: typeof import("../defaults/mods/scripts/nix.ts") = require("../defaults/mods/scripts/nix.ts");
const jobs: typeof import("../defaults/mods/nocturne/jobs.ts") = require("../defaults/mods/nocturne/jobs.ts");
const prompt: typeof import("../defaults/mods/nocturne/prompt.ts") = require("../defaults/mods/nocturne/prompt.ts");
const { default: Deck, useServices }: typeof import("../defaults/mods/scripts/main.ts") = require("../defaults/mods/scripts/main.ts");

useServices(scriptsServices(host).layer);

/** Waits for one of nocturne's promises (the strip isn't on Effect yet), as an effect of the test. */
const settle = <A>(f: () => Promise<A>) => Effect.tryPromise({ try: f, catch: (cause) => new Error(String(cause)) });

const P = SUDO_PROMPT;
const MAC = { host: "homelab", user: "developer", os: "Darwin", arch: "arm64" };
const switchHomelab = () => nixScripts({ darwinConfigurations: { homelab: { type: "unknown" } } }, MAC).find((s: any) => s.name === "switch homelab")!;

/** The deck starts it; the strip runs the job. */
const startSwitch = (folder = "/private/etc/nix-darwin") => Effect.gen(function* () {
  start(switchHomelab(), folder, null);
  yield* settle(() => jobs.runJobs());

  return (host.terminals[host.terminals.length - 1] as any).address as string;
});

/** The small window's bar, as the app draws the scripts mod inside it. */
function bar(spec: any, overlay: string) {
  host.props = { ...spec.layout.children[0].content.props, overlay };
  const d: any = new Deck();
  const c = mkcx();
  d.init({}, c);

  return { d, c, r: d.render() };
}

/** Everything the mods wrote or sent: shared state, hc calls, toasts, overlays, commands. */
const everything = () => JSON.stringify([Object.fromEntries(host.store), host.hcs, host.notes, host.opened, host.runs]);

test("the copy of sudo's prompt matches the one the switch asks with", () => {
  expect(prompt.SUDO_PROMPT).toBe(SUDO_PROMPT);
});

test("a switch started from the deck: its prompt opens the password window over its terminal; enter takes it, the window goes", () => Effect.runPromise(Effect.gen(function* () {
  const t = yield* startSwitch();
  // The run carries what the watch looks for.
  expect((host.terminals as any[])[0].labels).toMatchObject({ "nocturne.script.plan": "darwin-rebuild:homelab", "nocturne.script.admin": "sudo", "nocturne.script.name": "switch homelab" });

  // Still building: nothing opens.
  yield* settle(() => prompt.watchPrompts());
  expect(host.opened).toEqual([]);

  // sudo asks.
  fake.screens[t] = `building\nbuilt /nix/store/x-darwin-system\n${P}`;
  yield* settle(() => prompt.watchPrompts());
  expect(host.opened.length).toBe(1);

  const spec = host.opened[0];
  expect(spec).toMatchObject({ kind: "dialog", modal: true, width: prompt.PROMPT_W, height: prompt.PROMPT_H });
  expect(spec.layout.children[0].content).toEqual({ mod: "scripts", props: { password: t, name: "switch homelab" } });
  // What's typed goes to the run's own terminal, nowhere else.
  expect(spec.layout.children[1].content).toEqual({ terminal: t });

  // Its bar: the run's name, "password", and a cancel.
  const { r } = bar(spec, "ov1");
  expect(texts(r)).toEqual(expect.arrayContaining(["switch homelab", "· password", "cancel"]));
  expect(find(r, "pw-cancel")).toBeDefined();
  // The name and the hint give way in a narrow window; the cancel never does.
  const holding = (text: string) => find(r, "pw-bar")!.nodes.find((n: any) => n?.nodes?.includes(text));
  expect(find(r, "pw-cancel")!.calls.flex_none).toBeDefined();
  expect(holding("switch homelab")!.calls.truncate).toBeDefined();
  // The hint is whole or gone, never cut mid-word: it gives up its room
  // first, and wraps past a zero-wide item onto a line its height hides.
  const hint = find(r, "pw-hint")!;
  expect(hint.calls.flex_wrap).toBeDefined();
  expect(hint.calls.overflow_hidden).toBeDefined();
  expect(hint.calls.flex_shrink[0]).toBeGreaterThan(1);
  expect(hint.calls.h[0]).toBe(hint.nodes[0].calls.h[0]);
  expect(hint.nodes[0].calls.w[0]).toBe(0);
  expect(hint.nodes[1].nodes).toEqual(["enter · ctrl-c"]);
  expect(hint.nodes[1].calls.truncate).toBeUndefined();

  // Typed and enter: sudo takes it, the output moves on, the window closes.
  type(t, `${SECRET}\n`);
  yield* settle(() => prompt.watchPrompts());
  expect(host.closed).toEqual(["ov1"]);
  expect((host.store.get(prompt.PROMPTS) as any)).toEqual({});
  expect(host.opened.length).toBe(1);

  // The password was only ever on the terminal: no shared record, hc call, toast, prop or command holds it.
  expect(fake.typed).toEqual([[t, `${SECRET}\n`]]);
  expect(everything()).not.toContain(SECRET);
  expect(host.hcs.filter((a: readonly string[]) => a[0] === "send" || a[0] === "keys")).toEqual([]);
})));

test("the window opens whether the runner is open as a window, as a pane, or closed", () => Effect.runPromise(Effect.gen(function* () {
  for (const runner of ["window", "pane", "closed"]) {
    host.store.clear();
    host.opened.length = 0;
    host.closed.length = 0;
    host.terminals = [];
    host.panes = [];
    fake.screens = {};

    if (runner === "window") host.store.set("scripts.deck", { id: "deck1", beat: Date.now() });

    if (runner === "pane") host.panes = [{ pane: "p2", mod: "scripts", props: { folder: "/private/etc/nix-darwin", slot: "s1" } }];

    const t = yield* startSwitch();
    fake.screens[t] = P;
    yield* settle(() => prompt.watchPrompts());
    expect([runner, host.opened.length]).toEqual([runner, 1]);
    expect(host.opened[0].layout.children[1].content).toEqual({ terminal: t });
  }
})));

test("cancel presses ctrl-c in the run and closes the window; it stays closed while the run ends", () => Effect.runPromise(Effect.gen(function* () {
  const t = yield* startSwitch();
  fake.screens[t] = P;
  yield* settle(() => prompt.watchPrompts());

  const { r, c } = bar(host.opened[0], "ov1");
  find(r, "pw-cancel")!.calls.on_click[0]({}, c);
  yield* turns;
  expect(host.hcs).toContainEqual(["keys", t, "ctrl+c"]);
  expect(host.closed).toEqual(["ov1"]);
  expect((host.store.get(prompt.PROMPTS) as any)).toEqual({ [t]: { closed: true } });

  // The prompt still on screen until ctrl-c lands: nothing opens again.
  fake.screens[t] = P;
  yield* settle(() => prompt.watchPrompts());
  expect(host.opened.length).toBe(1);

  // The run ends: its record goes.
  (host.terminals as any[]) = [];
  yield* settle(() => prompt.watchPrompts());
  expect((host.store.get(prompt.PROMPTS) as any)).toEqual({});
})));

test("a wrong password: sudo asks again and the window stays (or comes back) until one is taken", () => Effect.runPromise(Effect.gen(function* () {
  const t = yield* startSwitch();
  fake.screens[t] = P;
  yield* settle(() => prompt.watchPrompts());
  type(t, "wrong\n");
  fake.screens[t] = `${P}\nSorry, try again.\n`;
  yield* settle(() => prompt.watchPrompts());
  fake.screens[t] = `${P}\nSorry, try again.\n${P}`;
  yield* settle(() => prompt.watchPrompts());
  expect(host.opened.length).toBe(1);
  expect(host.closed).toEqual([]);

  // Had it closed between tries (output moved on, then sudo asked again), it comes back.
  fake.screens[t] = "checking...\n";
  yield* settle(() => prompt.watchPrompts());
  expect(host.closed).toEqual(["ov1"]);
  fake.screens[t] = `checking...\n${P}`;
  yield* settle(() => prompt.watchPrompts());
  expect(host.opened.length).toBe(2);
  expect(host.opened[1].layout.children[1].content).toEqual({ terminal: t });
})));

test("two switches asking at once get a window each, over their own terminals", () => Effect.runPromise(Effect.gen(function* () {
  const a = yield* startSwitch("/private/etc/nix-darwin");
  const b = yield* startSwitch("/srv/homelab");
  fake.screens[a] = P;
  fake.screens[b] = P;
  yield* settle(() => prompt.watchPrompts());
  expect(host.opened.map((s: any) => s.layout.children[1].content.terminal)).toEqual([a, b]);
  expect((host.store.get(prompt.PROMPTS) as any)).toEqual({ [a]: { id: "ov1" }, [b]: { id: "ov2" } });

  type(b, `${SECRET}\n`);
  yield* settle(() => prompt.watchPrompts());
  expect(host.closed).toEqual(["ov2"]);
  expect((host.store.get(prompt.PROMPTS) as any)).toEqual({ [a]: { id: "ov1" } });
})));

test("again: an ended switch started once more asks through the window again", () => Effect.runPromise(Effect.gen(function* () {
  const t = yield* startSwitch();
  const run = runs((host.terminals as any[])).find((r: any) => r.address === t)!;
  expect(run.plan).toBe("darwin-rebuild:homelab");

  restart({ ...run, live: false });
  yield* settle(() => jobs.runJobs());
  const again = (host.terminals as any[])[(host.terminals as any[]).length - 1];
  expect(again.address).not.toBe(t);
  expect(again.labels["nocturne.script.plan"]).toBe("darwin-rebuild:homelab");
  // The same `hc run` as the first start: sudo's prompt and the plan's labels.
  const ran = host.hcs.filter((a: readonly string[]) => a[0] === "run");
  expect(ran.length).toBe(2);
  expect(ran[1]).toEqual(ran[0]);
  expect(ran[1]).toEqual(runArgs(switchHomelab(), "/private/etc/nix-darwin", null));

  fake.screens[again.address] = P;
  yield* settle(() => prompt.watchPrompts());
  expect(host.opened.at(-1).layout.children[1].content).toEqual({ terminal: again.address });
})));

test("a run already floating (he's watching it) gets no window: he types there", () => Effect.runPromise(Effect.gen(function* () {
  const t = yield* startSwitch();
  (host.terminals as any[])[0].floating = true;
  (host.terminals as any[])[0].floating_view = 0;
  fake.screens[t] = P;
  yield* settle(() => prompt.watchPrompts());
  expect(host.opened).toEqual([]);
})));
