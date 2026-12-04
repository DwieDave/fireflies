// The git window on a phone (docs/touch-mods.md, concept A's git sheet):
// drawn from the same state and actions as the desktop's at 393x852 with the
// phone test layer, in both looks; and the desktop's draw unchanged (each
// state's element tree recorded before the phone layout existed; their
// hashes in scripts/git-touch.desktop.json). Elements record what they're
// asked to draw; git is real (a scratch repo) through the kit's test layers;
// herdr is git-host.ts' one stand-in with the device the test says.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// GT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record both copies and diff them.
import { test, expect, mock } from "bun:test";
import { mkdirSync, rmSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { Effect } from "effect";
import { DESKTOP } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, deviceTest } from "@fireflies/kit/testing";
import { drained, gitHerdr, gitServices, hostContext, newHost } from "./git-host.ts";
import { make, tree, byId, callOf, texts, layouts, theme as baseTheme } from "./draw-record.ts";

const DIR = join(realpathSync(tmpdir()), "git-touch-test");
const repo = join(DIR, "repo");
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Ada", GIT_AUTHOR_EMAIL: "a@x", GIT_COMMITTER_NAME: "Ada", GIT_COMMITTER_EMAIL: "a@x", GIT_AUTHOR_DATE: "2020-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z" };
const sh = (cmd: string) => { const r = spawnSync("sh", ["-c", cmd], { cwd: repo, env: ENV, encoding: "utf8" }); if (r.status !== 0) throw new Error(cmd + r.stderr); return r.stdout; };
rmSync(DIR, { recursive: true, force: true });
mkdirSync(repo, { recursive: true });
sh("git init -q -b main && printf 'a\\nb\\nc\\n' > a.txt && mkdir -p docs && echo d > docs/old.md && git add . && git commit -qm one && git checkout -qb side && echo s > s.txt && git add s.txt && git commit -qm two && git checkout -q main && printf 'a\\nB\\nc\\n' > a.txt && echo n > new.txt && echo k > docs/kept.md && git add docs/kept.md && git rm -q docs/old.md && git tag v1 && echo w > w.txt && git stash push -q -u -m 'wip' -- w.txt");

const dev = deviceTest(DESKTOP);
const theme: any = new Proxy({ ...baseTheme, done: "#00ff00", blocked: "#ff0000", working: "#ffff00", accent_foreground: "#080808" }, { get: (o: any, k) => o[k] ?? "#808080" });
const host = newHost();
host.zoom = 0.9;
host.platform = "macos";
let looks = 0;
/** Draws from here on in `name`'s look on `d` (a new layout name: the look library reads it again). */
const use = (name: "nocturne" | "main", d = DESKTOP) => { host.layout = layouts[name]; looks += 1; host.layoutName = `${name}-${looks}`; dev.set(d); };
mock.module("herdr", () => ({ ...gitHerdr(host, theme), device: () => dev.device() }));
mock.module("gpui-kit", () => ({ View: class {}, div: make("div"), svg: make("svg"), img: make("img"), PathBuilder: { fill: () => make("path")() }, Background: { checkerboard: (...a: unknown[]) => ({ checker: a }) } }));
class Input { v = ""; constructor(o: any) { this.v = o?.value ?? ""; } on() { return true; } value() { return this.v; } set_value(v: string) { this.v = v; } focus() {} release() { return true; } }
/** How many input states the view made: the app refuses one made during a draw (gpui-shell). */
let inputsMade = 0;
mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex"), InputState: { new: (o: any) => { inputsMade += 1; return new Input(o); } }, Input: { new: make("Input") }, TextareaState: { new: (o: any) => new Input(o) }, Textarea: { new: make("Textarea") } }));
(globalThis as any).window = { paint_path: (...a: unknown[]) => make("paint_path")(...a) };

const { default: GitView } = await import("../defaults/mods/git/main.ts");
const { runtime, useServices } = await import("../defaults/mods/git/fx.ts");
const { FolderWatchStill } = await import("../defaults/mods/git/watch.ts");
useServices(gitServices(ENV, FolderWatchStill).layer);
const runFx = <A, E>(e: Effect.Effect<A, E, any>): Promise<A> => runtime.managed().runPromise(e);
const { cx, advance } = hostContext();

