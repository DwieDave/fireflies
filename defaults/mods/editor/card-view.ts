// The editor pane's hover card drawn (card.ts holds its state): its parts,
// code blocks, links, where it sits by the word.

import type EditorPane from "./main.ts";
import { linkTarget, linkWhere } from "./cardlinks.ts";
import type { CardPlace, ColorRun } from "./logic.ts";
import type { Problem } from "./lsp-replies.ts";
import { basename, cardMarkdown, cardPlace, colorRuns, syntaxColors } from "./logic.ts";
import { h_flex, TextView, v_flex } from "gpui-base";
import type { Color, Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import type { Theme } from "herdr";
import { highlight, languageOf } from "herdr";
import type { Card, CardPart } from "./pane-kit.ts";
import { BAR, codeAndSource, FIND, GUTTER_INSET, HINTS, serverId, serverName, severityColors, stop, zoom } from "./pane-kit.ts";
import { dithered, dot, fill, hairline, heading } from "@fireflies/look";
import { cardOverflows, cardShown, followLink, hoverLevel, waitWords } from "./card.ts";
import { logStep } from "./lsp-client.ts";
import { stripH } from "./pane-bar.ts";
import { edge } from "@fireflies/tones";
import { Array as Arr, Effect, String as Str } from "effect";
import { nowMs } from "./fx.ts";

/** How long the card stays once the pointer leaves it (it may be on its way back). */
const LEAVE = "250 millis";

/** The lines the find line takes, by its mode (replace adds its own). */
const FIND_LINES = { find: 1, line: 1, replace: 2 } as const;

/** A card link's color: the web's, a file's, else dim. */
const linkColor = (t: Theme, kind: string): Color => {
  if (kind === "web") return t.ansi4;

  return kind === "file" ? t.ansi5 : t.dim;
};

/** Where a card's link goes, as its mark: the web, a file, elsewhere. */
const linkMark = (kind: string): string => {
  if (kind === "web") return "↗";

  return kind === "file" ? "→" : "·";
};

export const CARD_W = 520;

/** Highlighted code, line by line, in the card: colored once per answer
 *  (kept on the part), not at every frame. */
export function codeBlock(ed: EditorPane, t: Theme, part: Extract<CardPart, { code: string }>, lang: string, code: string): Element {
  let lines = part.lines;

  if (lines === undefined) {
    const text = part.code;
    const spans = lang !== "" ? highlight(text, lang) : [];
    const colors = ed.colors ?? syntaxColors(t);
    const made: ColorRun[][] = [];
    let at = 0;

    for (const line of Str.split(text, "\n")) {
      const end = at + line.length;
      const start = at;
      const mine = Arr.flatMap(spans, ([s, e, n]): [number, number, string][] => (e > start && s < end ? [[Math.max(s, start) - start, Math.min(e, end) - start, n]] : []));

      made.push(colorRuns(line, mine, colors));
      at = end + 1;
    }

    lines = made;
    part.lines = made;
  }

  return v_flex()
    .px(12)
    .py(8)
    .font_family(code)
    .text_size(12)
    .children(
      Arr.map(lines.slice(0, 200), (runs, i) =>
        h_flex()
          .id(`card-code-${i}`)
          .flex_wrap()
          .children(
            Arr.map(runs, ([piece, color], j) =>
              div()
                .id(`card-run-${i}-${j}`)
                .text_color(color ?? t.foreground)
                .child(piece),),
          ),),
    );
}

/** The card's links under its text: an arrow for where it goes (↗ the web,
 *  → a file), its words, and the host or file:line; the ringed one (tab)
 *  wears the dialogs' ring, enter follows it; a click follows any. */
export function cardLinksView(ed: EditorPane, t: Theme, c: Card): Element {
  const list = c.links.slice(0, 12);

  return v_flex()
    .id("card-links")
    .relative()
    .px(8)
    .pt(6)
    .pb(8)
    .gap(1)
    .child(
      h_flex()
        .relative()
        .h(16)
        .px(4)
        .gap(8)
        .items_center()
        .text_size(10)
        .text_color(t.dim)
        .child(dithered() ? div().flex_none().child("LINKS") : heading(t, "links").flex_none())
        .child(hairline(t))
        .when(c.links.length > list.length, (el) => el.child(div().flex_none().child(`${list.length} of ${c.links.length}`))),
    )
    .children(
      Arr.map(list, (l, i) => {
        const to = linkTarget(l.url, ed.path);
        const on = c.link === i;
        const kind = to?.kind ?? "other";
        const color = linkColor(t, kind);

        return h_flex()
          .id(`card-link-${i}`)
          .relative()
          .h(20)
          .px(4)
          .gap(8)
          .items_center()
          .border(1)
          .border_color(on ? t.accent : t.background)
          .text_color(on ? t.foreground : t.muted)
          .when(on, (el) => el.bg(edge(t)))
          .hover((s) => s.text_color(t.foreground).border_color(edge(t)))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => followLink(ed, l.url, cx))
          .child(
            div()
              .flex_none()
              .w(12)
              .text_color(color)
              .child(linkMark(kind)),
          )
          .child(div().flex_1().min_w(0).truncate().child(l.label))
          .child(div().flex_none().max_w(200).truncate().text_color(t.dim).child(linkWhere(to)));
      }),
    );
}

