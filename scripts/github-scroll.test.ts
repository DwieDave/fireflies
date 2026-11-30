// The GitHub window's lists keep their cursor in view, at zoom 0.9 and 1:
// the Actions view's runs, steps and log, a PR's list and checks, and the
// window's picker; and the job graph's default height. On the one stand-in
// (github-host.ts): every scroll handle records what it was asked to reveal
// (the real one scrolls only as far as it takes to show that row). Its own
// process: it stands in for "herdr".
import { test, expect, beforeEach } from "bun:test";
import { standIn, strings } from "./github-host.ts";
import type { Handle } from "./github-host.ts";

/** The stand-in window's clock: one fixed time, so ages read the same on every run. */
const NOW = Date.parse("2026-11-22T12:00:00Z");

const { h, theme, cx, call, drawing, services } = standIn({ start: NOW });

h.props = { folder: "/src", overlay: "o1" };
(await import("../defaults/mods/github/fx.ts")).useServices(services);
const { default: Actions, graphHeight } = await import("../defaults/mods/github/actions.ts");
const { default: Prs } = await import("../defaults/mods/github/prs.ts");
const { default: GitHub } = await import("../defaults/mods/github/main.ts");


const app = () => ({ repo: { full: "me/app", url: "https://github.com/me/app" }, kick() {}, focusSelf() {}, refresh() {}, spawn() {}, run() {}, openUrl() {}, dragged: () => false, resize() {}, now: () => NOW });
const last = (s: Handle) => s.calls.at(-1)?.[0];
const press = (v: any, k: string) => call((c) => v.key(k, { modifiers: {} }, c));

beforeEach(() => { h.zoom = 1; });

/** A run whose job has `n` steps, `failed` (an index) the one that failed. */
function actionsWith(n: number, failed: number | null = null) {
  const a: any = new Actions(app(), {});
  const steps = Array.from({ length: n }, (_, i) => ({ number: i + 1, name: `step ${i + 1}`, status: "completed", conclusion: i === failed ? "failure" : "success", started_at: null, completed_at: null }));
  a.runs = [{ id: 1, name: "CI", run_number: 7, status: "completed", conclusion: failed == null ? "success" : "failure", path: "ci.yml", head_sha: "abc" }];
  a.sel = 1;
  a.jobs.set(1, [{ id: 10, name: "Build", status: "completed", conclusion: "success", steps }, { id: 11, name: "Test", status: "completed", conclusion: "failure", steps: steps.map((s) => ({ ...s, conclusion: s.number === 10 ? "failure" : "success" })) }]);
  a.jobSel = 10;
  return a;
}

