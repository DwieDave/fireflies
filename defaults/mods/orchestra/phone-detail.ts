// A firefly in full on a phone (phone.ts), the window's [4] as a sheet of its
// own: the head names it with its branch, ahead and behind, its state; under
// it the track, what it waits for in whose colour, its item and last report;
// the tabs as chips (report · brief · diff · screen · log), the tab's lines
// scrolling. The bar: answer its prompt (a blocked one), a follow-up typed in
// the bar, and its terminal (the phone's pane on it: agent.focus). ⋯: open
// the tab in its mod, its diff in git's review, its shots, read again. ‹ back
// to the list.
//
// And an ask's answers at the foot (askSheet): what it asks, its command and
// file, yes and not now (to the orchestrator, into the log), copy, open, done.

import { div } from "gpui-kit";
import type { Context, Element } from "gpui-kit";
import { Input, h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { actionBar, barButton, chipRow, field, footSheet, hintLine, sheetHead } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import type { Ask, Firefly } from "./batch.ts";
import { answerPrompt, goTo, opener, openTab, review, shots } from "./acts.ts";
import { stateColor, track, whoColor } from "./parts.ts";
import { meta } from "./right.ts";
import { TABS } from "./state.ts";
import type { Touch } from "./phone.ts";
import type { default as OrchestraDesk } from "./main.ts";

/** "↑1 ↓42" against the integration branch ("" when git said nothing). */
const aheadBehind = (f: Firefly): string => (f.ahead === null && f.behind === null ? "" : `↑${f.ahead ?? "?"} ↓${f.behind ?? "?"}`);

/** Its terminal is there to act on. */
const live = (f: Firefly): boolean => f.terminal !== null && f.state !== "gone";

/** Where it stands: its track and what it waits for, then its item and last report. */
function standing(v: OrchestraDesk, t: Theme, d: Density, f: Firefly): Element {
  const last = f.report === null ? "no report yet" : `${f.report.t} ${f.report.line}`;

  return v_flex().id("od-standing").flex_none().px(d.gutter).pb(8).gap(4).text_size(d.small)
    .child(h_flex().gap(10).items_center()
      .child(track(t, f, v.stages))
      .child(div().flex_1().min_w(0).truncate().text_color(whoColor(t, f.wait.who)).child(Str.isEmpty(f.wait.text) ? f.state : f.wait.text)))
    .child(div().truncate().text_color(t.muted).child(Str.trim(`${f.item ?? ""} ${last}`)));
}

/** The tab's lines (a report's headings and a diff's commits in the accent), or why there are none. */
function lines(v: OrchestraDesk, t: Theme, d: Density, f: Firefly): Element {
  const shown = v.detail !== null && v.detail.name === f.name && v.detail.tab === v.tab ? v.detail : null;
  const list = v_flex().id("od-lines").flex_1().min_h(0).overflow_y_scroll().px(d.gutter).pb(12).text_size(d.small);

  if (shown === null) return list.child(div().text_color(t.dim).child("reading…"));

  if (shown.note !== null) return list.child(div().text_color(t.dim).child(shown.note));

  return list.children(Arr.map(shown.lines, (l, i) => {
    const tone = Str.startsWith("#")(l) || (v.tab === "diff" && Str.startsWith("●")(l)) ? t.accent : v.tab === "screen" ? t.foreground : t.muted;

    return div().id(`od-line-${i}`).min_h(16).text_color(tone).child(Str.isEmpty(l) ? " " : l);
  })).child(hintLine(t, d, "⋯: open it in its mod · ‹: the batch"));
}

/** The bar: the follow-up being typed, else answer its prompt (blocked), a follow-up…, its terminal. */
function bar(v: OrchestraDesk, t: Theme, d: Density, f: Firefly): Element {
  const input = v.input;

  if (v.composing === f.name && input !== null) {
    return actionBar(t, d, "od-bar", [
      div().text_size(d.small).text_color(t.muted).child(`a follow-up to ${f.name}, logged`),
      field(t, d, "od-follow-field", Input.new(input).w_full().text_size(d.text).text_color(t.foreground)),
      h_flex().gap(10)
        .child(barButton(t, d, { id: "od-follow-cancel", label: "cancel", grow: 1, go: () => { v.composing = null; } }))
        .child(barButton(t, d, { id: "od-follow-send", label: "send", solid: true, grow: 1, go: () => v.send(input.value()) })),
    ]);
  }

  const blocked = f.state === "blocked" && f.terminal !== null;
  const terminal = f.terminal ?? "";

  return actionBar(t, d, "od-bar", [
    ...(blocked ? [barButton(t, d, { id: "od-prompt", label: "answer its prompt", solid: true, go: () => answerPrompt(v, terminal, f) })] : []),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "od-follow", label: "follow-up…", grow: 1, off: !live(f), go: () => v.act("follow", 0) }))
      .child(barButton(t, d, { id: "od-terminal", label: "terminal", solid: !blocked, grow: 1, off: !live(f), go: () => goTo(v, f) })),
  ]);
}

