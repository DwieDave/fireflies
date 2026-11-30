// The GitHub window keeps itself current (github/main.ts, window-reads.ts,
// actions.ts, dispatchForm.ts): an opening shows the cache at once and reads
// GitHub behind it; a workflow started by hand, a re-run or a cancel is followed
// by reads with a short backoff until GitHub shows it, within a bound; a moving
// run is read every few seconds; a closed window reads nothing.
//
// The whole window runs here against a fake gh and git on the test's clock
// (the one stand-in, github-host.ts): every command takes a little (virtual)
// time, as gh does. The cx is the engine's: a handler's cx is refused once its
// call has returned ("cx is no longer valid"), while init's and a timer's stay
// good. Nothing is sent to GitHub. Its own process: it stands in for "herdr".
import { test, expect, beforeEach } from "bun:test";
import { Effect } from "effect";
import { key, ok, standIn } from "./github-host.ts";

const { h, cx, call, drawing, forget, later, advance, services, run, closing } = standIn({ start: 1_800_000_000_000, appHome: "/home/me/.config/herdr-app" });

// ---- GitHub and git, faked

const b64 = (s: string) => Buffer.from(s).toString("base64");
const DEPLOY = "name: Deploy\non:\n  workflow_dispatch:\njobs: {}\n";

interface World {
  runs: any[]; // what GitHub lists, newest first
  log: { at: number; args: string[] }[]; // every gh call
  writes: string[][];
  listDispatch: number | null; // ms after a dispatch before GitHub lists its run (null: never)
  rerunShows: number; // ms after a re-run before GitHub shows it queued
  cancelShows: number;
}
let world: World;
const etagOf = (s: string) => `"${Bun.hash(s).toString(16)}"`;

function answer(args: string[], body: unknown) {
  const text = JSON.stringify(body);
  const tag = etagOf(text);
  const asked = args.find((a) => a.startsWith("If-None-Match: "))?.slice(15);
  return asked === tag ? ok(`HTTP/2.0 304 Not Modified\r\nEtag: ${tag}\r\n\r\n`) : ok(`HTTP/2.0 200 OK\r\nEtag: ${tag}\r\n\r\n${text}`);
}

const iso = (t: number) => new Date(t).toISOString();
const ghRun = (id: number, status: string, conclusion: string | null, extra: any = {}) => ({
  id, run_number: id, name: "CI", status, conclusion, event: "push", head_branch: "main", path: ".github/workflows/ci.yml", head_sha: "abc", created_at: iso(Date.now() - 3600_000), ...extra,
});
const setRun = (id: number, patch: any) => { world.runs = world.runs.map((r) => (r.id === id ? { ...r, ...patch } : r)); };

function gh(args: string[]) {
  world.log.push({ at: Date.now(), args });
  const a = args.join(" ");
  if (args[0] === "repo" && args[1] === "view") return ok(JSON.stringify({ nameWithOwner: "me/app", url: "https://github.com/me/app", isFork: false, defaultBranchRef: { name: "main" } }));
  if (args[0] === "workflow" && args[1] === "list") return ok(JSON.stringify([{ id: 1, name: "Deploy", path: ".github/workflows/deploy.yml", state: "active" }]));
  if (args[0] === "workflow" && args[1] === "run") {
    world.writes.push(["gh", ...args]);
    if (world.listDispatch !== null) later(world.listDispatch, () => { world.runs = [ghRun(900, "queued", null, { name: "Deploy", event: "workflow_dispatch", created_at: iso(Date.now()), path: ".github/workflows/deploy.yml" }), ...world.runs]; });
    return ok("");
  }
  if (args[0] === "run" && args[1] === "rerun") {
    world.writes.push(["gh", ...args]);
    const id = Number(args[2]);
    later(world.rerunShows, () => setRun(id, { status: "queued", conclusion: null }));
    later(world.rerunShows + 15000, () => setRun(id, { status: "in_progress" }));
    later(world.rerunShows + 30000, () => setRun(id, { status: "completed", conclusion: "success" }));
    return ok("");
  }
  if (args[0] === "run" && args[1] === "cancel") {
    world.writes.push(["gh", ...args]);
    later(world.cancelShows, () => setRun(Number(args[2]), { status: "completed", conclusion: "cancelled" }));
    return ok("");
  }
  if (args[0] === "api" && args[1] === "graphql") return ok(JSON.stringify({ data: { repository: { pullRequests: { nodes: [] } } } }));
  if (args[0] === "api") {
    const path = args[args.length - 1] ?? "";
    if (path.startsWith("repos/me/app/actions/workflows/1/runs")) return answer(args, { workflow_runs: world.runs.filter((r) => r.event === "workflow_dispatch") });
    if (/^repos\/me\/app\/actions\/runs\/\d+\/jobs/.test(path)) return answer(args, { jobs: [] });
    if (path.startsWith("repos/me/app/actions/runs?")) return answer(args, { workflow_runs: world.runs });
    if (path.startsWith("repos/me/app/branches")) return answer(args, [{ name: "main" }]);
    if (path.startsWith("repos/me/app/tags")) return answer(args, []);
    if (path.includes("contents/.github/workflows/deploy.yml")) return answer(args, { content: b64(DEPLOY) });
    return ok(`HTTP/2.0 404 Not Found\r\n\r\n${JSON.stringify({ message: "Not Found" })}`);
  }
  return { code: 1, stdout: "", stderr: `no fake for gh ${a}` };
}

