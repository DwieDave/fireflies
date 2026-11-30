// The rows and a query's results on a phone (phone.ts; concept A's
// databases sheet): a card per row, a column per line; the filter and the
// sort as chips over them (rows), the query tabs and the run's results as
// chips (query); a tap opens the row as a form, a value of it a tap changes
// (cell-edit.ts) and a hold gives its menu (the desktop's cell menu); the
// pager after the cards; the WHERE line and run, or the query and run, in
// the bar at the foot.

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Editor, Input, h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { barButton, chipRow, dithered, field, hintLine, pressable, touchRow } from "@fireflies/look";
import type { Density } from "@fireflies/look";
import { edge } from "@fireflies/tones";
import type { GridNow } from "./act-grid.ts";
import { applyFilter, filterTo, shownGrid, sortColumn } from "./act-grid.ts";
import { cellMenu, rowMenu } from "./menus.ts";
import { changeAt } from "./edits.ts";
import { liveEdits } from "./cell-edit.ts";
import { cancelQuery, runQuery } from "./query.ts";
import { count } from "./panels.ts";
import { empty } from "./kit.ts";
import { touchOf } from "./phone.ts";
import type { default as DbView } from "./main.ts";

/** The columns a card lists before "+N more" (the form lists every one). */
const CARD_LINES = 6;

/** Words in the middle of an empty list. */
const nothing = (t: Theme, title: string, note: string | null): Element => div().h(320).child(empty(t, title, note, 6));

/** A shown cell as a line: its value's text, whether it's NULL, whether a change is staged on it. */
interface CellLine {
  readonly text: string;
  readonly isNull: boolean;
  readonly changed: boolean;
}

/** A shown cell's value as a line, and whether a change is staged on it. */
function shownValue(v: DbView, g: GridNow, r: number, c: number): CellLine {
  const column = g.set.columns[c] ?? "";
  const change = g.place === "rows" ? changeAt(liveEdits(v), g.raw, r, column) : null;
  const cell = change !== null ? change.now : g.set.rows[r]?.[c] ?? null;

  return { text: cell === null ? "NULL" : Str.replace(/\s+/g, " ")(cell), isNull: cell === null, changed: change !== null };
}

/** One row as a card: a line per column (its name, its value), the cursor's lit. */
function card(t: Theme, v: DbView, d: Density, g: GridNow, r: number): Element {
  const cols = g.set.columns;
  const more = cols.length - CARD_LINES;

  const lines = Arr.map(cols.slice(0, CARD_LINES), (name, c) => {
    const s = shownValue(v, g, r, c);

    return h_flex().id(`dbp-card-${r}-${c}`).gap(12).justify_between().text_size(d.small + 1)
      .child(div().flex_none().max_w(140).truncate().text_color(t.muted).child(name))
      .child(div().min_w(0).truncate().text_color(s.changed ? t.working : s.isNull ? t.dim : c === 0 ? t.foreground : t.foreground).child(s.text));
  });

  const on = g.at.row === r;

  const box = v_flex().id(`dbp-card-${r}`).relative().mx(d.gutter).mb(8).p(12).gap(4).border(1).bg(t.background)
    .border_color(on ? t.accent : dithered() ? edge(t) : t.border)
    .when(!dithered(), (el) => el.rounded(8))
    .children(lines)
    .when(more > 0, (el) => el.child(div().text_size(d.small).text_color(t.dim).child(`+${more} more`)));

  return pressable(box, touchOf(v).presses, `dbp-card-${r}`, {
    tap: () => {
      g.put({ ...g.at, row: r, anchor: null });
      touchOf(v).card = r;
    },
    hold: (_at, cx) => {
      g.put({ ...g.at, row: r, col: 0, anchor: null });
      rowMenu(v, r, cx);
    },
  });
}

/** The Rows tab's pager after its cards: which rows these are, the pages before and after. */
function pager(t: Theme, v: DbView, d: Density): Element[] {
  const b = v.rows.browse;
  const set = v.rows.set;

  if (b === null || set === null) return [];

  const n = set.rows.length;
  const total = v.rows.total;
  const words = n === 0 ? "no rows" : `rows ${b.offset + 1}–${b.offset + n}${total !== null ? ` of ${count(total)}` : ""}`;

  return [v_flex().id("dbp-pager").px(d.gutter).pt(4).gap(8)
    .child(div().text_size(d.small).text_color(t.muted).child(words))
    .child(h_flex().gap(10)
      .child(barButton(t, d, { id: "dbp-page-prev", label: "‹ page", grow: 1, off: b.offset === 0, go: (cx) => { v.act("rows", "page-prev", cx); } }))
      .child(barButton(t, d, { id: "dbp-page-next", label: "page ›", grow: 1, off: n < b.limit, go: (cx) => { v.act("rows", "page-next", cx); } })))];
}

