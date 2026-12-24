// The script runner's runs (defaults/mods/scripts/runs.ts): the labeled
// terminals, their words and tones, the hc argv of a start, and the strip's
// side (nocturne's jobs.ts and prompt.ts) taking the deck's jobs. herdr and
// the deck's services are scripts-host.ts' stand-in (mock.module is
// process-wide: this file runs alone).
import { test, expect } from "bun:test";
import { Effect, Layer } from "effect";
import { hcTest } from "@fireflies/kit/testing";
import type { ScriptsApp } from "../defaults/mods/scripts/fx.ts";
import { newHost, scriptsServices, standIn, turns } from "./scripts-host.ts";

const host = newHost();

standIn(host);

const { runs, word, tone, elapsed, runArgs, LABEL, start, stop, dismiss, restart, JOBS, withEnded }: typeof import("../defaults/mods/scripts/runs.ts") = require("../defaults/mods/scripts/runs.ts");
const { detect, parseProbe }: typeof import("../defaults/mods/scripts/detect.ts") = require("../defaults/mods/scripts/detect.ts");
const jobs: typeof import("../defaults/mods/nocturne/jobs.ts") = require("../defaults/mods/nocturne/jobs.ts");
const prompt: typeof import("../defaults/mods/nocturne/prompt.ts") = require("../defaults/mods/nocturne/prompt.ts");
const deck: typeof import("../defaults/mods/scripts/main.ts") = require("../defaults/mods/scripts/main.ts");

deck.useServices(scriptsServices(host).layer);

/** One of the strip's steps (nocturne's jobs.ts and prompt.ts, effects), on this file's services. */
const strip = <A, E>(step: Effect.Effect<A, E, ScriptsApp>) => Effect.provide(step, scriptsServices(host).layer);

const ok = () => ({ code: 0, stdout: '{"address":"t9"}', stderr: "" });

const reset = () => {
  host.store.clear();
  host.hcs.length = 0;
  host.runs.length = 0;
  host.notes.length = 0;
  host.terminals = [];
  host.opened.length = 0;
  host.closed.length = 0;
  host.hc = ok;
};

const term = (address: string, labels: Record<string, string>, more: Record<string, unknown> = {}) => ({ address, labels, state: "live", created_ms: 1000, ...more });
const lab = (id: string) => ({ [LABEL]: id, [`${LABEL}.name`]: id, [`${LABEL}.runner`]: "bun", [`${LABEL}.cmd`]: `bun run ${id}`, [`${LABEL}.folder`]: "/repo" });

test("runs are the labeled terminals, running first, newest first", () => {
  const all = [
    term("t1", lab("build"), { state: "finished", exit_code: 0, reason: "exited", finished_ms: 3000 }),
    term("t2", {}),
    term("t3", lab("dev"), { created_ms: 2000 }),
    term("vps/t4", lab("watch"), { created_ms: 5000 }),
  ];
  const r = runs(all);
  expect(r.map((x: any) => x.address)).toEqual(["vps/t4", "t3", "t1"]);
  expect(r[0].on).toBe("vps");
  expect(r[1].on).toBe(null);
  expect(r[2]).toMatchObject({ name: "build", runner: "bun", cmd: "bun run build", folder: "/repo", live: false, code: 0, word: "ok" });
});

test("words and tones", () => {
  expect(word(true, null, null)).toBe("running");
  expect(word(false, 0, "exited")).toBe("ok");
  expect(word(false, 101, "exited")).toBe("exit 101");
  expect(word(false, null, "killed")).toBe("stopped");
  expect(tone({ live: false, reason: "killed", code: 137 })).toBe("stopped");
  expect(tone({ live: false, reason: "exited", code: 2 })).toBe("failed");
});

test("elapsed counts to now while running, to the end once finished", () => {
  expect(elapsed({ live: true, started: 0 }, 7000)).toBe("0:07");
  expect(elapsed({ live: true, started: 0 }, 724000)).toBe("12:04");
  expect(elapsed({ live: false, started: 0, ended: 3723000 }, 9e9)).toBe("1:02:03");
});

test("hc run gets one shell line, the folder, the machine and the labels", () => {
  const a = runArgs({ id: "justfile#test", name: "test", runner: "just", cmd: "just test" }, "/repo", "vps");
  expect(a.slice(0, 5)).toEqual(["run", "--bg", "--no-parent", "--no-notify", "--json"]);
  expect(a).toContain("--on");
  expect(a[a.indexOf("--cwd") + 1]).toBe("/repo");
  expect(a.slice(-2)).toEqual(["--", "just test"]);
  expect(a).toContain(`${LABEL}.cmd=just test`);
  expect(runArgs({ id: "x", name: "x", runner: "go", cmd: "go run ." }, null, null)).not.toContain("--cwd");
});

test("ended runs the strip kept come back when the core no longer lists them", () => Effect.runPromise(Effect.gen(function* () {
  const kept = { t1: term("t1", lab("build"), { state: "finished", exit_code: 2, reason: "exited" }), t3: term("t3", lab("old"), { state: "finished" }) };
  const all = [term("t3", lab("dev"))];
  expect(withEnded(all, new Map(Object.entries(kept))).map((t: any) => t.address)).toEqual(["t3", "t1"]);
  expect(runs(withEnded(all, new Map(Object.entries(kept)))).find((r: any) => r.address === "t1").word).toBe("exit 2");
})));