/** How far down the pane the text starts: the bar, and whatever lines sit
 *  between it and the text (a conflict, find / replace, vim's ex line). */
export function textTop(ed: EditorPane): number {
  const findLines = ed.mode === null ? 0 : FIND_LINES[ed.mode];

  return stripH(ed) + BAR + (ed.asking !== null ? FIND : 0) + (ed.conflict ? FIND : 0) + findLines * FIND + (ed.vim.ex !== null ? FIND : 0);
}

/** The card's word in pane coordinates (unzoomed), from where the editor
 *  last drew it; null when it's off screen. */
export function cardAnchor(ed: EditorPane, c: Card): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | null {
  const b = ed.editor.bounds({ line: c.line, col: c.col });

  if (b?.view === undefined) return null;

  const z = zoom();
  const x = (b.x - b.view.x) / z;
  const y = (b.y - b.view.y) / z;
  const h = b.height / z;

  // Scrolled out of the text's own box: it waits there until the word is back.
  if (y + h < 0 || y > b.view.height / z) return null;

  return { x: x + GUTTER_INSET, y: y + textTop(ed), w: b.width / z, h };
}

/** The card, at its word: under it, or above it near the pane's foot;
 *  null while there's nothing to show (a pointer's card still waiting) or
 *  its word is off screen. */
export function cardView(ed: EditorPane, t: Theme, code: string): Element | null {
  const c = ed.card;

  if (c === null) return null;

  if (!cardShown(ed, c)) return null;

  const anchor = cardAnchor(ed, c);

  if (anchor === null) return null;

  if (c.keyboard && !c.drawn) {
    c.drawn = true;
    logStep(ed, `card drawn ${nowMs() - c.opened}ms after it was asked${c.pending ? `, waiting: ${waitWords(ed)}` : ""}`);
  }

  // The pane's size comes in window pixels (zoomed); the card is placed in layout units.
  const z = zoom();
  const place = cardPlace(anchor, { width: ed.size.width / z, height: ed.size.height / z }, { width: CARD_W }, { top: stripH(ed) + BAR, bottom: HINTS });
  const lang = ed.lang === "tsx" ? "typescript" : ed.lang;
  const box = cardBox(ed, t, c, place, cardContent(ed, t, c, code, lang), cardFoot(ed, t, c, lang));

  return place.above ? box.bottom(place.bottom) : box.top(place.top);
}

/** What the card holds: its problems, what it waits for or why there's nothing, and the
 *  server's answer (its parts: Markdown, code); scrolled by its own offset (keys, wheel). */
export function cardContent(ed: EditorPane, t: Theme, c: Card, code: string, lang: string): Element {
const parts = Arr.map(c.parts, (p, i) => {
  if ("code" in p) return codeBlock(ed, t, p, (p.lang !== null && p.lang !== "") ? (languageOf(p.lang) ?? lang) : lang, code);

  p.md ??= cardMarkdown(p.text);

  return div()
    .id(`card-text-${i}`)
    .px(12)
    .py(8)
    .text_color(t.muted)
    .child(TextView.markdown(`card-md-${i}`, p.md).on_link_click((url, cx) => followLink(ed, url, cx)));
});

  const note = c.note;

  return v_flex()
    .id("card-content")
    .relative()
    .top(-c.scroll)
    .flex_none()
    .on_size_change((size, cx) => {
      const h = size.height / zoom();

      if (Math.abs((c.contentH ?? -1) - h) > 0.5) {
        c.contentH = h;
        cx.notify();
      }
    })
    .children(Arr.map(c.problems, (d, i) => problemRow(t, d, i, code)))
    .when(c.pending && c.keyboard, (el) =>
      el.child(
        h_flex()
          .id("card-wait")
          .px(12)
          .py(8)
          .gap(8)
          .items_center()
          .child(dithered() ? div().relative().size(6).flex_none().child(fill(t.ansi3, 1)) : dot(t.ansi3, 6))
          .child(div().flex_1().min_w(0).text_color(t.dim).child(waitWords(ed))),
      ),
    )
    // No answer to give: what's the case, and what to do about it.
    .when(Boolean(note), (el) =>
      note !== null
        ? el.child(
            v_flex()
              .id("card-note")
              .px(12)
              .py(8)
              .gap(4)
              .child(div().text_color(t.foreground).child(note.text))
              .when(Boolean(note.fix), (e2) => ((note.fix !== null && note.fix !== "") ? e2.child(div().text_color(t.dim).child(note.fix)) : e2)),
          )
        : el,
    )
    .children(parts)
    .when(c.links.length > 0, (el) => el.child(cardLinksView(ed, t, c)));;
}