/** Why there are no cards to draw (null: there are). */
function noCards(t: Theme, v: DbView): Element | null {
  if (v.active === null) return nothing(t, "Pick a connection", "in connections: a tap connects");

  const q = v.shownQuery();

  if (q !== null) {
    if (q.running !== null) return nothing(t, "running…", "cancel is in the bar");

    const o = q.outcome;

    if (o === null) return nothing(t, "Nothing run yet", "type a statement in the bar, then run");

    const r = o.results[q.shown];

    if (o.error !== null && (r === undefined || r.set === null)) return nothing(t, "It stopped at an error", o.error.message);

    if (r !== undefined && (r.set === null || r.set.columns.length === 0)) return nothing(t, r.affected !== null ? `${r.affected} rows changed` : r.tag ?? "done", null);

    return null;
  }

  if (v.rows.browse === null) return nothing(t, "Pick a table", "in tables: a tap opens it");

  if (v.rows.error !== null && Str.isNonEmpty(v.rows.error)) return nothing(t, "Couldn't read it", v.rows.error);

  return v.rows.set === null ? nothing(t, "reading…", null) : null;
}

/** The cards of the shown grid (the Rows tab's page, or the shown result), the pager after them. */
export function cardsList(t: Theme, v: DbView, d: Density): Element {
  const none = noCards(t, v);
  const g = shownGrid(v);

  if (none !== null || g === null) return none ?? nothing(t, "No rows", null);

  if (!Arr.isReadonlyArrayNonEmpty(g.set.rows)) return v_flex().children([nothing(t, "No rows", Str.isNonEmpty(v.rows.browse?.filter ?? "") ? "none match the filter" : null), ...(g.place === "rows" ? pager(t, v, d) : [])]);

  return v_flex().pt(4)
    .children(Arr.map(g.set.rows, (_row, r) => card(t, v, d, g, r)))
    .children(g.place === "rows" ? pager(t, v, d) : [])
    .child(hintLine(t, d, "rows as cards, a column per line · tap: the row as a form · hold: copy it · rotate: the grid"));
}

/** A card opened: every column of its row as a row of the form; a tap changes the value, a hold its menu. */
export function cardForm(t: Theme, v: DbView, d: Density, r: number): Element {
  const g = shownGrid(v);

  if (g === null || g.set.rows[r] === undefined) {
    touchOf(v).card = null;

    return nothing(t, "That row is gone", "read again");
  }

  const at = (c: number) => g.put({ ...g.at, row: r, col: c, anchor: null });

  return v_flex()
    .children(Arr.map(g.set.columns, (name, c) => {
      const s = shownValue(v, g, r, c);
      const id = `dbp-field-${c}`;

      return pressable(touchRow(t, d, { id, title: s.text, titleColor: s.changed ? t.working : s.isNull ? t.dim : null, sub: name, trail: s.changed ? "changed" : null, trailColor: t.working, lit: g.at.col === c }), touchOf(v).presses, id, {
        tap: (cx) => {
          at(c);
          v.act(g.place, "cell-edit", cx);
        },
        hold: (_at, cx) => {
          at(c);
          cellMenu(v, r, c, cx);
        },
      });
    }))
    .child(hintLine(t, d, g.place === "rows" ? "tap a value: change it · hold: its menu (NULL, copy, filter, sort, its column)" : "hold a value: its menu (copy, sort, its column)"));
}

/** The rows' filter and sort as chips (concept A: `status = 'open' ✕`, + filter, sort ▾). */
export function filterChips(t: Theme, v: DbView, d: Density): Element[] {
  const b = v.rows.browse;
  const g = shownGrid(v);

  if (b === null || v.active === null) return [];

  const sortBy = (cx: Context) => {
    const columns = g?.set.columns ?? [];

    touchOf(v).held = {
      title: "sort by",
      items: Arr.map(columns, (c, i) => ({ id: `dbp-sort-${i}`, label: b.sort?.column === c ? `${c} ${b.sort.desc ? "↓" : "↑"}` : c, sub: b.sort?.column === c ? (b.sort.desc ? "again: not sorted" : "again: descending") : null, go: () => sortColumn(v, c) })),
    };
    cx.notify();
  };

  return [chipRow(t, d, "dbp-filters", [
    ...(Str.isNonEmpty(b.filter) ? [{ id: "dbp-filter-clear", label: `${b.filter} ✕`, on: true, go: () => filterTo(v, "") }] : []),
    { id: "dbp-filter-add", label: "+ filter", on: false, go: (cx: Context) => { v.act("rows", "filter", cx); } },
    { id: "dbp-sort", label: b.sort !== null ? `${b.sort.column} ${b.sort.desc ? "↓" : "↑"} ▾` : "sort ▾", on: b.sort !== null, go: sortBy },
  ])];
}