/** A window opened on the repo, read, `size` big. */
const opened = (size = { width: 1100, height: 700 }) => Effect.gen(function* () {
  host.props = { folder: repo, overlay: "w1" };
  const v: any = new GitView();
  v.init(host.props, cx);
  yield* drained(v);
  v.size = size;
  return v;
});

/** A recorded tree as text, what differs from run to run taken out: the scratch repo's path, ages. */
const stable = (v: unknown) => JSON.stringify(tree(v)).split(repo).join("<repo>").split(DIR).join("<dir>").replace(/\b\d+(s|m|h|d|w|mo|y)\b/g, "<age>");
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** The desktop states drawn, by name: each a window brought to it. */
const DESKTOP_STATES: Record<string, (v: any) => void> = {
  files: () => {},
  branches: (v) => v.setPanel("branches"),
  commits: (v) => v.setPanel("commits"),
  stash: (v) => v.setPanel("stash"),
  menu: (v) => v.menu({ title: "A menu", items: [{ key: "a", label: "First" }, { key: "d", label: "Drop", danger: true }] }),
  confirm: (v) => v.ask({ title: "Confirm", text: "Sure?", go: () => {} }),
  narrow: (v) => { v.size = { width: 500, height: 700 }; },
};

/** Every desktop state in `look`: name -> its stable tree. */
const drawDesktop = (look: "nocturne" | "main") => Effect.gen(function* () {
  const out: Record<string, string> = {};
  for (const [name, bring] of Object.entries(DESKTOP_STATES)) {
    use(look);
    const v = yield* opened();
    bring(v);
    yield* drained(v);
    v.render();
    out[`${look}:${name}`] = stable(v.render());
    v.popups.close();
  }
  return out;
});

const RECORDED = `${import.meta.dir}/git-touch.desktop.json`;

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", () => runFx(Effect.gen(function* () {
  const now = { ...(yield* drawDesktop("nocturne")), ...(yield* drawDesktop("main")) };
  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));
  if (process.env.GT_RECORD !== undefined) {
    writeFileSync(process.env.GT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.GT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));
    return;
  }
  const before: Record<string, string> = JSON.parse(readFileSync(RECORDED, "utf8"));
  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
})));

// ---- the phone

const { BINDINGS } = await import("../defaults/mods/git/keys.ts");
const { BY_FINGER, SHEET_CONTEXTS, BAR_ACTS, holdActions, moreActions } = await import("../defaults/mods/git/phone-acts.ts");

