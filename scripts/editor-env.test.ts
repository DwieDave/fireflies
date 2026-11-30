// The editor's language servers in the workspace's own environment
// (@fireflies/envrc, on Effect: probeIn, projectEnvIn, lookupIn): the nearest
// .envrc up to the repository, loaded by direnv only when direnv allows it,
// once per folder, kept on disk; and what the asked-for hover (cmd-i) says
// when no server answers (logic.ts serverNote). Programs are a stand-in Exec
// that answers as sh and direnv would; a slow load waits on a Deferred; the
// disk is a KeptEnvs of effects. No promise but bun's own.
import { test, expect, beforeEach } from "bun:test";
import { spawnSync } from "node:child_process";
import { Deferred, Effect, Fiber, Layer, Option } from "effect";
import { Exec } from "@fireflies/kit";
import type { KeptEnv, KeptEnvs } from "@fireflies/envrc";
import { projectEnvIn, lookupIn, probeIn, wrap, forgetEnvs, PROBE_SCRIPT, cacheName, keptEnv, keptEnvText } from "@fireflies/envrc";
import { serverNote } from "../defaults/mods/editor/logic.ts";

type Call = { cmd: string; args: readonly string[]; opts?: any };

/** What the stand-in's world holds: where .envrc files are, whether direnv is there, what it allows and exports. */
interface World {
  envrc?: string | null;
  direnv?: boolean;
  allowed?: number;
  exported?: any;
  fail?: string;
  slow?: Deferred.Deferred<void>;
  bins?: Record<string, string>;
  sums?: string[];
}

/** An Exec over `world`, and the calls made. */
function fake(world: World) {
  const calls: Call[] = [];
  const answer = (code: number, stdout: string, stderr = "") => Effect.succeed({ code, stdout, stderr });
  const layer = Layer.succeed(Exec, Exec.of({
    run: (cmd, args, opts) => Effect.suspend(() => {
      calls.push({ cmd, args, opts });
      // The probe: the .envrc's folder, direnv there or not, the watched files' sums, direnv's status.
      if (cmd === "sh" && args[1] === PROBE_SCRIPT) {
        if (world.envrc === null || world.envrc === undefined) return answer(0, "");
        if (world.direnv === false) return answer(0, `dir\t${world.envrc}\ndirenv\tnone\n`);
        const status = JSON.stringify({ state: { foundRC: { allowed: world.allowed ?? 0, path: `${world.envrc}/.envrc` } } });
        return answer(0, `dir\t${world.envrc}\n${(world.sums ?? ["1 10 .envrc"]).map((x) => `sum\t${x}\n`).join("")}status\t${status}\n`);
      }
      if (cmd === "sh" && args[2] === "lookup") {
        const [path, program] = [args[3], args[4]];
        const hit = Object.entries(world.bins ?? {}).find(([p, dir]) => p === program && (path ? path.split(":").includes(dir) : dir === "/usr/bin"));
        return hit ? answer(0, `${hit[1]}/${program}\n`) : answer(1, "");
      }
      if (cmd === "direnv" && args[0] === "export") {
        const out = world.fail !== undefined
          ? answer(1, "", `direnv: loading ${world.envrc}/.envrc\ndirenv: ${world.fail}\n`)
          : answer(0, JSON.stringify(world.exported ?? {}), "direnv: loading\n");
        return world.slow === undefined ? out : Effect.andThen(Deferred.await(world.slow), out);
      }
      return Effect.die(new Error(`unexpected ${cmd} ${args.join(" ")}`));
    }),
  }));
  return { layer, calls };
}

/** Programs run for real (the probe against a real folder). */
const realExec = Layer.succeed(Exec, Exec.of({
  run: (cmd, args) => Effect.sync(() => {
    const p = spawnSync(cmd, [...args], { encoding: "utf8" });
    return { code: p.status ?? -1, stdout: p.stdout ?? "", stderr: p.stderr ?? "" };
  }),
}));

/** A disk: kept environments by folder, and what was written (effects that need nothing). */
function disk(start: Record<string, KeptEnv> = {}) {
  const files: Record<string, KeptEnv> = { ...start };
  const writes: [string, KeptEnv][] = [];
  const cache: KeptEnvs<never> = {
    read: (dir) => Effect.sync(() => Option.fromUndefinedOr(files[dir])),
    write: (dir, v) => Effect.sync(() => { files[dir] = v; writes.push([dir, v]); }),
  };
  return { files, writes, cache };
}

