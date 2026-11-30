// The Actions tab on a phone (phone.ts): one level at a time, as the
// desktop's panels go left to right. The runs as rows (their square, the
// title, workflow, number, branch, event, age; how long), a tap opens the
// run's jobs (the graph as rows, column by column), a job's tap its steps, a
// step's tap its log (the groups folded as GitHub draws them; a tap on a
// group's title opens it). ‹ goes back out. A hold opens a run's or a job's
// menu; re-runs and cancel ask first.

import type { Element } from "gpui-kit";
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { barButton, hintLine, pressable, touchRow } from "@fireflies/look";
import type { Density } from "@fireflies/look";
import type { Job, Run, Step } from "./model.ts";
import { ago, duration, tone } from "./model.ts";
import { TONE_WORD, toneColor } from "./kit.ts";
import { runAction } from "./run-actions.ts";
import { item, jobActs, runActs } from "./phone-acts.ts";
import type { Page } from "./phone.ts";
import { hold, listOf, nothing, tabChips, toneMark, whereOf } from "./phone.ts";
import type { default as GitHub } from "./main.ts";

/** A log longer than this shows its last lines (the rest: the browser). */
const LOG_MAX = 600;

/** How long something took, or its tone's word while it moves. */
function took(v: GitHub, x: { readonly status?: string | null | undefined; readonly conclusion?: string | null | undefined }, start: string | null | undefined, end: string | null | undefined): string {
  const to = tone(x.status, x.conclusion);

  return to === "working" || to === "queued" ? TONE_WORD[to] : duration(start, end, v.now());
}

/** A run as a row: tap its jobs, hold its menu. */
function runRow(v: GitHub, t: Theme, d: Density, r: Run, i: number): Element {
  const id = `ghp-run-${r.id}`, to = tone(r.status, r.conclusion);
  const sub = Arr.join(Arr.filter([`${r.name ?? ""} #${r.run_number ?? ""}`, r.head_branch ?? "", r.event ?? "", ago(r.created_at, v.now())], (s) => Str.trim(s) !== ""), " · ");

  return pressable(touchRow(t, d, {
    id, ...toneMark(t, to), title: r.display_title ?? r.name ?? "run", sub, trail: took(v, r, r.run_started_at ?? r.created_at, r.status === "completed" ? r.updated_at : null),
    trailColor: to === "failed" || to === "working" ? toneColor(t, to) : t.dim,
  }), v.touch.presses, id, {
    tap: (cx) => {
      v.actions.selectRun(i, cx);
      v.actions.focus = "graph";
    },
    hold: () => hold(v, r.display_title ?? r.name ?? "run", runActs(v, r)),
  });
}

/** The runs (this branch's or all), the bar's branch filter and run workflow. */
export function runsPage(v: GitHub, t: Theme, d: Density): Page {
  const a = v.actions, list = a.list();
  const branch = a.filter === null ? "all runs" : `runs of ${a.filter.label}`;

  const body = a.runs === null && list.length === 0 ? [nothing(t, "Reading runs…", null, 3)]
    : !Arr.isReadonlyArrayNonEmpty(list) ? [nothing(t, "No runs", a.filter === null ? "Nothing ran here yet." : "The bar's filter shows every branch's.")]
    : [listOf("ghp-list", [...Arr.map(list, (r, i) => runRow(v, t, d, r, i)), hintLine(t, d, `${branch} · tap: its jobs · hold: more`)])];

  return {
    title: "GitHub", sub: whereOf(v.repo, v.folder), back: null, chips: [tabChips(v, t, d)], body,
    bar: [h_flex().gap(10)
      .child(barButton(t, d, { id: "ghp-bar-branch", label: a.filter === null ? "this branch" : "all runs", grow: 1, go: (cx) => a.toggleBranch(cx) }))
      .child(barButton(t, d, { id: "ghp-bar-dispatch", label: "run workflow", solid: true, grow: 1, go: (cx) => a.runWorkflow(cx) }))],
    more: [item("ghp-more-next-live", "next running run", (cx) => a.nextRunning(cx)), item("ghp-more-dispatch", "run a workflow", (cx) => a.runWorkflow(cx))],
  };
}

/** One level out on the Actions tab. */
const out = (v: GitHub, to: "runs" | "graph" | "steps") => () => {
  v.actions.focus = to;
};

/** A job as a row: tap its steps, hold its menu. */
function jobRow(v: GitHub, t: Theme, d: Density, j: Job): Element {
  const id = `ghp-job-${j.id}`, to = tone(j.status, j.conclusion);

  return pressable(touchRow(t, d, {
    id, ...toneMark(t, to), title: j.name ?? "job", trail: took(v, j, j.started_at, j.completed_at), trailColor: to === "failed" || to === "working" ? toneColor(t, to) : t.dim,
  }), v.touch.presses, id, {
    tap: () => {
      const a = v.actions;

      a.jobSel = j.id;
      a.stepSel = null;
      a.logAt = 0;
      a.focus = "steps";
      a.loadLog();
    },
    hold: () => hold(v, j.name ?? "job", jobActs(v, j)),
  });
}

/** A run's name for a head. */
const runTitle = (r: Run): string => `#${r.run_number ?? ""} ${r.display_title ?? r.name ?? ""}`;

