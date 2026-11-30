// The GitHub window on a phone (concept A's GitHub sheet, a-panes.html;
// docs/touch-mods.md): the same window (main.ts: its state, reads and
// actions) drawn as a sheet for a finger. The head names what is shown (the
// repo and branch; a pull request, a run, a job, a card one level in), ‹
// goes back out, ⋯ holds what belongs to no row; the chips are the tabs (a
// pull request's checks · files · review one level in); rows are 56 tall,
// a tap goes in, a hold opens the row's menu at the foot; the screen's main
// acts sit in the bar at the foot. Every key's act has a place
// (phone-acts.ts); popups, forms and asks are sheets (phone-popups.ts). The
// desktop never comes here: main.ts draws this only when phone().

import type { Color, Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Match, String as Str } from "effect";
import { actionBar, chipRow, density, heldMenu, hintLine, pressRoot, sheetHead } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { Presses } from "@fireflies/menu-place";
import type { Repo } from "./gh.ts";
import { empty, toneColor, unzoomSize } from "./kit.ts";
import type { LogLine, Tone } from "./model.ts";
import type { NoteTone } from "./kit.ts";
import { TABS } from "./window-chrome.ts";
import { item, screenOf } from "./phone-acts.ts";
import type { Screen } from "./phone-acts.ts";
import { prPage, prsPage, failureReads } from "./phone-prs.ts";
import { jobPage, logPage, runPage, runsPage } from "./phone-actions.ts";
import { boardPage, cardPage } from "./phone-projects.ts";
import { phoneOver } from "./phone-popups.ts";
import { formSheet } from "./phone-forms.ts";
import type { default as GitHub } from "./main.ts";

/** A menu the phone opened (a hold, ⋯): its first line, its entries. */
export interface Held {
  readonly title: string;
  readonly items: readonly HeldItem[];
}

/** What the phone's sheet keeps beside the window's state. */
export class Touch {
  readonly presses = new Presses<Context>();
  held: Held | null = null;
  /** Failing checks a tap folded ("<pr>:<check>"): the others show their failing step's lines. */
  readonly shut = new Set<string>();
}

/** Opens a held menu. */
export function hold(v: GitHub, title: string, items: readonly HeldItem[]): void {
  v.touch.held = { title: Str.slice(0, 60)(title), items };
}

/** One screen of the sheet: its head, chips, list and bar, and its ⋯ entries. */
export interface Page {
  readonly title: string;
  readonly sub: string | null;
  /** ‹: one level out (null at a tab's top). */
  readonly back: ((cx: Context) => void) | null;
  /** The chip rows under the head (the tabs, a PR's parts, a board's columns). */
  readonly chips: readonly Element[];
  /** The list (it scrolls) or what stands in for it. */
  readonly body: readonly Element[];
  readonly bar: readonly Element[];
  readonly more: readonly HeldItem[];
}

/** A log line's color by its kind: errors in the blocked tone, warnings in the working one. */
export const lineColor = (t: Theme, kind: LogLine["kind"]): Color => Match.value(kind).pipe(
  Match.when("error", () => t.blocked),
  Match.when("warning", () => t.working),
  Match.when("group", () => t.foreground),
  Match.orElse(() => t.muted),
);

/** The window's note's color by how it went. */
const noteColor = (t: Theme, tone: NoteTone): Color => Match.value(tone).pipe(
  Match.when("failed", () => t.blocked),
  Match.when("done", () => t.done),
  Match.orElse(() => t.working),
);

/** A row's mark and its color. */
export interface ToneMark {
  readonly mark: string;
  readonly markColor: Color;
}

/** A row's mark in its tone: the desktop's coloured square. */
export const toneMark = (t: Theme, tone: Tone | null): ToneMark =>
  ({ mark: tone === "queued" ? "□" : "■", markColor: tone === null ? t.dim : toneColor(t, tone) });

/** Where the window is: the repo and its branch. */
export const whereOf = (r: Repo | null, folder: string | null): string => (r === null ? folder ?? "" : r.branch === "" || r.branch === null || r.branch === undefined ? r.full : `${r.full} · ${r.branch}`);

/** The scrolling list of a page. */
export const listOf = (id: string, rows: readonly Element[]): Element => v_flex().id(id).flex_1().min_h(0).overflow_y_scroll().children(rows);

/** A list's empty state, as tall as the list. */
export const nothing = (t: Theme, title: string, note: string | null, moon = 2): Element => div().flex_1().min_h(240).child(empty(t, title, note, { moon }));

