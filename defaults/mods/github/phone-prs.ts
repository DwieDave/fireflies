// The Pull requests tab on a phone (phone.ts; concept A's GitHub sheet):
// the open pull requests as rows (the desktop's coloured square, the title,
// the number, author and branch, its size); a tap opens the pull request's
// sheet, a hold its menu. The sheet's chips: PRs (back to the list), checks,
// files (the changed files, in git's review), review (the description and
// the conversation). Its checks are rows with their squares; a failing one
// unfolds to its failing step's last lines (read on the window's tick:
// failureReads); "full log" opens that job's log on the Actions tab,
// "re-run failed" asks first.

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import { barButton, chipRow, groupHead, hintLine, pressable, touchRow } from "@fireflies/look";
import type { Density } from "@fireflies/look";
import { markdown } from "@fireflies/markdown";
import type { CheckRow, PrRow, PrView } from "./model.ts";
import { duration, logLine, rowTone } from "./model.ts";
import { TONE_WORD, toneColor } from "./kit.ts";
import { prHead, saidCard } from "./pr-draw.ts";
import { FILTER_WORD } from "./prs.ts";
import { readCheckLog } from "./actions-reads.ts";
import { checkActs, fullLog, item, prActs, rerunFailed } from "./phone-acts.ts";
import type { Page } from "./phone.ts";
import { hold, listOf, nothing, tabChips, toneMark, whereOf } from "./phone.ts";
import type { default as GitHub } from "./main.ts";

/** How many of the failing step's lines a folded-out check shows. */
const FAIL_LINES = 6;

/** A pull request as a row: tap its sheet, hold its menu. */
function prRow(v: GitHub, t: Theme, d: Density, p: PrRow, i: number): Element {
  const id = `ghp-pr-${p.number}`;
  const sub = Arr.join(Arr.filter([`#${p.number}`, p.isDraft ? "draft" : "", p.author?.login ?? "", p.headRefName ?? ""], (s) => s !== ""), " · ");

  return pressable(touchRow(t, d, {
    id, ...toneMark(t, rowTone(p)), title: p.title, titleColor: p.isDraft ? t.muted : null, sub, trail: `+${p.additions} −${p.deletions}`, trailColor: t.dim,
  }), v.touch.presses, id, {
    tap: (cx) => {
      v.prs.select(i, cx);
      v.prs.focus = "checks";
      failureReads(v);
    },
    hold: (_at, cx) => {
      v.prs.select(i, cx);
      hold(v, `#${p.number} ${p.title}`, prActs(v, p));
    },
  });
}

/** The list of open pull requests (or mine, or the ones to review). */
export function prsPage(v: GitHub, t: Theme, d: Density): Page {
  const prs = v.prs, list = prs.list;
  const word = FILTER_WORD[prs.filter];

  const body = list === null ? [nothing(t, "Reading pull requests…", null, 3)]
    : !Arr.isReadonlyArrayNonEmpty(list) ? [nothing(t, `No ${word} pull requests`, prs.filter === "all" ? "A quiet night." : "The bar's filter shows the others.")]
    : [listOf("ghp-list", [...Arr.map(list, (p, i) => prRow(v, t, d, p, i)), hintLine(t, d, "tap: its checks · hold: more")])];

  const filters = Arr.map(["all", "mine", "review"] as const, (f) => item(`ghp-more-filter-${f}`, `show ${FILTER_WORD[f]}`, (cx) => {
    prs.filter = f;
    prs.useList();
    prs.sel = prs.list?.[0]?.number ?? null;
    v.refresh(cx, true);
  }, { off: prs.filter === f }));

  return {
    title: "GitHub", sub: whereOf(v.repo, v.folder), back: null, chips: [tabChips(v, t, d)], body,
    bar: [h_flex().gap(10)
      .child(barButton(t, d, { id: "ghp-bar-filter", label: `${word} ▾`, grow: 1, go: (cx) => prs.cycleFilter(cx) }))
      .child(barButton(t, d, { id: "ghp-bar-new", label: "+ new", solid: true, grow: 1, go: (cx) => prs.newPr(cx) }))],
    more: [...filters, item("ghp-more-new", "new pull request", (cx) => prs.newPr(cx))],
  };
}

/** A check's key among the folded ones. */
const checkKey = (v: GitHub, c: CheckRow): string => `${v.prs.sel ?? 0}:${c.name}`;