/** A test's effect, run (bun waits for it). */
const run = <A, E>(effect: Effect.Effect<A, E>): Promise<A> => Effect.runPromise(effect);

/** Lets work that runs behind (a refresh) go on. */
const turns = Effect.repeat(Effect.yieldNow, { times: 10 });

// direnv's export (JSON) and the environment it comes to (a Map).
const SHELL_JSON = { PATH: "/nix/store/shell/bin:/usr/bin", RUST_SRC_PATH: "/nix/store/src", OLD: null };
const SHELL = new Map(Object.entries(SHELL_JSON));

beforeEach(() => forgetEnvs());

test("the probe finds the nearest .envrc up to the repository's top, never above it", () => run(Effect.gen(function* () {
  const { mkdtempSync, mkdirSync, writeFileSync } = require("fs");
  const { tmpdir } = require("os");
  const root = mkdtempSync(`${tmpdir()}/envrc-`);
  mkdirSync(`${root}/repo/.git`, { recursive: true }); mkdirSync(`${root}/repo/crates/a/src`, { recursive: true });
  writeFileSync(`${root}/.envrc`, "use flake\n"); // above the repository: not this project's
  const dirOf = (folder: string) => Effect.map(Effect.provide(probeIn(folder), realExec), (p) => p.dir);
  expect(yield* dirOf(`${root}/repo/crates/a/src`)).toBe(null);
  writeFileSync(`${root}/repo/.envrc`, "use flake\n");
  expect(yield* dirOf(`${root}/repo/crates/a/src`)).toBe(`${root}/repo`);
  writeFileSync(`${root}/repo/crates/a/.envrc`, "use flake\n");
  expect(yield* dirOf(`${root}/repo/crates/a/src`)).toBe(`${root}/repo/crates/a`);
})));

test("an allowed .envrc: loaded once, the server found in it and started inside it", () => run(Effect.gen(function* () {
  const { layer, calls } = fake({ envrc: "/w/repo", exported: SHELL_JSON, bins: { "rust-analyzer": "/nix/store/shell/bin" } });
  const env = yield* Effect.provide(projectEnvIn("/w/repo/src"), layer);
  expect(env).toEqual({ kind: "ready", dir: "/w/repo", env: SHELL, cached: false });
  // The export runs in that folder, with room for a flake's first build.
  expect(calls.find((c) => c.cmd === "direnv" && c.args[0] === "export")!.opts).toMatchObject({ cwd: "/w/repo", timeout: 600000 });
  const shellEnv = env.kind === "ready" ? env.env : null;
  const path = Option.getOrNull(yield* Effect.provide(lookupIn("rust-analyzer", shellEnv), layer));
  expect(path).toBe("/nix/store/shell/bin/rust-analyzer");
  expect(wrap(["rust-analyzer"], path!, shellEnv)).toEqual(["env", "-u", "OLD", "PATH=/nix/store/shell/bin:/usr/bin", "RUST_SRC_PATH=/nix/store/src", "/nix/store/shell/bin/rust-analyzer"]);
  // Not on the app's PATH: only the environment has it.
  expect(Option.isNone(yield* Effect.provide(lookupIn("rust-analyzer", null), layer))).toBe(true);
})));

