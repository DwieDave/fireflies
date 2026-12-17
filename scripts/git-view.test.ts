// The git window (git/main.ts) on a real scratch repo: herdr and
// gpui are stand-ins, but exec runs the real git, so reading, the panels,
// keys and actions run through the window's code down to git.
import { test, expect, mock, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, realpathSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Deferred, Effect } from "effect";
import { drained, gitHerdr, gitServices, hostContext, newHost } from "./git-host.ts";

const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Ada Lovelace", GIT_AUTHOR_EMAIL: "a@x", GIT_COMMITTER_NAME: "Ada Lovelace", GIT_COMMITTER_EMAIL: "a@x" };
const dir = realpathSync(mkdtempSync(join(tmpdir(), "git-view-")));
const repo = join(dir, "repo");
function sh(cmd: string, cwd = repo) {
  const r = spawnSync("sh", ["-c", cmd], { cwd, env: ENV, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr}`);
  return r.stdout;
}

// ---- stand-ins: the kit's test layers and the one herdr stand-in (git-host.ts)

const host = newHost();
const files = new Map<string, string>();
const SETTINGS = "/app-home/settings.json";
/** settings.json as the app home holds it (null: none). */
const setSettings = (text: string | null) => (text === null ? files.delete(SETTINGS) : files.set(SETTINGS, text));
mock.module("herdr", () => gitHerdr(host, theme));
const el: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : (...a: any[]) => { for (const x of a) if (typeof x === "function" && String(k) === "when" && a[0]) x(el); return el; }), apply: () => el });
mock.module("gpui-kit", () => ({ View: class {}, div: () => el, svg: () => el, PathBuilder: { fill: () => el }, Background: { checkerboard: () => el } }));
class Input { handlers: Record<string, Function> = {}; v = ""; constructor(o: any) { this.v = o?.value ?? ""; } on(e: string, f: Function) { this.handlers[e] = f; return true; } value() { return this.v; } set_value(v: string) { this.v = v; } focus() {} release() { return true; } fire(e: string) { this.handlers[e]?.({}, cx); } }
mock.module("gpui-base", () => ({
  h_flex: () => el, v_flex: () => el,
  InputState: { new: (o: any) => new Input(o) }, Input: { new: () => el },
  TextareaState: { new: (o: any) => new Input(o) }, Textarea: { new: () => el },
}));
(globalThis as any).window = { paint_path: () => el };
const theme: any = new Proxy({}, { get: (_t, k) => (String(k).startsWith("ansi") ? "#808080" : "#c0c0c0") });

const { cx } = hostContext();

const { default: GitView } = await import("../defaults/mods/git/main.ts");
const { runtime: gitRuntime, useServices } = await import("../defaults/mods/git/fx.ts");
const { FolderWatchStill } = await import("../defaults/mods/git/watch.ts");
useServices(gitServices(ENV, FolderWatchStill, files).layer);
/** An effect of the mod run on its own runtime (the live services over the herdr stand-in). */
const runFx = <A, E>(e: Effect.Effect<A, E, any>): Promise<A> => gitRuntime.managed().runPromise(e);

/** Waits until both of the window's queues are drained. */
/** Until the view's lanes are drained (git-host.ts). */
const settle = (v: any): Promise<void> => runFx(drained(v));

const key = (k: string, mods: any = {}) => ({ key: k.length === 1 ? k.toLowerCase() : k, key_char: k.length === 1 ? k : undefined, modifiers: mods });
/** Each key pressed in turn, the window drawn and its work drained after each. */
const press = (v: any, ...keys: (string | [string, any])[]): Promise<void> =>
  runFx(Effect.forEach(keys, (k) => Effect.andThen(Effect.sync(() => { v.key(Array.isArray(k) ? key(k[0], k[1]) : key(k), cx); v.render(); }), drained(v)), { discard: true }));

beforeAll(() => {
  mkdirSync(repo);
  sh("git init -q -b main && git commit -q --allow-empty -m root");
  sh("printf 'a\\nb\\nc\\n' > f.txt && git add f.txt && git commit -qm 'add f'");
  sh("git checkout -qb side && echo s > s.txt && git add s.txt && git commit -qm 'side work' && git checkout -q main");
  sh("echo m > m.txt && git add m.txt && git commit -qm 'main work' && git merge -q --no-ff side -m 'Merge side'");
  sh("git tag v1 && echo w > w.txt && git stash push -q -u -m 'wip' && printf 'a\\nB\\nc\\nd\\n' > f.txt && echo n > new.txt");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A window on the repo, read and drawn. */
const open = (): Promise<any> => runFx(Effect.gen(function* () {
  host.shared = {};
  const v = new GitView();
  v.init({ folder: repo }, cx);
  yield* drained(v);
  v.render();
  return v;
}));

test("opens on the repo: every panel reads, renders without throwing", async () => {
  const v = await open();
  expect(v.state).toBe("ready");
  expect(v.data.status.head).toBe("main");
  expect(v.data.status.files.map((f: any) => f.path).sort()).toEqual(["f.txt", "new.txt"]);
  expect(v.data.branches.map((b: any) => b.name).sort()).toEqual(["main", "side"]);
  expect(v.data.tags.map((t: any) => t.name)).toEqual(["v1"]);
  expect(v.data.stash.length).toBe(1);
  expect(v.data.commits[0].subject).toBe("Merge side");
  expect(v.graph.width).toBe(2);
  for (const mode of ["normal", "half", "full"]) { v.mode = mode; for (const p of ["status", "files", "branches", "commits", "stash"]) { v.setPanel(p); await settle(v); v.render(); } }
});

test("opening starts in the Files panel's files tab, whatever the folder's window showed last; keys act on the files", async () => {
  host.shared = { "git.state": { [repo]: { panel: "commits", tabOf: { files: "review", branches: "tags", commits: "reflog" }, mode: "half" } } };
  const v = new GitView();
  v.init({ folder: repo }, cx);
  await settle(v);
  v.render();
  expect(v.panel).toBe("files");
  expect(v.tabOf).toEqual({ files: "files", branches: "tags", commits: "reflog" });
  expect(v.focus).toBe("side");
  expect(v.ctx()).toBe("files");
  expect(v.mode).toBe("half");
  v.tree = false; v.render();
  expect(v.item().path).toBe("f.txt");
  await press(v, "j");
  expect(v.item().path).toBe("new.txt");
});

test("narrow: one thing at a time, enter into the main view and esc back", async () => {
  const v = await open();
  v.size = { width: 500, height: 600 };
  v.render();
  v.setPanel("commits"); await settle(v);
  await press(v, "0");
  expect(v.focus).toBe("main");
  v.render();
  await press(v, "escape");
  expect(v.focus).toBe("side");
});

test("files: space stages, the main view shows the diff, c commits through the popup", async () => {
  const v = await open();
  v.setPanel("files"); v.tree = false; v.moveTo(0); await settle(v);
  expect(v.item().path).toBe("f.txt");
  expect(v.main.rows.some((r: any) => r.kind === "+" && r.text === "B")).toBe(true);
  await press(v, "space");
  expect(sh("git diff --cached --name-only").trim()).toBe("f.txt");
  await press(v, "c");
  expect(v.popups.kind).toBe("commit");
  v.popups.top.input.set_value("feat: B and d");
  v.popups.top.desc.set_value("the body");
  await press(v, "enter");
  expect(sh("git log -1 --format=%B").trim()).toBe("feat: B and d\n\nthe body");
  expect(v.logs.some((e: any) => e.title === "Commit" && e.ok)).toBe(true);
});

test("staging lines: enter, space stages one line, tab and the staged side", async () => {
  const v = await open();
  sh("printf 'a\\nX\\nc\\nY\\n' > f.txt");
  v.read(v.reloadNow()); await settle(v);
  v.setPanel("files"); v.tree = false; v.moveTo(0); await settle(v);
  await press(v, "enter");
  expect(v.focus).toBe("main");
  expect(v.staging.rows[v.staging.cur].kind).toBe("-");
  await press(v, "j", "space"); // the "+X" line
  expect(sh("git diff --cached").includes("+X")).toBe(true);
  expect(sh("git diff --cached").includes("+Y")).toBe(false);
  expect(v.staging.other).not.toBe(null);
  await press(v, "tab");
  expect(v.staging.side).toBe("staged");
  await press(v, "a", "space"); // hunk mode: unstage the whole hunk
  expect(sh("git diff --cached")).toBe("");
  await press(v, "escape");
  expect(v.focus).toBe("side");
  sh("git checkout -q -- f.txt");
});

test("branches: n makes a branch, space checks out, d deletes with a confirm", async () => {
  const v = await open();
  v.setPanel("branches"); await settle(v);
  await press(v, "n");
  expect(v.popups.kind).toBe("prompt");
  v.popups.top.input.set_value("feat/new");
  await press(v, "enter");
  expect(sh("git branch --show-current").trim()).toBe("feat/new");
  const i = v.items("branches").findIndex((b: any) => b.name === "main");
  v.moveTo(i);
  await press(v, "space");
  expect(sh("git branch --show-current").trim()).toBe("main");
  v.moveTo(v.items("branches").findIndex((b: any) => b.name === "feat/new"));
  await press(v, "d");
  expect(v.popups.kind).toBe("menu");
  await press(v, "c");
  expect(v.popups.kind).toBe("confirm");
  await press(v, "enter");
  expect(sh("git branch --list feat/new").trim()).toBe("");
});

test("commits: wide mode, enter shows files, r rewords HEAD, z undoes it", async () => {
  const v = await open();
  await press(v, "4", "+");
  expect(v.mode).toBe("half");
  v.render();
  await press(v, "enter");
  expect(v.sub().kind).toBe("commitFiles");
  await press(v, "escape");
  expect(v.sub()).toBe(null);
  const before = sh("git rev-parse HEAD").trim();
  await press(v, "r");
  expect(v.popups.kind).toBe("commit");
  v.popups.top.input.set_value("Merge side, reworded");
  await press(v, "enter");
  expect(sh("git log -1 --format=%s").trim()).toBe("Merge side, reworded");
  await press(v, "z");
  expect(v.popups.kind).toBe("confirm");
  await press(v, "enter");
  expect(sh("git rev-parse HEAD").trim()).toBe(before);
  await press(v, "Z");
  await press(v, "enter");
  expect(sh("git log -1 --format=%s").trim()).toBe("Merge side, reworded");
});

test("commits: squash below a straight line, drop asks, merges are refused", async () => {
  const v = await open();
  sh("git stash push -q -u -m tmp && echo 1 > one.txt && git add . && git commit -qm one && echo 2 > two.txt && git add . && git commit -qm two");
  v.read(v.reloadNow()); await settle(v);
  v.setPanel("commits"); v.moveTo(0); await settle(v);
  await press(v, "s");
  expect(v.popups.kind).toBe("confirm");
  await press(v, "enter");
  expect(sh("git log -2 --format=%s").trim().split("\n")[0]).toBe("one");
  expect(sh("git show --stat --format= HEAD")).toContain("two.txt");
  v.moveTo(v.commitList().findIndex((c: any) => c.parents.length > 1)); await settle(v); // a merge
  await press(v, "d");
  expect(v.popups.top.error).toBe(true);
  await press(v, "escape");
  sh("git stash pop -q");
});

test("stash: space applies, d drops with a confirm", async () => {
  const v = await open();
  sh("git stash push -q -u -m keep");
  v.read(v.reloadNow()); await settle(v);
  await press(v, "5");
  expect(v.items("stash")[0].subject).toContain("keep");
  await press(v, "space");
  expect(sh("git status --porcelain")).not.toBe("");
  await press(v, "d", "enter");
  expect(sh("git stash list")).not.toContain("keep");
});

test("review: the Files panel's Review tab marks and hides like diff", async () => {
  sh("echo r > review.txt && echo r > review2.txt");
  const v = await open();
  v.setPanel("files"); v.setTab("review"); await settle(v);
  expect(v.ctx()).toBe("review");
  const n = v.items("review").length;
  expect(n).toBeGreaterThan(0);
  await press(v, "space");
  expect(v.review.marks().size).toBe(1);
  expect((host.shared["diff.reviewed"] as any)[v.git.root].length).toBe(1);
  await press(v, "a");
  expect(v.review.marks().size).toBe(n);
  await press(v, "a");
  expect(v.review.marks().size).toBe(0);
  await press(v, "s");
  expect(v.review.scope).toBe("branch");
  await press(v, "q");
  sh("rm review.txt review2.txt");
});

test("review against a given base: props { review, scope: \"branch\", base } diff since that branch, and a pane keeps it", async () => {
  const opened = (props: any): Promise<any> => runFx(Effect.gen(function* () {
    host.shared = {};
    const v = new GitView();
    v.init(props, cx);
    yield* drained(v);
    v.render();
    return v;
  }));
  // Since main (main itself): main's own commits aren't in it.
  const own = await opened({ folder: repo, review: true, scope: "branch" });
  expect(own.review.base).toBeNull();
  expect(own.review.files.map((f: any) => f.path)).not.toContain("m.txt");
  // Since side (the orchestra desk's integrate): main's work since side left it is.
  const v = await opened({ folder: repo, review: true, scope: "branch", base: "side" });
  expect(v.review.base).toBe("side");
  expect(v.review.since).toBe("side");
  expect(v.review.scopeName()).toBe("since side");
  expect(v.review.files.map((f: any) => f.path)).toContain("m.txt");
  expect(v.showNow()).toMatchObject({ kind: "review", scope: "branch", base: "side" });
});

test("keys: ? opens the keys overview (keyhelp.ts), its rows run; the bar follows the context; right-click has the row's actions", async () => {
  const v = await open();
  v.setPanel("commits"); await settle(v);
  await press(v, "?");
  expect(v.popups.kind).toBe("keys");
  expect(v.popups.top.rows.some((x: any) => x[1] === "Squash into the commit below")).toBe(true);
  expect(v.popups.top.sections.map((x: any) => x.title)).toEqual(expect.arrayContaining(["global"]));
  v.render();
  // ? closes it as esc does; j moves the cursor over the rows.
  await press(v, "?");
  expect(v.popups.open).toBe(false);
  await press(v, "?");
  await press(v, "j");
  expect(v.popups.top.sel).toBe(1);
  await press(v, "escape");
  expect(v.popups.open).toBe(false);
  v.rowMenu("commits", 0, cx);
  expect(v.popups.top.items.find((x: any) => x.label === "Drop").danger).toBe(true);
  await press(v, "escape");
  v.render();
});

test("menus: a row's key opens its menu under the selected row, a right-click's entries open theirs at the press, a global key's in the middle", async () => {
  const v = await open();
  v.size = { width: 1200, height: 800 };
  v.setPanel("branches"); v.moveTo(0); await settle(v);
  v.render();
  // The side panels as drawn (their on_size_change): status 30, files 200, branches 220, 350 wide.
  v.panelPx = { status: { width: 350, height: 30 }, files: { width: 350, height: 200 }, branches: { width: 350, height: 220 } };
  // s (the row's Sort order…, one of its right-click entries): under the selected row, in the branches panel.
  await press(v, "s");
  expect(v.popups.kind).toBe("menu");
  expect(v.popups.top.at).toEqual({ x: 7, y: 34 + 4 + 7 + (30 + 12) + (200 + 12) + 7, w: 348, h: 18 });
  await press(v, "escape");
  // The main view has the keys: no row to stand at, the middle.
  v.focus = "main";
  expect((await import("../defaults/mods/git/menu-anchor.ts")).rowAnchor(v, "branches")).toBeNull();
  v.focus = "side";
  // A right-click at the pointer: its menu there, and the menu its entry opens there too.
  v.mouse = { x: 1150, y: 760 };
  v.rowMenu("branches", 0, cx);
  expect(v.popups.top.at).toEqual({ x: 1150, y: 760 });
  const sort = v.popups.top.items.findIndex((x: any) => x.label === "Sort order…");
  v.popups.top.items[sort].go(cx);
  expect(v.popups.top.title).not.toBe("");
  expect(v.popups.top.at).toEqual({ x: 1150, y: 760 });
  await press(v, "escape");
  // A global key (@, the command log's options): the middle.
  await press(v, "@");
  expect(v.popups.kind).toBe("menu");
  expect(v.popups.top.at).toBeNull();
  await press(v, "escape");
});

test("ctrl-p opens the main view as a pane (ctrl-shift-p a tab); the pane shows it and q closes it", async () => {
  const v = await open();
  v.overlay = "w1";
  v.setPanel("commits"); v.moveTo(0); await settle(v);
  host.commands.length = 0;
  await press(v, ["p", { control: true }]);
  const [name, args] = host.commands.find(([n]) => n === "pane.split")!;
  expect(name).toBe("pane.split");
  expect(args.mod).toBe("git");
  expect(args.props.show).toEqual({ kind: "commit", hash: v.data.commits[0].hash });
  await press(v, ["p", { control: true, shift: true }]);
  expect(host.commands.some(([n, a]) => n === "tab.new" && a.mod === "git")).toBe(true);
  // right-click menus offer it too
  v.rowMenu("commits", 0, cx);
  expect(v.popups.top.items.some((x: any) => x.key === "ctrl-p")).toBe(true);
  await press(v, "escape");

  // the pane: its props as the window sent them
  const pane = new GitView();
  host.props = args.props;
  pane.init(args.props, cx);
  host.props = null;
  await settle(pane);
  expect(pane.state).toBe("ready");
  pane.render();
  expect(pane.ctx()).toBe("main");
  expect(pane.main.title.startsWith("Patch")).toBe(true);
  host.commands.length = 0;
  await press(pane, "q");
  expect(host.commands.some(([n]) => n === "pane.close")).toBe(true);
});

test("branches: the main view shows the branch's log on the lane graph; ctrl-p opens it as a log pane", async () => {
  const v = await open();
  v.setPanel("branches"); await settle(v);
  v.moveTo(v.items("branches").findIndex((b: any) => b.name === "main")); await settle(v);
  const rows = v.main.rows;
  expect(v.main.title).toBe("Log · main");
  const heads = rows.filter((r: any) => r.kind === "log" && r.node);
  expect(heads.length).toBeGreaterThan(2);
  expect(heads[0].parts[0][0]).toMatch(/^commit [0-9a-f]{7}$/);
  expect(rows.some((r: any) => r.kind === "log" && r.parts[0]?.[0] === "Merge: ")).toBe(true);
  expect(rows.some((r: any) => r.kind === "log" && r.parts[0]?.[0] === "Author: ")).toBe(true);
  expect(heads.some((r: any) => r.g.merge)).toBe(true);
  expect(Math.max(...heads.map((r: any) => r.w))).toBe(2);
  v.render();
  expect(v.showNow()).toEqual({ kind: "log", ref: "main" });
});

test("ctrl-p on a working file and on review open those as panes", async () => {
  sh("echo more >> f.txt");
  const v = await open();
  v.setPanel("files"); v.tree = false; v.moveTo(0); await settle(v);
  expect(v.showNow()).toEqual({ kind: "file", path: "f.txt" });
  v.setTab("review"); await settle(v);
  expect(v.showNow()).toMatchObject({ kind: "review", scope: "work", path: "f.txt" });
  sh("git checkout -q -- f.txt");
});

test("opened from GitHub ({pr, back}): q and esc put the GitHub window back", async () => {
  const v = await open();
  v.backTo = { mod: "github", props: { tab: "prs" } };
  let reopened: any = null;
  v.goBack = () => { reopened = v.backTo; };
  await press(v, "q");
  expect(reopened?.mod).toBe("github");
});

/** 310 commits with a side branch open across the cut (made once). */
function longRepo() {
  const long = join(dir, "long");
  if (existsSync(long)) return long;
  mkdirSync(long);
  let stream = "";
  for (let i = 1; i <= 310; i++) {
    const from = i === 1 ? "" : `from :${i - 1}\n`;
    stream += `commit refs/heads/main\nmark :${i}\ncommitter Ada <a@x> ${1700000000 + i} +0000\ndata ${`c${i}`.length}\nc${i}\n${from}${i === 310 ? "merge :5\n" : ""}\n`;
  }
  writeFileSync(join(dir, "long.fi"), stream);
  sh("git init -q -b main && git fast-import --quiet < ../long.fi && git checkout -q main", long);
  return long;
}

test("a log cut at its limit: the rows that fit follow the row height, the open lanes run to the bottom", async () => {
  // 310 commits with a side branch open across the cut: more than the branch
  // log (200) and the Commits panel (300) read.
  const long = longRepo();
  host.shared = {};
  const v = new GitView();
  v.init({ folder: long }, cx);
  await settle(v);
  v.render();

  // The main view first shows a diff (18 px rows), then the branch log (16 px)
  // in the same space: the log fills it rather than keeping the diff's count.
  v.mainPx = { main: 320 };
  v.setPanel("commits"); await settle(v); v.render();
  expect(v.mainVis).toBe(Math.floor(320 / 18));
  v.setPanel("branches"); await settle(v); v.render();
  expect(v.main.title).toBe("Log · main");
  expect(v.mainVis).toBe(Math.floor(320 / 16));

  // The last commit read (the 200th) still has its parent's lane open: the
  // view draws it on below the last row.
  const last = v.main.rows[v.main.rows.length - 1];
  expect(last.g.after.some((c: any) => c != null)).toBe(true);
  const { logTail } = await import("../defaults/mods/git/draw.ts");
  expect(logTail(theme, last, 100)).not.toBe(null);
  expect(logTail(theme, { kind: "log", g: { after: [] }, w: 1 }, 100)).toBe(null);

  // The Commits panel at its limit (300): the same below its last row, also
  // after going wide (taller rows, more rows' worth of height kept).
  expect(v.data.commits.length).toBe(300);
  const end = v.data.commits.length - 1;
  expect(v.graph.rows[end].after.some((c: any) => c != null)).toBe(true);
  expect(v.listTail(theme, "commits", end, 18)).not.toBe(null);
  v.listPx = { commits: 360 };
  v.setPanel("commits"); v.mode = "half"; v.render();
  expect(v.vis.commits).toBe(Math.floor(360 / 32));
  v.mode = "normal"; v.render();
  expect(v.vis.commits).toBe(Math.floor(360 / 18));
});

// The end of every view is reachable with its last row whole, at Developer's
// zoom (0.9) and at 1: a list's height arrives in window px (on_size_change),
// is unzoomed to layout units, and fits whole rows of the list's row height.
for (const zoom of [0.9, 1]) {
  test(`zoom ${zoom}: at the end of every list the last row ends inside the list`, async () => {
    host.zoom = zoom;
    try {
      const { rowWindow } = await import("../defaults/mods/git/draw.ts");
      const { unzoom } = await import("../defaults/mods/git/draw.ts");
      // Each row height the window draws: side lists, wide commits, diffs, the branch log.
      for (const rowH of [18, 32, 16]) {
        for (const raw of [137, 300, 745, 735.5, 1203.3]) { // measured window px
          for (const n of [1, 5, 57, 61, 400]) {
            const { top, vis } = rowWindow(n, 1e9, unzoom(raw), rowH);
            expect(top).toBe(Math.max(0, n - vis)); // G / bottom / the wheel stop here
            const lastBottom = (n - top) * rowH * zoom; // where the last row ends, in window px
            expect(lastBottom).toBeLessThanOrEqual(raw + 0.01);
            if (n > vis) expect(lastBottom + rowH * zoom).toBeGreaterThan(raw); // and no whole row's gap is left
          }
        }
      }
    } finally { host.zoom = 1; }
  });
}

test("a history cut at its limit reads further when its end comes into view: the Commits panel, a branch's commits, the branch log", async () => {
  const long = longRepo();
  host.shared = {};
  const v = new GitView();
  v.init({ folder: long }, cx);
  await settle(v);
  v.listPx = { commits: 360 }; v.mainPx = { main: 320 };
  v.setPanel("commits"); await settle(v); v.render(); await settle(v);
  expect(v.data.commits.length).toBe(300); // the top in view: nothing more read
  // To the end (end, >): the panel reads on, down to the root; the selection stays.
  await press(v, "end");
  expect(v.sel.commits).toBe(299);
  v.render(); await settle(v); v.render();
  expect(v.data.commits.length).toBe(310);
  expect(v.cut("commits")).toBe(false);
  expect(v.items("commits").at(-1).subject).toBe("c1");
  expect(v.graph.rows[309].after.every((c: any) => c == null)).toBe(true); // the lanes end at the root
  v.render(); await settle(v);
  expect(v.data.commits.length).toBe(310); // read once: the whole history is in

  // The branch log in the main view (200 at a time): scrolled to its end, it reads on.
  v.setPanel("branches"); await settle(v); v.render();
  expect(v.main.title).toBe("Log · main");
  expect(v.main.more).toBe("main");
  const before = v.main.rows.length;
  v.focusMain();
  for (let i = 0; i < 400 && v.mainTop + v.mainVis < v.main.rows.length - 1; i++) { v.scrollMain(1); v.render(); }
  const top = v.mainTop;
  await settle(v); v.render(); await settle(v);
  expect(v.main.rows.length).toBeGreaterThan(before);
  expect(v.main.more).toBe(null); // all 310 read
  expect(v.main.rows.some((r: any) => r.parts?.[0]?.[0] === "    c1")).toBe(true);
  expect(v.mainTop).toBe(top); // what was in view stays in view
  // To the very end: the root's last row is in view.
  for (let i = 0; i < 400; i++) { v.scrollMain(1); v.render(); }
  expect(v.mainTop + v.mainVis).toBeGreaterThanOrEqual(v.main.rows.length);

  // enter on the branch: its commits (300), to the end, read on.
  v.focus = "side"; v.setPanel("branches"); await settle(v);
  v.listPx.subCommits = 360;
  await press(v, "enter");
  expect(v.items("subCommits").length).toBe(300);
  await press(v, "end");
  v.render(); await settle(v); v.render();
  expect(v.items("subCommits").length).toBe(310);
  expect(v.cut("subCommits")).toBe(false);

  // A filtered list's end isn't the history's: no read.
  const v2 = new GitView();
  host.shared = {};
  v2.init({ folder: long }, cx);
  await settle(v2);
  v2.listPx = { commits: 360 };
  v2.setPanel("commits"); v2.filters.commits = "c30"; v2.render(); await settle(v2);
  expect(v2.data.commits.length).toBe(300);
});

test("an operation's row spins from the key to its end: push marks the pushed branch, a failure and a throw release it too", async () => {
  const { rowKey } = await import("../defaults/mods/git/items.ts");
  // A clone: main tracks origin/main on a bare remote.
  const remote = join(dir, "busy-remote.git"), work = join(dir, "busy-work");
  sh(`git clone -q --bare ${repo} ${remote} && git clone -q ${remote} ${work}`, dir);
  sh("git commit -q --allow-empty -m 'to push'", work);
  host.shared = {};
  const v = new GitView();
  v.init({ folder: work }, cx);
  await settle(v);
  v.setPanel("commits"); await settle(v); v.render(); // another row is selected: the mark follows the branch, not the selection
  expect(v.selectedRow()).toMatch(/^commit:/);

  v.run("push", cx);
  expect([...v.busyRows.keys()]).toEqual(["branch:main"]); // at once, before git runs
  v.setPanel("branches"); v.render(); // the row draws its mark (busyMark) without throwing
  expect(v.busyRows.has(rowKey("branches", v.items("branches").find((b: any) => b.name === "main")))).toBe(true);
  await settle(v);
  expect(v.busyRows.size).toBe(0); // done
  expect(sh("git log -1 --format=%s main", remote).trim()).toBe("to push");

  // A push that fails (the remote is gone): marked while it runs, released after, the error shown.
  sh(`git commit -q --allow-empty -m 'second' && git remote set-url origin ${join(dir, "nowhere.git")}`, work);
  v.read(v.reloadNow()); await settle(v);
  v.run("push", cx);
  expect(v.busyRows.get("branch:main")).toBe(1);
  await settle(v);
  expect(v.busyRows.size).toBe(0);
  expect(v.popups.kind).toBe("confirm"); // the error popup
  v.popups.close();

  // A row action (the selected commit's revert, refused here) and an operation that throws.
  v.setPanel("commits"); await settle(v);
  const row = v.selectedRow();
  v.exec("Revert", ["revert", "--no-edit", "no-such-commit"]);
  expect(v.busyRows.get(row)).toBe(1);
  await settle(v);
  expect(v.busyRows.size).toBe(0);
  v.popups.close();
  // An operation held open until the test lets it throw.
  const boom = Deferred.makeUnsafe<void>();
  v.spawn(Effect.andThen(Deferred.await(boom), Effect.die(new Error("boom"))));
  expect(v.busyRows.get(row)).toBe(1);
  await runFx(Effect.andThen(Deferred.succeed(boom, undefined), drained(v)));
  expect(v.busyRows.size).toBe(0);
  expect(v.popups.kind).toBe("confirm"); // the throw shown as the error popup
  v.popups.close();

  // Two operations on one row, held open: busy until both end. Fetch all marks no row.
  const one = Deferred.makeUnsafe<void>(), two = Deferred.makeUnsafe<void>();
  v.spawn(Deferred.await(one)); v.spawn(Deferred.await(two));
  expect(v.busyRows.get(row)).toBe(2);
  await runFx(Effect.andThen(Effect.all([Deferred.succeed(one, undefined), Deferred.succeed(two, undefined)]), drained(v)));
  expect(v.busyRows.size).toBe(0);
  v.run("fetch", cx);
  expect(v.busyRows.size).toBe(0);
  await settle(v); v.popups.close();
});

test("worktrees: n checks a branch out under ~/.herdr/worktrees and opens it as a space; space goes to its space; d removes it", async () => {
  host.home = join(dir, "home");
  host.commands.length = 0;
  const v = await open();
  v.setPanel("files"); v.setTab("worktrees"); await settle(v);
  expect(v.items("worktrees").map((w: any) => w.main)).toEqual([true]);
  // n: the prompt offers the branches not checked out anywhere.
  await press(v, "n");
  expect(v.popups.kind).toBe("prompt");
  expect(v.popups.suggestions(v.popups.top).map((s: any) => s.value)).toEqual(["side"]);
  v.popups.top.input.set_value("feat/wt");
  await press(v, "enter");
  const path = join(host.home, ".herdr/worktrees/repo/feat-wt");
  expect(sh("git worktree list --porcelain")).toContain(`worktree ${path}`);
  expect(sh("git -C " + path + " branch --show-current").trim()).toBe("feat/wt");
  expect(host.commands.find(([n]) => n === "space.new")?.[1]).toMatchObject({ folder: path });
  // A space on it now: space goes there instead of making another.
  host.spaces = [{ id: "s9", name: "feat-wt", machine: null, attached: true, folder: path, tabs: [] }];
  host.agents = [];
  v.setTab("worktrees"); await settle(v);
  const i = v.items("worktrees").findIndex((x: any) => x.path === path);
  v.moveTo(i); await settle(v);
  expect(v.main.title).toBe("Worktree · feat/wt");
  expect(v.main.rows.some((r: any) => r.parts?.[1]?.[0] === "feat-wt")).toBe(true);
  host.commands.length = 0;
  await press(v, "space");
  expect(host.commands[0]).toEqual(["space.select", { id: "s9" }]);
  // d: a confirm that names what goes; b also deletes the branch.
  sh(`echo x > ${path}/dirty.txt`);
  await press(v, "d");
  expect(v.popups.kind).toBe("confirm");
  expect(v.popups.top.lines.some(([s]: any) => s.includes("1 uncommitted file"))).toBe(true);
  expect(v.popups.top.lines.some(([s]: any) => s.includes("closes 1 space"))).toBe(true);
  await press(v, "b", "enter");
  expect(sh("git worktree list --porcelain")).not.toContain(path);
  expect(sh("git branch --list feat/wt").trim()).toBe("");
  expect(host.commands.some(([n, a]) => n === "space.close" && a.id === "s9")).toBe(true);
  host.spaces = [];
});

// Upstream's worktree dialog fixes (Herdr 0.1.16), ported to the git window's Worktrees tab.
test("worktrees: settings.json's worktrees.directory says where n checks out (~ is the repo machine's home); a bad one says why", async () => {
  host.home = join(dir, "home");
  setSettings(JSON.stringify({ worktrees: { directory: "~/elsewhere/wt/" } }));
  host.commands.length = 0;
  const v = await open();
  v.setPanel("files"); v.setTab("worktrees"); await settle(v);
  await press(v, "n");
  expect(v.popups.top.note).toContain("~/elsewhere/wt/repo/");
  v.popups.top.input.set_value("dir/one");
  await press(v, "enter");
  const path = join(host.home, "elsewhere/wt/repo/dir-one");
  expect(sh("git worktree list --porcelain")).toContain(`worktree ${path}`);
  sh(`git worktree remove --force ${path} && git branch -D dir/one`);
  setSettings(JSON.stringify({ worktrees: { directory: "relative/wt" } }));
  const WT = await import("../defaults/mods/git/worktrees.ts");
  expect(await runFx(WT.create(v.git, "dir/two"))).toEqual({ error: "worktrees.directory must be an absolute path or start with ~/." });
  setSettings(JSON.stringify({ worktrees: { directory: "/abs/wt" } }));
  expect(await runFx(WT.rootFor("/home/u"))).toBe("/abs/wt");
  setSettings(null);
  expect(await runFx(WT.rootFor("/home/u"))).toBe("/home/u/.herdr/worktrees");
  v.popups.close();
});

test("worktrees: a branch named in another script, with combining marks or with symbols only gets a folder of its own", async () => {
  const { slug } = await import("../defaults/mods/git/worktrees.ts");
  expect(slug("feat/wt")).toBe("feat-wt");
  expect(slug("功能/登录")).toBe("功能-登录");
  expect(slug("ве́тка")).toBe("ве́тка".normalize("NFC"));
  expect(slug("cafe\u0301")).toBe("café");
  expect(slug("@@@")).toMatch(/^branch-[0-9a-f]{8}$/);
  expect(slug("@@@")).not.toBe(slug("###"));
});

test("worktrees: a bare repo kept in <project>/.bare puts its checkouts under the project's name", async () => {
  const { repoName } = await import("../defaults/mods/git/worktrees.ts");
  expect(repoName("/home/u/project/.bare")).toBe("project");
  expect(repoName("/home/u/src/repo")).toBe("repo");
});

test("worktrees: a removal git refuses (a locked checkout) keeps the spaces on it", async () => {
  host.home = join(dir, "home");
  setSettings(null);
  const path = join(host.home, "wt-locked");
  sh(`git worktree add -q -b locked-one ${path} HEAD && git worktree lock --reason "on a usb disk" ${path}`);
  const v = await open();
  const WT = await import("../defaults/mods/git/worktrees.ts");
  const closed: string[] = [];
  const space = { id: "s7", name: "locked", machine: null, attached: true, folder: path, tabs: [] };
  const error = await runFx(WT.removeOne(v.git, { path, branch: "locked-one" }, { spaces: [space as any] }, { closeSpace: (s) => closed.push(s.id) }));
  expect(error).toBe("This worktree is locked: on a usb disk");
  expect(closed).toEqual([]);
  expect(sh("git worktree list --porcelain")).toContain(`worktree ${path}`);
  sh(`git worktree unlock ${path}`);
  expect(await runFx(WT.removeOne(v.git, { path, branch: "locked-one" }, { spaces: [space as any], branch: true }, { closeSpace: (s) => closed.push(s.id) }))).toBe("");
  // Closed once git took the checkout away, not before.
  expect(closed).toEqual(["s7"]);
  expect(sh("git worktree list --porcelain")).not.toContain(path);
});

// The Agents line named every agent "agent": it read a.name, which herdr's agent listing doesn't have.
test("worktrees: the main view names the agents in a checkout by their program", async () => {
  host.home = join(dir, "home");
  sh(`git worktree add -q -b named ${join(host.home, "wt-n")} HEAD`);
  host.agents = [{ pane: "p1", status: "working", title: "fix the parser", program: { key: "claude", name: "Claude Code" } }];
  host.panes = [{ pane: "p1", tab: "t1", cwd: join(host.home, "wt-n") }];
  const v = await open();
  v.setPanel("files"); v.setTab("worktrees"); await settle(v);
  const i = v.items("worktrees").findIndex((w: any) => w.path === join(host.home, "wt-n"));
  v.moveTo(i); await settle(v);
  const agents = v.main.rows.find((r: any) => r.kind === "text" && r.parts[0][0].startsWith("Agents"));
  expect(agents.parts[1][0]).toBe("Claude Code (working)");
  sh(`git worktree remove --force ${join(host.home, "wt-n")} && git branch -D named`);
  host.agents = []; host.panes = [];
});

test("worktrees: the main checkout can't go; M picks merged ones, U unused ones, d removes the picked", async () => {
  host.home = join(dir, "home");
  sh("git branch done-a && git branch done-b");
  sh(`git worktree add -q ${join(host.home, "wt-a")} done-a && git worktree add -q ${join(host.home, "wt-b")} done-b && git worktree add -q -b fresh ${join(host.home, "wt-c")} HEAD`);
  sh(`cd ${join(host.home, "wt-c")} && git commit -q --allow-empty -m 'not merged'`);
  host.agents = [{ pane: "p1", name: "claude", status: "working" }];
  host.panes = [{ pane: "p1", tab: "t1", cwd: join(host.home, "wt-a") }];
  const v = await open();
  v.setPanel("files"); v.setTab("worktrees"); await settle(v);
  v.moveTo(0); await settle(v);
  await press(v, "d");
  expect(v.popups.top.error).toBe(true);
  await press(v, "enter");
  await press(v, "M");
  expect([...v.wtPicked].sort()).toEqual([join(host.home, "wt-a"), join(host.home, "wt-b")]);
  await press(v, "U");
  expect([...v.wtPicked].sort()).toEqual([join(host.home, "wt-b"), join(host.home, "wt-c")]);
  await press(v, "escape");
  expect(v.wtPicked.size).toBe(0);
  await press(v, "M", "d");
  expect(v.popups.top.title).toBe("Remove 2 worktrees");
  expect(v.popups.top.lines.some(([s]: any) => s.includes("ends 1 agent"))).toBe(true);
  await press(v, "enter");
  const left = sh("git worktree list --porcelain");
  expect(left).not.toContain("wt-a");
  expect(left).not.toContain("wt-b");
  expect(left).toContain("wt-c");
  expect(sh("git branch --list done-a").trim()).toBe("done-a"); // b was off: the branches stay
  sh(`git worktree remove --force ${join(host.home, "wt-c")} && git branch -D fresh done-a done-b`);
  host.agents = []; host.panes = [];
});

test("worktrees: opened from a space's menu with a branch, tab and argv, it makes the worktree at once", async () => {
  host.home = join(dir, "home");
  host.commands.length = 0;
  host.shared = {};
  const v = new GitView();
  v.init({ folder: repo, worktrees: { action: "new", branch: "agent/one", tab: "claude", argv: ["claude"] } }, cx);
  await settle(v); await settle(v);
  expect(v.tabOf.files).toBe("worktrees");
  const path = join(host.home, ".herdr/worktrees/repo/agent-one");
  expect(sh("git worktree list --porcelain")).toContain(path);
  expect(host.commands.find(([n]) => n === "space.new")?.[1]).toEqual({ folder: path, machine: "", tab: "claude", argv: ["claude"] });
  sh(`git worktree remove --force ${path} && git branch -D agent/one`);
});
