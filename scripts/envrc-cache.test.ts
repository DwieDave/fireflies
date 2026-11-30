// @fireflies/envrc's kept environments on Effect: keptEnvsIn (one file per
// folder through the kit's Files) and projectEnvIn with such a cache: a kept
// environment for the same watched files is used at once and refreshed
// behind it, a new one is kept after its load. direnv and sh are answered by
// the kit's execTest; nothing runs.
import { test, expect } from "bun:test";
import { Effect, Layer, Option } from "effect";
import { Files } from "@fireflies/kit";
import { execTest, filesTest } from "@fireflies/kit/testing";
import { cacheName, forgetEnvs, keptEnvText, keptEnvsIn, projectEnvIn } from "@fireflies/envrc";

const envFile = (dir: string) => `/app/cache/editor/${cacheName(dir)}`;
const kept = keptEnvsIn(envFile);
const env = (o: Record<string, string | null>) => new Map(Object.entries(o));

test("keptEnvsIn: none kept, a write read back, another folder's file and a file of another shape read as none", () => {
  const fs = filesTest();
  return Effect.runPromise(Effect.provide(Effect.gen(function* () {
    expect(yield* kept.read("/p")).toEqual(Option.none());
    yield* kept.write("/p", { key: "k1", env: env({ PATH: "/nix/bin", GOFLAGS: null }) });
    expect(yield* kept.read("/p")).toEqual(Option.some({ key: "k1", env: env({ PATH: "/nix/bin", GOFLAGS: null }) }));
    // Written over: the newer one.
    yield* kept.write("/p", { key: "k2", env: env({}) });
    expect(Option.map(yield* kept.read("/p"), (k) => k.key)).toEqual(Option.some("k2"));
    // A file holding another folder's (a hash collision) or not JSON of that shape: none.
    fs.files.set(envFile("/q"), keptEnvText("/elsewhere", { key: "k", env: env({}) }));
    expect(yield* kept.read("/q")).toEqual(Option.none());
    fs.files.set(envFile("/r"), "{not json");
    expect(yield* kept.read("/r")).toEqual(Option.none());
  }), fs.layer));
});

test("keptEnvsIn: a write against a file another window changed meanwhile is a StaleFile", () => {
  const fs = filesTest(new Map([[envFile("/p"), "old"]]));
  // A read that saw the file before another window wrote it.
  const stale = Layer.effect(Files, Effect.gen(function* () {
    const f = yield* Files;
    return Files.of({ ...f, read: () => Effect.succeed(Option.some("older")) });
  }));
  return Effect.runPromise(Effect.provide(Effect.gen(function* () {
    const error = yield* Effect.flip(kept.write("/p", { key: "k", env: env({}) }));
    expect(error._tag).toBe("StaleFile");
    expect(fs.files.get(envFile("/p"))).toBe("old");
  }), Layer.provide(stale, fs.layer)));
});

/** sh answers the probe (an allowed .envrc at /p, watched files summed as `key`), direnv its export. */
const direnv = (exported: Record<string, string>, key = "123 45 .envrc") => execTest((command, args) => {
  if (command === "sh" && args[2] === "probe") return { code: 0, stdout: `dir\t/p\nsum\t${key}\nstatus\t{"state":{"foundRC":{"allowed":0}}}\n`, stderr: "" };
  if (command === "direnv") return { code: 0, stdout: JSON.stringify({ ...exported, DIRENV_DIFF: "x" }), stderr: "" };
  return { code: 1, stdout: "", stderr: "" };
});

/** Lets the work forked behind an answer (the refresh, the keeping) run. */
const settle = Effect.repeat(Effect.yieldNow, { times: 20 });

test("projectEnvIn with keptEnvsIn: the kept environment at once (cached), refreshed behind it and kept again when it changed", () => {
  forgetEnvs();
  const fs = filesTest(new Map([[envFile("/p"), keptEnvText("/p", { key: "123 45 .envrc", env: env({ PATH: "/old" }) })]]));
  const exec = direnv({ PATH: "/new" });
  const heard: unknown[] = [];
  return Effect.runPromise(Effect.provide(Effect.gen(function* () {
    const got = yield* projectEnvIn("/src/p/a", { cache: kept, refreshed: (e) => heard.push(Object.fromEntries(e)) });
    expect(got).toEqual({ kind: "ready", dir: "/p", env: env({ PATH: "/old" }), cached: true });
    yield* settle;
    expect(heard).toEqual([{ PATH: "/new" }]);
    expect(Option.map(yield* kept.read("/p"), (k) => Object.fromEntries(k.env))).toEqual(Option.some({ PATH: "/new" }));
  }), Layer.mergeAll(fs.layer, exec.layer)));
});

test("projectEnvIn with keptEnvsIn: nothing kept (or kept for other files) loads with direnv and keeps the result", () => {
  forgetEnvs();
  const fs = filesTest(new Map([[envFile("/p"), keptEnvText("/p", { key: "an older flake", env: env({ PATH: "/old" }) })]]));
  const exec = direnv({ PATH: "/loaded" });
  const loading: string[] = [];
  return Effect.runPromise(Effect.provide(Effect.gen(function* () {
    const got = yield* projectEnvIn("/src/p", { cache: kept, loading: (d) => loading.push(d) });
    expect(got).toEqual({ kind: "ready", dir: "/p", env: env({ PATH: "/loaded" }), cached: false });
    expect(loading).toEqual(["/p"]);
    yield* settle;
    expect(yield* kept.read("/p")).toEqual(Option.some({ key: "123 45 .envrc", env: env({ PATH: "/loaded" }) }));
    expect(exec.calls.filter((c) => c.command === "direnv").length).toBe(1);
  }), Layer.mergeAll(fs.layer, exec.layer)));
});
