// The GitHub window on a phone (docs/touch-mods.md, concept A's GitHub
// sheet, a-panes.html): drawn from the same state, reads and actions as the
// desktop's at 393x852 with the phone test layer, in both looks; and the
// desktop's draw unchanged (every state of github-states.ts recorded in
// both looks before the phone layout existed; their hashes in
// scripts/github-touch.desktop.json). herdr is github-host.ts' one
// stand-in with the device the test says, gpui the recorders of
// github-states.ts. Its own process: it stands in for herdr and gpui.
//
// GHT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp.
import { test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { Effect } from "effect";
import { DESKTOP, formsOf } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, deviceTest } from "@fireflies/kit/testing";
import { layouts, theme, byId, callOf, texts } from "./draw-record.ts";
import { standIn } from "./github-host.ts";
import { fakeGithub, githubStates, recordGpui, tree } from "./github-states.ts";

const NOW = Date.parse("2026-11-22T12:00:00Z");
const stand = standIn({ start: NOW, appHome: "/home/me/.config/herdr-app" });
const { h, cx, call, services, run, tabHost, settled } = stand;
recordGpui(cx);
const dev = deviceTest(DESKTOP);
h.device = () => dev.device();
h.zoom = 0.9;
h.platform = "macos";
fakeGithub(h);

let looks = 0;
/** Draws from here on in `name`'s look on `d` (a new layout name: the look library reads it again). */
const use = (name: "nocturne" | "main", d = DESKTOP) => { h.layout = layouts[name]; looks += 1; h.shared.layout = `${name}-${looks}`; dev.set(d); };

const fx = await import("../defaults/mods/github/fx.ts");
fx.useServices(services);
const { default: GitHub } = await import("../defaults/mods/github/main.ts");
const { default: Prs } = await import("../defaults/mods/github/prs.ts");
const { default: Actions } = await import("../defaults/mods/github/actions.ts");
const { default: Projects } = await import("../defaults/mods/github/projects.ts");
const { splitLog } = await import("../defaults/mods/github/model.ts");
const S = githubStates({ h, cx, call, tabHost, settled, runtime: fx.runtime, GitHub, Prs, Actions, Projects, splitLog, theme, tree });

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
const RECORDED = `${import.meta.dir}/github-touch.desktop.json`;

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", () => run(Effect.gen(function* () {
  const now: Record<string, unknown> = {};
  h.reply = base;
  for (const look of ["nocturne", "main"] as const) {
    use(look);
    yield* Effect.yieldNow; // the look library reads the layout once a turn
    const drawn = yield* S.states();
    for (const [k, v] of Object.entries(drawn)) now[`${look}:${k}`] = v;
  }
  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));
  const out = process.env.GHT_RECORD;
  if (out !== undefined) {
    writeFileSync(out, JSON.stringify(now, null, 1));
    writeFileSync(`${out}.hashes`, JSON.stringify(hashes, null, 1));
    return;
  }
  const before: Record<string, string> = JSON.parse(readFileSync(RECORDED, "utf8"));
  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
})));

// ---- the phone: gh answers a repo with two pull requests (#42's test check failed in run 7, job 70), two runs

