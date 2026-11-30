// The script runner on its runtime (defaults/mods/scripts, docs/effect-mods.md):
// the folder's probe and a probe that can't run, said in the list; a flake's
// evaluation kept, failed or missing; an ended run's output that can't be
// read, said; a "stop?" that expires on the copy's clock; the keyboard taken
// again after the overlay's frame; key commands; the App Management opener's
// failure as a toast; close ending every run. herdr and the deck's services
// are scripts-host.ts' stand-in (mock.module is process-wide: this file runs alone).

import { beforeEach, expect, test } from "bun:test";
import { Effect } from "effect";
import { SCRIPTS, TERMINALS, context, newHost, scriptsServices, standIn, texts, tree, turns, until } from "./scripts-host.ts";

const host = newHost();

standIn(host);

const deck: typeof import("../defaults/mods/scripts/main.ts") = require("../defaults/mods/scripts/main.ts");
const { PROBE }: typeof import("../defaults/mods/scripts/detect.ts") = require("../defaults/mods/scripts/detect.ts");

const NONE = { code: 1, stdout: "", stderr: "" };

/** What the probe prints for a folder with a package.json (and, `flake`, a flake.nix). */
const probed = (flake: boolean) => ({
  code: 0,
  stdout: `\x1els\npackage.json\nbun.lock\n${flake ? "flake.nix\n" : ""}\x1esys\nmac\ndeveloper\nDarwin\narm64\n\x1efile package.json\n{"scripts":{"dev":"vite"}}\n`,
  stderr: "",
});

beforeEach(() => {
  host.store.clear();
  host.runs.length = 0;
  host.closed.length = 0;
  host.opened.length = 0;
  host.notes.length = 0;
  host.hcs.length = 0;
  host.execs.length = 0;
  host.terminals = [];
  host.exec = () => NONE;
  host.hc = () => NONE;
});

/** A deck opened with `props`; its context and services. */
function open(props: unknown) {
  host.props = props;

  const services = scriptsServices(host);

  deck.useServices(services.layer);

  const ctx = context();
  const d = new deck.default();

  d.init(undefined, ctx.cx);

  return { d, ...ctx, ...services };
}

const said = (d: InstanceType<typeof deck.default>) => texts(JSON.parse(JSON.stringify(tree(d.render()))));

test("the probe runs in the folder on its machine; what it finds is listed and kept for the next open", () => {
  host.exec = (command, args) => (command === "sh" && args[1] === PROBE ? probed(false) : NONE);

  const { d } = open({ overlay: "d1", folder: "/src", on: "box" });

  return Effect.runPromise(Effect.gen(function* () {
    yield* until(() => !d.looking);
    expect(host.execs[0]?.slice(0, 2)).toEqual(["sh", "-c"]);
    expect(d.scripts?.map((s) => s.cmd)).toEqual(["bun run dev"]);
    expect(Object.keys(host.store.get("scripts.found") as object)).toEqual(["box:/src"]);
  }));
});

test("a probe that can't run is said in the list, not taken for an empty folder", () => {
  host.exec = () => { throw new Error("sh: no such machine"); };

  const { d } = open({ overlay: "d1", folder: "/src" });

  return Effect.runPromise(Effect.gen(function* () {
    yield* until(() => !d.looking);
    expect(d.failed).toContain("no such machine");
    d.scripts = null;
    expect(said(d).join(" ")).toContain("Couldn't look in /src");
  }));
});

test("a flake: its outputs kept and listed; nix that fails says failed; nix that can't run, missing", () => {
  const show = JSON.stringify({ apps: { "aarch64-darwin": { default: { type: "app" } } } });

  host.exec = (command, args) => (command === "sh" ? probed(true) : command === "nix" && args[0] === "flake" ? { code: 0, stdout: show, stderr: "" } : NONE);

  const ok = open({ overlay: "d1", folder: "/flake" });

  return Effect.runPromise(Effect.gen(function* () {
    yield* until(() => ok.d.scripts?.some((s) => s.cmd === "nix run") === true);
    expect(ok.d.nix).toBe(null);
    expect(Object.keys(host.store.get("scripts.flake") as object)).toEqual([":/flake"]);

    host.store.clear();
    host.exec = (command) => (command === "sh" ? probed(true) : { code: 1, stdout: "", stderr: "error: flake has no outputs" });

    const failed = open({ overlay: "d1", folder: "/flake" });

    yield* until(() => failed.d.nix === "failed");
    expect(failed.d.nix).toBe("failed");

    host.store.clear();
    host.exec = (command) => {
      if (command === "nix") throw new Error("nix: command not found");

      return probed(true);
    };

    const missing = open({ overlay: "d1", folder: "/flake" });

    yield* until(() => missing.d.nix === "missing");
    expect(missing.d.nix).toBe("missing");
  }));
});