/** A failing check unfolds: it has a job to read and a tap didn't fold it. */
const unfolds = (v: GitHub, c: CheckRow): boolean => c.tone === "failed" && (c.jobId ?? 0) !== 0 && !v.touch.shut.has(checkKey(v, c));

/** The failing step's last lines under a failing check (or what stands in for them). */
function failure(v: GitHub, t: Theme, c: CheckRow, i: number): Element {
  const a = v.actions, jobId = c.jobId ?? 0;
  const job = Arr.findFirst(Arr.flatten(Arr.fromIterable(a.jobs.values())), (j) => j.id === jobId);
  const steps = Option.getOrElse(Option.flatMap(job, (j) => Option.fromNullishOr(j.steps)), () => []);
  const step = Arr.findFirst(steps, (s) => s.conclusion === "failure").pipe(Option.orElse(() => Arr.last(steps)));
  const log = a.logs.get(jobId);
  const box = v_flex().id(`ghp-fail-${i}`).flex_none().gap(2).pl(52).pr(20).pt(6).pb(10).text_size(11.5).bg(t.canvas);
  const said = (text: string, color = t.dim) => div().truncate().text_color(color).child(text);

  if (log === undefined) return box.child(said(a.logBusy.has(jobId) ? "reading the log…" : "the log comes in a moment"));

  if ("error" in log) return box.child(said(log.error, t.blocked));

  const head = Option.match(step, { onNone: () => "the log", onSome: (s) => `step ${s.number} · ${s.name}` });
  const raw = Option.match(step, { onNone: () => [], onSome: (s) => log.get(s.number) ?? [] });
  const lines = Arr.takeRight(Arr.filter(Arr.getSomes(Arr.map(raw, (r) => Option.fromNullOr(logLine(r)))), (l) => l.kind !== "group" && Str.trim(l.text) !== ""), FAIL_LINES);
  const tone = (k: string) => (k === "error" ? t.blocked : k === "warning" ? t.working : t.muted);

  return box.child(said(head)).children(Arr.map(lines, (l) => div().whitespace_nowrap().overflow_hidden().text_color(tone(l.kind)).child(l.text)));
}

/** A check as a row: its square, name, how long (or running); a failing one lit and unfolded. */
function checkRow(v: GitHub, t: Theme, d: Density, c: CheckRow, i: number): Element[] {
  const id = `ghp-check-${i}`;
  const open = unfolds(v, c);
  const live = c.tone === "working" || c.tone === "queued";
  const trail = live ? TONE_WORD[c.tone] : duration(c.started, c.ended, v.now());

  const row = pressable(touchRow(t, d, {
    id, ...toneMark(t, c.tone), title: c.name, sub: c.workflow, trail, trailColor: c.tone === "failed" || live ? toneColor(t, c.tone) : t.dim, lit: open,
  }), v.touch.presses, id, {
    tap: (cx) => {
      if (c.tone !== "failed" || (c.jobId ?? 0) === 0) {
        v.prs.openCheck(c, cx);

        return;
      }

      const k = checkKey(v, c);

      if (!v.touch.shut.delete(k)) v.touch.shut.add(k);

      failureReads(v);
    },
    hold: () => hold(v, c.name, checkActs(v, c)),
  });

  return open ? [row, failure(v, t, c, i)] : [row];
}

/** The pull request's chips: back to the list, checks, its files (git's review), review. */
function prChips(v: GitHub, t: Theme, d: Density, pr: PrView | null): Element {
  const prs = v.prs, n = v.prs.list?.length ?? 0, files = pr?.changedFiles ?? null;

  return chipRow(t, d, "ghp-chips", [
    { id: "ghp-chip-prs", label: n > 0 ? `PRs ${n}` : "PRs", on: false, go: () => { prs.focus = "list"; } },
    { id: "ghp-chip-checks", label: "checks", on: prs.focus === "checks", go: () => { prs.focus = "checks"; } },
    { id: "ghp-chip-files", label: files === null ? "files" : `files ${files}`, on: false, go: () => { if (prs.sel !== null) v.openDiff(prs.sel); } },
    { id: "ghp-chip-review", label: "review", on: prs.focus === "main", go: () => { prs.focus = "main"; } },
  ]);
}

/** A part of the sheet: its list and its bar. */
interface Shown {
  readonly body: readonly Element[];
  readonly bar: readonly Element[];
}