test("an admin run cancelled at its password prompt reads cancelled; elsewhere 130 is just an exit", () => {
  expect(word(false, 130, "exited", "sudo")).toBe("cancelled");
  expect(word(false, 130, "exited", "osascript")).toBe("cancelled");
  expect(word(false, 130, "exited", null)).toBe("exit 130");
  const a = runArgs({ id: "nix-darwin#switch h", name: "switch h", runner: "nix", cmd: "darwin-rebuild switch --flake '.#h'", admin: "sudo", plan: "darwin-rebuild:h" }, "/etc/nix-darwin", null);
  expect(a).toContain(`${LABEL}.admin=sudo`);
  expect(a).toContain(`${LABEL}.plan=darwin-rebuild:h`);
  expect(a).toContain(`${LABEL}.cmd=darwin-rebuild switch --flake '.#h'`);
  expect(a[a.length - 1]).toContain("sudo -p");
  expect(a[a.length - 1]).not.toContain("osascript");
});

// The bug: the deck closes right after a pick, and work in its own tasks went
// with it, so `hc run` was never called. Now the deck only queues; the strip runs.
test("a pick runs hc run even though the deck is gone", () => Effect.runPromise(Effect.gen(function* () {
  reset();
  const s = { id: "justfile#test", name: "test", runner: "just", cmd: "just test" };
  start(s, "/repo", null);          // the deck's go()
  // ...the deck closes here; nothing of it runs any more.
  expect(host.hcs).toEqual([]);
  expect((host.store.get(JOBS) as any[]).length).toBe(1);
  yield* strip(jobs.runJobs);             // the strip, on its next render
  expect(host.hcs).toEqual([runArgs(s, "/repo", null)]);
  expect(host.store.get(JOBS)).toEqual([]);
  expect(Object.keys(host.store.get("scripts.track") as object)).toEqual(["t9"]);
  expect(host.runs).toEqual([]);
})));

test("shift-enter also floats the new run", () => Effect.runPromise(Effect.gen(function* () {
  reset();
  start({ id: "x", name: "dev", runner: "bun", cmd: "bun run dev" }, "/repo", null, true);
  yield* strip(jobs.runJobs);
  expect(host.runs).toEqual([["terminal.peek", { terminal: "t9", float: true }]]);
})));

test("restart, stop and dismiss go through the strip too, in order", () => Effect.runPromise(Effect.gen(function* () {
  reset();
  const r = { address: "t3", id: "x", name: "dev", runner: "bun", cmd: "bun run dev", folder: "/repo", on: null, live: true, admin: null };
  host.store.set("scripts.ended", { t4: { address: "t4" } });
  host.store.set("scripts.track", { t3: 1, t4: 1 });
  restart(r);
  stop({ ...r, address: "t5" });
  dismiss({ ...r, address: "t4", live: false });
  // Dismissing forgets what the strip kept at once.
  expect(host.store.get("scripts.ended")).toEqual({});
  expect(host.hcs).toEqual([]);
  yield* strip(jobs.runJobs);
  expect(host.hcs.map((a) => a.slice(0, 2))).toEqual([["kill", "t3"], ["rm", "t3"], ["run", "--bg"], ["kill", "t5"], ["rm", "t4"]]);
})));

test("a start that fails says why in a toast", () => Effect.runPromise(Effect.gen(function* () {
  reset();
  host.hc = (a) => (a[0] === "run" ? { code: 1, stdout: "", stderr: "error: no such folder\n" } : { code: 0, stdout: "", stderr: "" });
  start({ id: "x", name: "build", runner: "cargo", cmd: "cargo build" }, "/gone", null);
  yield* strip(jobs.runJobs);
  expect(host.notes).toEqual([{ title: "couldn't start build", body: "error: no such folder", level: "error" }]);
})));

test("a start that fails without a word names the core's command", () => Effect.runPromise(Effect.gen(function* () {
  reset();
  for (const command of ["hc", "ffc"] as const) {
    host.notes.length = 0;
    start({ id: "x", name: "build", runner: "cargo", cmd: "cargo build" }, "/gone", null);
    yield* Effect.provide(jobs.runJobs, Layer.merge(scriptsServices(host).layer, hcTest(() => ({ code: 1, stdout: "", stderr: "" }), command).layer));
    expect(host.notes).toEqual([{ title: "couldn't start build", body: `${command} run failed`, level: "error" }]);
  }
})));

test("jobs run once, even asked twice at once; stale ones are dropped", () => Effect.runPromise(Effect.gen(function* () {
  reset();
  start({ id: "x", name: "a", runner: "just", cmd: "just a" }, "/repo", null);
  yield* Effect.all([strip(jobs.runJobs), strip(jobs.runJobs)], { concurrency: "unbounded" });
  expect(host.hcs.length).toBe(1);
  host.store.set(JOBS, [{ at: Date.now() - 3600000, name: "old", steps: [{ hc: ["run", "old"], start: true }] }]);
  yield* strip(jobs.runJobs);
  expect(host.hcs.length).toBe(1);
  expect(jobs.pendingJobs()).toBe(false);
})));