for (const zoom of [0.9, 1]) {
  test(`actions, zoom ${zoom}: the steps list follows j / k to its last row and back, and a new job's failed step`, () => {
    h.zoom = zoom;
    const a = actionsWith(12);
    a.focus = "steps";
    a.stepsPanel(theme);
    expect(last(a.stepsScroll)).toBe(0);
    for (let i = 1; i < 12; i++) { press(a, "j"); a.stepsPanel(theme); expect(last(a.stepsScroll)).toBe(i); }
    press(a, "j"); a.stepsPanel(theme);
    expect(a.step().number).toBe(12); // stays on the last row
    expect(last(a.stepsScroll)).toBe(11);
    for (let i = 10; i >= 0; i--) { press(a, "k"); a.stepsPanel(theme); expect(last(a.stepsScroll)).toBe(i); }
    // Another job: its failed step (the 10th) is the chosen one, and shown.
    a.focus = "graph";
    a.key(a.columns().length > 1 ? "l" : "j", { modifiers: {} }, cx);
    expect(a.jobSel).toBe(11);
    a.stepsPanel(theme);
    expect(last(a.stepsScroll)).toBe(9);
    // Drawing again without a move asks for nothing: the wheel's scroll stays.
    const n = a.stepsScroll.calls.length;
    a.stepsPanel(theme);
    expect(a.stepsScroll.calls.length).toBe(n);
  });

  test(`actions, zoom ${zoom}: the runs list follows j / k / G / g`, () => {
    h.zoom = zoom;
    const a: any = new Actions(app(), {});
    a.runs = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, name: "CI", run_number: 40 - i, status: "completed", conclusion: "success" }));
    a.sel = 1; a.focus = "runs";
    press(a, "j"); expect(last(a.runsScroll)).toBe(1);
    press(a, "G"); expect(last(a.runsScroll)).toBe(39);
    press(a, "j"); expect(last(a.runsScroll)).toBe(39);
    press(a, "k"); expect(last(a.runsScroll)).toBe(38);
    press(a, "g"); expect(last(a.runsScroll)).toBe(0);
  });

  test(`actions, zoom ${zoom}: the log scrolls by lines from where it is, to its end and back`, () => {
    h.zoom = zoom;
    const a = actionsWith(3);
    const lines = Array.from({ length: 100 }, (_, i) => `line ${i}`);
    a.logs.set(10, new Map([[1, lines]]));
    a.stepSel = 1;
    a.logVis = 20; a.focus = "log";
    press(a, "j");
    expect(a.logAt).toBe(3);
    expect(a.logScroll.calls.at(-1)).toEqual([22, "top"]); // line 22 at the bottom edge: 3 is on top
    // The wheel moved it to line 40 (offset in window px, zoomed).
    a.logScroll.y = -40 * 18 * zoom;
    press(a, "j");
    expect(a.logAt).toBe(43);
    expect(a.logScroll.calls.at(-1)).toEqual([62, "top"]);
    press(a, "G");
    expect(a.logAt).toBe(80);
    expect(a.logScroll.calls.at(-1)).toEqual([99, "top"]); // the last line at the bottom edge
    a.logScroll.y = -80 * 18 * zoom;
    press(a, "j");
    expect(a.logAt).toBe(80); // no further
    press(a, "k");
    expect(a.logAt).toBe(77);
    expect(a.logScroll.calls.at(-1)).toEqual([77, "top"]); // up: that line on top
    a.logScroll.y = -77 * 18 * zoom;
    press(a, "K");
    expect(a.logScroll.calls.at(-1)).toEqual([57, "top"]);
    press(a, "g");
    expect(a.logScroll.calls.at(-1)).toEqual([0, "top"]);
  });

  test(`pull requests, zoom ${zoom}: the list and the checks follow j / k`, () => {
    h.zoom = zoom;
    const p: any = new Prs(app(), {});
    const rollup = Array.from({ length: 14 }, (_, i) => ({ __typename: "CheckRun", name: `check ${i}`, status: "COMPLETED", conclusion: "SUCCESS" }));
    p.list = Array.from({ length: 30 }, (_, i) => ({ number: 100 - i, title: `pr ${i}`, statusCheckRollup: rollup, author: { login: "me" } }));
    p.sel = 100; p.focus = "list";
    press(p, "j"); expect(last(p.listScroll)).toBe(1);
    press(p, "G"); expect(last(p.listScroll)).toBe(29);
    press(p, "k"); expect(last(p.listScroll)).toBe(28);
    p.focus = "checks";
    p.checksPanel(theme);
    for (let i = 1; i < 14; i++) { press(p, "j"); p.checksPanel(theme); expect(last(p.checksScroll)).toBe(i); }
    press(p, "j"); p.checksPanel(theme);
    expect(p.checkSel).toBe(13);
    expect(last(p.checksScroll)).toBe(13);
    for (let i = 12; i >= 0; i--) { press(p, "k"); p.checksPanel(theme); expect(last(p.checksScroll)).toBe(i); }
  });

  test(`the picker, zoom ${zoom}: its cursor stays in view to the last row and back`, () => {
    h.zoom = zoom;
    const g: any = new GitHub();
    g.init({}, cx);
    g.picker = { title: "LINKS", at: 0, rows: Array.from({ length: 30 }, (_, i) => ({ label: `link ${i}`, sub: "", go() {} })) };
    g.pickerPanel(theme);
    expect(last(g.pickerScroll)).toBe(1); // the box's first child is its title
    for (let i = 1; i < 30; i++) { call((c) => g.pickerKey("j", c)); g.pickerPanel(theme); expect(last(g.pickerScroll)).toBe(i + 1); }
    call((c) => g.pickerKey("g", c)); g.pickerPanel(theme); expect(last(g.pickerScroll)).toBe(1);
    call((c) => g.pickerKey("G", c)); g.pickerPanel(theme); expect(last(g.pickerScroll)).toBe(30);
  });
}