const http = (body: unknown) => ({ code: 0, stdout: `HTTP/2.0 200 OK\r\nEtag: "e"\r\n\r\n${JSON.stringify(body)}`, stderr: "" });
const okText = (stdout: string) => ({ code: 0, stdout, stderr: "" });
const node = (n: number, title: string, draft: boolean, state: string) => ({ number: n, title, isDraft: draft, headRefName: draft ? "wip" : "feat/look", additions: 120, deletions: 30, reviewDecision: null, updatedAt: "2026-11-22T10:00:00Z", author: { login: "ana" }, labels: { nodes: [] }, commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] } });
const RUN_URL = "https://github.com/me/app/actions/runs/7/job";
const ROLLUP = [
  { __typename: "CheckRun", name: "typecheck", workflowName: "ci", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: `${RUN_URL}/71`, startedAt: "2026-11-22T11:00:00Z", completedAt: "2026-11-22T11:00:38Z" },
  { __typename: "CheckRun", name: "bun tests", workflowName: "ci", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: `${RUN_URL}/70`, startedAt: "2026-11-22T11:00:00Z", completedAt: "2026-11-22T11:02:04Z" },
  { __typename: "CheckRun", name: "cargo test", workflowName: "ci", status: "IN_PROGRESS", conclusion: null, detailsUrl: `${RUN_URL}/72` },
];
const STEPS = [
  { number: 1, name: "Set up job", status: "completed", conclusion: "success", started_at: "2026-11-18T09:38:47Z", completed_at: "2026-11-18T09:38:48Z" },
  { number: 2, name: "bun test defaults/mods/git", status: "completed", conclusion: "failure", started_at: "2026-11-18T09:38:48Z", completed_at: "2026-11-18T09:38:58Z" },
  { number: 3, name: "Complete job", status: "completed", conclusion: "success", started_at: "2026-11-18T09:38:58Z", completed_at: "2026-11-18T09:38:59Z" },
];
const LOG = [
  "47.100Z Current runner version: '2.338.2'", "48.500Z ##[group]Run bun test defaults/mods/git", "48.600Z bun test defaults/mods/git", "48.700Z ##[endgroup]",
  "57.100Z ✗ stage row swipes to staged", "57.200Z   expected 1, received 0", "57.300Z   at git.test.ts:88", "57.400Z ##[error]Process completed with exit code 1.", "58.500Z Cleaning up orphan processes",
].map((l) => `bun tests\tUNKNOWN STEP\t2026-11-18T09:38:${l}`).join("\n");
const JOBS = [
  { id: 70, name: "bun tests", status: "completed", conclusion: "failure", started_at: "2026-11-22T11:00:00Z", completed_at: "2026-11-22T11:02:04Z", html_url: `${RUN_URL}/70`, steps: STEPS },
  { id: 71, name: "typecheck", status: "completed", conclusion: "success", started_at: "2026-11-22T11:00:00Z", completed_at: "2026-11-22T11:00:38Z", html_url: `${RUN_URL}/71`, steps: [] },
];
const RUNS = [
  { id: 7, name: "ci", display_title: "ios concept", run_number: 812, status: "completed", conclusion: "failure", event: "pull_request", head_branch: "feat/look", head_sha: "abc", path: "", run_started_at: "2026-11-22T11:00:00Z", created_at: "2026-11-22T11:00:00Z", updated_at: "2026-11-22T11:02:04Z", html_url: "https://github.com/me/app/actions/runs/7" },
  { id: 8, name: "Deploy", display_title: "Deploy", run_number: 12, status: "in_progress", conclusion: null, event: "workflow_dispatch", head_branch: "main", head_sha: "def", path: "", run_started_at: "2026-11-22T11:50:00Z", created_at: "2026-11-22T11:50:00Z", html_url: "https://github.com/me/app/actions/runs/8" },
];
const base = h.reply;
/** gh's answers for the phone's tests (the desktop's states keep the fixtures' own). */
const phoneReply: typeof h.reply = (cmd, args, o) => {
  const a = args.join(" "), path = args[args.length - 1] ?? "";
  if (cmd === "gh" && a.includes("pullRequests(states: OPEN")) return okText(JSON.stringify({ data: { repository: { pullRequests: { nodes: [node(42, "ios concept", false, "FAILURE"), node(41, "A draft", true, "SUCCESS")] } } } }));
  if (cmd === "gh" && args[0] === "pr" && args[1] === "view") return okText(JSON.stringify({ number: Number(args[2]), title: Number(args[2]) === 42 ? "ios concept" : "A draft", body: "Why: **cards**.", headRefName: "feat/look", changedFiles: 9, statusCheckRollup: Number(args[2]) === 42 ? ROLLUP : [], comments: [] }));
  if (cmd === "gh" && args[0] === "pr" && args[1] === "comment") return okText("");
  if (cmd === "gh" && args[0] === "run" && args[1] === "view") return okText(LOG);
  if (cmd === "gh" && args[0] === "run" && args[1] === "rerun") return okText("");
  if (cmd === "gh" && args[0] === "api" && path.includes("/pulls/")) return http([]);
  if (cmd === "gh" && args[0] === "api" && path.startsWith("repos/me/app/actions/runs?")) return http({ workflow_runs: RUNS });
  if (cmd === "gh" && args[0] === "api" && path.startsWith("repos/me/app/actions/runs/7/jobs")) return http({ jobs: JOBS });
  if (cmd === "gh" && args[0] === "api" && /^repos\/me\/app\/actions\/runs\/\d+\/jobs/.test(path)) return http({ jobs: [] });
  return base(cmd, args, o);
};