/** A firefly in full: head (‹ the batch, ⋯), where it stands, the tabs, the tab's lines, what the last act did, the bar. */
export function detailSheet(v: OrchestraDesk, t: Theme, d: Density, tc: Touch, f: Firefly): Element[] {
  const sub = Arr.join(Arr.filter([f.branch ?? "", aheadBehind(f), f.state === "gone" ? "its terminal is gone" : f.state], Str.isNonEmpty), " · ");

  const head = sheetHead(t, d, {
    id: "od-head", title: f.name, sub: div().text_color(stateColor(t, f.state)).child(sub),
    back: () => {
      tc.open = null;
      v.composing = null;
      v.note = null;
    },
    more: () => { tc.more = true; },
  });

  const chips = chipRow(t, d, "od-chips", Arr.map(TABS, (x) => ({ id: `od-chip-${x}`, label: x, on: v.tab === x, go: () => v.setTab(x) })));
  const about = div().flex_none().px(d.gutter).pb(4).text_size(d.small - 1).text_color(t.dim).truncate().child(meta(f, v.tab, v.detail));
  const said = v.note === null ? [] : [div().id("od-said").flex_none().px(d.gutter).py(6).text_size(d.small).text_color(t.done).child(v.note)];

  return [head, standing(v, t, d, f), chips, about, lines(v, t, d, f), ...said, bar(v, t, d, f)];
}

/** ⋯ on a firefly in full: the tab in its mod, its diff in git's review, its shots, read again. */
export function flyMore(v: OrchestraDesk, f: Firefly): HeldItem[] {
  const by = opener(v.installed, v.tab);
  const path = v.detail?.name === f.name ? v.detail.path : null;
  const tabOpens = v.tab !== "screen" && by !== null;

  return [
    { id: "od-x-open", label: tabOpens ? `its ${v.tab} in ${by}` : `its ${v.tab}: shown here`, mark: "↗", off: !tabOpens, go: () => openTab(v, f, v.tab, path) },
    { id: "od-x-diff", label: "its diff in git's review", mark: "±", off: f.worktree === null || !v.installed.has("git"), go: () => review(v, f) },
    { id: "od-x-shots", label: "its shots in preview", sub: f.report?.shots ?? null, mark: "▣", off: f.report?.shots === null || f.report?.shots === undefined, go: () => shots(v, f) },
    { id: "od-x-read", label: "read again now", mark: "↻", go: () => v.act("refresh", 0) },
  ];
}

/** An ask's answers at the foot: what it asks, then yes / not now (to the orchestrator), copy, open, done. */
export function askSheet(v: OrchestraDesk, t: Theme, d: Density, tc: Touch, a: Ask): Element {
  const close = () => { tc.ask = null; };
  const orch = v.batch.orchestrator?.name ?? "the orchestrator";
  const at = Math.max(0, v.batch.asks.indexOf(a));

  // The window's own path: a click on [1]'s key button (the ask selected, the key's act).
  const key = (k: string) => (cx: Context) => {
    v.press(k, at, cx);
    close();
  };

  const said = [
    div().text_size(d.small).text_color(t.muted).child(Arr.join(Arr.filter([a.kind, a.from, a.since], Str.isNonEmpty), " · ")),
    div().text_size(d.text).text_color(t.foreground).child(a.title),
    ...(Str.isEmpty(a.detail) || a.detail === a.cmd ? [] : [div().text_size(d.small).text_color(t.muted).child(a.detail)]),
    ...(a.cmd === null ? [] : [div().id("oa-cmd").px(10).py(8).text_size(d.small).text_color(t.foreground).border(1).border_color(t.border).child(a.cmd)]),
    ...(a.path === null ? [] : [div().text_size(d.small).text_color(t.dim).truncate().child(a.path)]),
  ];

  if (a.answered !== null) {
    const words = `${a.answered.yes === false ? "not now" : "yes"} sent ${a.answered.t} · waiting for ${orch}`;

    return footSheet(t, d, "oa-sheet", [...said, div().text_size(d.small).text_color(t.done).child(words), barButton(t, d, { id: "oa-close", label: "close", go: close })], close);
  }

  const yes = a.yes === null ? [] : [h_flex().gap(10)
    .child(barButton(t, d, { id: "oa-no", label: "not now", danger: true, grow: 1, go: key("n") }))
    .child(barButton(t, d, { id: "oa-yes", label: Str.length(a.yes) > 18 ? "yes" : `yes: ${a.yes}`, solid: true, grow: 1, go: key("y") }))];

  const rest = h_flex().gap(10)
    .when(a.cmd !== null, (el) => el.child(barButton(t, d, { id: "oa-copy", label: "copy command", grow: 1, go: key("c") })))
    .when(a.path !== null, (el) => el.child(barButton(t, d, { id: "oa-open", label: "open", grow: 1, go: key("o") })))
    .when(a.yes === null, (el) => el.child(barButton(t, d, { id: "oa-done", label: "done", solid: true, grow: 1, go: key("x") })));

  return footSheet(t, d, "oa-sheet", [...said, ...yes, rest, div().text_size(11).text_color(t.dim).child(`the desk doesn't act: ${orch} does, and the log keeps it`)], close);
}
