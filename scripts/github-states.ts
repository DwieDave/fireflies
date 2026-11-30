// The GitHub window's fixtures for the draw tests (github-look.test.ts pins
// nocturne's trees by them, github-touch.test.ts the desktop's in both looks
// before the phone layout): gh and git faked (a repo, its pull requests,
// runs, a dispatchable workflow, a project board), and every state a test
// draws: the tabs on their own (each panel focused), a project board's
// menus, the two forms, the window, its picker and its confirm, a pane.
// The caller has stood in for herdr and gpui (github-host.ts, its own
// recorders) and imported the mod; it hands the pieces over.

import { mock } from "bun:test";
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { ok } from "./github-host.ts";
import type { GhHost } from "./github-host.ts";


// ---- recorders: every element keeps its calls; `when` runs its part when it holds, `map` its function

/** One element as recorded: its kind (div, svg("…")) and every call on it. */
export interface Rec { kind: string; calls: [string, unknown[]][] }
export const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && "calls" in v && "kind" in v;
const arg = (x: unknown): unknown => (typeof x === "function" ? "fn" : x);
/** An element maker that records. */
export const make = (kind: string) => (...a: unknown[]): any => {
  const rec: Rec = { kind: a.length > 0 ? `${kind}(${JSON.stringify(a.map((x) => (isRec(x) ? x.kind : arg(x))))})` : kind, calls: [] };
  const el: any = new Proxy(rec, {
    get: (o, k) => (k === "calls" || k === "kind" ? (o as any)[k] : k === "then" ? undefined : (...args: unknown[]) => {
      o.calls.push([String(k), args]);
      if (k === "when" && args[0] !== false && args[0] !== null && args[0] !== undefined && args[0] !== 0 && args[0] !== "" && typeof args[1] === "function") return args[1](el);
      if (k === "map" && typeof args[0] === "function") return args[0](el);
      return el;
    }),
  });
  return el;
};
/** A recorded element as plain data. */
export const tree = (v: unknown): unknown => (isRec(v) ? { kind: v.kind, calls: v.calls.map(([k, a]) => [k, a.map((x) => tree(arg(x)))]) } : Array.isArray(v) ? v.map(tree) : arg(v));
/** Every element of a recorded tree, `f` on each. */
export const walk = (v: unknown, f: (r: Rec) => void): void => {
  if (Array.isArray(v)) { for (const x of v) walk(x, f); return; }
  if (!isRec(v)) return;
  f(v);
  for (const [, a] of v.calls) walk(a, f);
};

const handle = () => ({ y: 0, calls: [] as unknown[], scroll_to_item() {}, scroll_to_bottom() {}, offset: () => ({ x: 0, y: 0 }), release: () => true });
/** A text input: its text and handlers. */
export class Input { v = ""; handlers: Record<string, Function> = {}; constructor(o: any) { this.v = o?.value ?? ""; } on(e: string, f: Function) { this.handlers[e] = f; return true; } value() { return this.v; } set_value(v: string) { this.v = v; } focus() {} release() { return true; } set_auto_grow() {} set_masked() {} }

/** gpui-kit and gpui-base as recorders (over github-host.ts' plain ones): call after standIn, before the mod is imported. */
export function recordGpui(cx: unknown): void {
  mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), img: make("img"), image: make("image"), canvas: make("canvas"), PathBuilder: { fill: () => make("path")(), stroke: () => make("path")() }, Background: { checkerboard: (...a: unknown[]) => ({ checker: a }) } }));
  mock.module("gpui-base", () => ({
    h_flex: make("h_flex"), v_flex: make("v_flex"), TextView: { markdown: make("markdown") },
    v_virtual_list: (id: string, n: number, _h: unknown, key: (i: number) => string, render: (range: { start: number; end: number }, cx: unknown) => unknown) => {
      const el = make("v_virtual_list")(id, n);
      for (let i = 0; i < n; i++) key(i);
      el.calls.push(["rows", [render({ start: 0, end: n }, cx)]]);
      return el;
    },
    ScrollHandle: { new: handle }, VirtualListScrollHandle: { new: handle },
    InputState: { new: (o: any) => new Input(o) }, Input: { new: make("Input") }, TextareaState: { new: (o: any) => new Input(o) }, Textarea: { new: make("Textarea") },
  }));
  (globalThis as any).window = { paint_path: make("paint_path") };
}