/** A problem on the card: its severity's rule, its message, related places, its severity and code. */
function problemRow(t: Theme, d: Problem, i: number, code: string): Element {
  const sevColor = severityColors(t);

  return (
    v_flex()
          .id(`card-problem-${i}`)
          .relative()
          .border_b(1)
          .border_color(edge(t))
          .child(div().absolute().left(0).right(0).top(0).h(3).child(fill(sevColor[d.severity], 1)))
          .child(div().px(12).pt(9).pb(4).text_size(11.5).text_color(t.foreground).font_family(code).child(d.message))
          .when(d.related.length > 0, (el) =>
            el.children(
              Arr.map(d.related.slice(0, 4), (r, j) =>
                div()
                  .id(`card-rel-${i}-${j}`)
                  .px(12)
                  .text_color(t.dim)
                  .child(`${r.path !== null && r.path !== "" ? basename(r.path) : ""}:${r.line + 1}  ${r.message}`),),
            ),
          )
          .child(
            h_flex()
              .px(12)
              .pb(8)
              .gap(12)
              .text_size(10)
              .text_color(t.dim)
              .child(div().text_color(sevColor[d.severity]).child(d.severity))
              .child(div().child(codeAndSource(d))),
          )
  );
}

/** The card's box, placed at `place`: its content scrolled inside, its foot; the pointer leaving a pointer's card closes it. */
function cardBox(ed: EditorPane, t: Theme, c: Card, place: CardPlace, content: Element, foot: Element): Element {
  const waiting = c.pending && c.problems.length === 0;

  return v_flex()
    .id("editor-card")
    .absolute()
    .left(place.left)
    .w(place.width)
    .max_h(place.maxH)
    .bg(t.background)
    .border(1)
    .border_color(waiting ? t.muted : edge(t))
    .shadow_lg()
    .overflow_hidden()
    .on_hover((h) => {
      ed.overCard = h;

      if (!h && !c.keyboard) {
        ed.fx?.run(Effect.andThen(Effect.sleep(LEAVE), Effect.sync(() => {
          if (!ed.overCard && ed.card === c) ed.card = null;
        })), { key: "card-leave" });
      }
    })
    .on_mouse_down("left", stop)
    .child(
      div()
        .id("card-scroll")
        .relative()
        .min_h(0)
        .overflow_hidden()
        .on_size_change((size, cx) => {
          const h = size.height / zoom();

          if (Math.abs((c.viewH ?? -1) - h) > 0.5) {
            c.viewH = h;
            cx.notify();
          }
        })
        .on_scroll_wheel((e, cx) => {
          if (!cardOverflows(ed)) return;

          c.scroll = Math.max(0, Math.min((c.contentH ?? 0) - (c.viewH ?? 0), c.scroll - e.delta.y / zoom()));
          cx.stop_propagation();
          cx.notify();
        })
        .child(content),
    )
    .child(foot);
}

/** The card's foot: the server's name or the type depth's controls, its keys, how it closes. */
function cardFoot(ed: EditorPane, t: Theme, c: Card, lang: string): Element {
  const footH = 24;
  const expandable = (lang === "typescript" || lang === "javascript") && c.parts.length > 0;

  const ctrl = (id: string, label: string, on: boolean, go: (cx: Context) => void): Element =>
    div()
      .id(id)
      .flex_none()
      .w(18)
      .h(18)
      .flex()
      .items_center()
      .justify_center()
      .border(1)
      .border_color(on ? edge(t) : t.background)
      .text_color(on ? t.foreground : t.dim)
      .when(on, (el) =>
        el
          .hover((s) => s.border_color(t.accent))
          .on_click((_e, cx) => {
            go(cx);
            cx.notify();
          }),
      )
      .child(label);

  const key = (k: string, what: string): Element => h_flex().flex_none().gap(4).child(div().text_color(t.accent).child(k)).child(div().child(what));
  const vim = ed.vimOn();
  const overflow = cardOverflows(ed);

  // Its keys, and how it closes.
  return (
    h_flex()
      .id("card-foot")
      .h(footH)
      .flex_none()
      .px(12)
      .gap(12)
      .items_center()
      .overflow_hidden()
      .border_t(1)
      .border_color(edge(t))
      .text_size(10)
      .text_color(t.dim)
      // The server's name, unless the type depth needs the room.
      .when(c.parts.length > 0 && !expandable, (el) => el.child(div().flex_none().child(serverName(ed.server) ?? "")))
      .when(expandable, (el) =>
        el
          .child(ctrl("card-less", "−", c.level > 0, (cx) => hoverLevel(ed, -1, cx)))
          .child(div().flex_none().child(`type depth ${c.level}`))
          .child(ctrl("card-more", "+", c.more, (cx) => hoverLevel(ed, 1, cx)))
          .child(div().flex_none().text_color(t.accent).child("ctrl-−/=")),
      )
      .when(c.parts.length > 0 && serverId(ed.server) !== null, (el) => el.child(key(vim ? "gd" : "cmd-k d", "definition")))
      .when(c.keyboard && c.links.length > 0, (el) => el.child(key("tab", "links")))
      .when(overflow, (el) => el.child(key("ctrl-d ctrl-u", "scroll")))
      .child(div().flex_1())
      .child(key("esc", "close"))
  );
}