/** The tabs as chips: PRs (their count), actions (running ones), projects. */
export function tabChips(v: GitHub, t: Theme, d: Density): Element {
  const prs = v.prs.list?.length ?? 0;
  const running = Arr.filter(v.actions.runs ?? [], (r) => r.status === "in_progress").length;
  const word = { prs: prs > 0 ? `PRs ${prs}` : "PRs", actions: running > 0 ? `actions · ${running} running` : "actions", projects: "projects" } as const;

  return chipRow(t, d, "ghp-tabs", Arr.map(TABS, ([id]) => ({ id: `ghp-tab-${id}`, label: word[id], on: v.tab === id, go: (cx: Context) => v.setTab(id, cx) })));
}

/** The window's own entries of ⋯: refresh, and a fork's way across. */
function windowMore(v: GitHub): HeldItem[] {
  const r = v.repo, parent = r?.parent ?? "", child = r?.child ?? "";
  const fork = parent !== "" ? `the parent, ${parent}` : child !== "" ? `back to the fork, ${child}` : null;

  return [
    item("ghp-more-refresh", "refresh", (cx) => v.refresh(cx, true), { sub: v.readWord() || null }),
    ...(fork === null ? [] : [item("ghp-more-fork", fork, (cx) => v.switchFork(cx))]),
  ];
}

/** The page of the screen shown. */
function pageOf(v: GitHub, t: Theme, d: Density, s: Screen): Page {
  switch (s) {
    case "prs": return prsPage(v, t, d);
    case "pr": return prPage(v, t, d);
    case "runs": return runsPage(v, t, d);
    case "run": return runPage(v, t, d);
    case "job": return jobPage(v, t, d);
    case "log": return logPage(v, t, d);
    case "card": return cardPage(v, t, d);
    default: return boardPage(v, t, d);
  }
}

/** The line over the bar: what just happened (the window's note), else how fresh it is. */
function noteLine(v: GitHub, t: Theme, d: Density): Element | null {
  const n = v.note;

  if (n !== null) return hintLine(t, d, n.text).text_color(noteColor(t, n.tone));

  const said = v.stale !== "" ? `couldn't update · ${v.readWord()}` : v.busy && v.loud ? "updating…" : v.readWord();

  return said === "" ? null : hintLine(t, d, said);
}

/** The sheet of a page: head, chips, list, the note, the bar. */
function sheetOf(v: GitHub, t: Theme, d: Density, p: Page): Element[] {
  const note = noteLine(v, t, d);

  return [
    sheetHead(t, d, { id: "ghp-head", title: p.title, sub: p.sub, art: "moon-6", plain: "git-pull-request", back: p.back, more: () => hold(v, p.title, [...p.more, ...windowMore(v)]) }),
    ...p.chips,
    ...p.body,
    ...(note === null ? [] : [note]),
    ...(Arr.isReadonlyArrayNonEmpty(p.bar) ? [actionBar(t, d, "ghp-bar", p.bar)] : []),
  ];
}

/** Before the repo is known: the head and why nothing shows yet. */
function waiting(v: GitHub, t: Theme, d: Density): Element[] {
  const body = v.state === "loading" && !v.checked ? div().flex_1()
    : v.state === "loading" ? nothing(t, "Finding the repo on GitHub…", v.folder ?? "", 3)
    : v.state === "norepo" ? nothing(t, "No GitHub repo here", v.folder ?? "This space has no folder", 0)
    : nothing(t, "gh didn't answer", v.error, 1);

  return [sheetHead(t, d, { id: "ghp-head", title: "GitHub", sub: whereOf(v.repo, v.folder), art: "moon-6", plain: "git-pull-request", more: () => hold(v, "GitHub", windowMore(v)) }), body];
}

/** The whole sheet: the page (or a form), a sheet or a held menu over it. */
export function phoneWindow(v: GitHub): Element {
  const t = theme();
  const d = density();

  const root = pressRoot(v_flex().id("github-phone").relative().size_full().bg(t.background), v.touch.presses)
    .on_key_down((e, cx) => v.key(e, cx))
    .on_size_change((drawn, cx) => {
      const size = unzoomSize(drawn);

      if (Math.abs(size.width - v.size.width) > 1 || Math.abs(size.height - v.size.height) > 1) {
        v.size = size;
        cx.notify();
      }
    });

  const form = v.state === "ready" ? v.shown().form : null;
  const sheet = v.state !== "ready" ? waiting(v, t, d) : form !== null ? formSheet(t, d, form) : sheetOf(v, t, d, pageOf(v, t, d, screenOf(v)));
  const handle = v.handle;
  const drawn = (handle === null ? root : root.track_focus(handle)).children(sheet);
  const held = v.touch.held;
  const over = phoneOver(v, t, d) ?? (held === null ? null : heldMenu(t, d, { id: "ghp-held", title: held.title, items: held.items, close: () => { v.touch.held = null; } }, v.size));

  return over === null ? drawn : drawn.child(over);
}

/** The window's tick on a phone: the failing checks' logs read (phone-prs.ts). */
export function phoneTick(v: GitHub): void {
  if (v.state === "ready" && screenOf(v) === "pr") failureReads(v);
}