const NOW = Date.parse("2026-11-22T12:00:00Z");

/** gh's and git's answers for the fixtures' repo, given to the stand-in. */
export function fakeGithub(h: GhHost): void {
  const http = (body: unknown) => ok(`HTTP/2.0 200 OK\r\nEtag: "e"\r\n\r\n${JSON.stringify(body)}`);
  const FIX: Record<string, any> = {};
  for (const f of ["list.json", "board-1.json", "board-2.json", "detail.json", "choices.json"]) FIX[f] = JSON.parse(readFileSync(`${import.meta.dir}/fixtures/github-projects/${f}`, "utf8"));
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  const DEPLOY = "name: Deploy\non:\n  workflow_dispatch:\n    inputs:\n      level:\n        type: choice\n        options: [info, debug]\n      dry:\n        type: boolean\n        default: true\n";
  function git(args: readonly string[]) {
    const a = args.join(" ");
    if (a === "rev-parse --show-toplevel") return ok("/src/app\n");
    if (a.startsWith("config --get-regexp")) return ok("remote.origin.url git@github.com:me/app.git\nbranch.main.remote origin\n");
    if (a === "branch --show-current") return ok("feat/look\n");
    if (a.startsWith("for-each-ref")) return ok("feat/look\t\t\nmain\torigin/main\t\n");
    if (a.startsWith("rev-parse --verify --quiet refs/remotes/origin/main")) return ok("abc\n");
    if (a.startsWith("log ")) return ok("bbb\x1fsecond change\x1f\x1e\naaa\x1ffirst change\x1fwhy\x1e\n");
    if (a.startsWith("diff --numstat")) return ok("4\t1\tsrc/a.js\n");
    return { code: 1, stdout: "", stderr: "" };
  }
  function gh(args: readonly string[]) {
    const a = args.join(" ");
    const q = (args.find((x) => x.startsWith("query=")) ?? "").slice(6);
    if (args[0] === "repo" && args[1] === "view") return ok(JSON.stringify({ nameWithOwner: "me/app", url: "https://github.com/me/app", isFork: false, defaultBranchRef: { name: "main" } }));
    if (args[0] === "workflow" && args[1] === "list") return ok(JSON.stringify([{ id: 1, name: "Deploy", path: ".github/workflows/deploy.yml", state: "active" }]));
    if (q.includes("assignableUsers")) return ok(JSON.stringify({ data: { viewer: { login: "me" }, repository: { assignableUsers: { nodes: [{ login: "me" }, { login: "ana" }] }, labels: { nodes: [{ name: "bug" }] }, milestones: { nodes: [] } } } }));
    if (q.includes("projectsV2(first")) return ok(JSON.stringify(FIX["list.json"]));
    if (q.includes("views(first")) return ok(JSON.stringify(FIX["board-1.json"]));
    if (q.includes("items(first")) return ok(JSON.stringify(FIX["board-2.json"]));
    if (q.includes("comments(last")) return ok(JSON.stringify(FIX["detail.json"]));
    if (args[0] === "api" && args[1] === "graphql") return ok(JSON.stringify({ data: { repository: { pullRequests: { nodes: [] } } } }));
    if (args[0] === "api") {
      const path = args[args.length - 1] ?? "";
      if (path.startsWith("repos/me/app/branches?")) return http([{ name: "main" }, { name: "dev" }]);
      if (path.startsWith("repos/me/app/branches/")) return ok(`HTTP/2.0 404 X\r\n\r\n{"message":"Branch not found"}`);
      if (path.startsWith("repos/me/app/tags")) return http([]);
      if (path.startsWith("repos/me/app/environments")) return http({ environments: [] });
      if (path.includes("contents/.github/workflows/deploy.yml")) return http({ content: b64(DEPLOY) });
      if (path.startsWith("repos/me/app/actions")) return http({ workflow_runs: [], jobs: [] });
      return ok(`HTTP/2.0 404 X\r\n\r\n{"message":"Not Found"}`);
    }
    return { code: 1, stdout: "", stderr: `no fake for gh ${a}` };
  }
  h.reply = (cmd, args) => (cmd === "git" ? git(args) : gh(args));
}

