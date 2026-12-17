// The desk's left column: [1] what needs Developer, [2] the fireflies by
// repository, [3] the batch log's tail, newest first.

import { div } from "gpui-kit";
import type { Color, Context, Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { Array as Arr, Option, String as Str } from "effect";
import type { Theme } from "herdr";
import { dot, lit, panel } from "@fireflies/look";
import type { Ask, Batch, Firefly, Repo } from "./batch.ts";
import { clock } from "./events.ts";
import type { Event } from "./events.ts";
import { eventWords } from "./detail.ts";
import { caps, evColor, keyButton, stateColor, text, track, whoColor } from "./parts.ts";
import type { Stage } from "./batch.ts";
import type { Focus } from "./state.ts";

/** What the left column reads of the desk, and what a click asks of it. */
export interface LeftHost {
  readonly batch: Batch;
  readonly focus: Focus;
  readonly stages: readonly Stage[];
  /** The selected row in each panel. */
  at(focus: Focus): number;
  select(focus: Focus, i: number, cx: Context): void;
  /** A click on an ask's key button: the key's action on that ask. */
  press(key: string, i: number, cx: Context): void;
}

const num = (t: Theme, n: number, active: boolean): Element => div().text_color(active ? t.accent : t.dim).child(`[${n}]`);

/** A row that selects on a click, lit while selected. */
function row(t: Theme, h: LeftHost, focus: Focus, i: number, el: Element): Element {
  const on = h.at(focus) === i;

  const clickable = el.relative().cursor_pointer().on_click((_e, cx) => {
    cx.stop_propagation();
    h.select(focus, i, cx);
    cx.notify();
  });

  return on ? lit(t, clickable, h.focus === focus) : clickable;
}

/** An ask's colour by its kind. */
export function kindColor(t: Theme, kind: string): Color {
  switch (kind) {
    case "blocked": return t.blocked;
    case "push": return t.ansi4;
    default: return t.ansi5;
  }
}

/** An ask's key buttons: its prompt's way (blocked), a yes and a not now, a command to copy, a file to open, done. */
function askKeys(t: Theme, h: LeftHost, a: Ask, i: number, orch: string): readonly Element[] {
  const button = (key: string, what: string, tone: Parameters<typeof keyButton>[4] = null) =>
    keyButton(t, `ask-${i}-${key}`, key, what, tone).cursor_pointer().on_click((_e, cx) => {
      cx.stop_propagation();
      h.press(key, i, cx);
      cx.notify();
    });

  if (a.answered !== null) return [text(t.dim, `${a.answered.yes === false ? "not now" : "sent"} ${a.answered.t} · waiting for ${orch}`)];

  if (a.kind === "blocked") return [button("enter", "answer it", t.blocked), button("s", "screen")];

  const yes = a.yes === null ? [] : [button("y", a.yes, t.ansi2), button("n", "not now", t.ansi1)];
  const copy = a.cmd === null ? [] : [button("c", "copy the command")];
  const open = a.path === null ? [] : [button("o", "open")];
  const done = a.yes === null ? [button("x", "done")] : [];

  return [...yes, ...copy, ...open, ...done];
}

/** [1] What needs Developer: blocked fireflies first, then the log's asks. */
export function asksPanel(t: Theme, h: LeftHost): Element {
  const b = h.batch;
  const orch = b.orchestrator?.address ?? "the orchestrator";
  const active = h.focus === "asks";

  const rows = Arr.map(b.asks, (a, i) => row(t, h, "asks", i, h_flex().id(`ask-${i}`).w_full().px(6).py(3).gap(8).items_start()
    .child(text(t.dim, String(i + 1)).w(12).flex_none())
    .child(text(kindColor(t, a.kind), caps(a.kind)).w(62).flex_none().truncate())
    .child(v_flex().flex_1().min_w(0)
      .child(h_flex().min_w(0).gap(6).child(text(t.foreground, a.title).min_w(0).truncate()).child(text(t.dim, Str.isEmpty(a.from) ? "" : `· ${a.from}`).flex_none()))
      .child(text(t.dim, a.detail).truncate()))
    .child(h_flex().flex_none().gap(4).items_center().children(askKeys(t, h, a, i, orch)))
    .child(text(t.dim, a.since).w(44).flex_none().text_right())));

  const body = rows.length === 0 ? [text(t.dim, b.tier === 2 ? "Nothing waits on you." : "Nothing waits on you that the desk can see: asks come from the batch log.").px(6).py(3)] : rows;

  return panel(t, "panel-asks", [num(t, 1, active), text(active ? t.foreground : t.muted, "Needs you")], active,
    v_flex().id("asks-list").w_full().children(body), { foot: String(b.asks.length) });
}

/** "↑1 ↓42": ahead and behind the integration branch. */
function aheadBehind(t: Theme, f: Firefly): Element {
  const n = (v: number | null, mark: string, tone: Theme["ansi2"]) => text(v === null || v === 0 ? t.dim : tone, `${mark}${v ?? "?"}`);

  return h_flex().w(64).flex_none().gap(4).child(n(f.ahead, "↑", t.ansi2)).child(n(f.behind, "↓", t.ansi1));
}

/** A firefly's two lines: state, name, branch, ahead/behind, track, what it waits for; then its item and last report. */
function flyRow(t: Theme, h: LeftHost, f: Firefly, i: number): Element {
  const last = f.report === null ? "no report yet" : `${f.report.t} ${f.report.line}`;

  return row(t, h, "flies", i, v_flex().id(`fly-${f.name}`).w_full().px(6).py(2)
    .child(h_flex().w_full().gap(8).items_center()
      .child(dot(stateColor(t, f.state), 6))
      .child(text(t.foreground, f.name).w(110).flex_none().truncate())
      .child(text(t.muted, f.branch ?? "—").w(150).flex_none().truncate())
      .child(aheadBehind(t, f))
      .child(track(t, f, h.stages))
      .child(text(whoColor(t, f.wait.who), f.wait.text).flex_1().min_w(0).truncate()))
    .child(h_flex().w_full().pl(14).gap(6)
      .child(text(t.muted, f.item ?? "").flex_none())
      .child(text(t.dim, last).flex_1().min_w(0).truncate())));
}

/** A repository's line over its fireflies: its integration branch, what main lacks, where its worktrees are. */
function repoRow(t: Theme, r: Repo): Element {
  const facts = r.facts;
  const branch = facts === null ? "" : `${facts.base} ${facts.head ?? ""}`;
  const push = facts?.toPush === null || facts === null ? "" : facts.toPush === 0 ? `· ${facts.main} even` : `· ${facts.main} ↓${facts.toPush} to push`;

  return h_flex().id(`repo-${r.name}`).w_full().px(6).pt(4).pb(1).gap(8).items_center()
    .child(text(t.accent, r.name).flex_none())
    .child(text(t.muted, branch).flex_none())
    .child(text(t.dim, push).flex_none())
    .child(div().flex_1())
    .child(text(t.dim, r.folder ?? "").min_w(0).truncate());
}

/** The fireflies' rows under their repositories (the batch holds them in that order; a firefly in none: last). */
export function flyRows(t: Theme, h: LeftHost): readonly Element[] {
  const b = h.batch;
  const grouped = Arr.flatMap(b.repos, (r) => [repoRow(t, r), ...Arr.flatMap(b.fireflies, (f, i) => (f.repo === r.root ? [flyRow(t, h, f, i)] : []))]);
  const loose = Arr.flatMap(b.fireflies, (f, i) => (f.repo === null ? [flyRow(t, h, f, i)] : []));

  return [...grouped, ...loose];
}

/** The child index of the `i`th firefly among flyRows' (a repository's line before each group). */
export function flyChild(b: Batch, i: number): number {
  const f = b.fireflies[i];

  if (f === undefined) return 0;

  const groups = f.repo === null ? b.repos.length : Option.getOrElse(Arr.findFirstIndex(b.repos, (r) => r.root === f.repo), () => 0) + 1;

  return i + groups;
}

/** [2] The fireflies by repository. */
export function fliesPanel(t: Theme, h: LeftHost, body: (rows: readonly Element[]) => Element): Element {
  const b = h.batch;
  const active = h.focus === "flies";

  const head = h_flex().w_full().px(6).gap(8).text_color(t.dim)
    .child(div().w(6).flex_none())
    .child(text(t.dim, caps("firefly")).w(110).flex_none())
    .child(text(t.dim, caps("branch")).w(150).flex_none())
    .child(text(t.dim, caps("integ.")).w(64).flex_none())
    .child(text(t.dim, caps("track")).w(Math.max(1, h.stages.length) * 9).flex_none())
    .child(text(t.dim, caps("waits for")).flex_1());

  const rows = flyRows(t, h);

  const none = b.tier === 0
    ? "No agent works in a linked worktree. Label an orchestrator's fireflies orchestra.by, or start a batch log (bin/orchestra start)."
    : "No fireflies in this batch yet.";

  const repos = b.repos.length;

  return panel(t, "panel-flies", [num(t, 2, active), text(active ? t.foreground : t.muted, "Fireflies")], active,
    v_flex().size_full().child(head).child(rows.length === 0 ? text(t.dim, none).px(6).py(3) : body(rows)),
    { foot: `${b.fireflies.length} in ${repos} ${repos === 1 ? "repository" : "repositories"}` });
}

/** Who an event is from: a firefly's name, the orchestrator, Developer. */
const whoOf = (e: Event, orch: string): string => e.by ?? e.name ?? (e.from === undefined || e.from === orch ? orch : e.from);

/** What [3] says without events, by tier. */
const EMPTY_LOG = {
  0: "No batch log: bin/orchestra start makes one.",
  1: "No batch log: the orchestrator's terminal names none (orchestra.log).",
  2: "The log is empty.",
} as const satisfies { readonly [K in Batch["tier"]]: string };

/** [3] The log, newest first. */
export function logPanel(t: Theme, h: LeftHost, body: (rows: readonly Element[]) => Element): Element {
  const b = h.batch;
  const active = h.focus === "log";
  const orch = b.orchestrator?.address ?? "";
  const newest = Arr.reverse(b.events);

  const rows = Arr.map(newest, (e, i) => row(t, h, "log", i, h_flex().id(`log-${i}`).w_full().px(6).gap(8)
    .child(text(t.dim, clock(e.t)).w(38).flex_none())
    .child(text(e.by === undefined ? t.muted : t.blocked, whoOf(e, orch)).w(96).flex_none().truncate())
    .child(text(evColor(t, e), caps(e.ev)).w(56).flex_none())
    .child(text(t.foreground, eventWords(e)).flex_1().min_w(0).truncate())));

  const empty = EMPTY_LOG[b.tier];
  const foot = b.tier === 2 ? `${b.unread > 0 ? `${b.unread} lines not read · ` : ""}newest first` : "no log";

  return panel(t, "panel-log", [num(t, 3, active), text(active ? t.foreground : t.muted, "Log")], active,
    rows.length === 0 ? text(t.dim, empty).px(6).py(3) : body(rows), { foot });
}