const { PLACES, screenOf } = await import("../defaults/mods/github/phone-acts.ts");
const { windowHelp } = await import("../defaults/mods/github/window-chrome.ts");

/** A window on the phone in `look`, its pull requests read, drawn at 393x852. */
const onPhone = (look: "nocturne" | "main") => Effect.gen(function* () {
  stand.forget();
  h.reply = phoneReply;
  h.shared = {};
  h.stores.clear();
  use(look, PHONE);
  yield* Effect.yieldNow;
  const v = S.windowOf({ folder: "/src/app", overlay: "w1" });
  v.size = { ...PHONE_SIZE };
  yield* stand.until(() => v.state === "ready" && (v.prs.list?.length ?? 0) === 2);
  return v;
});
const json = (v: unknown) => JSON.stringify(tree(v));
const handlerOf = (el: unknown, name: string): Function => { const c = callOf(el, name)[0]; const f = c?.find((x) => typeof x === "function"); if (f === undefined) throw new Error(`no ${name}`); return f as Function; };
/** A finger's tap on `id` (down on the row, up on the sheet), on the window as drawn now. */
const tap = (v: any, id: string) => {
  const d = v.render();
  const el = byId(d, id);
  if (el === undefined) throw new Error(`not drawn: ${id}`);
  if (callOf(el, "on_mouse_down").length > 0) {
    call((c) => handlerOf(el, "on_mouse_down")({ position: { x: 20, y: 300 } }, c));
    call((c) => handlerOf(byId(d, "github-phone"), "on_mouse_up")({}, c));
  } else call((c) => handlerOf(el, "on_click")({}, c));
};
/** A finger held on `id` past the hold's time. */
const press = (v: any, id: string) => Effect.gen(function* () {
  const el = byId(v.render(), id);
  if (el === undefined) throw new Error(`not drawn: ${id}`);
  call((c) => handlerOf(el, "on_mouse_down")({ position: { x: 20, y: 300 } }, c));
  yield* stand.advance(450);
});
const ids = (v: unknown): string[] => { const out: string[] = []; const walk = (x: unknown) => { if (Array.isArray(x)) { x.forEach(walk); return; } const r = x as any; if (r === null || typeof r !== "object" || !("calls" in r)) return; for (const [k, a] of r.calls) { if (k === "id" && typeof a[0] === "string") out.push(a[0]); walk(a); } }; walk(v); return out; };

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the pull requests as rows of 56, the tabs as chips, the bar at the foot clear of the home indicator, no keys`, () => run(Effect.gen(function* () {
    const v = yield* onPhone(look);
    const d = v.render();
    const words = texts(d);
    expect(byId(d, "github-phone")).toBeDefined();
    expect(byId(d, "gh-head")).toBeUndefined(); // the desktop's top bar
    expect(words).toContain("GitHub");
    for (const w of ["PRs 2", "actions · 1 running", "projects", "ios concept", "A draft"]) expect(words).toContain(w);
    expect(JSON.stringify(callOf(byId(d, "ghp-pr-42"), "min_h"))).toBe("[[56]]");
    expect(texts(byId(d, "ghp-pr-42"))).toEqual(["■", "ios concept", "#42 · ana · feat/look", "+120 −30"]);
    expect(texts(byId(d, "ghp-bar"))).toEqual(["open ▾", "+ new"]);
    expect(JSON.stringify(callOf(byId(d, "ghp-bar"), "pb"))).toBe(`[[${12 + 34}]]`);
    expect(JSON.stringify(callOf(byId(d, "ghp-head-more"), "size"))).toBe("[[44]]");
    expect(JSON.stringify(callOf(byId(d, "ghp-tab-prs"), "h"))).toBe("[[44]]");
    expect(words.some((w) => /^(esc|enter|\? keys|j\/k|h\/l)$/.test(w))).toBe(false);
    expect(json(d).includes("checker")).toBe(look === "nocturne");
    expect(json(d).includes('"rounded"')).toBe(look === "main");
  })));
}

test("a tap on a pull request opens its sheet: its checks with their squares, the failing one unfolded to its failing step's lines; full log and re-run failed in the bar", () => run(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  tap(v, "ghp-pr-42");
  expect(screenOf(v)).toBe("pr");
  yield* stand.until(() => v.actions.logs.has(70));
  const d = v.render();
  expect(texts(byId(d, "ghp-head"))).toContain("#42 ios concept");
  expect(texts(byId(d, "ghp-head"))).toContain("me/app · feat/look");
  expect(texts(byId(d, "ghp-chips"))).toEqual(["PRs 2", "checks", "files 9", "review"]);
  expect(texts(byId(d, "ghp-check-0"))).toEqual(["■", "typecheck", "ci", "38s"]);
  expect(texts(byId(d, "ghp-check-1"))).toEqual(["■", "bun tests", "ci", "2m 04s"]);
  expect(texts(byId(d, "ghp-check-2"))).toEqual(["■", "cargo test", "ci", "running"]);
  const fail = texts(byId(d, "ghp-fail-1"));
  expect(fail[0]).toBe("step 2 · bun test defaults/mods/git");
  expect(fail).toContain("✗ stage row swipes to staged");
  expect(fail).toContain("Process completed with exit code 1.");
  expect(byId(d, "ghp-fail-0")).toBeUndefined();
  expect(texts(byId(d, "ghp-bar"))).toEqual(["full log", "re-run failed"]);
  // a tap folds it, another opens it again
  tap(v, "ghp-check-1");
  expect(byId(v.render(), "ghp-fail-1")).toBeUndefined();
  tap(v, "ghp-check-1");
  expect(byId(v.render(), "ghp-fail-1")).toBeDefined();
  tap(v, "ghp-head-back");
  expect(screenOf(v)).toBe("prs");
})));

test("re-run failed asks first, at the foot, its yes saying so; yes re-runs the run's failed jobs", () => run(Effect.gen(function* () {
  const v = yield* onPhone("main");
  tap(v, "ghp-pr-42");
  yield* stand.until(() => v.prs.checks().length === 3);
  tap(v, "ghp-bar-rerun-failed");
  const box = byId(v.render(), "ghp-confirm-box");
  expect(texts(box)).toEqual(["Re-run the failed jobs of #812 ci?", "cancel", "re-run failed"]);
  expect(JSON.stringify(callOf(box, "bottom"))).toBe(`[[${8 + 34}]]`);
  tap(v, "ghp-cf-yes");
  yield* stand.until(() => h.execs.some((x) => x.join(" ").includes("run rerun 7 --failed")));
  expect(v.confirm).toBe(null);
})));

test("a destructive ask's buttons say what each does: the asker's yes in red, its no where cancel would read as the act", () => run(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  let went = 0;
  v.ask("Cancel #812 ci?", () => { went += 1; }, { yes: "cancel run", no: "let it run", danger: true });
  expect(texts(byId(v.render(), "ghp-confirm-box"))).toEqual(["Cancel #812 ci?", "let it run", "cancel run"]);
  tap(v, "ghp-cf-no");
  expect([went, v.confirm]).toEqual([0, null]);
})));

test("full log opens the failing job's log on the Actions tab; ‹ goes back out step by step", () => run(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  tap(v, "ghp-pr-42");
  yield* stand.until(() => v.actions.logs.has(70));
  tap(v, "ghp-bar-full-log");
  yield* stand.until(() => (v.actions.jobsOf(v.actions.run()) ?? []).length > 0);
  expect(v.tab).toBe("actions");
  expect(screenOf(v)).toBe("log");
  const d = v.render();
  expect(texts(byId(d, "ghp-head"))).toContain("2 · bun test defaults/mods/git");
  expect(texts(byId(d, "ghp-list"))).toContain("✗ stage row swipes to staged");
  expect(texts(byId(d, "ghp-bar"))).toEqual(["open / fold all", "re-run job"]);
  tap(v, "ghp-head-back");
  expect(screenOf(v)).toBe("job");
  expect(texts(byId(v.render(), "ghp-step-2"))).toContain("2 · bun test defaults/mods/git");
  tap(v, "ghp-head-back");
  expect(screenOf(v)).toBe("run");
  expect(texts(byId(v.render(), "ghp-job-70"))).toContain("bun tests");
  tap(v, "ghp-head-back");
  expect(screenOf(v)).toBe("runs");
})));

test("the Actions tab one level at a time: runs, a run's jobs, a job's steps, a step's log; the bars", () => run(Effect.gen(function* () {
  const v = yield* onPhone("main");
  tap(v, "ghp-tab-actions");
  yield* stand.until(() => v.actions.list().length === 2);
  let d = v.render();
  expect(texts(byId(d, "ghp-run-7"))).toEqual(["■", "ios concept", "ci #812 · feat/look · pull_request · 1h", "2m 04s"]);
  expect(texts(byId(d, "ghp-run-8"))).toContain("running");
  expect(texts(byId(d, "ghp-bar"))).toEqual(["this branch", "run workflow"]);
  tap(v, "ghp-run-7");
  yield* stand.until(() => v.actions.jobsOf(v.actions.run()) !== null);
  d = v.render();
  expect(screenOf(v)).toBe("run");
  expect(texts(byId(d, "ghp-head"))).toContain("#812 ios concept");
  expect(texts(byId(d, "ghp-bar"))).toEqual(["re-run all", "re-run failed"]);
  tap(v, "ghp-job-70");
  expect(screenOf(v)).toBe("job");
  tap(v, "ghp-step-2");
  yield* stand.until(() => v.actions.logs.has(70));
  d = v.render();
  expect(screenOf(v)).toBe("log");
  const group = ids(d).find((x) => x.startsWith("ghp-log-g"));
  expect(group).toBeDefined();
  const before = texts(byId(d, "ghp-list")).length;
  tap(v, group ?? "");
  expect(texts(byId(v.render(), "ghp-list")).length).toBeGreaterThan(before);
})));

test("a hold opens the row's menu at the foot (no keys); ⋯ the screen's and the window's", () => run(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  yield* press(v, "ghp-pr-42");
  const box = byId(v.render(), "ghp-held-box");
  const labels = texts(box);
  expect(labels[0]).toBe("#42 ios concept");
  for (const w of ["diff of #42", "comment", "check it out here", "its actions runs", "links in it", "in the browser"]) expect(labels).toContain(w);
  expect(labels.some((w) => /^[a-zA-Z]$/.test(w))).toBe(false);
  const [height] = callOf(box, "h")[0] as number[];
  expect((callOf(box, "top")[0] as number[])[0]).toBe(852 - 34 - 8 - (height ?? 0));
  call((c) => handlerOf(byId(v.render(), "github-phone"), "on_mouse_up")({}, c));
  v.touch.held = null;
  tap(v, "ghp-head-more");
  const more = texts(byId(v.render(), "ghp-held-box"));
  for (const w of ["show open", "show mine", "show to review", "new pull request", "refresh"]) expect(more).toContain(w);
})));

test("review: the description and conversation; comment opens a sheet at the foot, post sends it", () => run(Effect.gen(function* () {
  const v = yield* onPhone("main");
  tap(v, "ghp-pr-42");
  yield* stand.until(() => v.prs.detail() !== null);
  tap(v, "ghp-chip-review");
  expect(v.prs.focus).toBe("main");
  expect(texts(byId(v.render(), "ghp-bar"))).toEqual(["diff", "comment"]);
  tap(v, "ghp-bar-comment");
  expect(byId(v.render(), "ghp-comment-box")).toBeDefined();
  v.prs.composer.set_value("Looks right.");
  tap(v, "ghp-cm-yes");
  yield* stand.until(() => h.execs.some((x) => x.join(" ").includes("pr comment 42 --body Looks right.")));
  expect(v.prs.composer).toBe(null);
  tap(v, "ghp-chip-files");
  expect(h.opened.at(-1)?.mod).toBe("git");
})));

test("the Projects tab: the columns as chips, the cards as rows; a hold moves a card to another column", () => run(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  tap(v, "ghp-tab-projects");
  yield* stand.until(() => v.projects.board() !== null);
  const d = v.render();
  const cols = ids(byId(d, "ghp-cols")).filter((x) => x.startsWith("ghp-col-"));
  expect(cols.length).toBeGreaterThan(1);
  const card = ids(d).find((x) => x.startsWith("ghp-card-")) ?? "";
  expect(JSON.stringify(callOf(byId(d, card), "min_h"))).toBe("[[56]]");
  expect(texts(byId(d, "ghp-bar"))).toContain("+ draft");
  yield* press(v, card);
  const held = ids(byId(v.render(), "ghp-held-box"));
  const move = held.find((x) => x.startsWith("ghp-act-move-")) ?? "";
  expect(move).not.toBe("");
  call((c) => handlerOf(byId(v.render(), "github-phone"), "on_mouse_up")({}, c));
  const sent = h.execs.length;
  tap(v, move);
  yield* stand.until(() => h.execs.slice(sent).some((x) => x.join(" ").includes("updateProjectV2ItemFieldValue")));
  tap(v, card);
  expect(screenOf(v)).toBe("card");
  expect(texts(byId(v.render(), "ghp-bar"))).toEqual(["fields…", "on GitHub"]);
  tap(v, "ghp-bar-fields");
  expect(byId(v.render(), "ghp-fields-box")).toBeDefined();
})));

for (const look of ["nocturne", "main"] as const) {
  test(`${look}: a new pull request takes the sheet: fields 48 tall at text 14, toggles and lists as rows of 44, a list opens as a sheet at the foot; review shows the commands`, () => run(Effect.gen(function* () {
    const v = yield* onPhone(look);
    tap(v, "ghp-bar-new");
    const form = v.prs.form;
    yield* stand.until(() => (form.field("reviewers")?.options() ?? null) !== null && (form.field("base")?.options() ?? null) !== null);
    let d = v.render();
    expect(byId(d, "ghp-form")).toBeDefined();
    expect(texts(byId(d, "ghp-bar"))).toEqual(["cancel", "review"]);
    expect(JSON.stringify(callOf(byId(d, "ghp-ff-title"), "min_h"))).toBe("[[48]]");
    expect(json(byId(d, "ghp-ff-title"))).toContain('["text_size",[14]]');
    expect(JSON.stringify(callOf(byId(d, "ghp-ff-draft"), "min_h"))).toBe("[[44]]");
    expect(JSON.stringify(callOf(byId(d, "ghp-ff-base"), "min_h"))).toBe("[[48]]");
    expect(json(d).includes('"rounded"')).toBe(look === "main");
    // a toggle flips on a tap
    tap(v, "ghp-ff-draft");
    expect(form.value("draft")).toBe(true);
    // a choice: its list at the foot, rows of 44; a tap picks and closes it
    tap(v, "ghp-ff-base");
    d = v.render();
    expect(byId(d, "ghp-fpick-box")).toBeDefined();
    expect(JSON.stringify(callOf(byId(d, "ghp-fpick-0"), "min_h"))).toBe("[[44]]");
    const picked = texts(byId(d, "ghp-fpick-1"))[1];
    tap(v, "ghp-fpick-1");
    expect(form.picker).toBe(null);
    expect(form.value("base")).toBe(picked);
    // a multi stays open until done
    tap(v, "ghp-ff-reviewers");
    tap(v, "ghp-fpick-0");
    expect(form.picker).not.toBe(null);
    expect((form.value("reviewers") as string[]).length).toBe(1);
    tap(v, "ghp-fpick-done");
    expect(form.picker).toBe(null);
    // typed, reviewed: the commands at the phone's sizes, back and send in the bar
    const title = form.inputOf(form.field("title"));
    title.set_value("Phone forms");
    call((c) => title.handlers.change?.({}, c));
    tap(v, "ghp-form-review");
    d = v.render();
    expect(form.stage).toBe("confirm");
    expect(byId(d, "ghp-fc-0")).toBeDefined();
    expect(json(byId(d, "ghp-fc-0"))).toContain('["text_size",[13]]');
    expect(texts(byId(d, "ghp-bar"))[0]).toBe("back");
    tap(v, "ghp-form-back");
    tap(v, "ghp-form-cancel");
    expect(v.prs.form).toBe(null);
  })));
}

test("a workflow run on the phone: its choices as fields that open their lists, its toggles as rows", () => run(Effect.gen(function* () {
  const v = yield* onPhone("main");
  tap(v, "ghp-tab-actions");
  tap(v, "ghp-bar-dispatch");
  const form = v.actions.form;
  yield* stand.until(() => (form.field("workflow")?.options() ?? null) !== null);
  if (form.value("workflow") === "") {
    tap(v, "ghp-ff-workflow");
    tap(v, "ghp-fpick-0");
  }
  yield* stand.until(() => form.field("in:1:dry") !== null);
  const d = v.render();
  expect(JSON.stringify(callOf(byId(d, "ghp-ff-workflow"), "min_h"))).toBe("[[48]]");
  expect(JSON.stringify(callOf(byId(d, "ghp-ff-in:1:dry"), "min_h"))).toBe("[[44]]");
  tap(v, "ghp-ff-in:1:dry");
  expect(form.value("in:1:dry")).toBe(false);
  tap(v, "ghp-ff-in:1:level");
  expect(byId(v.render(), "ghp-fpick-box")).toBeDefined();
  tap(v, "ghp-fpick-1");
  expect(form.value("in:1:level")).toBe("debug");
})));

test("every key's act has a place on the phone (the bar, a hold, ⋯, the chips, ‹, a tap, or a finger's own), and each drawn place is there", () => run(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  v.repo = { ...v.repo, parent: "up/app" };
  const lists = { window: windowHelp(v), prs: Prs.help(), actions: Actions.help(), projects: Projects.help() } as const;
  const missing: string[] = [];
  for (const [who, rows] of Object.entries(lists)) for (const [k] of rows) if (!(PLACES as any)[who].has(k)) missing.push(`${who}: ${k}`);
  expect(missing).toEqual([]);
  // Each drawn place, on its screen.
  const bring: Record<string, () => Effect.Effect<void>> = {
    prs: () => Effect.sync(() => { v.setTab("prs", cx); v.prs.focus = "list"; }),
    pr: () => Effect.sync(() => { v.setTab("prs", cx); v.prs.focus = "checks"; }),
    runs: () => Effect.gen(function* () { v.setTab("actions", cx); v.actions.focus = "runs"; yield* stand.until(() => v.actions.list().length === 2); }),
    run: () => Effect.gen(function* () { v.setTab("actions", cx); v.actions.sel = 7; v.actions.focus = "graph"; yield* stand.until(() => v.actions.jobsOf(v.actions.run()) !== null); }),
    log: () => Effect.gen(function* () { v.setTab("actions", cx); v.actions.sel = 7; v.actions.jobSel = 70; v.actions.stepSel = 2; v.actions.focus = "log"; v.actions.loadLog(); yield* stand.until(() => v.actions.logs.has(70)); }),
    board: () => Effect.gen(function* () { v.setTab("projects", cx); v.projects.detailOpen = false; yield* stand.until(() => v.projects.board() !== null); }),
    card: () => Effect.gen(function* () { v.setTab("projects", cx); yield* stand.until(() => v.projects.board() !== null); v.projects.detailOpen = true; }),
  };
  const unseen: string[] = [];
  for (const [who, places] of Object.entries(PLACES)) {
    for (const [k, p] of places as ReadonlyMap<string, any>) {
      if (p.where === "finger") continue;
      if (who === "window" && p.screen === "board" && k !== "F") continue;
      yield* bring[p.screen]!();
      v.touch.held = null;
      let drawn = v.render();
      if (p.where === "more") { tap(v, "ghp-head-more"); drawn = v.render(); }
      if (p.where === "hold") {
        const rows = ids(drawn).filter((x) => /^ghp-(pr|run|job|card)-/.test(x));
        for (const row of rows) {
          v.touch.held = null;
          yield* press(v, row);
          call((c) => handlerOf(byId(v.render(), "github-phone"), "on_mouse_up")({}, c));
          drawn = v.render();
          if (ids(drawn).some((x) => x.startsWith(p.id))) break;
        }
      }
      if (!ids(drawn).some((x) => x.startsWith(p.id))) unseen.push(`${who}: ${k} (${p.where} ${p.id} on ${p.screen})`);
      v.touch.held = null;
    }
  }
  expect(unseen).toEqual([]);
})));

test("mod.json says the phone: the iOS app bundles it", () => {
  expect(formsOf(readFileSync(`${import.meta.dir}/../defaults/mods/github/mod.json`, "utf8"))).toEqual(["desktop", "phone"]);
});