test("hc run's argv never holds a NUL or a newline (hc refuses a NUL)", () => Effect.runPromise(Effect.gen(function* () {
  const found = detect(parseProbe("\u001els\njustfile\n\u001efile justfile\ntest:\n  x\n"));
  const a = runArgs({ ...found[0], id: "old\u0000id", cmd: "a\nb" }, "/repo", null);
  for (const w of a.slice(0, -1)) expect(/[\u0000\n]/.test(w)).toBe(false);
  expect(found[0].id).toBe("justfile#test");
})));

// ---- a switch's sudo prompt in a small window (../nocturne/prompt.js)

const P = prompt.SUDO_PROMPT;
const sw = (address: string, more: Record<string, unknown> = {}) =>
  term(address, { ...lab("switch homelab"), [`${LABEL}.name`]: "switch homelab", [`${LABEL}.plan`]: "darwin-rebuild:homelab", [`${LABEL}.admin`]: "sudo" }, { floating: false, ...more });
const screens = (by: Record<string, string>) => { host.hc = (a) => (a[0] === "read" ? { code: 0, stdout: by[a[1]] ?? "", stderr: "" } : { code: 0, stdout: "", stderr: "" }); };

test("the prompt is its screen's last line, or sudo's try-again before it asks again", () => {
  expect(prompt.asking(`building...\nbuilt /nix/store/x\n${P}\n\n\n`)).toBe(true);
  expect(prompt.asking(`${P}\nSorry, try again.\n`)).toBe(true);
  expect(prompt.asking(`${P}\nsetting up /etc...\n`)).toBe(false);
  expect(prompt.asking("building...\n")).toBe(false);
  // Touch ID asks in its own dialog: no prompt line, no window.
  expect(prompt.asking("built /nix/store/x\n")).toBe(false);
  expect(prompt.asking(null)).toBe(false);
});

test("a prompt opens one small window over the run's terminal, and output past it closes it", () => Effect.runPromise(Effect.gen(function* () {
  reset();
  host.terminals = [sw("t5")];
  screens({ t5: `built /nix/store/x\n${P}` });
  yield* strip(prompt.watchPrompts);
  expect(host.opened.length).toBe(1);
  const spec = host.opened[0];
  expect(spec).toMatchObject({ kind: "dialog", modal: true, width: prompt.PROMPT_W, height: prompt.PROMPT_H });
  expect(spec.layout.children[0].content).toEqual({ mod: "scripts", props: { password: "t5", name: "switch homelab" } });
  expect(spec.layout.children[1].content).toEqual({ terminal: "t5" });
  expect(host.store.get(prompt.PROMPTS)).toEqual({ t5: { id: "ov1" } });
  // Still asking (a wrong password, asked again): no second window, none host.closed.
  screens({ t5: `${P}\nSorry, try again.` });
  yield* strip(prompt.watchPrompts);
  screens({ t5: `${P}\nSorry, try again.\n${P}` });
  yield* strip(prompt.watchPrompts);
  expect(host.opened.length).toBe(1);
  expect(host.closed).toEqual([]);
  // The password was taken: the window goes, the run carries on.
  screens({ t5: `${P}\nsetting up /etc...` });
  yield* strip(prompt.watchPrompts);
  expect(host.closed).toEqual(["ov1"]);
  expect(host.store.get(prompt.PROMPTS)).toEqual({});
})));

test("a run already floating gets no window, and nothing closes it", () => Effect.runPromise(Effect.gen(function* () {
  reset();
  host.terminals = [sw("t5", { floating: true })];
  screens({ t5: P });
  yield* strip(prompt.watchPrompts);
  screens({ t5: "setting up /etc..." });
  yield* strip(prompt.watchPrompts);
  expect(host.opened).toEqual([]);
  expect(host.closed).toEqual([]);
})));

test("a run that ends takes its window; a cancelled one doesn't come back", () => Effect.runPromise(Effect.gen(function* () {
  reset();
  host.terminals = [sw("t5")];
  screens({ t5: P });
  yield* strip(prompt.watchPrompts);
  host.terminals = [];
  yield* strip(prompt.watchPrompts);
  expect(host.closed).toEqual(["ov1"]);
  expect(host.store.get(prompt.PROMPTS)).toEqual({});
  // The bar's cancel marks it closed: the prompt still showing until ctrl-c lands opens nothing.
  reset();
  host.terminals = [sw("t6")];
  host.store.set(prompt.PROMPTS, { t6: { closed: true } });
  screens({ t6: P });
  yield* strip(prompt.watchPrompts);
  expect(host.opened).toEqual([]);
})));

test("only switch runs are read, and nothing at all while none runs", () => Effect.runPromise(Effect.gen(function* () {
  reset();
  host.terminals = [term("t1", lab("dev")), term("t2", {})];
  yield* strip(prompt.watchPrompts);
  expect(host.hcs).toEqual([]);
})));