function git(args: string[]) {
  const a = args.join(" ");
  if (a === "rev-parse --show-toplevel") return ok("/src/app\n");
  if (a.startsWith("config --get-regexp")) return ok("remote.origin.url git@github.com:me/app.git\nbranch.main.remote origin\n");
  if (a === "branch --show-current") return ok("main\n");
  return { code: 1, stdout: "", stderr: "" };
}


// How long each command takes (virtual ms): gh's reads are slower than its repo view.
const took = (cmd: string, args: readonly string[]) => (cmd === "git" ? 20 : args[0] === "repo" ? 200 : args[0] === "api" ? 600 : 400);

// Each answer is read when the command ends, as gh answers then.
h.reply = (cmd, args) => Effect.andThen(Effect.sleep(took(cmd, args)), Effect.sync(() => (cmd === "git" ? git([...args]) : gh([...args]))));

(await import("../defaults/mods/github/fx.ts")).useServices(services);
const { default: GitHub } = await import("../defaults/mods/github/main.ts");

// ---- helpers

const PROPS = { folder: "/src/app", overlay: "w1", tab: "actions" };

const windows: any[] = [];

function open(props: any = PROPS): any {
  const g: any = new GitHub();
  windows.push(g);
  h.props = props;
  g.init(props, cx); // init's cx is an AsyncContext
  drawing(() => g.render());
  return g;
}

const press = (g: any, k: string) => call((c) => g.key(key(k), c));
const ids = (g: any) => g.actions.list().map((r: any) => r.id);
const statusOf = (g: any, id: number) => g.actions.list().find((r: any) => r.id === id)?.status;
const listReads = (from = 0, to = Infinity) => world.log.filter((l) => l.at >= from && l.at < to && (l.args.at(-1) ?? "").startsWith("repos/me/app/actions/runs?")).length;
const waitReads = (from = 0, to = Infinity) => world.log.filter((l) => l.at >= from && l.at < to && (l.args.at(-1) ?? "").startsWith("repos/me/app/actions/workflows/1/runs")).length;

const close = (g: any) => Effect.andThen(closing(g), advance(50));

beforeEach(() => {
  for (const w of windows.splice(0)) w.closed = true; // a failed test's window reads no more
  forget();
  world = { runs: [ghRun(1, "completed", "failure")], log: [], writes: [], listDispatch: 5000, rerunShows: 3000, cancelShows: 2000 };
  h.shared = {};
  h.refused.length = 0;
});

// ---- opening

test("an opening shows the cache at once, then GitHub's rows read behind it", () => run(Effect.gen(function* () {
  const first = open();
  yield* advance(3000);
  expect(ids(first)).toEqual([1]);
  yield* close(first); // what it read goes to the cache

  // Meanwhile, on GitHub: a new run, finished (nothing moving, so no fast reads).
  world.runs = [ghRun(2, "completed", "success", { created_at: iso(Date.now()) }), ...world.runs];
  const t0 = Date.now();
  const g = open();
  expect(ids(g)).toEqual([1]); // the cache, in the first frame
  expect(g.state).toBe("ready");

  // The folder's repo is asked for while the rows are read; its answer comes
  // first and must not drop the rows.
  yield* advance(2000);
  expect(ids(g)).toEqual([2, 1]);
  expect(listReads(t0)).toBeGreaterThanOrEqual(1);
  expect(h.refused).toEqual([]);
  yield* close(g);
})));

test("an opening without a cache finds the repo, then reads it", () => run(Effect.gen(function* () {
  h.files.clear();
  const g = open({ ...PROPS, folder: "/src/app" });
  yield* advance(2500);
  expect(g.state).toBe("ready");
  expect(ids(g)).toEqual([1]);
  yield* close(g);
})));

// ---- running a workflow by hand

/** The window on the Actions tab with the dispatch form open and its workflow chosen. */
const dispatchForm = () => Effect.gen(function* () {
  const g = open();
  yield* advance(3000);
  call((cx) => g.actions.runWorkflow(cx));
  yield* advance(3000);
  const form = g.actions.form;
  expect(form.value("workflow")).toBe(".github/workflows/deploy.yml");
  expect(form.value("ref")).toBe("main");
  return { g, form };
});

