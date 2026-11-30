// The Databases window's lists on a phone (phone.ts): the connections, the
// tables (with views, schemas and the server's databases as chips), a
// table's structure (columns, indexes, keys, the picked value) and the log,
// each a column of rows 56 tall drawn from the same records the desktop's
// panels draw (panels.ts). A tap does what enter does there, a hold opens
// the row's menu (the desktop's own, at the foot); the bar has the place's
// main act (+ connection, the find).

import type { Color, Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, h_flex, v_flex } from "gpui-base";
import { home } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import { barButton, chipRow, field, groupHead, hintLine, pressable, touchRow } from "@fireflies/look";
import type { Density, RowSpec } from "@fireflies/look";
import type { Place } from "./keys.ts";
import type { Conn } from "./kinds.ts";
import { KIND_MARK, where } from "./kinds.ts";
import { STRUCT_TABS, tablesTabsOf } from "./state.ts";
import type { StructTab, TablesTab } from "./state.ts";
import { connList } from "./conns.ts";
import { connState, stateColor } from "./connstate.ts";
import { bytes, count, schemasOf, shownTables, structRows } from "./panels.ts";
import { dbRows, dbsNow } from "./dbs.ts";
import { shownGrid } from "./act-grid.ts";
import { cellAt, prettyValue } from "./grid.ts";
import { entry } from "./menus.ts";
import { moveConn } from "./actions.ts";
import { empty } from "./kit.ts";
import { CONN_EXTRAS } from "./phone-acts.ts";
import type { Sheet } from "./phone.ts";
import { touchOf } from "./phone.ts";
import type { default as DbView } from "./main.ts";

/** A list's body: what goes over it (the sub-tabs), its rows, its bar. */
export interface Drawn {
  readonly over: Element[];
  readonly list: Element;
  readonly bar: Element[];
}

/** Words in the middle of an empty list. */
const nothing = (t: Theme, title: string, note: string | null): Element => div().h(320).child(empty(t, title, note, 6));

/** A row of `place`: `pick` puts the place's cursor on it; a tap then does `tap`, a hold opens the place's menu for it. */
function pressRow(v: DbView, spec: RowSpec, d: Density, t: Theme, place: Place, pick: () => void, tap: (cx: Context) => void): Element {
  return pressable(touchRow(t, d, spec), touchOf(v).presses, spec.id, {
    tap: (cx) => {
      pick();
      tap(cx);
    },
    hold: (_at, cx) => {
      pick();
      v.act(place, "menu", cx);

      if (place === "conns") connExtras(v);
    },
  });
}

/** A pinned connection's hold menu gets the phone's move up and down (the desktop drags it, or J / K). */
function connExtras(v: DbView): void {
  const m = v.menu;
  const c = connList(v)[v.connAt];

  if (m === null || c === undefined || c.origin !== "saved") return;

  v.menu = { ...m, rows: [...m.rows, ...Arr.map(CONN_EXTRAS, ([a, label]) => entry("conns", a, label, () => moveConn(v, c, a === "conn-down" ? 1 : -1)))] };
}

/** A connection's mark: its state's pip (lit while it's the one connected). */
function connMark(t: Theme, v: DbView, c: Conn): readonly [string, Color] {
  const s = connState(v, c);

  return s.kind === "off" ? ["○", t.muted] : ["●", stateColor(t, s)];
}

/** [1] the connections, grouped as the desktop groups them; + connection in the bar. */
function connsList(t: Theme, v: DbView, d: Density): Drawn {
  const all = connList(v);
  const bar = [barButton(t, d, { id: "dbp-conn-new", label: "+ connection", solid: true, grow: 1, go: (cx) => { v.act("conns", "conn-new", cx); } })];

  if (!Arr.isReadonlyArrayNonEmpty(all)) return { over: [], list: nothing(t, "No connections yet", "+ connection adds one; a DATABASE_URL in the folder's .env or a *.db file shows up here by itself"), bar };

  const folder = v.folder !== null ? Str.replace(home(), "~")(v.folder) : "";
  const group = { saved: "pinned", sent: "sent here", found: `found in ${folder}` } as const;

  const rows = Arr.flatMap(all, (c, i) => {
    const [mark, markColor] = connMark(t, v, c);
    const f = c.forward;
    const sub = f !== undefined ? `${where(c, home())} · k8s forward :${f.local}` : where(c, home());
    const spec: RowSpec = { id: `dbp-conn-${i}`, mark, markColor, title: c.name, sub, trail: KIND_MARK[c.kind], trailColor: t.muted, lit: v.active?.id === c.id };
    const row = pressRow(v, spec, d, t, "conns", () => { v.connAt = i; }, (cx) => { v.act("conns", "connect", cx); });

    return i === 0 || all[i - 1]?.origin !== c.origin ? [groupHead(t, d, group[c.origin]), row] : [row];
  });

  return { over: [], list: v_flex().children([...rows, hintLine(t, d, "tap: connect · hold: its menu")]), bar };
}

