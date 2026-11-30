// The Projects tab on a phone (phone.ts; concept A: "a board's columns as
// chips, cards as rows, a hold moves a card"): the board's columns are
// chips (with their counts), the shown column's cards are rows (a mark by
// kind, the title, its number, people and labels); a tap opens the card's
// sheet (its fields, body and conversation), a hold its menu: the card's
// keys and "move to" each other column (it lands on top). The filter and
// + draft sit in the bar; ⋯ has the views, the projects and the column's
// own settings.

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { barButton, chipRow, field, groupHead, hintLine, pressable, touchRow } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { markdown } from "@fireflies/markdown";
import type { Board, Item } from "./board.ts";
import type { Layout } from "./board-layout.ts";
import { find, grid } from "./board-layout.ts";
import { cardFields, itemUrl, label, valueText } from "./board-cards.ts";
import { openConvert, openFields, openLimit, openProjects, openViews } from "./projects-menus.ts";
import { archive, dropCard } from "./projects-edits.ts";
import { toggleFold, toggleLane } from "./projects-keys.ts";
import { ago } from "./model.ts";
import { pickLink } from "./window-keys.ts";
import { item } from "./phone-acts.ts";
import type { Page } from "./phone.ts";
import { hold, listOf, nothing, tabChips, whereOf } from "./phone.ts";
import type { default as GitHub } from "./main.ts";

/** A card's mark by kind: a pull request, an issue, a draft. */
const KIND_MARK = { pr: "◇", issue: "○", draft: "·", redacted: "×" } as const;

/** The board as read with its layout, or why there is none yet. */
function boardOf(v: GitHub, t: Theme): { readonly b: Board; readonly lay: Layout } | Element {
  const proj = v.projects;

  if (proj.scope !== null) return nothing(t, "Projects need another permission", `gh's token can't ${proj.scope.need === "project" ? "change" : "read"} GitHub Projects: run ${proj.scope.command} in a terminal, then refresh (⋯).`, 1);

  if (proj.list === null && proj.base() === null) return nothing(t, "Reading projects…", null, 3);

  if (proj.pick === null || proj.pick === "") return nothing(t, "No projects here", `Neither ${v.repo?.full ?? "this repo"} nor its owner has a project you can see.`, 0);

  const b = proj.board(), lay = proj.lay(b);

  return b === null || lay === null ? nothing(t, "Reading the board…", null, 4) : { b, lay };
}

/** The card `it` selected, its sheet open and its body read. */
function openCard(v: GitHub, it: Item, col: number): void {
  const proj = v.projects;

  proj.sel = it.id;
  proj.selCol = col;
  proj.detailOpen = true;
  proj.focus = "board";
  proj.scrollY = 0;
  proj.readDetail(it);
}

/** A card's acts (its hold menu, the card's ⋯): open, its fields, move to a column, make an issue, GitHub, archive. */
export function cardActs(v: GitHub, b: Board, lay: Layout, it: Item): HeldItem[] {
  const proj = v.projects;
  const at = find(grid(lay), it.id);
  const col = at?.col ?? proj.selCol;
  const url = itemUrl(b, proj.view(b), it);

  const select = () => {
    proj.sel = it.id;
    proj.selCol = col;
  };

  const moves = Arr.flatMap(lay.columns, (c, i) => (i === col || at === null ? [] : [item(`ghp-act-move-${i}`, `move to ${c.name}`, (cx) => {
    select();
    proj.carrying = { id: it.id, from: at, col: i, row: 0 };
    dropCard(proj, cx);
  })]));

  return [
    item("ghp-act-open-card", "open it", () => openCard(v, it, col)),
    item("ghp-act-fields", "edit its fields…", (cx) => { select(); openFields(proj, it, cx); }),
    ...moves,
    ...(it.content.kind === "draft" ? [item("ghp-act-issue", "make it an issue…", () => { select(); openConvert(proj, b, it); })] : []),
    item("ghp-act-browser", "on GitHub", (cx) => v.openUrl(url ?? "", cx), { off: url === null || url === "" }),
    item("ghp-act-archive", "archive it…", (cx) => { select(); archive(proj, it, cx); }, { danger: true }),
  ];
}

