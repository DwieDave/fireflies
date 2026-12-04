// What a finger reaches in the GitHub window on a phone (docs/touch-mods.md):
// every key of the window and its tabs (window-chrome.ts windowHelp, each
// tab's static help(), the lists ? shows) is in one of four places. A row's
// hold menu has what its right-click menu lists and the rest of that row's
// keys; the head's ⋯ the screen's own (refresh, the fork, filters, views);
// the action bar the screen's main acts (phone-*.ts); and what a finger
// does without a control (scroll, a tap, the chips, ‹) says how in words.
// scripts/github-touch.test.ts walks the lists: no key is left without a
// place, and each drawn place is there on its screen.

import type { Context } from "gpui-kit";
import { Array as Arr, Option } from "effect";
import type { HeldItem } from "@fireflies/look";
import type { CheckRow, PrRow, Run } from "./model.ts";
import type { Job } from "./model.ts";
import { pickLink } from "./window-keys.ts";
import { runAction } from "./run-actions.ts";
import type { TabId } from "./window-chrome.ts";
import type { default as GitHub } from "./main.ts";

/** What the phone draws: a tab's list, or one level into it. */
export type Screen = "prs" | "pr" | "runs" | "run" | "job" | "log" | "board" | "card";

/** The screen the window shows now (the tabs' own state: a PR's panel, the Actions panel, the card's detail). */
export function screenOf(v: GitHub): Screen {
  if (v.tab === "prs") return v.prs.focus === "list" ? "prs" : "pr";

  if (v.tab === "projects") return v.projects.detailOpen ? "card" : "board";

  switch (v.actions.focus) {
    case "graph": return "run";
    case "steps": return "job";
    case "log": return "log";
    default: return "runs";
  }
}

/** Where a key's act is drawn: the bar, a row's hold menu, ⋯, the chips, the head's ‹, a row's tap; or a finger's own. */
export interface Place {
  readonly where: "bar" | "hold" | "more" | "chips" | "back" | "row" | "finger";
  /** The screen it is on, and the id (or the start of the ids) of what is drawn there. */
  readonly screen?: Screen;
  readonly id?: string;
  /** How a finger does it, in words. */
  readonly how: string;
}

const finger = (how: string): Place => ({ where: "finger", how });
const at = (where: Place["where"], screen: Screen, id: string, how: string): Place => ({ where, screen, id, how });

/** The window's own keys (windowHelp), by the key as ? lists it. */
const WINDOW: ReadonlyMap<string, Place> = new Map([
  ["1 2 3 [ ]", at("chips", "prs", "ghp-tab-", "the chips: PRs · actions · projects")],
  ["r", at("more", "prs", "ghp-more-refresh", "⋯ › refresh")],
  ["p F", at("more", "prs", "ghp-more-fork", "⋯ › the parent (a fork) and back")],
  ["F", at("more", "board", "ghp-more-fork", "⋯ › the parent (a fork) and back")],
  ["esc q", finger("the app's sheet: swipe down")],
  ["q", finger("the app's sheet: swipe down")],
  ["ctrl-t", finger("panes are the desktop's")],
  ["?", finger("no keys to list")],
]);

const PRS: ReadonlyMap<string, Place> = new Map([
  ["j k ↓ ↑", finger("scroll the list")],
  ["h l ← → tab ⇧tab", at("chips", "pr", "ghp-chip-", "the chips: checks · review")],
  ["g G home end", finger("scroll the list")],
  ["J K pgup pgdn ctrl-d ctrl-u", finger("scroll the review")],
  ["esc", at("back", "pr", "ghp-head-back", "‹ in the head")],
  ["enter", at("row", "prs", "ghp-pr-", "tap a pull request; tap a check")],
  ["f", at("bar", "prs", "ghp-bar-filter", "the bar: open · mine · to review")],
  ["n", at("bar", "prs", "ghp-bar-new", "the bar: + new")],
  ["d", at("hold", "prs", "ghp-act-diff", "hold a pull request; the files chip")],
  ["c", at("hold", "prs", "ghp-act-comment", "hold a pull request; review's bar")],
  ["C", at("hold", "prs", "ghp-act-checkout", "hold a pull request")],
  ["a", at("hold", "prs", "ghp-act-runs", "hold a pull request")],
  ["L", at("hold", "prs", "ghp-act-links", "hold a pull request")],
  ["o", at("hold", "prs", "ghp-act-browser", "hold a pull request")],
  ["r", at("more", "prs", "ghp-more-refresh", "⋯ › refresh")],
]);

