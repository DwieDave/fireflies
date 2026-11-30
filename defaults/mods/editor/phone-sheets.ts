// The editor's sheets on a phone (phone.ts places them over the sheet): the
// close question, read again over edits, the hover card, and a held menu's
// entries for the problems. Each keeps the desktop's state and answers
// (the pane's asking, its card, its problems); only the drawing is a
// finger's: at the foot over the veil, buttons as tall as a finger needs.

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { settings } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { barButton, footSheet } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { basename } from "./logic.ts";
import { answerClose } from "./pane-tabs.ts";
import { cardShown, closeCard, hoverLevel, showCard } from "./card.ts";
import { cardContent } from "./card-view.ts";
import { gotoPlace } from "./find.ts";
import { codeAndSource, serverId } from "./pane-kit.ts";
import type { default as EditorPane } from "./main.ts";

/** A question of the phone's own (read again over edits): its words, its yes, what yes does. */
export interface Asked {
  readonly text: string;
  readonly yes: string;
  readonly go: (cx: Context) => void;
}

/** Closing a tab with unsaved changes asks here: keep it open, discard, or save and close. */
export function askSheet(ed: EditorPane, t: Theme, d: Density): Element | null {
  const a = ed.asking;

  if (a === null) return null;

  const answer = (id: "save" | "discard" | "keep") => (cx: Context) => answerClose(ed, id, cx);

  return footSheet(t, d, "ep-ask", [
    div().text_size(d.title).text_color(t.foreground).child(`${basename(a.doc.path)} has unsaved changes. Close it?`),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "ep-ask-keep", label: "keep open", grow: 1, go: answer("keep") }))
      .child(barButton(t, d, { id: "ep-ask-discard", label: "discard", danger: true, grow: 1, go: answer("discard") })),
    barButton(t, d, { id: "ep-ask-save", label: "save and close", solid: true, go: answer("save") }),
  ], answer("keep"));
}

/** A question the phone asks itself (read again over edits): keep, or do it (red: it destroys). */
export function confirmSheet(t: Theme, d: Density, a: Asked, close: () => void): Element {
  return footSheet(t, d, "ep-confirm", [
    div().text_size(d.title).text_color(t.foreground).child(a.text),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "ep-confirm-no", label: "keep them", grow: 1, go: close }))
      .child(barButton(t, d, { id: "ep-confirm-yes", label: a.yes, danger: true, grow: 1, go: (cx) => {
        close();
        a.go(cx);
      } })),
  ], close);
}

/** The hover card at the foot: what it holds (the desktop's content, scrolling inside), the type
 *  depth's − and + where TypeScript gives them, the definition, close. Null while there's nothing to show. */
export function cardSheet(ed: EditorPane, t: Theme, d: Density, room: number): Element | null {
  const c = ed.card;

  if (c === null || !cardShown(ed, c)) return null;

  const code = settings().font_family || "JetBrains Mono";
  const lang = ed.lang === "tsx" ? "typescript" : ed.lang;
  const deep = (lang === "typescript" || lang === "javascript") && Arr.isReadonlyArrayNonEmpty(c.parts);
  const close = (cx: Context) => closeCard(ed, cx);

  const buttons = [
    ...(deep ? [
      barButton(t, d, { id: "ep-card-less", label: "− less", grow: 1, off: c.level <= 0, go: (cx) => hoverLevel(ed, -1, cx) }),
      barButton(t, d, { id: "ep-card-more", label: "+ more", grow: 1, off: !c.more, go: (cx) => hoverLevel(ed, 1, cx) }),
    ] : []),
    ...(serverId(ed.server) !== null && Arr.isReadonlyArrayNonEmpty(c.parts) ? [barButton(t, d, { id: "ep-card-def", label: "definition", grow: 1, go: (cx) => ed.command("definition", cx) })] : []),
    barButton(t, d, { id: "ep-card-close", label: "close", solid: true, grow: 1, go: close }),
  ];

  return footSheet(t, d, "ep-card", [
    v_flex().id("ep-card-scroll").max_h(Math.max(160, room * 0.55)).overflow_y_scroll().text_size(d.small).child(cardContent(ed, t, c, code, lang ?? "")),
    h_flex().gap(10).children(buttons),
  ], close);
}

/** A problem's mark by its severity (info and hints: i). */
const MARKS: ReadonlyMap<string, string> = new Map([["error", "✕"], ["warning", "!"]]);

/** The problems as a held menu's entries: each one's message, where and what said it; a tap goes there and opens its card. */
export function problemItems(ed: EditorPane): HeldItem[] {
  return Arr.map(ed.problems, (p, i): HeldItem => ({
    id: `ep-pr-${i}`,
    mark: MARKS.get(p.severity) ?? "i",
    label: Str.split(p.message, "\n")[0] ?? p.message,
    sub: Arr.join(Arr.filter([`line ${p.line + 1}:${p.col + 1}`, codeAndSource(p)], (s) => s !== ""), " · "),
    danger: p.severity === "error",
    go: (cx) => {
      gotoPlace(ed, p.line, p.col, cx);
      showCard(ed, p.line, p.col, true, cx);
    },
  }));
}
