// The question dialog on a phone (docs/touch-mods.md): the same dialog
// (ask-dialog.ts: its state, ask.ts' presses, its answer) drawn as a sheet
// for a finger. The head names who asks (‹ back to the request in the
// overview); with more than one question the chips are the questions and
// the review (tab and shift-tab on the desktop); the options are rows of 56,
// a tap picks one as a click does (a single choice goes on to the next);
// "other" takes a typed answer in the bar; the bar sends them all.
// The desktop never comes here: ask-dialog.ts draws this only when phone().

import { div } from "gpui-kit";
import type { Context, Element } from "gpui-kit";
import { Input, h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { actionBar, barButton, chipRow, density, field, hintLine, sheetHead, touchRow } from "@fireflies/look";
import type { Density } from "@fireflies/look";
import { where } from "./model.ts";
import { answers, answered, isReview, otherRow, press, setOther } from "./ask.ts";
import type { AskState } from "./ask.ts";
import { reviewText } from "./claude.ts";
import { openOverview } from "./open.ts";
import type { Question } from "./request.ts";
import type { default as AskDialog } from "./ask-dialog.ts";

/** Goes to question `q` (the review at the questions' count), as a progress cell's click. */
const goTo = (a: AskDialog, s: AskState, q: number): void => {
  a.s = { ...s, q, editing: false };
};

/** The chips: each question (✓ once answered), then the review. */
function questionChips(a: AskDialog, qs: readonly Question[], s: AskState) {
  return [
    ...Arr.map(qs, (q, i) => ({ id: `na-chip-${i}`, label: `${answered(qs, s, i) ? "✓ " : ""}${Str.isEmpty(q.header) ? String(i + 1) : q.header}`, on: s.q === i, go: () => goTo(a, s, i) })),
    { id: "na-chip-review", label: "review", on: isReview(qs, s), go: () => goTo(a, s, qs.length) },
  ];
}

/** The shown question: what it asks, its options as rows, then "other". */
function questionBody(a: AskDialog, t: Theme, d: Density, qs: readonly Question[], s: AskState): Element[] {
  const i = s.q;
  const q = qs[i];

  if (q === undefined) return [];

  const cur = s.cursor[i] ?? 0;
  const picked = s.picked[i] ?? [];
  const typed = s.other[i] ?? "";
  const otherOn = s.otherOn[i] === true && Str.isNonEmpty(typed);
  const mark = (on: boolean) => (q.multiSelect ? (on ? "■" : "□") : on ? "◆" : "");
  const pickRow = (r: number) => (cx: Context) => a.pick(qs, { ...s, cursor: Arr.map(s.cursor, (c, j) => (j === i ? r : c)) }, cx);

  const rows = Arr.map(q.options, (o, r) => {
    const on = Arr.contains(picked, r) && (q.multiSelect || !otherOn);

    return touchRow(t, d, { id: `na-q${i}-row-${r}`, mark: mark(on), markColor: t.accent, title: o.label, sub: Str.isEmpty(o.description) ? null : o.description, lit: r === cur });
  });

  const o = otherRow(qs, i);
  const other = touchRow(t, d, { id: `na-q${i}-row-${o}`, mark: mark(otherOn), markColor: t.accent, title: Str.isEmpty(typed) ? "other: type an answer" : typed, titleColor: Str.isEmpty(typed) ? t.dim : null, lit: o === cur });

  return [
    div().px(d.gutter).pt(12).text_size(d.small).text_color(t.dim).child(`${Str.isEmpty(q.header) ? "" : `${q.header} · `}${q.multiSelect ? "pick any" : "pick one"}`),
    div().px(d.gutter).pt(6).pb(12).text_size(d.title).text_color(t.foreground).child(q.question),
    ...Arr.map([...rows, other], (row, r) => row.cursor_pointer().on_click((_e, cx) => {
      pickRow(r)(cx);
      cx.notify();
    })),
  ];
}

/** The review: every question and its answer; a tap goes back to it. */
function reviewBody(a: AskDialog, t: Theme, d: Density, qs: readonly Question[], s: AskState): Element[] {
  const given = answers(qs, s);

  return [
    div().px(d.gutter).pt(12).pb(6).text_size(d.small).text_color(t.dim).child("review · nothing is sent until you submit"),
    ...Arr.map(qs, (q, i) => touchRow(t, d, {
      id: `na-rv-${i}`, mark: answered(qs, s, i) ? "✓" : "·", markColor: answered(qs, s, i) ? t.done : t.dim, title: q.question,
      sub: answered(qs, s, i) ? reviewText(q, given[i] ?? { picked: [], other: null }) : "not answered yet",
    }).cursor_pointer().on_click((_e, cx) => {
      goTo(a, s, i);
      cx.notify();
    })),
  ];
}

/** The bar: the typed answer while it is typed (drop, keep), else submit. */
function askBar(a: AskDialog, t: Theme, d: Density, qs: readonly Question[], s: AskState): Element[] {
  const input = a.input;

  if (s.editing && input !== null) {
    return [
      field(t, d, "na-other", Input.new(input).w_full().text_size(d.text).text_color(t.foreground)),
      h_flex().gap(10)
        .child(barButton(t, d, { id: "na-other-drop", label: "drop", grow: 1, go: () => { a.s = press(qs, s, "escape").state; } }))
        .child(barButton(t, d, { id: "na-other-keep", label: "keep", solid: true, grow: 1, go: () => { a.s = setOther(qs, s, input.value()); } })),
    ];
  }

  const busy = a.busy;

  return [barButton(t, d, {
    id: "na-submit", label: busy === null ? "submit answers" : `sending… ${busy === "sending" ? "" : busy}`, solid: true, off: busy !== null || a.changed,
    go: (cx) => {
      const { state, action } = press(qs, s, "submit");

      a.s = state;
      a.apply(action, cx);
    },
  })];
}

/** The whole sheet: the head, the chips, the question or the review, what was said, the bar. */
export function phoneAsk(a: AskDialog): Element {
  const t = theme();
  const d = density();
  const it = a.item;
  const s = a.s;

  const head = sheetHead(t, d, {
    id: "na-head", title: it === null ? "Questions" : `${it.name} asks`, sub: it === null ? null : where(it), art: `logo-${it?.logo ?? "claude"}`, plain: "sparkles",
    back: () => {
      a.close();
      openOverview(it?.address ?? null);
    },
  });

  const root = v_flex().id("notify-ask-phone").relative().size_full().bg(t.background).text_color(t.foreground)
    .on_key_down((e, cx) => a.key(e, cx))
    .child(head);

  const shell = a.handle === null ? root : root.track_focus(a.handle);

  if (it === null || s === null) {
    return shell.child(div().flex_1().px(d.gutter).pt(40).text_size(d.text).text_color(t.muted).child("These questions are gone: answered or withdrawn."))
      .child(actionBar(t, d, "na-bar", [barButton(t, d, { id: "na-close", label: "close", grow: 1, go: () => a.close() })]));
  }

  const qs = a.qs();
  const note = a.note;
  const said = a.changed ? "The questions changed or went away in the terminal: nothing was sent." : note?.text ?? null;

  return shell
    .when(qs.length > 1, (el) => el.child(chipRow(t, d, "na-chips", questionChips(a, qs, s))))
    .child(v_flex().id("na-body").flex_1().min_h(0).overflow_y_scroll().pb(12)
      .children(isReview(qs, s) ? reviewBody(a, t, d, qs, s) : questionBody(a, t, d, qs, s))
      .child(hintLine(t, d, qs.length > 1 ? "tap: pick · the chips: each question and the review" : "tap: pick")))
    .when(said !== null, (el) => el.child(div().px(d.gutter).py(6).text_size(d.small).text_color(a.changed || note?.bad === true ? t.blocked : t.done).child(said ?? "")))
    .child(actionBar(t, d, "na-bar", askBar(a, t, d, qs, s)));
}