/** The checks: a group head (how many passed, failed), the rows; the bar's full log and re-run failed. */
function checksBody(v: GitHub, t: Theme, d: Density): Shown {
  const checks = v.prs.checks();
  const failed = Arr.filter(checks, (c) => c.tone === "failed" && (c.runId ?? 0) !== 0);
  const logged = Option.orElse(Arr.head(failed), () => Arr.findFirst(checks, (c) => (c.runId ?? 0) !== 0));
  const passed = Arr.filter(checks, (c) => c.tone === "done").length;
  const words = Arr.join(Arr.filter([`${passed}/${checks.length} passed`, failed.length > 0 ? `${failed.length} failed` : ""], (s) => s !== ""), " · ");

  const body = !Arr.isReadonlyArrayNonEmpty(checks)
    ? [nothing(t, v.prs.detail() === null ? "Reading its checks…" : "No checks on this pull request", null, 4)]
    : [listOf("ghp-list", [groupHead(t, d, `checks · ${words}`), ...Arr.flatMap(checks, (c, i) => checkRow(v, t, d, c, i)), hintLine(t, d, "tap a failed check: its failing step · hold: more")])];

  const bar = [h_flex().gap(10)
    .child(barButton(t, d, { id: "ghp-bar-full-log", label: "full log", grow: 1, off: Option.isNone(logged), go: (cx: Context) => Option.map(logged, (c) => fullLog(v, c, cx)) }))
    .child(barButton(t, d, { id: "ghp-bar-rerun-failed", label: "re-run failed", solid: true, grow: 1, off: !Arr.isReadonlyArrayNonEmpty(failed), go: () => Option.map(Arr.head(failed), (c) => rerunFailed(v, c)) }))];

  return { body, bar };
}

/** The review: the pull request's head, its description, the conversation; the bar's diff and comment. */
function reviewBody(v: GitHub, t: Theme, d: Density, pr: PrView): Shown {
  const prs = v.prs, detail = prs.detail(), now = v.now();
  const md = (id: string, text: string | null | undefined) => markdown(t, id, Str.trim(text ?? "") === "" ? "_No description._" : text ?? "", { onLink: (url, cx) => v.openUrl(url, cx), size: 13 });
  const said = detail === null ? [] : prs.timeline(detail);

  const body = [v_flex().id("ghp-list").flex_1().min_h(0).overflow_y_scroll().px(d.gutter).py(12).gap(8)
    .child(prHead(t, pr, now))
    .child(md(`ghp-body-${pr.number}`, detail === null ? "_Reading…_" : pr.body))
    .children(Arr.map(said, (c, i) => saidCard(t, c, i, md, now)))];

  const bar = [h_flex().gap(10)
    .child(barButton(t, d, { id: "ghp-bar-diff", label: "diff", grow: 1, go: () => v.openDiff(pr.number) }))
    .child(barButton(t, d, { id: "ghp-bar-comment", label: "comment", solid: true, grow: 1, go: (cx) => prs.startComment(cx) }))];

  return { body, bar };
}

/** One pull request: its chips, its checks or its review. */
export function prPage(v: GitHub, t: Theme, d: Density): Page {
  const prs = v.prs, p = prs.current();
  const back = () => { prs.focus = "list"; };

  if (p === null) return { title: "GitHub", sub: whereOf(v.repo, v.folder), back, chips: [], body: [nothing(t, "Nothing selected", null, 0)], bar: [], more: [] };

  const pr: PrView = prs.detail()?.pr ?? p;
  const shown = prs.focus === "main" ? reviewBody(v, t, d, pr) : checksBody(v, t, d);
  const sub = Arr.join(Arr.filter([v.repo?.full ?? "", pr.headRefName ?? ""], (s) => s !== ""), " · ");

  return { title: `#${p.number} ${p.title}`, sub, back, chips: [prChips(v, t, d, prs.detail()?.pr ?? null)], body: shown.body, bar: shown.bar, more: prActs(v, p) };
}

/** Reads the shown pull request's failing checks' logs (their runs' jobs first), each once. */
export function failureReads(v: GitHub): void {
  const a = v.actions, repo = v.repo;

  if (repo === null) return;

  for (const c of v.prs.checks()) {
    const runId = c.runId ?? 0, jobId = c.jobId ?? 0;

    if (!unfolds(v, c) || runId === 0 || a.logs.has(jobId) || a.logBusy.has(jobId)) continue;

    a.logBusy.add(jobId);
    v.run(readCheckLog(a, repo, runId, jobId));
  }
}