test("a workflow started by hand: reads with a backoff until GitHub lists its run, which is selected", () => run(Effect.gen(function* () {
  const { g, form } = yield* dispatchForm();
  call((cx) => form.send(cx)); // y on the form's last step: the handler returns at once
  const t0 = Date.now();
  yield* advance(1000);
  expect(world.writes).toEqual([["gh", "workflow", "run", "deploy.yml", "--ref", "main", "-R", "me/app"]]);
  expect(g.actions.waiting).not.toBeNull();

  // GitHub lists the run 5 s after the dispatch.
  yield* advance(9000);
  expect(g.actions.waiting).toBeNull();
  expect(g.actions.sel).toBe(900);
  expect(ids(g)).toContain(900);
  expect(statusOf(g, 900)).toBe("queued");
  expect(h.refused).toEqual([]);

  // A short backoff, not a read every tick: a handful of reads to find it.
  const n = waitReads(t0);
  expect(n).toBeGreaterThanOrEqual(2);
  expect(n).toBeLessThanOrEqual(6);
  // Found: the waiting reads stop; the queued run keeps the list read every few seconds.
  const t1 = Date.now();
  yield* advance(30000);
  expect(waitReads(t1)).toBe(0);
  expect(listReads(t1)).toBeGreaterThanOrEqual(5);
  yield* close(g);
})));

test("a run GitHub never lists: the reads back off and stop at the bound, and the bar says so", () => run(Effect.gen(function* () {
  world.listDispatch = null;
  const { g, form } = yield* dispatchForm();
  call((cx) => form.send(cx));
  const t0 = Date.now();
  yield* advance(125000);
  expect(g.actions.waiting).toBeNull();
  const n = waitReads(t0);
  expect(n).toBeGreaterThanOrEqual(5);
  expect(n).toBeLessThanOrEqual(20); // a fixed 2 s pace would be 60
  const t1 = Date.now();
  yield* advance(60000);
  expect(waitReads(t1)).toBe(0);
  expect(h.refused).toEqual([]);
  yield* close(g);
})));

test("closing the window while it waits for a dispatched run stops the reads", () => run(Effect.gen(function* () {
  world.listDispatch = null;
  const { g, form } = yield* dispatchForm();
  call((cx) => form.send(cx));
  yield* advance(4000);
  yield* close(g);
  const t0 = Date.now();
  yield* advance(120000);
  expect(world.log.filter((l) => l.at >= t0).length).toBe(0);
})));

// ---- re-run and cancel

test("a re-run is read again with a backoff until GitHub shows it queued, then at the running pace, then slowly", () => run(Effect.gen(function* () {
  const g = open();
  yield* advance(3000);
  expect(statusOf(g, 1)).toBe("completed");
  press(g, "R");
  expect(g.confirm?.text).toContain("Re-run the failed jobs");
  press(g, "y"); // a later key: the R's cx is gone by now
  const t0 = Date.now();
  yield* advance(1000);
  expect(world.writes).toEqual([["gh", "run", "rerun", "1", "--failed", "-R", "me/app"]]);

  // GitHub shows the re-run 3 s after it took it; the window within a few seconds of that.
  yield* advance(6000);
  expect(statusOf(g, 1)).toBe("queued");
  expect(h.refused).toEqual([]);
  expect(listReads(t0, Date.now())).toBeLessThanOrEqual(6);

  // Moving (in progress 15 s on), finished (30 s on): then a read a minute.
  yield* advance(40000);
  expect(statusOf(g, 1)).toBe("completed");
  const t1 = Date.now();
  yield* advance(50000);
  expect(listReads(t1)).toBeLessThanOrEqual(1);
  yield* close(g);
})));

test("a cancel is read again until GitHub shows the run stopped", () => run(Effect.gen(function* () {
  world.runs = [ghRun(1, "in_progress", null)];
  world.cancelShows = 8000;
  const g = open();
  yield* advance(3000);
  press(g, "X");
  call((cx) => g.confirm.go(cx));
  yield* advance(12000);
  expect(world.writes).toEqual([["gh", "run", "cancel", "1", "-R", "me/app"]]);
  expect(statusOf(g, 1)).toBe("completed");
  expect(h.refused).toEqual([]);
  yield* close(g);
})));

test("a re-run GitHub never shows: the extra reads stop at the bound", () => run(Effect.gen(function* () {
  world.rerunShows = 10_000_000;
  const g = open();
  yield* advance(3000);
  press(g, "R");
  press(g, "y");
  yield* advance(70000);
  const t1 = Date.now();
  yield* advance(55000);
  expect(listReads(t1)).toBeLessThanOrEqual(1); // back to a read a minute
  yield* close(g);
})));

// ---- the running pace and closing

test("a moving run is read every few seconds; a closed window reads nothing", () => run(Effect.gen(function* () {
  world.runs = [ghRun(1, "in_progress", null)];
  const g = open();
  yield* advance(3000);
  const t0 = Date.now();
  yield* advance(15000);
  expect(listReads(t0)).toBeGreaterThanOrEqual(3);
  yield* close(g);
  const t1 = Date.now();
  yield* advance(60000);
  expect(world.log.filter((l) => l.at >= t1).length).toBe(0);
})));
