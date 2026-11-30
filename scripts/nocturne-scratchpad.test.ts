// The scratchpad's note (editor/scratch.ts, shipped again as
// nocturne/scratch.ts): one per repository under the app's folder, found by
// git's common dir so every worktree opens the same one; a folder outside
// git gets its own; the index of notes; saving as it's typed (a wait after
// the last change, at once on close, never two writes at a time).
import { test, expect, describe } from "bun:test";
import { copiesOf } from "./mod-source.ts";
import { readFileSync } from "node:fs";
import { Deferred, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { owner, notePath, fileName, isNote, noteName, repoName, absolute, locate, indexed, AutosaveFx, AUTOSAVE } from "@fireflies/scratch";

const HOME = "/Users/dev/.config/herdr-app";
/** A fake `exec` for `git rev-parse --git-common-dir` by folder: what git prints (relative in a main worktree). */
const git = (answers: Record<string, string | null>) => async (cmd: string, args: string[], o: any) => {
  expect(cmd).toBe("git");
  expect(args).toEqual(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const a = answers[o.cwd];
  return a == null ? { code: 128, stdout: "", stderr: "fatal: not a git repository" } : { code: 0, stdout: a + "\n", stderr: "" };
};

describe("which note", () => {
  const exec = git({
    "/code/app": ".git",                         // the main worktree: relative
    "/code/app/src": "/code/app/.git",            // a folder inside it
    "/wt/app-feature": "/code/app/.git",          // a linked worktree: absolute
    "/code/other/app": ".git",                    // another repository with the same name
    "/srv/bare.git": ".",                         // a bare repository
  });
  test("every worktree of a repository, and folders inside it, get the same note", async () => {
    const a = notePath(HOME, await owner(exec, "/code/app"));
    expect(notePath(HOME, await owner(exec, "/code/app/src"))).toBe(a);
    expect(notePath(HOME, await owner(exec, "/wt/app-feature"))).toBe(a);
    expect(a).toMatch(new RegExp(`^${HOME}/scratchpad/app-[0-9a-f]{8}\\.md$`));
  });
  test("two repositories with one name keep two notes", async () => {
    expect(notePath(HOME, await owner(exec, "/code/other/app"))).not.toBe(notePath(HOME, await owner(exec, "/code/app")));
  });
  test("a folder outside git gets its own, named after the folder", async () => {
    const w = await owner(exec, "/tmp/notes/");
    expect(w).toEqual({ name: "notes", dir: "/tmp/notes", repo: false });
    expect(fileName(w)).toMatch(/^notes-[0-9a-f]{8}\.md$/);
  });
  test("a bare repository is named without .git; a submodule by its module", () => {
    expect(repoName("/srv/bare.git")).toBe("bare");
    expect(repoName("/code/app/.git")).toBe("app");
    expect(repoName("/code/app/.git/modules/vendor/ghostty")).toBe("ghostty");
  });
  test("git missing or failing: the folder's own note", async () => {
    const broken = async () => { throw new Error("no git"); };
    expect(await owner(broken as any, "/code/app")).toEqual({ name: "app", dir: "/code/app", repo: false });
  });
  test("a space on another machine: a note of its own for the same path", async () => {
    const w = await owner(exec, "/code/app");
    expect(fileName(w, "nas")).not.toBe(fileName(w));
  });
  test("names that aren't safe in a file name are made so", () => {
    expect(fileName({ name: "my repo/ü", dir: "/x" })).toMatch(/^my-repo-ü-[0-9a-f]{8}\.md$/);
  });
  test("relative common dirs are made absolute", () => {
    expect(absolute(".git", "/code/app")).toBe("/code/app/.git");
    expect(absolute("../../.git", "/code/app/a/b")).toBe("/code/app/.git");
  });
});

test("isNote and noteName: what the editor knows from a path", () => {
  const p = `${HOME}/scratchpad/app-0a1b2c3d.md`;
  expect(isNote(p, HOME)).toBe(true);
  expect(isNote(`${HOME}/scratchpad/sub/x.md`, HOME)).toBe(false);
  expect(isNote(`/code/app/scratchpad/app-0a1b2c3d.md`, HOME)).toBe(false);
  expect(isNote(`${HOME}/scratchpad/index.json`, HOME)).toBe(false);
  expect(noteName(p)).toBe("app");
  expect(noteName(`${HOME}/scratchpad/my-repo-0a1b2c3d.md`)).toBe("my-repo");
});

test("git older than 2.31 (no --path-format): asked again without it", async () => {
  const asked: string[][] = [];
  const old = async (_c: string, args: string[]) => { asked.push(args); return args.includes("--path-format=absolute") ? { code: 129, stdout: "", stderr: "error: unknown option `path-format=absolute'" } : { code: 0, stdout: ".git\n", stderr: "" }; };
  expect(await owner(old as any, "/code/app")).toEqual({ name: "app", dir: "/code/app/.git", repo: true });
  expect(asked.length).toBe(2);
});

describe("locate: the note and the index", () => {
  test("records the note in index.json once, keeping the others", async () => {
    const files: Record<string, string> = { [`${HOME}/scratchpad/index.json`]: JSON.stringify({ "x-00000000.md": { name: "x", dir: "/x", repo: true } }) };
    const writes: string[] = [];
    const io = {
      exec: git({ "/code/app": ".git" }), appHome: HOME,
      readTextFile: async (p: string) => files[p] ?? null,
      writeTextFile: async (p: string, t: string, was: string | null) => { expect(was).toBe(files[p] ?? null); files[p] = t; writes.push(p); return null; },
    };
    const n = await locate(io, "/code/app");
    expect(n).toMatchObject({ name: "app", dir: "/code/app/.git", repo: true });
    const index = JSON.parse(files[`${HOME}/scratchpad/index.json`]);
    expect(Object.keys(index).sort()).toEqual([n.path.split("/").pop(), "x-00000000.md"].sort());
    expect(index[n.path.split("/").pop()!]).toEqual({ name: "app", dir: "/code/app/.git", repo: true });
    await locate(io, "/code/app");
    expect(writes.length).toBe(1);
  });
  test("an index that can't be read or written doesn't stop the note", async () => {
    const io = { exec: git({}), appHome: HOME, readTextFile: async () => "{not json", writeTextFile: async () => { throw new Error("read-only"); } };
    expect((await locate(io, "/tmp/n")).path).toMatch(/\/scratchpad\/n-[0-9a-f]{8}\.md$/);
  });
  test("another window writing the index meanwhile: read again and recorded, neither entry lost", async () => {
    const at = `${HOME}/scratchpad/index.json`;
    const files: Record<string, string> = { [at]: JSON.stringify({ "x-00000000.md": { name: "x", dir: "/x", repo: true } }) };
    let raced = false;
    const io = {
      exec: git({ "/code/app": ".git" }), appHome: HOME,
      readTextFile: async (p: string) => files[p] ?? null,
      writeTextFile: async (p: string, t: string, was: string | null) => {
        // The other window records its note between this one's read and write, once.
        if (!raced) { raced = true; files[p] = JSON.stringify({ ...JSON.parse(files[p]!), "y-11111111.md": { name: "y", dir: "/y", repo: false } }); }
        if (was !== (files[p] ?? null)) throw new Error("stale: the file changed since it was read");
        files[p] = t;
        return null;
      },
    };
    const n = await locate(io, "/code/app");
    expect(Object.keys(JSON.parse(files[at]!)).sort()).toEqual([n.path.split("/").pop(), "x-00000000.md", "y-11111111.md"].sort());
  });
  test("indexed keeps the same object when nothing changes", () => {
    const i = indexed(new Map(), "/h/scratchpad/a-1.md", { name: "a", dir: "/a/.git", repo: true });
    expect(indexed(i, "/h/scratchpad/a-1.md", { name: "a", dir: "/a/.git", repo: true })).toBe(i);
  });
});

describe("autosave", () => {
  /** Moves the test's clock and lets what woke up run. */
  const after = (ms: number) => Effect.andThen(TestClock.adjust(ms), Effect.repeat(Effect.yieldNow, { times: 10 }));
  const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(Effect.provide(effect, TestClock.layer()));

  test(`writes ${AUTOSAVE} ms after the last change, once for a burst of typing`, () => run(Effect.gen(function* () {
    let writes = 0;
    const states: string[] = [];
    const a = new AutosaveFx({ write: Effect.sync(() => { writes++; }), onState: (s) => states.push(s) });
    yield* a.touch; yield* after(300);
    yield* a.touch; yield* after(300);
    yield* a.touch; yield* after(AUTOSAVE - 1);
    expect(writes).toBe(0);
    expect(a.state).toBe("pending");
    yield* after(1);
    expect(writes).toBe(1);
    expect(states).toEqual(["pending", "saving", "saved"]);
  })));

  test("closing writes at once what waits, and nothing when nothing waits", () => run(Effect.gen(function* () {
    let writes = 0;
    const a = new AutosaveFx({ write: Effect.sync(() => { writes++; }) });
    yield* a.flush;
    expect(writes).toBe(0);
    yield* a.touch;
    yield* a.flush;
    expect(writes).toBe(1);
    yield* after(AUTOSAVE * 2);
    expect(writes).toBe(1);
    expect(a.state).toBe("saved");
  })));

  test("a change while writing writes again after, never two at a time", () => run(Effect.gen(function* () {
    let open = 0, most = 0, writes = 0;
    /** Each write waits on its own gate until the test releases it. */
    const gates: Deferred.Deferred<void>[] = [];
    const release = () => Effect.flatMap(Effect.sync(() => gates.shift()), (g) => (g === undefined ? Effect.void : Deferred.succeed(g, undefined)));
    const a = new AutosaveFx({
      write: Effect.gen(function* () {
        open++; most = Math.max(most, open); writes++;
        const gate = yield* Deferred.make<void>();
        gates.push(gate);
        yield* Deferred.await(gate);
        open--;
      }),
    });
    yield* a.touch; yield* after(AUTOSAVE);
    expect(a.state).toBe("saving");
    yield* a.touch; yield* after(AUTOSAVE);
    const done = yield* Effect.forkChild(a.flush);
    yield* release(); yield* after(0);
    yield* release();
    yield* Fiber.join(done);
    expect(most).toBe(1);
    expect(writes).toBe(2);
    expect(a.state).toBe("saved");
  })));

  test("a failed write says so; the next change tries again", () => run(Effect.gen(function* () {
    let fail = true;
    const a = new AutosaveFx({ write: Effect.suspend(() => (fail ? Effect.fail("disk full") : Effect.void)) });
    yield* a.touch; yield* after(AUTOSAVE);
    expect(a.state).toBe("error");
    fail = false;
    yield* a.touch; yield* after(AUTOSAVE);
    expect(a.state).toBe("saved");
  })));
});

test("no mod carries a copy of scratch.ts: nocturne and the editor import @fireflies/scratch", () => {
  expect(copiesOf("scratch.ts")).toEqual([]);
});