/** A run: its jobs as rows (the graph's columns in order); the bar's re-runs (cancel while it runs). */
export function runPage(v: GitHub, t: Theme, d: Density): Page {
  const a = v.actions, r = a.run();

  if (r === null) return { title: "GitHub", sub: null, back: out(v, "runs"), chips: [], body: [nothing(t, "No run selected", null, 0)], bar: [], more: [] };

  const jobs = a.jobsOf(r) === null ? null : Arr.flatten(a.columns());
  const live = r.status === "in_progress" || r.status === "queued";
  const sub = Arr.join(Arr.filter([r.head_branch ?? "", r.event ?? "", ago(r.created_at, v.now())], (s) => s !== ""), " · ");

  const body = jobs === null ? [nothing(t, "Reading its jobs…", null, 3)]
    : [listOf("ghp-list", [...Arr.map(jobs, (j) => jobRow(v, t, d, j)), hintLine(t, d, "tap: its steps · hold: more")])];

  const left = live
    ? barButton(t, d, { id: "ghp-bar-cancel", label: "cancel", danger: true, grow: 1, go: () => runAction(a, "cancel", r) })
    : barButton(t, d, { id: "ghp-bar-rerun-all", label: "re-run all", grow: 1, go: () => runAction(a, "all", r) });

  return {
    title: runTitle(r), sub, back: out(v, "runs"), chips: [], body,
    bar: [h_flex().gap(10).child(left).child(barButton(t, d, { id: "ghp-bar-rerun-failed", label: "re-run failed", solid: true, grow: 1, go: () => runAction(a, "failed", r) }))],
    more: runActs(v, r),
  };
}

/** A step as a row: tap its log. */
function stepRow(v: GitHub, t: Theme, d: Density, s: Step): Element {
  const id = `ghp-step-${s.number}`, to = tone(s.status, s.conclusion);

  return pressable(touchRow(t, d, {
    id, ...toneMark(t, to), title: `${s.number} · ${s.name}`, trail: took(v, s, s.started_at, s.completed_at), trailColor: to === "failed" || to === "working" ? toneColor(t, to) : t.dim,
  }), v.touch.presses, id, {
    tap: () => {
      const a = v.actions;

      a.stepSel = s.number;
      a.logAt = 0;
      a.focus = "log";
    },
  });
}

/** A job: its steps as rows; the bar's browser and re-run. */
export function jobPage(v: GitHub, t: Theme, d: Density): Page {
  const a = v.actions, j = a.job(), r = a.run();

  if (j === null) return { title: "GitHub", sub: null, back: out(v, "graph"), chips: [], body: [nothing(t, "No job selected", null, 0)], bar: [], more: [] };

  const steps = a.steps();
  const body = Arr.isReadonlyArrayNonEmpty(steps) ? [listOf("ghp-list", [...Arr.map(steps, (s) => stepRow(v, t, d, s)), hintLine(t, d, "tap: its log")])] : [nothing(t, "No steps yet", null, 3)];

  return {
    title: j.name ?? "job", sub: r === null ? null : runTitle(r), back: out(v, "graph"), chips: [], body,
    bar: [h_flex().gap(10)
      .child(barButton(t, d, { id: "ghp-bar-browser", label: "in the browser", grow: 1, off: (j.html_url ?? "") === "", go: (cx) => v.openUrl(j.html_url ?? "", cx) }))
      .child(barButton(t, d, { id: "ghp-bar-rerun-job", label: "re-run job", solid: true, grow: 1, go: (cx) => a.act("job", cx) }))],
    more: jobActs(v, j),
  };
}

/** The log's lines: a group's title opens and folds it on a tap. */
function logLines(v: GitHub, t: Theme): Element[] {
  const a = v.actions, all = a.logView().lines;
  const shown = Arr.takeRight(all, LOG_MAX);
  const color = (k: string) => (k === "error" ? t.blocked : k === "warning" ? t.working : k === "group" ? t.foreground : t.muted);

  const line = (l: (typeof all)[number]) => {
    const g = l.group;
    const text = div().whitespace_nowrap().text_color(color(l.kind)).child(g === undefined || g.size === 0 ? l.text : `${g.open ? "▾" : "▸"} ${l.text}`);

    if (g === undefined || g.size === 0) return text;

    return text.id(`ghp-log-g${l.n}`).min_h(32).flex().items_center().cursor_pointer().on_click((_e, cx) => {
      a.toggleGroup(l.n);
      cx.notify();
    });
  };

  const cut = all.length - shown.length;

  return [...(cut > 0 ? [div().text_color(t.dim).child(`${cut} lines before: in the browser`)] : []), ...Arr.map(shown, line)];
}

/** A step's log: its lines (groups folded); the bar's open / fold all and re-run. */
export function logPage(v: GitHub, t: Theme, d: Density): Page {
  const a = v.actions, j = a.job(), s = a.step();
  const got = j === null ? undefined : a.logs.get(j.id);

  const body = j === null || s === null ? [nothing(t, "No step selected", null, 0)]
    : j.status !== "completed" ? [nothing(t, "The log comes when the job ends", "GitHub hands out a job's log once it finished.", 3)]
    : got === undefined ? [nothing(t, "Reading the log…", null, 3)]
    : "error" in got ? [nothing(t, "No log", got.error, 1)]
    : [listOf("ghp-list", [div().px(d.gutter).py(10).text_size(12).children(logLines(v, t))])];

  return {
    title: s === null ? "log" : `${s.number} · ${s.name}`, sub: j?.name ?? null, back: out(v, "steps"), chips: [], body,
    bar: [h_flex().gap(10)
      .child(barButton(t, d, { id: "ghp-bar-fold-all", label: "open / fold all", grow: 1, go: () => a.toggleGroup("all") }))
      .child(barButton(t, d, { id: "ghp-bar-rerun-job", label: "re-run job", solid: true, grow: 1, go: (cx) => a.act("job", cx) }))],
    more: j === null ? [] : jobActs(v, j),
  };
}