/** [2]'s sub-tabs as chips: tables, views, schemas, the server's databases (by the kind). */
function tablesChips(t: Theme, v: DbView, d: Density): Element {
  const tabs: readonly TablesTab[] = tablesTabsOf(v.active?.kind ?? "postgres");

  return chipRow(t, d, "dbp-subtabs", Arr.map(tabs, (x) => ({ id: `dbp-sub-${x}`, label: x, on: v.tablesTab === x, go: (cx: Context) => v.setTablesTab(x, cx) })));
}

/** [2]'s rows by its tab: the tables (or views) as found, the schemas (every schema first), the server's databases. */
function tableRows(t: Theme, v: DbView, d: Density): Element[] {
  const pick = (i: number) => () => { v.tableAt = i; };

  if (v.tablesTab === "schemas") {
    return Arr.map([null, ...schemasOf(v)], (s, i) => pressRow(v, { id: `dbp-schema-${i}`, title: s ?? "every schema", lit: v.schema === s }, d, t, "tables", pick(i), (cx) => { v.act("tables", "open", cx); }));
  }

  if (v.tablesTab === "databases") {
    const dbs = dbsNow(v);

    return Arr.map(dbRows(v), (name, i) => {
      const size = Option.getOrUndefined(Arr.findFirst(dbs?.list ?? [], (x) => x.name === name))?.size ?? null;

      return pressRow(v, { id: `dbp-db-${i}`, title: name ?? "every database", trail: size !== null ? bytes(size) : null, trailColor: t.muted }, d, t, "tables", pick(i), (cx) => { v.act("tables", "open", cx); });
    });
  }

  return Arr.map(shownTables(v), (x, i) => pressRow(v, { id: `dbp-table-${x.name}`, title: x.name, sub: x.schema, trail: count(x.rows), trailColor: t.muted, lit: v.rows.browse?.table.name === x.name && v.rows.browse.table.schema === x.schema }, d, t, "tables", pick(i), (cx) => {
    v.act("tables", "open", cx);
    touchOf(v).card = null;

    // Opened (not asked first about changes staged on another table): its rows are shown.
    if (v.menu === null && v.rows.browse?.table.name === x.name) {
      v.mainTab = 0;
      v.setPanel("main");
    }
  }));
}

/** [2] the tables; the find (and a new query) in the bar. */
function tablesList(t: Theme, v: DbView, d: Density): Drawn {
  const find = v.tableFind;
  const listsTables = v.tablesTab === "tables" || v.tablesTab === "views";
  const query = barButton(t, d, { id: "dbp-query-new", label: "+ query", grow: 1, go: (cx) => { v.act("window", "query-new", cx); } });

  const finder = find !== null ? field(t, d, "dbp-find", Input.new(find).w_full().text_size(d.text).text_color(t.foreground))
    : barButton(t, d, { id: "dbp-find-open", label: "find a table", grow: 2, go: (cx) => { v.act("tables", "table-find", cx); } });

  const bar = v.active === null ? [] : [listsTables ? h_flex().gap(10).child(finder).child(query) : query];

  if (v.active === null) return { over: [], list: nothing(t, "Pick a connection", "in connections: a tap connects"), bar };

  if (v.catalog.error !== null && Str.isNonEmpty(v.catalog.error)) return { over: [tablesChips(t, v, d)], list: nothing(t, "It didn't answer", v.catalog.error), bar };

  const rows = tableRows(t, v, d);

  if (!Arr.isReadonlyArrayNonEmpty(rows)) return { over: [tablesChips(t, v, d)], list: nothing(t, v.catalog.busy ? "reading the tables…" : `No ${v.tablesTab}`, null), bar };

  return { over: [tablesChips(t, v, d)], list: v_flex().children([...rows, hintLine(t, d, "tap: its rows · hold: its menu")]), bar };
}

