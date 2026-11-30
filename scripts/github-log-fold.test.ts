// The Actions log folds each `##[group]` as GitHub does: shut at first, opened
// and folded again by enter / space (the first group in view), z (every group)
// or a click on its title; line numbers stay GitHub's. Built on the real job
// of scripts/fixtures/github (a failed run: step that GitHub shows with its
// script folded and its output under it). herdr and gpui are stand-ins: every
// element records the text it was given and the mouse handlers it got, in
// order. As in the engine (the one stand-in, github-host.ts), a handler
// registered (or cx.notify() called) while a virtual list's item renderer runs
// throws, and clicks on rows go through the list's one on_item_click. Its own
// process: it stands in for "herdr".
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { standIn, strings } from "./github-host.ts";

const { h, theme, call, drawing, services } = standIn();

h.props = { folder: "/src", overlay: "o1" };
(await import("../defaults/mods/github/fx.ts")).useServices(services);
const { default: Actions } = await import("../defaults/mods/github/actions.ts");
const { logPanel } = await import("../defaults/mods/github/actions-panels.ts");
const { splitLog } = await import("../defaults/mods/github/model.ts");
const { foldLog } = await import("../defaults/mods/github/log-fold.ts");

const dir = `${import.meta.dir}/fixtures/github`;
const steps = JSON.parse(readFileSync(`${dir}/composite-steps.json`, "utf8"));
const log = splitLog(readFileSync(`${dir}/composite-steps.log`, "utf8"), steps);
const key = (a: any, k: string) => call((c) => a.key(k, { modifiers: {} }, c));
const texts = (a: any) => a.logView().lines.map((l: any) => `${l.n} ${l.text}`);

/** The Actions tab on that job, its failed step ("Render preview manifests") chosen, the log focused. */
function actions() {
  const app = { repo: { full: "acme/shop" }, kick() {}, focusSelf() {}, refresh() {}, spawn() {}, openUrl() {}, dragged: () => false, resize() {} };
  const a: any = new Actions(app, {});
  a.runs = [{ id: 1, name: "Build", run_number: 560, status: "completed", conclusion: "failure" }];
  a.sel = 1;
  a.jobs.set(1, [{ id: 10, name: "Preview / Deploy preview", status: "completed", conclusion: "failure", steps }]);
  a.jobSel = 10;
  a.logs.set(10, log);
  a.focus = "log";
  a.logVis = 20;

  return a;
}

test("a step's groups start folded: the command's title, then the output, numbered as GitHub numbers them", () => {
  const a = actions();
  expect(a.step().name).toBe("Render preview manifests");
  expect(texts(a)).toEqual([
    "1 Run set -euo pipefail",
    "4 Preview images:",
    "5   web: ghcr.io/acme/web:pr-69-67d510d",
    "6   scanner: ghcr.io/acme/scanner:3594e26c43bdec4e558397afae4e23a99b555648",
    "7   api: ghcr.io/acme/api:3594e26c43bdec4e558397afae4e23a99b555648",
    "8   orders-sync: ghcr.io/acme/orders-sync:3594e26c43bdec4e558397afae4e23a99b555648",
    "9   stock-sync: ghcr.io/acme/stock-sync:3594e26c43bdec4e558397afae4e23a99b555648",
    "10 jq: error (at infra/konfig/images.json:35): no promoted image for report-sync",
    "11 Process completed with exit code 5.",
  ]);
  expect(a.logView().lines[0].group).toEqual({ at: 1, size: 2, open: false });
  expect(a.logView().total).toBe(11);
});

test("enter and space open and fold the first group in view; z every group of the step", () => {
  const a = actions();
  key(a, "enter");
  expect(texts(a).slice(0, 4)).toEqual(["1 Run set -euo pipefail", "2 set -euo pipefail", `3 short_sha="\${HEAD_SHA:0:7}"`, "4 Preview images:"]);
  key(a, "space");
  expect(texts(a)).toHaveLength(9);
  // Another step with groups after the first: scrolled past the first title, enter takes the next.
  a.stepSel = 2; // Checkout repository: its Run group, then the action's own groups
  const shut = a.logView().lines.filter((l: any) => l.group?.size).length;
  expect(shut).toBeGreaterThan(3);
  a.logScroll.y = -1 * 18; // line 1 (the second shown) on top
  key(a, "enter");
  const groups = a.logView().lines.filter((l: any) => l.group?.size);
  expect(groups.map((l: any) => l.group.open).slice(0, 3)).toEqual([false, true, false]);
  key(a, "z"); // some shut: all open
  expect(a.logView().lines.filter((l: any) => l.group?.size && !l.group.open)).toHaveLength(0);
  expect(a.logView().lines).toHaveLength(a.logView().total);
  key(a, "z"); // all open: all shut
  expect(a.logView().lines.filter((l: any) => l.group?.open && l.group.size)).toHaveLength(0);
  // Each step keeps its own: step 8's group is still shut.
  a.stepSel = 8;
  expect(texts(a)).toHaveLength(9);
});

test("enter with no group from the view's top down changes nothing", () => {
  const a = actions();
  a.logScroll.y = -3 * 18;
  key(a, "enter");
  expect(a.opened.size).toBe(0);
});

test("the drawn log: a shut group says how many lines it holds, a click on its title opens it and folds it again", () => {
  const a = actions();
  const draw = () => drawing(() => logPanel(a, theme));
  const shown = strings(draw());
  expect(shown).toContain("▸ Run set -euo pipefail");
  expect(shown).toContain("2 lines");
  expect(shown).toContain("11 lines"); // the header: every line of the step
  expect(shown).toContain("Preview images:");
  // A click on a row comes through the list's one handler with that row's key.
  const click = (row: number) => {
    const onClick = draw().find(([m]) => m === "on_item_click")?.[1][0] as (key: string, cx: unknown) => void;
    call((c) => onClick(h.listKeys[row] ?? "", c));
  };
  a.focus = "steps";
  click(0); // the title
  expect(a.focus).toBe("log");
  expect(strings(draw())).toContain("▾ Run set -euo pipefail");
  expect(texts(a)[1]).toBe("2 set -euo pipefail");
  click(1); // a line inside the group: nothing
  expect(texts(a)[1]).toBe("2 set -euo pipefail");
  click(0);
  expect(texts(a)).toHaveLength(9);
});

test("foldLog: a group runs to its endgroup or the next group; one with nothing in it isn't folded", () => {
  const raw = ["##[group]A", "a1", "a2", "##[endgroup]", "out", "##[group]B", "b1", "##[group]C", "##[endgroup]", "##[error]bad"];
  const f = foldLog(raw, (at) => at === 6);
  expect(f.lines.map((l) => [l.n, l.text, l.group ?? null])).toEqual([
    [1, "A", { at: 1, size: 2, open: false }],
    [4, "out", null],
    [5, "B", { at: 5, size: 1, open: false }],
    [7, "C", { at: 7, size: 0, open: true }],
    [8, "bad", null],
  ]);
  expect(f.total).toBe(8);
  expect(foldLog(raw, () => true).lines).toHaveLength(8);
});