/** A card as a row: tap its sheet, hold its menu. */
function cardRow(v: GitHub, t: Theme, d: Density, b: Board, lay: Layout, it: Item, col: number): Element {
  const id = `ghp-card-${it.id}`, c = it.content;
  const sub = Arr.join(Arr.filter([label(it), ...Arr.map(c.assignees, (a) => a.login), ...Arr.map(c.labels, (l) => l.name)], (s) => s !== ""), " · ");

  return pressable(touchRow(t, d, {
    id, mark: KIND_MARK[c.kind], markColor: c.kind === "pr" ? t.accent : t.muted, title: c.title, sub, trail: c.state === null || c.state === "OPEN" || c.state === "DRAFT" ? null : Str.toLowerCase(c.state), trailColor: t.dim,
    lit: it.id === v.projects.sel,
  }), v.touch.presses, id, {
    tap: () => openCard(v, it, col),
    hold: () => {
      v.projects.sel = it.id;
      v.projects.selCol = col;
      hold(v, `${label(it)} ${c.title}`, cardActs(v, b, lay, it));
    },
  });
}

/** The board's ⋯: views, projects, the shown column's fold and limit, the swimlane, the filter cleared. */
function boardMore(v: GitHub, b: Board, lay: Layout, col: number): HeldItem[] {
  const proj = v.projects, c = lay.columns[col];

  return [
    item("ghp-more-views", "views", () => openViews(proj, b), { sub: proj.view(b)?.name ?? null }),
    item("ghp-more-projects", "projects", () => openProjects(proj), { sub: b.project.title }),
    item("ghp-more-fold", c?.folded === true ? `unfold ${c.name}` : `fold ${c?.name ?? "the column"}`, () => toggleFold(proj, lay, col), { sub: "on the desktop's board" }),
    item("ghp-more-lane", "fold the swimlane", () => toggleLane(proj, lay, proj.current(lay)), { off: lay.lane === null }),
    item("ghp-more-limit", `limit for ${c?.name ?? "the column"}…`, () => openLimit(proj, lay, col)),
    ...(proj.filterText === "" ? [] : [item("ghp-more-clear", "clear the filter", () => {
      proj.filter.set_value("");
      proj.filterText = "";
      proj.keepSel();
    })]),
  ];
}

/** The board: the tabs, the columns as chips, the shown column's cards; the filter and + draft in the bar. */
export function boardPage(v: GitHub, t: Theme, d: Density): Page {
  const proj = v.projects, got = boardOf(v, t);
  const head = { title: "GitHub", sub: whereOf(v.repo, v.folder), back: null };

  if (!("b" in got)) return { ...head, chips: [tabChips(v, t, d)], body: [got], bar: [], more: proj.list === null ? [] : [item("ghp-more-projects", "projects", () => openProjects(proj))] };

  const { b, lay } = got;
  const g = grid(lay), col = Math.min(proj.at(lay).col, Math.max(0, g.length - 1));
  const cards = g[col] ?? [];

  const cols = chipRow(t, d, "ghp-cols", Arr.map(lay.columns, (c, i) => ({
    id: `ghp-col-${i}`, label: `${c.name} ${(g[i] ?? []).length}`, on: i === col, go: () => {
      proj.selCol = i;
      proj.sel = g[i]?.[0]?.id ?? null;
    },
  })));

  const body = Arr.isReadonlyArrayNonEmpty(cards)
    ? [listOf("ghp-list", [...Arr.map(cards, (it) => cardRow(v, t, d, b, lay, it, col)), hintLine(t, d, "tap: the card · hold: move it, its fields, more")])]
    : [nothing(t, `Nothing in ${lay.columns[col]?.name ?? "this column"}`, proj.filterText === "" ? null : `filtered: ${proj.filterText}`, 2)];

  return {
    ...head, title: b.project.title, chips: [tabChips(v, t, d), cols], body,
    bar: [h_flex().gap(10)
      .child(div().flex_1().min_w(0).child(field(t, d, "ghp-filter", Input.new(proj.filter).w_full().text_size(d.text).text_color(t.foreground))))
      .child(barButton(t, d, { id: "ghp-bar-draft", label: "+ draft", solid: true, go: () => {
        proj.typing = "draft";
        proj.draft.set_value("");
        proj.draft.focus();
      } }))],
    more: boardMore(v, b, lay, col),
  };
}