test("an ended run's output that can't be read says why; one the core no longer has is gone", () => {
  host.terminals = TERMINALS;
  host.hc = () => { throw new Error("hc: the core isn't answering"); };

  const { d, cx } = open({ overlay: "d1", folder: "/src" });

  d.scripts = SCRIPTS;
  d.render();

  return Effect.runPromise(Effect.gen(function* () {
    d.act("watch", (d.items[1] as any).r, cx);
    yield* until(() => d.output?.lines !== null);
    expect(d.output?.lines).toEqual(["(its output can't be read: hc: the core isn't answering)"]);

    host.hc = () => NONE;
    d.act("watch", (d.items[1] as any).r, cx);
    yield* until(() => d.output?.lines !== null);
    expect(d.output?.lines).toEqual(["(its output is gone)"]);
  }));
});

test("x on a running run asks; the question goes when its time is up, on the copy's clock", () => {
  host.terminals = TERMINALS;

  const { d, cx, advance } = open({ overlay: "d1", folder: "/src" });

  d.scripts = SCRIPTS;
  d.render();
  d.act("stop", (d.items[0] as any).r, cx);
  expect(d.asking).toMatchObject({ what: "stop", address: "w1:t1" });

  return Effect.runPromise(Effect.gen(function* () {
    advance(1000);
    yield* turns;
    expect(d.asking).not.toBe(null);
    // The clock the question compares with is the wall clock: let it pass too.
    d.asking = { ...d.asking!, until: 0 };
    advance(2100);
    yield* until(() => d.asking === null);
    expect(d.asking).toBeNull();
  }));
});

test("over the tab it takes the keyboard again after the frame (60, 250, 600 ms); a pane doesn't", () => {
  const over = open({ overlay: "d1", folder: "/src" });

  expect(over.seen.focused).toBe(1);

  return Effect.runPromise(Effect.gen(function* () {
    for (const ms of [60, 190, 350]) {
      over.advance(ms);
      yield* turns;
    }

    expect(over.seen.focused).toBe(4);

    const pane = open({ folder: "/src", slot: "s1" });

    pane.advance(1000);
    yield* turns;
    expect(pane.seen.focused).toBe(1);
  }));
});

test("key commands: scripts.keys toggles the ? list, scripts.focus takes the keyboard", () => {
  const { d, say, seen } = open({ overlay: "d1", folder: "/src" });

  return Effect.runPromise(Effect.gen(function* () {
    say("scripts.keys");
    yield* until(() => d.help);
    expect(d.help).toBe(true);
    say("scripts.focus");
    yield* until(() => seen.focused > 1);
    expect(seen.focused).toBe(2);
  }));
});

test("the App Management opener that can't run says so in a toast", () => {
  host.terminals = TERMINALS;
  host.exec = (command, args) => {
    if (command === "sh" && args[1] !== PROBE) throw new Error("open: not found");

    return NONE;
  };

  const { d, cx } = open({ overlay: "d1", folder: "/src" });

  d.scripts = SCRIPTS;
  d.render();
  d.output = { r: (d.items[1] as any).r, lines: ["x"], back: 0, grant: true, shown: null, placed: true };

  return Effect.runPromise(Effect.gen(function* () {
    d.onKey({ key: "o", key_char: "o", keystroke: "o", modifiers: { shift: false, control: false, alt: false, platform: false, function: false } } as any, cx, d.items);
    yield* until(() => host.notes.length > 0);
    expect(host.notes).toMatchObject([{ title: "Scripts", level: "error" }]);
    expect(JSON.stringify(host.notes)).toContain("open: not found");
  }));
});

test("close: the strip learns the deck is gone, and every run of the copy ends", () => {
  const { d } = open({ overlay: "d1", folder: "/src" });

  host.store.set("scripts.deck", { id: "d1", beat: 1 });
  expect(d.fx?.running()).toBeGreaterThan(0);

  return Effect.runPromise(Effect.gen(function* () {
    yield* Effect.tryPromise({ try: () => d.close() ?? Promise.reject(new Error("no runtime")), catch: (cause) => new Error(String(cause)) });
    expect(host.store.get("scripts.deck")).toBe(null);
    expect(d.fx?.running()).toBe(0);
  }));
});