/** [3]'s sub-tabs: columns, indexes, keys, the picked value. */
function structChips(t: Theme, v: DbView, d: Density): Element {
  return chipRow(t, d, "dbp-subtabs", Arr.map(STRUCT_TABS, (x: StructTab) => ({ id: `dbp-sub-${x}`, label: x, on: v.structTab === x, go: (cx: Context) => v.setStructTab(x, cx) })));
}

/** [3]'s Value tab: the picked cell, whole (JSON pretty-printed). */
function valueText(t: Theme, v: DbView, d: Density): Element {
  const g = shownGrid(v);
  const cell = g !== null ? cellAt(g.set, g.at) : undefined;

  if (g === null || cell === undefined) return nothing(t, "Pick a value", "tap a card, then hold a value: its whole value");

  return v_flex().id("dbp-value").px(d.gutter).py(12).gap(2).text_size(d.small).text_color(cell === null ? t.dim : t.foreground)
    .child(div().pb(8).text_color(t.muted).child(`${g.set.columns[g.at.col] ?? ""} · row ${g.at.row + 1}`))
    .children(Arr.map(Str.split(prettyValue(cell), "\n").slice(0, 400), (l, i) => div().id(`dbp-value-${i}`).child(l)));
}

/** [3] the shown table's structure. */
function structList(t: Theme, v: DbView, d: Density): Drawn {
  const over = [structChips(t, v, d)];

  if (v.structTab === "value") return { over, list: valueText(t, v, d), bar: [] };

  if (v.struct.table === null) return { over, list: nothing(t, "Pick a table", "in tables: a tap opens it"), bar: [] };

  const rows = structRows(v);
  const color = { pk: t.ansi3, fk: t.ansi6, in: t.ansi6, "": t.dim } as const;

  if (!Arr.isReadonlyArrayNonEmpty(rows)) return { over, list: nothing(t, v.struct.busy ? "reading…" : `No ${v.structTab}`, v.struct.error), bar: [] };

  return {
    over,
    list: v_flex().children([
      ...Arr.map(rows, (r, i) => pressRow(v, { id: `dbp-struct-${i}`, mark: r.mark, markColor: color[r.markColor], title: r.name ?? r.note, sub: r.name !== null && Str.isNonEmpty(r.note) ? r.note : null, trail: r.right, trailColor: t.ansi10 },
        d, t, "structure", () => { v.structAt = i; }, (cx) => { v.act("structure", "open", cx); })),
      hintLine(t, d, "tap: a key's table, or the name into the query · hold: its menu"),
    ]),
    bar: [],
  };
}

/** [4] the log: what ran here, newest first. */
function logList(t: Theme, v: DbView, d: Density): Drawn {
  if (!Arr.isReadonlyArrayNonEmpty(v.log)) return { over: [], list: nothing(t, "Nothing ran yet", "what runs here shows here (this window only)"), bar: [] };

  return {
    over: [],
    list: v_flex().children([
      ...Arr.map(v.log, (l, i) => pressRow(v, {
        id: `dbp-log-${i}`, mark: l.ok ? "✓" : "✕", markColor: l.ok ? t.done : t.blocked, title: Str.replace(/\s+/g, " ")(l.sql),
        sub: `${l.said} · ${l.ms} ms`,
      }, d, t, "log", () => { v.logAt = i; }, (cx) => { v.act("log", "open", cx); })),
      hintLine(t, d, "tap: into a query tab · hold: its menu"),
    ]),
    bar: [],
  };
}

/** The list a chip shows (the rows and the query are phone-cards.ts'). */
export function phoneList(t: Theme, v: DbView, d: Density, sheet: Exclude<Sheet, "rows" | "query">): Drawn {
  switch (sheet) {
    case "conns": return connsList(t, v, d);
    case "tables": return tablesList(t, v, d);
    case "structure": return structList(t, v, d);
    case "log": return logList(t, v, d);
  }
}