/** A window on the phone in `look`, drawn at 393x852. */
const onPhone = (look: "nocturne" | "main") => Effect.gen(function* () {
  use(look, PHONE);
  return yield* opened({ ...PHONE_SIZE });
});
const press = (el: unknown) => callOf(el, "on_mouse_down")[0]![1] as (e: unknown, cx: unknown) => void;
const click = (el: unknown) => callOf(el, "on_click")[0]![0] as (e: unknown, cx: unknown) => void;
/** A finger on `id` (down at x, moved to `to`, up), on the window as drawn now. */
const finger = (v: any, id: string, to: number | null = null) => {
  const drawn = v.render();
  press(byId(drawn, id))({ position: { x: 20, y: 300 } }, cx);
  const root = byId(drawn, "git-phone");
  if (to !== null) (callOf(root, "on_mouse_move")[0]![0] as any)({ position: { x: 20 + to, y: 302 } }, cx);
  const slid = v.render();
  (callOf(root, "on_mouse_up")[0]![1] as any)({}, cx);
  return slid;
};
const tap = (v: any, id: string) => click(byId(v.render(), id))({}, cx);
const json = (v: unknown) => JSON.stringify(tree(v));

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the sheet: the branch, the chips, Staged and Changes in rows of 56, the commit bar at the foot, no key hints`, () => runFx(Effect.gen(function* () {
    const v = yield* onPhone(look);
    const d = v.render();
    const words = texts(d);
    expect(byId(d, "git-phone")).toBeDefined();
    expect(byId(d, "git-head")).toBeUndefined(); // the desktop's title bar
    expect(words).toContain("main");
    expect(words).toContain("changes 4");
    for (const chip of ["log", "branches", "stash", "tags", "remotes", "worktrees", "review", "reflog", "status"]) expect(words).toContain(chip);
    const groups = look === "nocturne" ? ["STAGED · 2", "CHANGES · 2"] : ["Staged · 2", "Changes · 2"];
    for (const g of groups) expect(words).toContain(g);
    for (const id of ["gp-staged-docs/kept.md", "gp-staged-docs/old.md", "gp-change-a.txt", "gp-change-new.txt"]) expect(JSON.stringify(callOf(byId(d, id), "min_h"))).toBe("[[56]]");
    expect(texts(byId(d, "gp-change-a.txt"))).toEqual(["M", "a.txt"]);
    expect(texts(byId(d, "gp-staged-docs/old.md"))).toEqual(["D", "old.md", "docs"]);
    expect(byId(d, "gp-message")).toBeDefined();
    expect(texts(byId(d, "gp-bar"))).toEqual(["amend", "commit 2"]);
    expect(JSON.stringify(callOf(byId(d, "gp-bar"), "pb"))).toBe(`[[${12 + 34}]]`);
    expect(JSON.stringify(callOf(byId(d, "gp-head-more"), "size"))).toBe("[[44]]");
    // no keys drawn: the options bar and its hints are the desktop's
    expect(words.some((w) => /^(esc|enter|space|ctrl-.|\? keys)$/.test(w))).toBe(false);
    expect(json(d).includes("checker")).toBe(look === "nocturne");
    expect(json(d).includes('"rounded"')).toBe(look === "main");
  })));
}

test("on a phone the commit message's field is made in init, never during a draw (the app refuses input state made in a render)", () => runFx(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  expect(v.touch.message).not.toBeNull();
  const before = inputsMade;
  v.render();
  v.render();
  expect(inputsMade).toBe(before);
  // The desktop makes none for the phone's bar (the look reads the device again on the next turn).
  use("nocturne");
  yield* Effect.promise(() => new Promise<void>((r) => setTimeout(r, 0)));
  const desk = yield* opened();
  expect(desk.touch.message).toBeNull();
})));

test("a tap on a changed file opens its lines full-screen: the file in the head, no frame or keys, picked by hunk, the bar saying what it does on this side; ‹ back", () => runFx(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  finger(v, "gp-change-a.txt");
  yield* drained(v);
  expect(v.staging?.file.path).toBe("a.txt");
  expect(v.staging?.hunkMode).toBe(true);
  const d = v.render();
  expect(byId(d, "gp-diff")).toBeDefined();
  expect(texts(byId(d, "gp-head"))).toEqual(expect.arrayContaining(["a.txt", "unstaged · a.txt"]));
  expect(texts(byId(d, "gp-bar"))).toEqual(["discard", "by line", "stage"]);
  expect(texts(d)).toContain("hunk 1 of 1 picked: 2 lines · tap a line for another");
  const words = texts(d);
  expect(words.some((w) => /Unstaged changes|Staged changes|tab: other side|hunk mode/.test(w))).toBe(false);
  expect(byId(d, "gp-sides")).toBeUndefined(); // one side only
  tap(v, "gp-bar-hunk-mode");
  expect(texts(byId(v.render(), "gp-bar"))).toEqual(["discard", "by hunk", "stage"]);
  tap(v, "gp-bar-hunk-mode");
  tap(v, "gp-head-more");
  const more = texts(byId(v.render(), "gp-held-box"));
  expect(more).toContain("Edit file");
  expect(more.some((w) => / \/ /.test(w))).toBe(false); // no label naming both sides
  v.touch.held = null;
  tap(v, "gp-head-back");
  expect(v.staging).toBe(null);
})));

test("the bar stages the picked hunk, the staged side's bar unstages it; both sides' chips when the file has both; discard asks 'discard lines'", () => runFx(Effect.gen(function* () {
  const v = yield* onPhone("main");
  finger(v, "gp-change-a.txt");
  yield* drained(v);
  tap(v, "gp-bar-discard-pick");
  expect(v.popups.kind).toBe("confirm");
  expect(texts(byId(v.render(), "gp-confirm-box"))).toContain("discard lines");
  v.popups.close();
  tap(v, "gp-bar-stage-pick");
  yield* drained(v);
  expect(sh("git diff --cached --name-only").split("\n")).toContain("a.txt");
  // a.txt is all staged now: its staged side, by line / unstage.
  expect(v.staging?.side).toBe("staged");
  expect(texts(byId(v.render(), "gp-bar"))).toEqual(["by line", "unstage"]);
  tap(v, "gp-bar-stage-pick");
  yield* drained(v);
  expect(sh("git diff --cached --name-only").split("\n")).not.toContain("a.txt");
  tap(v, "gp-head-back");
  // Half staged: a Staged row opens its staged side, the chips switch.
  sh("printf 'a\\nB\\nC\\n' > a.txt && git add a.txt && printf 'A\\nB\\nC\\n' > a.txt");
  yield* v.reloadNow();
  yield* drained(v);
  finger(v, "gp-staged-a.txt");
  yield* drained(v);
  expect(v.staging?.side).toBe("staged");
  expect(texts(byId(v.render(), "gp-sides"))).toEqual(["unstaged", "staged"]);
  tap(v, "gp-side-unstaged");
  yield* drained(v);
  expect(v.staging?.side).toBe("unstaged");
  expect(texts(byId(v.render(), "gp-bar"))).toEqual(["discard", "by line", "stage"]);
  tap(v, "gp-head-back");
  sh("git reset -q a.txt && printf 'a\\nB\\nc\\n' > a.txt");
})));

test("swipe right stages a change (the row slides over 'stage ✓'); left on a staged one unstages it", () => runFx(Effect.gen(function* () {
  const v = yield* onPhone("main");
  const slid = finger(v, "gp-change-new.txt", 100);
  expect(texts(byId(slid, "gp-change-new.txt"))[0]).toBe("stage ✓");
  yield* drained(v);
  expect(v.data.status.files.find((f: any) => f.path === "new.txt").staged).toBe(true);
  finger(v, "gp-staged-new.txt", -100);
  yield* drained(v);
  expect(v.data.status.files.find((f: any) => f.path === "new.txt").staged).toBe(false);
})));

test("swipe left on a change asks before discarding: the discard menu, at the foot, without keys", () => runFx(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  finger(v, "gp-change-a.txt", -100);
  expect(v.popups.kind).toBe("menu");
  const box = byId(v.render(), "gp-menu-box");
  expect(box).toBeDefined();
  const [height] = callOf(box, "h")[0] as number[];
  expect((callOf(box, "top")[0] as number[])[0]).toBe(852 - 34 - 8 - height!);
  expect(texts(box).some((w) => /discard/i.test(w))).toBe(true);
  expect(texts(box).includes("d")).toBe(false);
  v.popups.close();
  expect(sh("git status --porcelain a.txt").trim()).toBe("M a.txt");
})));

test("a hold opens the row's menu: every action of its keys, at the foot; ⋯ the window's (push, pull)", () => runFx(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  const drawn = v.render();
  press(byId(drawn, "gp-change-a.txt"))({ position: { x: 20, y: 300 } }, cx);
  yield* advance(450); // the hold's time: still down, still there
  const labels = texts(byId(v.render(), "gp-held-box"));
  expect(labels[0]).toBe("a.txt");
  for (const b of holdActions("files")) expect(labels).toContain(b.label);
  v.touch.held = null;
  tap(v, "gp-head-more");
  const more = texts(byId(v.render(), "gp-held-box"));
  expect(more).toContain("Push");
  expect(more).toContain("Pull");
  expect(more).not.toContain("Keybindings menu");
})));

test("a hold's Edit file opens the editor mod on the file (a phone floats no terminal); the desktop keeps $EDITOR in a floating terminal", () => runFx(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  press(byId(v.render(), "gp-change-a.txt"))({ position: { x: 20, y: 300 } }, cx);
  yield* advance(450);
  expect(texts(byId(v.render(), "gp-held-box"))).toContain("Edit file");
  const before = host.commands.length;
  tap(v, "gp-act-edit");
  const asked = host.commands.slice(before);
  expect(asked).toEqual([["editor.open", { path: `${repo}/a.txt` }]]);
  use("nocturne");
  yield* Effect.promise(() => new Promise<void>((r) => setTimeout(r, 0)));
  const desk = yield* opened();
  const at = host.commands.length;
  desk.run("edit", cx);
  expect(host.commands.slice(at).map(([name]) => name)).toEqual(["terminal.open"]);
})));

test("the chips: log lists the commits with pull and push in the bar; a tap on a commit drills into its files, ‹ comes back", () => runFx(Effect.gen(function* () {
  const v = yield* onPhone("main");
  tap(v, "gp-tab-log");
  yield* drained(v);
  expect(v.panel).toBe("commits");
  const d = v.render();
  expect(texts(byId(d, "gp-commits-0"))).toContain("one");
  expect(texts(byId(d, "gp-bar"))).toEqual(["pull", "push"]);
  finger(v, "gp-commits-0");
  yield* drained(v);
  expect(v.ctxOf(v.panel)).toBe("commitFiles");
  expect(byId(v.render(), "gp-head-back")).toBeDefined();
  tap(v, "gp-head-back");
  expect(v.ctxOf(v.panel)).toBe("commits");
  tap(v, "gp-tab-stash");
  yield* drained(v);
  expect(texts(byId(v.render(), "gp-stash-0"))).toContain("On main: wip");
})));

test("the commit bar commits what's staged with the message typed, the field emptied", () => runFx(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  v.render();
  v.touch.message.set_value("docs: kept");
  tap(v, "gp-commit");
  yield* drained(v);
  expect(sh("git log -1 --format=%s").trim()).toBe("docs: kept");
  expect(v.touch.message.value()).toBe("");
  expect(texts(byId(v.render(), "gp-bar"))).toEqual(["amend", "commit 0"]);
  sh("git reset -q --soft HEAD~1");
})));

test("a confirm on the phone: its words and two buttons at the foot, the yes naming the act; yes runs it", () => runFx(Effect.gen(function* () {
  const v = yield* onPhone("main");
  let said = 0;
  v.ask({ title: "Drop", text: "Drop it?", danger: true, go: () => { said += 1; } });
  const d = v.render();
  expect(texts(byId(d, "gp-confirm-box"))).toEqual(["Drop", "Drop it?", "cancel", "drop"]);
  expect(JSON.stringify(callOf(byId(d, "gp-confirm-box"), "bottom"))).toBe(`[[${8 + 34}]]`);
  tap(v, "gp-cf-yes");
  expect(said).toBe(1);
  expect(v.popups.open).toBe(false);
})));

test("every key's action has a place on the phone: a row's hold menu, ⋯, the bar, a popup's sheet, or a finger's own", () => {
  const missing: string[] = [];
  for (const [ctx, , action, , flags] of BINDINGS as readonly (readonly [string, readonly string[], string, string, string])[]) {
    if (SHEET_CONTEXTS.has(ctx as any) || BY_FINGER.has(action as any) || flags.includes("hidden")) continue;
    const held = (c: string) => holdActions(c as any).some((b) => b.action === action);
    const reached = ctx === "global" ? moreActions().some((b) => b.action === action)
      : ctx === "list" ? ["files", "commits", "branches", "stash"].every(held)
      : held(ctx) || (BAR_ACTS.get(ctx as any) ?? []).includes(action as any);
    if (!reached) missing.push(`${ctx}:${action}`);
  }
  expect(missing).toEqual([]);
});