/** What the states are drawn with: the stand-in's pieces, the mod's classes, the recorder's tree. */
export interface StatesEnv {
  readonly h: GhHost;
  readonly cx: any;
  readonly call: <T>(fn: (cx: any) => T) => T;
  readonly tabHost: (runtime: any, over?: Record<string, unknown>) => any;
  readonly settled: (app: any) => Effect.Effect<void>;
  readonly runtime: any;
  readonly GitHub: any;
  readonly Prs: any;
  readonly Actions: any;
  readonly Projects: any;
  readonly splitLog: (text: string, steps: any) => Map<number, string[]>;
  readonly theme: any;
  readonly tree: (v: unknown) => unknown;
}

/** The fixtures' states and the builders behind them. */
export function githubStates(env: StatesEnv) {
  const { h, cx, call, settled, tabHost, GitHub, Prs, Actions, Projects, splitLog, theme, tree } = env;
  const fx = { runtime: env.runtime };

  const REPO = { owner: "me", name: "app", full: "me/app", host: "github.com", root: "/src/app", on: null, base: "main", branch: "feat/look", url: "https://github.com/me/app" };
  const SIZE = { width: 1240, height: 700 };

  // ---- the states: each draws one thing

  const rollup = [{ __typename: "CheckRun", name: "build", status: "COMPLETED", conclusion: "SUCCESS" }, { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "FAILURE" }, { __typename: "CheckRun", name: "lint", status: "IN_PROGRESS", conclusion: null }];
  const prList = [
    { number: 42, title: "Draw the board in the plain look", isDraft: false, headRefName: "feat/look", additions: 120, deletions: 30, reviewDecision: "APPROVED", updatedAt: "2026-11-22T10:00:00Z", author: { login: "ana" }, labels: [{ name: "ui", color: "80a0ff" }], statusCheckRollup: rollup },
    { number: 41, title: "A draft", isDraft: true, headRefName: "wip", additions: 1, deletions: 0, reviewDecision: null, updatedAt: "2026-11-20T10:00:00Z", author: { login: "me" }, labels: [], statusCheckRollup: [] },
  ];

  function prsTab(focus: string) {
    const app = tabHost(fx.runtime, { repo: REPO });
    const p: any = new Prs(app, {});
    p.list = prList;
    p.sel = 42;
    p.focus = focus;
    p.details.set(42, { pr: { number: 42, title: prList[0]?.title, body: "Why: **cards**.", createdAt: "2026-11-21T09:00:00Z", comments: [{ author: { login: "bo" }, body: "Looks right.", createdAt: "2026-11-21T10:00:00Z" }] }, review: [], reviewTag: null, at: NOW });
    return p;
  }

  function actionsTab(focus: string) {
    const app = tabHost(fx.runtime, { repo: REPO, tab: "actions" });
    const a: any = new Actions(app, {});
    const steps = JSON.parse(readFileSync(`${import.meta.dir}/fixtures/github/composite-steps.json`, "utf8"));
    a.runs = [
      { id: 1, name: "Build", run_number: 560, status: "completed", conclusion: "failure", event: "push", head_branch: "main", path: "ci.yml", head_sha: "abc", created_at: "2026-11-22T11:00:00Z", html_url: "u" },
      { id: 2, name: "Deploy", run_number: 12, status: "in_progress", conclusion: null, event: "workflow_dispatch", head_branch: "main", path: "deploy.yml", head_sha: "def", created_at: "2026-11-22T11:50:00Z", html_url: "u" },
      { id: 3, name: "Build", run_number: 559, status: "queued", conclusion: null, event: "push", head_branch: "dev", path: "ci.yml", head_sha: "ghi", created_at: "2026-11-22T11:55:00Z", html_url: "u" },
    ];
    a.sel = 1;
    a.jobs.set(1, [
      { id: 10, name: "Preview / Deploy preview", status: "completed", conclusion: "failure", started_at: "2026-11-22T11:00:10Z", completed_at: "2026-11-22T11:03:00Z", steps },
      { id: 11, name: "Lint", status: "completed", conclusion: "success", started_at: "2026-11-22T11:00:10Z", completed_at: "2026-11-22T11:01:00Z", steps: [] },
    ]);
    a.jobSel = 10;
    a.logs.set(10, splitLog(readFileSync(`${import.meta.dir}/fixtures/github/composite-steps.log`, "utf8"), steps));
    a.focus = focus;
    a.logVis = 20;
    return a;
  }

  const projectsTab = () => Effect.gen(function* () {
    const app = tabHost(fx.runtime, { repo: { ...REPO, parent: null } });
    const tab: any = new Projects(app, {});
    app.run(tab.read({ all: true }));
    yield* settled(app);
    return { app, tab };
  });

  const prForm = (actions: boolean) => Effect.gen(function* () {
    const app = tabHost(fx.runtime, { repo: REPO, tab: actions ? "actions" : "prs" });
    const tab: any = actions ? new Actions(app, {}) : new Prs(app, {});
    app.tabObj = tab;
    call((c) => (actions ? tab.runWorkflow(c) : tab.newPr(c)));
    yield* settled(app);
    return tab;
  });

  function windowOf(props: any) {
    h.props = props;
    const g: any = new GitHub();
    g.init(props, cx);
    g.size = SIZE;
    return g;
  }

  /** Every state, drawn in the shown look: its name and what it drew. */
  const states = () => Effect.gen(function* () {
    const out: Record<string, unknown> = {};
    const draw = (name: string, f: () => unknown) => { out[name] = tree(f()); };

    for (const focus of ["list", "checks", "main"]) draw(`prs-${focus}`, () => prsTab(focus).render(theme, SIZE));
    for (const focus of ["runs", "graph", "log"]) draw(`actions-${focus}`, () => actionsTab(focus).render(theme, SIZE));
    const { tab } = yield* projectsTab();
    draw("projects-board", () => tab.render(theme, SIZE));
    call((c) => tab.key("l", { modifiers: {} }, c));
    call((c) => tab.key("l", { modifiers: {} }, c));
    call((c) => tab.key("e", { modifiers: {} }, c));
    draw("projects-fields-menu", () => tab.render(theme, SIZE));
    call((c) => tab.key("escape", { modifiers: {} }, c));
    call((c) => tab.key("space", { modifiers: {} }, c));
    draw("projects-carrying", () => tab.render(theme, SIZE));
    call((c) => tab.key("escape", { modifiers: {} }, c));
    tab.detailOpen = true;
    draw("projects-detail", () => tab.render(theme, SIZE));
    const pr = yield* prForm(false);
    draw("pr-form", () => pr.render(theme, SIZE));
    const wf = yield* prForm(true);
    draw("dispatch-form", () => wf.render(theme, SIZE));
    const w = windowOf({ folder: "/src/app", overlay: "w1" });
    draw("window", () => w.render());
    w.picker = { title: "PULL REQUESTS", at: 0, rows: [{ label: "New pull request…", sub: "n", go() {} }, { label: "Diff of #42", sub: "d", go() {} }], near: { x: 120, y: 80 } };
    draw("window-picker", () => w.render());
    w.picker = null;
    w.confirm = { text: "Re-run the failed jobs of #560?", go() {} };
    draw("window-confirm", () => w.render());
    w.confirm = null;
    const p = windowOf({ folder: "/src/app", slot: "s1" });
    draw("pane", () => p.render());
    return out;
  });

  return { REPO, SIZE, NOW, prList, rollup, prsTab, actionsTab, projectsTab, prForm, windowOf, states };
}