/** The query tabs as chips (+ a new one), and a run's results when it gave more than one. */
export function queryChips(t: Theme, v: DbView, d: Density): Element[] {
  const q = v.shownQuery();

  const tabs = chipRow(t, d, "dbp-queries", [
    ...Arr.map(v.queries, (x, i) => ({ id: `dbp-q-${x.id}`, label: x.name, on: v.mainTab === i + 1, go: () => { v.mainTab = i + 1; touchOf(v).card = null; } })),
    { id: "dbp-q-new", label: "+", on: false, go: (cx: Context) => { v.act("window", "query-new", cx); } },
  ]);

  const results = q?.outcome?.results ?? [];

  if (q === null || results.length < 2) return [tabs];

  return [tabs, chipRow(t, d, "dbp-results", Arr.map(results, (x, i) => ({ id: `dbp-result-${i}`, label: `result ${x.index + 1}`, on: q.shown === i, go: () => { q.shown = i; touchOf(v).card = null; } })))];
}

/** A card's form: the row before and after (its place in the grid). */
function rowSteps(t: Theme, v: DbView, d: Density, r: number): Element[] {
  const n = shownGrid(v)?.set.rows.length ?? 0;
  const touch = touchOf(v);

  return [h_flex().gap(10)
    .child(barButton(t, d, { id: "dbp-row-prev", label: "‹ row", grow: 1, off: r === 0, go: () => { touch.card = r - 1; } }))
    .child(barButton(t, d, { id: "dbp-row-next", label: "row ›", grow: 1, off: r >= n - 1, go: () => { touch.card = r + 1; } }))];
}

/** The Rows tab's bar: the WHERE line (a tap opens it) and run; a card's form: the rows before and after. */
export function cardsBar(t: Theme, v: DbView, d: Density): Element[] {
  const b = v.rows.browse;
  const r = touchOf(v).card;

  if (r !== null) return rowSteps(t, v, d, r);

  if (b === null) return [];

  const input = v.rows.filtering ? v.filterInput : null;

  const line = input !== null ? field(t, d, "dbp-where", Input.new(input).w_full().text_size(d.text).text_color(t.foreground))
    : field(t, d, "dbp-where", div().id("dbp-where-open").cursor_pointer().truncate().text_color(Str.isNonEmpty(b.filter) ? t.foreground : t.dim).child(Str.isNonEmpty(b.filter) ? `where ${b.filter}` : "select … where")
      .on_click((_e, cx) => {
        v.act("rows", "filter", cx);
        cx.notify();
      }));

  const run = barButton(t, d, { id: "dbp-run", label: "run", solid: true, go: (cx) => { if (input !== null) applyFilter(v); else v.act("window", "refresh", cx); } });

  return [h_flex().gap(10).child(div().flex_1().min_w(0).child(line)).child(run)];
}

/** A query tab's bar: its statement (the editor) and run, run all; cancel while it runs. */
export function queryBar(t: Theme, v: DbView, d: Density): Element[] {
  const q = v.shownQuery();
  const r = touchOf(v).card;

  if (r !== null) return rowSteps(t, v, d, r);

  if (q === null) return [barButton(t, d, { id: "dbp-query-new", label: "+ query", solid: true, go: (cx) => { v.act("window", "query-new", cx); } })];

  const editor = field(t, d, "dbp-editor", div().h(88).w_full().child(Editor.new(q.editor).size_full()));

  const buttons = q.running !== null
    ? [barButton(t, d, { id: "dbp-cancel", label: "cancel", danger: true, grow: 1, go: () => cancelQuery(v, q) })]
    : [barButton(t, d, { id: "dbp-run-all", label: "run all", grow: 1, go: () => runQuery(v, q, true) }),
      barButton(t, d, { id: "dbp-run", label: "run", solid: true, grow: 2, go: () => runQuery(v, q, false) })];

  return [editor, h_flex().gap(10).children(buttons)];
}