const ACTIONS: ReadonlyMap<string, Place> = new Map([
  ["j k ↓ ↑", finger("scroll the list or the log")],
  ["h l ← →", at("row", "runs", "ghp-run-", "tap a row: in; ‹: out")],
  ["hjkl (jobs)", finger("the jobs are rows: scroll")],
  ["enter tab ⇧tab", at("row", "run", "ghp-job-", "tap a row: in")],
  ["esc", at("back", "run", "ghp-head-back", "‹ in the head")],
  ["J K pgdn pgup", finger("scroll the log")],
  ["g G home end", finger("scroll the list or the log")],
  ["enter space (log)", at("row", "log", "ghp-log-g", "tap a group's title")],
  ["z (log)", at("bar", "log", "ghp-bar-fold-all", "the log's bar: open / fold all")],
  ["w", at("more", "runs", "ghp-more-next-live", "⋯ › next running run")],
  ["n", at("bar", "runs", "ghp-bar-dispatch", "the bar: run workflow")],
  ["b", at("bar", "runs", "ghp-bar-branch", "the bar: this branch / all runs")],
  ["R", at("bar", "run", "ghp-bar-rerun-failed", "the run's bar; hold a run")],
  ["A", at("hold", "runs", "ghp-act-rerun-all", "hold a run")],
  ["e", at("hold", "run", "ghp-act-rerun-job", "hold a job; the job's bar")],
  ["X", at("hold", "runs", "ghp-act-cancel", "hold a run (asks)")],
  ["o", at("hold", "runs", "ghp-act-browser", "hold a run or a job")],
  ["r", at("more", "runs", "ghp-more-refresh", "⋯ › refresh")],
  ["drag scroll", finger("one column on a phone: the jobs are rows, no graph to pan")],
]);

const PROJECTS: ReadonlyMap<string, Place> = new Map([
  ["h l ← →", at("chips", "board", "ghp-col-", "the columns' chips")],
  ["j k ↓ ↑ g G home end", finger("scroll the column")],
  ["J K pgdn pgup", finger("scroll the card")],
  ["tab ⇧tab", finger("the card is a sheet: tap a card, ‹ back")],
  ["esc", at("back", "card", "ghp-head-back", "‹ in the head; ⋯ › clear the filter")],
  ["enter", at("row", "board", "ghp-card-", "tap a card")],
  ["m", at("hold", "board", "ghp-act-open-card", "hold a card")],
  ["space", at("hold", "board", "ghp-act-move-", "hold a card › move to a column")],
  ["e", at("hold", "board", "ghp-act-fields", "hold a card; the card's bar")],
  ["a", at("bar", "board", "ghp-bar-draft", "the bar: + draft")],
  ["i", at("hold", "board", "ghp-act-issue", "hold a draft")],
  ["x", at("hold", "board", "ghp-act-archive", "hold a card (asks)")],
  ["/", at("bar", "board", "ghp-filter", "the filter in the bar")],
  ["v", at("more", "board", "ghp-more-views", "⋯ › views")],
  ["p", at("more", "board", "ghp-more-projects", "⋯ › projects")],
  ["-", at("more", "board", "ghp-more-fold", "⋯ › fold this column")],
  ["z", at("more", "board", "ghp-more-lane", "⋯ › fold the swimlane")],
  ["w", at("more", "board", "ghp-more-limit", "⋯ › the column's limit")],
  ["L", at("more", "card", "ghp-more-links", "the card's ⋯ › its links")],
  ["o", at("hold", "board", "ghp-act-browser", "hold a card; the card's bar")],
  ["r", at("more", "board", "ghp-more-refresh", "⋯ › refresh")],
]);

/** Every key's place, by who lists it. */
export const PLACES = { window: WINDOW, prs: PRS, actions: ACTIONS, projects: PROJECTS } as const satisfies { readonly [K in TabId | "window"]: ReadonlyMap<string, Place> };

// ---- the menus' entries

/** A menu's entry. */
export const item = (id: string, label: string, go: (cx: Context) => void, more: Partial<HeldItem> = {}): HeldItem => ({ id, label, go, ...more });

