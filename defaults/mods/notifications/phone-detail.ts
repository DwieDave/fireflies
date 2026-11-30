// A request in full on a phone (phone.ts): what the agent asks, at the
// phone's sizes, and its answers in the bar at the foot. A permission this
// mod can answer: one button per option as its terminal lists them (the
// desktop's 1-9 and enter), then yes, but… / no, but… (tab / shift-tab: a
// line typed in the bar goes with the answer); a block of questions: answer
// it (the question dialog, as a sheet: phone-ask.ts); anything else: go to
// its terminal, and put an error away. ‹ goes back to the list, ⋯ opens the
// request's menu (peek, go to, the rest of its keys).

import { div } from "gpui-kit";
import type { Element } from "gpui-kit";
import { Input, h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { actionBar, barButton, field, hintLine, sheetHead } from "@fireflies/look";
import type { Density } from "@fireflies/look";
import { dismiss } from "./engine.ts";
import { age, headline, where } from "./model.ts";
import type { Item } from "./model.ts";
import { openAsk } from "./open.ts";
import { HOOK_DOC, orSay, permissionOf, plate, questionsOf, screenTail } from "./overview-parts.ts";
import type { Answerable } from "./overview-parts.ts";
import type { Touch } from "./phone.ts";
import type { default as Overview } from "./overview.ts";

/** About how many characters of a bar button's word fit the phone's width (Departure Mono: 0.6em). */
const fits = (d: Density, width: number): number => Math.max(12, Math.floor((width - 2 * d.gutter - 2 * 18 - 4) / (d.text * 0.6)));

/** `text` cut to `n` characters, an ellipsis saying so. */
const cut = (text: string, n: number): string => (text.length <= n ? text : `${Str.trimEnd(Str.slice(0, n - 1)(text))}…`);

/** A permission's request as the plate shows it: the tool, its line, the start of what it writes. */
function permissionPlate(t: Theme, it: Answerable): Element[] {
  const r = it.request;
  const input = r.input ?? {};
  const head = (text: string, n: number): string[] => Arr.take(Str.split(text, "\n"), n);
  const preview: string[] = [];

  if (input.content !== undefined && input.content !== null) preview.push(...head(input.content, 6));

  if (input.old_string !== undefined && input.old_string !== null) preview.push(...Arr.map(head(input.old_string, 3), (l) => `- ${l}`), ...Arr.map(head(input.new_string ?? "", 3), (l) => `+ ${l}`));

  const lines = plate(t, [
    div().text_color(t.muted).child(r.tool),
    ...Arr.map(head(orSay(r.line, r.title), 6), (l) => div().text_color(t.foreground).child(l)),
    ...Arr.map(preview, (l) => div().truncate().text_color(Str.startsWith("+ ")(l) ? t.done : Str.startsWith("- ")(l) ? t.ansi1 : t.dim).child(Str.isEmpty(l) ? " " : l)),
  ]);

  return [lines, ...(Str.isNonEmpty(r.description) ? [div().mx(20).mt(10).text_color(t.muted).child(`“${r.description}”`)] : [])];
}

/** What the request says, for each kind: the plate, the questions, the end of the screen. */
function requestBody(t: Theme, d: Density, it: Item): Element[] {
  const perm = permissionOf(it);

  if (perm !== null) return permissionPlate(t, perm);

  const asks = questionsOf(it);

  if (asks !== null) {
    return Arr.map(asks.questions, (q, i) => v_flex().mx(20).mt(i > 0 ? 14 : 0).gap(4)
      .child(div().text_size(d.small).text_color(t.dim).child(`${Str.isEmpty(q.header) ? String(i + 1) : q.header} · ${q.multiSelect ? "pick any" : "pick one"}`))
      .child(div().text_color(t.foreground).child(q.question))
      .child(div().text_size(d.small).text_color(t.dim).child(Arr.join([...Arr.map(q.options, (o) => o.label), "other"], " · "))));
  }

  const error = it.type === "other" && it.status === "error";
  const said = it.type === "other" ? orSay(it.msg, error ? "It stopped with an error." : "It waits for your input.") : orSay(it.msg, it.type === "question" ? "It asks a question." : "It waits for a permission.");
  const how = it.type === "other" ? "" : it.adapter === "claude" && it.type === "question" ? `Answer it in its terminal (⋯: peek, go to), or turn on ${HOOK_DOC} to answer here.` : "Answer it in its terminal: ⋯ peeks or goes to it.";

  return [
    it.type === "other" ? div().mx(20).text_color(error ? t.ansi1 : t.muted).child(said) : plate(t, [div().text_color(t.foreground).child(said)]),
    screenTail(t, it),
    ...(Str.isEmpty(how) ? [] : [div().mx(20).mt(10).text_color(t.dim).child(how)]),
  ];
}

/** The answers of a permission: a button per option, then yes, but… / no, but…; while the line is open, the line and send. */
function permissionBar(v: Overview, t: Theme, d: Density, tc: Touch, it: Answerable): Element[] {
  const r = it.request;
  const busy = v.busy?.id === it.id;

  if (v.but !== null && v.input !== null) {
    const o = r.options[v.cursor];
    const input = v.input;

    return [
      div().text_size(d.small).text_color(t.muted).child(`${v.but === "yes" ? "yes" : "no"}, but…: ${cut(o?.label ?? "", 40)}, and this line for the agent`),
      field(t, d, "np-but-line", Input.new(input).w_full().text_size(d.text).text_color(t.foreground)),
      h_flex().gap(10)
        .child(barButton(t, d, { id: "np-but-cancel", label: "cancel", grow: 1, go: () => v.closeBut() }))
        .child(barButton(t, d, { id: "np-but-send", label: busy ? "answering…" : "send", solid: true, off: busy, grow: 1, go: (cx) => v.answerWith(cx, { amend: input.value() }) })),
    ];
  }

  const n = fits(d, tc.size.width);

  const options = Arr.map(r.options, (o) => barButton(t, d, {
    id: `np-opt-${o.n}`, label: cut(`${o.n}  ${o.label}`, n), solid: o.kind === "yes", danger: o.kind === "no", off: busy,
    go: (cx) => {
      v.cursor = Math.max(0, r.options.indexOf(o));
      v.answerWith(cx, { option: o.n });
    },
  }));

  const noOption = Arr.some(r.options, (o) => o.kind === "no");

  const buts = !r.canAmend ? [] : [h_flex().gap(10)
    .child(barButton(t, d, { id: "np-but-yes", label: "yes, but…", grow: 1, off: busy, go: () => v.openBut("yes", it) }))
    .when(noOption, (el) => el.child(barButton(t, d, { id: "np-but-no", label: "no, but…", grow: 1, off: busy, go: () => v.openBut("no", it) })))];

  return [...options, ...buts];
}

/** The bar's acts for the request shown. */
function detailBar(v: Overview, t: Theme, d: Density, tc: Touch, it: Item): Element[] {
  const perm = permissionOf(it);

  if (perm !== null) return permissionBar(v, t, d, tc, perm);

  if (questionsOf(it) !== null) return [barButton(t, d, { id: "np-answer", label: "answer…", solid: true, go: () => openAsk(it) })];

  const error = it.type === "other" && it.status === "error";

  return [h_flex().gap(10)
    .when(error, (el) => el.child(barButton(t, d, { id: "np-put-away", label: "put away", grow: 1, go: () => dismiss(it.id) })))
    .when(it.type !== "other", (el) => el.child(barButton(t, d, { id: "np-peek", label: "peek", grow: 1, go: () => v.peek(it) })))
    .child(barButton(t, d, { id: "np-goto", label: "go to", solid: true, grow: 1, go: () => v.goTo(it) }))];
}

/** A request in full: its head (‹ the list, ⋯ its menu), what it asks, what was said of an answer, the bar. */
export function detailSheet(v: Overview, t: Theme, d: Density, tc: Touch, it: Item): Element[] {
  const place = where(it);
  const waited = it.since === 0 ? "" : `${it.type === "other" && it.status !== "blocked" ? "" : "waiting "}${age(it.since, v.now)}`;
  const note = v.note?.id === it.id ? v.note : null;
  const busy = v.busy?.id === it.id ? v.busy.text : null;
  const said = note !== null ? (note.bad === true ? `Not sent. ${note.text}` : note.text) : busy === null ? null : `${busy}…`;

  const head = sheetHead(t, d, {
    id: "np-head", title: `${it.name} ${headline(it)}`, sub: Arr.join(Arr.filter([it.program, place, waited], Str.isNonEmpty), " · "),
    back: () => {
      tc.open = null;
      v.closeBut();
    },
    more: () => v.openMenu(it, null),
  });

  const body = v_flex().id("np-detail").flex_1().min_h(0).overflow_y_scroll().pt(8).pb(12).text_size(d.small)
    .children(requestBody(t, d, it))
    .child(hintLine(t, d, "⋯: peek, go to and the rest · ‹: every request"));

  const line = said === null ? [] : [div().px(d.gutter).py(6).text_size(d.small).text_color(note?.bad === true ? t.blocked : note !== null ? t.done : t.working).child(said)];

  return [head, body, ...line, actionBar(t, d, "np-bar", detailBar(v, t, d, tc, it))];
}