test("a blocked .envrc is never loaded nor allowed from here; the note names direnv allow", () => run(Effect.gen(function* () {
  for (const allowed of [1, 2]) {
    forgetEnvs();
    const { layer, calls } = fake({ envrc: "/w/repo", allowed });
    expect(yield* Effect.provide(projectEnvIn("/w/repo"), layer)).toEqual({ kind: "blocked", dir: "/w/repo", denied: allowed === 2 });
    expect(calls.some((c) => c.cmd === "direnv" && (c.args[0] === "export" || c.args[0] === "allow"))).toBe(false);
  }
  const n = serverNote({ status: "none", why: "missing", names: ["rust-analyzer"], envrc: "/w/repo", envKind: "blocked" }, "rust")!;
  expect([n.short, n.fix]).toEqual(["direnv allow", "Run `direnv allow` in /w/repo."]);
  expect(n.text).toMatch(/isn't allowed/);
})));

test("no .envrc: the app's PATH, as before", () => run(Effect.gen(function* () {
  const { layer, calls } = fake({ envrc: null, bins: { "rust-analyzer": "/usr/bin" } });
  expect(yield* Effect.provide(projectEnvIn("/w/plain"), layer)).toEqual({ kind: "none" });
  expect(calls.some((c) => c.cmd === "direnv")).toBe(false);
  expect(Option.getOrNull(yield* Effect.provide(lookupIn("rust-analyzer", null), layer))).toBe("/usr/bin/rust-analyzer");
  expect(wrap(["rust-analyzer"], "/usr/bin/rust-analyzer", null)).toEqual(["/usr/bin/rust-analyzer"]);
})));

test("direnv missing: nothing loaded; the note says to install it", () => run(Effect.gen(function* () {
  const { layer, calls } = fake({ envrc: "/w/repo", direnv: false });
  expect(yield* Effect.provide(projectEnvIn("/w/repo"), layer)).toEqual({ kind: "no-direnv", dir: "/w/repo" });
  expect(calls.some((c) => c.cmd === "direnv")).toBe(false);
  const n = serverNote({ status: "none", why: "missing", names: ["rust-analyzer"], envrc: "/w/repo", envKind: "no-direnv" }, "rust")!;
  expect(n.short).toBe("no direnv");
  expect(n.fix).toMatch(/Install direnv/);
})));

test("a slow first load: one load for every editor of the folder, the loading note meanwhile, reused after", () => run(Effect.gen(function* () {
  const slow = yield* Deferred.make<void>();
  const { layer, calls } = fake({ envrc: "/w/repo", exported: SHELL_JSON, slow });
  const loading: string[] = [];
  const first = yield* Effect.forkChild(Effect.provide(projectEnvIn("/w/repo/a", { loading: (d) => loading.push(d) }), layer));
  const second = yield* Effect.forkChild(Effect.provide(projectEnvIn("/w/repo/b", { loading: (d) => loading.push(d) }), layer));
  yield* turns;
  // Still loading: the editor isn't waiting on it to work, and says so.
  expect(loading).toEqual(["/w/repo"]);
  expect(serverNote({ status: "env", envrc: "/w/repo", names: ["rust-analyzer"] }, "rust")!.short).toBe("loading .envrc…");
  yield* Deferred.succeed(slow, undefined);
  expect((yield* Fiber.join(first)).kind).toBe("ready");
  expect((yield* Fiber.join(second)).kind).toBe("ready");
  const third = yield* Effect.provide(projectEnvIn("/w/repo/c", { loading: (d) => loading.push(d) }), layer);
  expect(third.kind).toBe("ready");
  expect(loading).toEqual(["/w/repo"]);
  expect(calls.filter((c) => c.cmd === "direnv" && c.args[0] === "export").length).toBe(1);
})));

test("a load that fails says why, and is tried again next time", () => run(Effect.gen(function* () {
  const { layer, calls } = fake({ envrc: "/w/repo", fail: "error building flake" });
  expect(yield* Effect.provide(projectEnvIn("/w/repo"), layer)).toEqual({ kind: "failed", dir: "/w/repo", note: "error building flake" });
  yield* Effect.provide(projectEnvIn("/w/repo"), layer);
  expect(calls.filter((c) => c.cmd === "direnv" && c.args[0] === "export").length).toBe(2);
})));

// ---- what the asked-for hover says (item: hover without a language server)

test("hover notes: each case says what is the case and what to do", () => {
  const n = (s: any, lang = "rust", empty = false) => serverNote(s, lang, { empty, tilde: (p: string) => p.replace("/Users/me", "~") });
  // No server is configured for the language.
  expect(n({ status: "none", why: "unknown" }, "csv")!.text).toBe("No language server is set up for csv files.");
  expect(n({ status: "none", why: "unknown" }, "csv")!.fix).toMatch(/editor\.languages\.csv\.server/);
  expect(n({ status: "none", why: "unknown" }, "text")!.text).toBe("Plain text: no language server.");
  expect(n({ status: "none", why: "off" })!.text).toMatch(/off for rust files/);
  // Its command isn't on PATH (no .envrc).
  expect(n({ status: "none", why: "missing", names: ["typescript-language-server", "vtsls"] }, "typescript")!.text).toBe("typescript-language-server or vtsls isn't on PATH.");
  // ... nor in the project's environment.
  expect(n({ status: "none", why: "missing", names: ["rust-analyzer"], envrc: "/Users/me/p", envKind: "ready" })!.text).toBe("rust-analyzer isn't in this project's environment (~/p/.envrc) or on PATH.");
  // Still starting; the environment still loading.
  expect(n({ status: "starting", name: "rust-analyzer" })!.text).toBe("rust-analyzer is starting.");
  expect(n({ status: "env", envrc: "/Users/me/p" })!.text).toMatch(/Loading this project's environment \(~\/p\/\.envrc\)/);
  // Running, with nothing for this place; running and asked about nothing else: no note.
  expect(n({ status: "ready", name: "rust-analyzer" }, "rust", true)!.text).toBe("rust-analyzer has nothing for this place.");
  expect(n({ status: "ready", name: "rust-analyzer" })).toBe(null);
  // Stopped.
  expect(n({ status: "exited", name: "rust-analyzer", note: "panicked" })!.text).toBe("rust-analyzer stopped: panicked");
});

// ---- the environment kept on disk: a second app start runs no nix

const LOCK_A = ["1 10 .envrc", "2 900 flake.nix", "3 4000 flake.lock"];
const LOCK_B = ["1 10 .envrc", "2 900 flake.nix", "99 4100 flake.lock"];

test("environment cache, miss: direnv loads it, and it's kept under the watched files' sums", () => run(Effect.gen(function* () {
  const d = disk();
  const { layer, calls } = fake({ envrc: "/w/repo", exported: { ...SHELL_JSON, DIRENV_DIFF: "x", DIRENV_WATCHES: "y" }, sums: LOCK_A });
  const loading: string[] = [];
  const env = yield* Effect.provide(projectEnvIn("/w/repo/src", { cache: d.cache, loading: (x) => loading.push(x) }), layer);
  // direnv's own bookkeeping is left out: it changes every load, and would make every start a new server.
  expect(env).toEqual({ kind: "ready", dir: "/w/repo", env: SHELL, cached: false });
  expect(loading).toEqual(["/w/repo"]);
  yield* turns;
  expect(d.writes).toEqual([["/w/repo", { key: LOCK_A.join("\n"), env: SHELL }]]);
  expect(calls.filter((c) => c.cmd === "direnv").length).toBe(1);
})));

test("environment cache, hit: ready before direnv runs; direnv refreshes it behind the scenes", () => run(Effect.gen(function* () {
  const d = disk({ "/w/repo": { key: LOCK_A.join("\n"), env: SHELL } });
  const slow = yield* Deferred.make<void>();
  const changedJson = { ...SHELL_JSON, PATH: "/nix/store/newer/bin:/usr/bin" };
  const changed = new Map(Object.entries(changedJson));
  const { layer, calls } = fake({ envrc: "/w/repo", exported: changedJson, sums: LOCK_A, slow });
  const loading: string[] = [], refreshed: any[] = [];
  const env = yield* Effect.provide(projectEnvIn("/w/repo/src", { cache: d.cache, loading: (x) => loading.push(x), refreshed: (e) => refreshed.push(e) }), layer);
  // No wait on nix: the kept environment, at once, and no loading note.
  expect(env).toEqual({ kind: "ready", dir: "/w/repo", env: SHELL, cached: true });
  expect(loading).toEqual([]);
  yield* turns;
  // The refresh is under way, not awaited.
  expect(calls.filter((c) => c.cmd === "direnv" && c.args[0] === "export").length).toBe(1);
  expect(refreshed).toEqual([]);
  yield* Deferred.succeed(slow, undefined);
  yield* turns;
  // It changed (the shell's store paths moved): kept for next time, and said.
  expect(refreshed).toEqual([changed]);
  expect(d.files["/w/repo"]).toEqual({ key: LOCK_A.join("\n"), env: changed });
  // The next editor in this app run uses the refreshed one, with no export.
  const next = yield* Effect.provide(projectEnvIn("/w/repo/b", { cache: d.cache }), layer);
  expect(next.kind === "ready" ? next.env : null).toEqual(changed);
  expect(calls.filter((c) => c.cmd === "direnv" && c.args[0] === "export").length).toBe(1);
})));

test("environment cache, hit with nothing changed: the refresh writes nothing and says nothing", () => run(Effect.gen(function* () {
  const d = disk({ "/w/repo": { key: LOCK_A.join("\n"), env: SHELL } });
  const { layer } = fake({ envrc: "/w/repo", exported: SHELL_JSON, sums: LOCK_A });
  const refreshed: any[] = [];
  yield* Effect.provide(projectEnvIn("/w/repo", { cache: d.cache, refreshed: (e) => refreshed.push(e) }), layer);
  yield* turns;
  expect([refreshed, d.writes]).toEqual([[], []]);
})));

test("environment cache, a changed flake.lock: the kept one isn't used, direnv loads the new one", () => run(Effect.gen(function* () {
  const d = disk({ "/w/repo": { key: LOCK_A.join("\n"), env: SHELL } });
  const newerJson = { ...SHELL_JSON, PATH: "/nix/store/newer/bin" };
  const newer = new Map(Object.entries(newerJson));
  const { layer, calls } = fake({ envrc: "/w/repo", exported: newerJson, sums: LOCK_B });
  const loading: string[] = [];
  const env = yield* Effect.provide(projectEnvIn("/w/repo", { cache: d.cache, loading: (x) => loading.push(x) }), layer);
  expect(env).toEqual({ kind: "ready", dir: "/w/repo", env: newer, cached: false });
  expect(loading).toEqual(["/w/repo"]);
  yield* turns;
  expect(d.files["/w/repo"]!.key).toBe(LOCK_B.join("\n"));
  expect(calls.filter((c) => c.cmd === "direnv").length).toBe(1);
  // Within one app run, too: flake.lock edited back loads again (in memory and on disk it's B's).
  const { layer: later, calls: again } = fake({ envrc: "/w/repo", exported: SHELL_JSON, sums: LOCK_A });
  expect(yield* Effect.provide(projectEnvIn("/w/repo", { cache: d.cache }), later)).toEqual({ kind: "ready", dir: "/w/repo", env: SHELL, cached: false });
  expect(again.filter((c) => c.cmd === "direnv").length).toBe(1);
})));

test("environment cache: fresh skips what's kept (its server was garbage-collected)", () => run(Effect.gen(function* () {
  const d = disk({ "/w/repo": { key: LOCK_A.join("\n"), env: SHELL } });
  const { layer, calls } = fake({ envrc: "/w/repo", exported: SHELL_JSON, sums: LOCK_A });
  const env = yield* Effect.provide(projectEnvIn("/w/repo", { cache: d.cache, fresh: true }), layer);
  expect(env.kind === "ready" && env.cached).toBe(false);
  expect(calls.filter((c) => c.cmd === "direnv").length).toBe(1);
})));

test("a blocked .envrc stays blocked with an environment kept from before; the kept file names are stable", () => run(Effect.gen(function* () {
  const d = disk({ "/w/repo": { key: LOCK_A.join("\n"), env: SHELL } });
  const { layer } = fake({ envrc: "/w/repo", allowed: 1, sums: LOCK_A });
  expect(yield* Effect.provide(projectEnvIn("/w/repo", { cache: d.cache }), layer)).toEqual({ kind: "blocked", dir: "/w/repo", denied: false });
  expect(cacheName("/w/repo")).toBe(cacheName("/w/repo"));
  expect(cacheName("/w/repo")).not.toBe(cacheName("/w/repo2"));
  expect(cacheName("/w/repo")).toMatch(/^env-[0-9a-f]{8}\.json$/);
})));

test("the kept environment's file: { dir, key, env } as JSON, read back as a Map for its folder only", () => {
  const text = keptEnvText("/w/repo", { key: "1 10 .envrc", env: SHELL });
  expect(JSON.parse(text)).toEqual({ dir: "/w/repo", key: "1 10 .envrc", env: SHELL_JSON });
  expect(keptEnv(text, "/w/repo")).toEqual({ key: "1 10 .envrc", env: SHELL });
  expect(keptEnv(text, "/w/other")).toBe(null);
  expect(keptEnv(null, "/w/repo")).toBe(null);
  expect(keptEnv("not json", "/w/repo")).toBe(null);
  // A value that isn't a string or null: not an environment.
  expect(keptEnv(JSON.stringify({ dir: "/w/repo", key: "k", env: { PATH: 3 } }), "/w/repo")).toBe(null);
});