/** A pull request's acts (its hold menu, the PR's ⋯): diff, comment, check out, its runs, links, the browser. */
export function prActs(v: GitHub, p: PrRow): HeldItem[] {
  const prs = v.prs;

  const pick = () => {
    prs.sel = p.number;
  };

  return [
    item("ghp-act-diff", `diff of #${p.number}`, () => { pick(); v.openDiff(p.number); }, { sub: "the changed files, in git's review" }),
    item("ghp-act-comment", "comment", (cx) => { pick(); prs.focus = "main"; prs.startComment(cx); }),
    item("ghp-act-checkout", "check it out here", () => {
      pick();
      v.ask(`Check out #${p.number} (${p.headRefName ?? ""}) in ${v.repo?.root ?? ""}?`, (cx) => prs.checkout(p, cx), { yes: "check out" });
    }, { sub: p.headRefName ?? null }),
    item("ghp-act-runs", "its actions runs", (cx) => { pick(); v.showRuns({ branch: p.headRefName ?? "", label: `#${p.number}` }, cx); }),
    item("ghp-act-links", "links in it", () => { pick(); pickLink(v); }),
    item("ghp-act-browser", "in the browser", (cx) => { pick(); v.openUrl(prs.urlOf(p), cx); }),
  ];
}

/** A check's acts: its run on the Actions tab, its log, the browser, re-run what failed. */
export function checkActs(v: GitHub, c: CheckRow): HeldItem[] {
  const run = c.runId !== null && c.runId !== 0;

  return [
    ...(run ? [item("ghp-act-run", "open its run", (cx) => v.prs.openCheck(c, cx)), item("ghp-act-log", "its full log", (cx) => fullLog(v, c, cx))] : []),
    ...(c.url !== null && c.url !== "" ? [item("ghp-act-browser", "in the browser", (cx) => v.openUrl(c.url ?? "", cx))] : []),
    ...(run && c.tone === "failed" ? [item("ghp-act-rerun-failed", "re-run failed jobs…", () => rerunFailed(v, c))] : []),
  ];
}

/** "full log": the check's job on the Actions tab, its log shown (the failing step's). */
export function fullLog(v: GitHub, c: CheckRow, cx: Context): void {
  if (c.runId === null || c.runId === 0) return;

  v.showRun(c.runId, c.jobId, cx);

  if (c.jobId !== null && c.jobId !== 0) v.actions.focus = "log";
}

/** The run a check is in, as the Actions tab knows it (or what the check says of it). */
export function runOf(v: GitHub, c: CheckRow): Run | null {
  const id = c.runId;

  if (id === null || id === 0) return null;

  return Option.getOrElse(Arr.findFirst(v.actions.list(), (r) => r.id === id), () => ({ id, name: c.workflow ?? c.name, status: "completed", event: "", head_branch: "" }));
}

/** "re-run failed" from a check: asks, then re-runs that run's failed jobs (run-actions.ts). */
export function rerunFailed(v: GitHub, c: CheckRow): void {
  const r = runOf(v, c);

  if (r !== null) runAction(v.actions, "failed", r);
}

/** A run's acts (its hold menu, the run's ⋯). */
export function runActs(v: GitHub, r: Run): HeldItem[] {
  const a = v.actions;
  const live = r.status === "in_progress" || r.status === "queued";

  return [
    item("ghp-act-rerun-failed", "re-run failed jobs…", () => runAction(a, "failed", r)),
    item("ghp-act-rerun-all", "re-run all jobs…", () => runAction(a, "all", r)),
    item("ghp-act-cancel", "cancel the run…", () => runAction(a, "cancel", r), { danger: true, off: !live }),
    item("ghp-act-browser", "in the browser", (cx) => v.openUrl(r.html_url ?? "", cx), { off: (r.html_url ?? "") === "" }),
  ];
}

/** A job's acts. */
export function jobActs(v: GitHub, j: Job): HeldItem[] {
  const a = v.actions;

  const pick = () => {
    a.jobSel = j.id;
    a.stepSel = null;
  };

  return [
    item("ghp-act-rerun-job", "re-run this job…", (cx) => { pick(); a.act("job", cx); }),
    item("ghp-act-browser", "in the browser", (cx) => v.openUrl(j.html_url ?? "", cx), { off: (j.html_url ?? "") === "" }),
  ];
}
