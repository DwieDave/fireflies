// The scratchpad's note (editor/scratch.ts, shipped again as
// nocturne/scratch.ts): one per repository under the app's folder, found by
// git's common dir so every worktree opens the same one; a folder outside
// git gets its own; the index of notes; saving as it's typed (a wait after
// the last change, at once on close, never two writes at a time).
import { test, expect, describe } from "bun:test";
import { copiesOf } from "./mod-source.ts";
import { Deferred, Effect, Fiber, Layer, Option, Stream } from "effect";
import { TestClock } from "effect/testing";
import { FileError, Files, StaleFile } from "@fireflies/kit";
import type { Exec, ExecOptions } from "@fireflies/kit";
import { execTest, filesTest } from "@fireflies/kit/testing";
import { ownerOf, notePath, fileName, isNote, noteName, repoName, absolute, locateIn, indexed, AutosaveFx, AUTOSAVE } from "@fireflies/scratch";

const HOME = "/Users/dev/.config/herdr-app";

/** git's answers to `rev-parse --git-common-dir` by folder (relative in a main worktree), for the kit's execTest. */
const git = (answers: Record<string, string | null>) => (cmd: string, args: readonly string[], o: ExecOptions | undefined) => {
  expect(cmd).toBe("git");
  expect(args).toEqual(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const a = answers[o?.cwd ?? ""];
  return a == null ? { code: 128, stdout: "", stderr: "fatal: not a git repository" } : { code: 0, stdout: a + "\n", stderr: "" };
};

/** Runs `effect` with programs answered by `handler` (and `files`, when given). */
const run = <A, E>(handler: Parameters<typeof execTest>[0], effect: Effect.Effect<A, E, Exec | Files>, files: Layer.Layer<Files> = filesTest().layer) =>
  Effect.runPromise(Effect.provide(effect, Layer.mergeAll(execTest(handler).layer, files)));

/** Files over `files` that `write` decides about (a test's index.json). */
const filesOn = (files: Record<string, string>, write: (path: string, text: string, was: string | null) => Effect.Effect<void, FileError | StaleFile>) =>
  Layer.succeed(Files, Files.of({
    read: (p) => Effect.sync(() => Option.fromUndefinedOr(files[p])),
    write,
    list: () => Effect.succeedNone,
    watch: () => Stream.never,
  }));

describe("which note", () => {
  const exec = git({
    "/code/app": ".git",                         // the main worktree: relative
    "/code/app/src": "/code/app/.git",            // a folder inside it
    "/wt/app-feature": "/code/app/.git",          // a linked worktree: absolute
    "/code/other/app": ".git",                    // another repository with the same name
    "/srv/bare.git": ".",                         // a bare repository
  });
  test("every worktree of a repository, and folders inside it, get the same note", () => run(exec, Effect.gen(function* () {
    const a = notePath(HOME, yield* ownerOf("/code/app"));
    expect(notePath(HOME, yield* ownerOf("/code/app/src"))).toBe(a);
    expect(notePath(HOME, yield* ownerOf("/wt/app-feature"))).toBe(a);
    expect(a).toMatch(new RegExp(`^${HOME}/scratchpad/app-[0-9a-f]{8}\\.md$`));
  })));
  test("two repositories with one name keep two notes", () => run(exec, Effect.gen(function* () {
    expect(notePath(HOME, yield* ownerOf("/code/other/app"))).not.toBe(notePath(HOME, yield* ownerOf("/code/app")));
  })));
  test("a folder outside git gets its own, named after the folder", () => run(exec, Effect.gen(function* () {
    const w = yield* ownerOf("/tmp/notes/");
    expect(w).toEqual({ name: "notes", dir: "/tmp/notes", repo: false });
    expect(fileName(w)).toMatch(/^notes-[0-9a-f]{8}\.md$/);
  })));
  test("a bare repository is named without .git; a submodule by its module", () => {
    expect(repoName("/srv/bare.git")).toBe("bare");
    expect(repoName("/code/app/.git")).toBe("app");
    expect(repoName("/code/app/.git/modules/vendor/ghostty")).toBe("ghostty");
  });
  test("git missing or failing: the folder's own note", () => run(() => { throw new Error("no git"); }, Effect.gen(function* () {
    expect(yield* ownerOf("/code/app")).toEqual({ name: "app", dir: "/code/app", repo: false });
  })));
  test("a space on another machine: a note of its own for the same path", () => run(exec, Effect.gen(function* () {
    const w = yield* ownerOf("/code/app");
    expect(fileName(w, "nas")).not.toBe(fileName(w));
  })));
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

test("git older than 2.31 (no --path-format): asked again without it", () => {
  const asked: string[][] = [];
  const old = (_c: string, args: readonly string[]) => { asked.push([...args]); return args.includes("--path-format=absolute") ? { code: 129, stdout: "", stderr: "error: unknown option `path-format=absolute'" } : { code: 0, stdout: ".git\n", stderr: "" }; };
  return run(old, Effect.gen(function* () {
    expect(yield* ownerOf("/code/app")).toEqual({ name: "app", dir: "/code/app/.git", repo: true });
    expect(asked.length).toBe(2);
  }));
});

describe("locateIn: the note and the index", () => {
  const at = `${HOME}/scratchpad/index.json`;
  test("records the note in index.json once, keeping the others", () => {
    const files: Record<string, string> = { [at]: JSON.stringify({ "x-00000000.md": { name: "x", dir: "/x", repo: true } }) };
    const writes: string[] = [];
    const fs = filesOn(files, (p, t, was) => Effect.sync(() => { expect(was).toBe(files[p] ?? null); files[p] = t; writes.push(p); }));
    return run(git({ "/code/app": ".git" }), Effect.gen(function* () {
      const n = yield* locateIn(HOME, "/code/app");
      expect(n).toMatchObject({ name: "app", dir: "/code/app/.git", repo: true });
      const index = JSON.parse(files[at] ?? "{}");
      const name = n.path.split("/").pop() ?? "";
      expect(Object.keys(index).sort()).toEqual([name, "x-00000000.md"].sort());
      expect(index[name]).toEqual({ name: "app", dir: "/code/app/.git", repo: true });
      yield* locateIn(HOME, "/code/app");
      expect(writes.length).toBe(1);
    }), fs);
  });
  test("an index that can't be read or written doesn't stop the note", () => {
    const fs = filesOn({ [at]: "{not json" }, (path) => Effect.fail(FileError.make({ path, message: "read-only" })));
    return run(git({}), Effect.gen(function* () {
      expect((yield* locateIn(HOME, "/tmp/n")).path).toMatch(/\/scratchpad\/n-[0-9a-f]{8}\.md$/);
    }), fs);
  });
  test("another window writing the index meanwhile: read again and recorded, neither entry lost", () => {
    const files: Record<string, string> = { [at]: JSON.stringify({ "x-00000000.md": { name: "x", dir: "/x", repo: true } }) };
    let raced = false;
    const fs = filesOn(files, (p, t, was) => Effect.suspend(() => {
      // The other window records its note between this one's read and write, once.
      if (!raced) { raced = true; files[p] = JSON.stringify({ ...JSON.parse(files[p] ?? "{}"), "y-11111111.md": { name: "y", dir: "/y", repo: false } }); }
      if (was !== (files[p] ?? null)) return Effect.fail(StaleFile.make({ path: p, message: "stale: the file changed since it was read" }));
      files[p] = t;
      return Effect.void;
    }));
    return run(git({ "/code/app": ".git" }), Effect.gen(function* () {
      const n = yield* locateIn(HOME, "/code/app");
      expect(Object.keys(JSON.parse(files[at] ?? "{}")).sort()).toEqual([n.path.split("/").pop() ?? "", "x-00000000.md", "y-11111111.md"].sort());
    }), fs);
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