/** A card's fields as lines: the name, the value. */
function fieldLines(t: Theme, d: Density, b: Board, lay: Layout, it: Item, view: ReturnType<GitHub["projects"]["view"]>): Element[] {
  const fields = Arr.dedupeWith([...(lay.field === null ? [] : [lay.field]), ...cardFields(b, view, lay)], (x, y) => x.id === y.id);

  return Arr.flatMap(fields, (f) => {
    const text = valueText(f, it.values.get(f.id));

    return text === "" ? [] : [h_flex().gap(12).min_h(28).items_center().text_size(d.small)
      .child(div().w(110).flex_none().truncate().text_color(t.dim).child(f.name))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(text))];
  });
}

/** One card: its fields, its body and conversation (read when it opened); the bar's fields and GitHub. */
export function cardPage(v: GitHub, t: Theme, d: Density): Page {
  const proj = v.projects, got = boardOf(v, t);

  const back = () => {
    proj.detailOpen = false;
    proj.focus = "board";
  };

  const it = "b" in got ? proj.current(got.lay) : null;

  if (!("b" in got) || it === null) return { title: "GitHub", sub: null, back, chips: [], body: ["b" in got ? nothing(t, "No card selected", null, 0) : got], bar: [], more: [] };

  const { b, lay } = got;
  const read = it.content.id === null ? undefined : proj.details.get(it.content.id);
  const detail = read?.d ?? null;
  const url = itemUrl(b, proj.view(b), it);
  const md = (id: string, text: string) => markdown(t, id, text === "" ? "_No description._" : text, { onLink: (u: string, cx: Context) => v.openUrl(u, cx), size: 13 });
  const col = lay.columns[proj.at(lay).col]?.name ?? "";

  const said = detail === null ? [div().text_size(d.small).text_color(read?.error === undefined ? t.dim : t.blocked).child(read?.error ?? (it.content.kind === "draft" && it.content.id === null ? "" : "reading…"))]
    : [md(`ghp-card-body-${it.id}`, detail.body), ...Arr.flatMap(detail.comments, (c, i) => [groupHead(t, d, `${c.who} · ${ago(c.at, v.now())}`), md(`ghp-card-said-${it.id}-${i}`, c.body)])];

  const body = [v_flex().id("ghp-list").flex_1().min_h(0).overflow_y_scroll().px(d.gutter).py(12).gap(8)
    .children(fieldLines(t, d, b, lay, it, proj.view(b)))
    .children(said)];

  return {
    title: `${label(it)} ${it.content.title}`, sub: Arr.join(Arr.filter([b.project.title, col], (s) => s !== ""), " · "), back, chips: [], body,
    bar: [h_flex().gap(10)
      .child(barButton(t, d, { id: "ghp-bar-fields", label: "fields…", grow: 1, go: (cx) => openFields(proj, it, cx) }))
      .child(barButton(t, d, { id: "ghp-bar-browser", label: "on GitHub", solid: true, grow: 1, off: url === null || url === "", go: (cx) => v.openUrl(url ?? "", cx) }))],
    more: [item("ghp-more-links", "links in it", () => pickLink(v)), ...cardActs(v, b, lay, it)],
  };
}