test("a right-click's menu stands at the press, on the pressed row; L's links in the middle", () => {
  h.zoom = 0.9;
  const g: any = new GitHub();
  g.init({}, cx);
  // Not drawn yet: no place for a press.
  expect(g.pressAt({ position: { x: 10, y: 10 } })).toBeNull();
  // The body as drawn (window px): a press is taken into it, over the zoom.
  g.bodyBox = { x: 40, y: 70, w: 900, h: 600 };
  expect(g.pressAt({ position: { x: 130, y: 160 } })).toEqual({ x: 100, y: 100 });
  const at = { pressAt: (e: any) => g.pressAt(e) };
  const p: any = new Prs({ ...app(), ...at, get picker() { return g.picker; }, set picker(v) { g.picker = v; } }, {});
  p.list = [{ number: 7, title: "a", author: { login: "me" } }, { number: 6, title: "b", author: { login: "me" } }];
  p.sel = 7;
  p.menu({ position: { x: 130, y: 160 } });
  expect(g.picker).toMatchObject({ title: "PULL REQUESTS", near: { x: 100, y: 100 } });
  g.pickerPanel(theme);
  // From a key (no press): the middle.
  p.menu();
  expect(g.picker.near).toBeNull();
});

test("the job graph: 55 % of the column by default (220..520), a dragged height stays", () => {
  expect(graphHeight(undefined, 680)).toBe(374); // the window at zoom 0.9: a column of six jobs fits
  expect(graphHeight(undefined, 300)).toBe(180); // short: the steps and log keep 120
  expect(graphHeight(undefined, 400)).toBe(220);
  expect(graphHeight(undefined, 1200)).toBe(520);
  expect(graphHeight(200, 680)).toBe(200); // dragged: Developer's
  expect(graphHeight(170, 680)).toBe(170); // the old default only exists once dragged there
  expect(graphHeight(900, 680)).toBe(560); // never past the column
  expect(graphHeight(40, 680)).toBe(100);
  // Six jobs in one column (wires.js: NH 44, GAP_Y 10, PAD 18 above and below) plus the panel's frame fit 374.
  expect(6 * 44 + 5 * 10 + 2 * 18 + 20).toBeLessThanOrEqual(374);
  // Kept per window in sizes.graph only when dragged.
  const a: any = new Actions(app(), {});
  expect(a.save().sizes).toEqual({});
  expect(new (Actions as any)(app(), { sizes: { graph: 210 } }).sizes.graph).toBe(210);
});

test("a pull request's header says when it was opened only once its view is read (a list row has no createdAt)", () => {
  const p: any = new Prs(app(), {});
  p.list = [{ number: 5, title: "a", isDraft: false, headRefName: "h", additions: 1, deletions: 2, reviewDecision: null, updatedAt: "2026-11-13T07:00:00Z", author: { login: "x" }, labels: [], rollup: null }];
  p.sel = 5;
  expect(strings(drawing(() => p.mainPanel(theme))).filter((s) => s.startsWith("opened"))).toEqual([]);
  p.details.set(5, { pr: { number: 5, title: "a", createdAt: new Date(NOW - 3 * 3600_000).toISOString() }, review: [], reviewTag: null, at: Date.now() });
  expect(strings(drawing(() => p.mainPanel(theme))).filter((s) => s.startsWith("opened"))).toEqual(["opened 3h ago"]);
});
