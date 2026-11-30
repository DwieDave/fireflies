// The Databases window on a phone (concept A's databases sheet, a-panes.html;
// docs/touch-mods.md): the same window (main.ts: its state, reads and
// actions) drawn as a sheet for a finger. The head names what's shown (the
// table, the query, the connection) over the connection and its k8s
// forward; the chips are the panels (connections, tables, rows, query,
// structure, log); the rows are cards, a column per line, the filter and the
// sort as chips over them; a tap on a card opens the row as a form, a tap
// on its value edits it; the WHERE line or the query and run sit in the bar
// at the foot. Turned sideways, the rows are the desktop's grid. A hold
// opens a row's menu (the desktop's own, at the foot); popups are sheets
// (phone-popups.ts, phone-forms.ts); every key's action has a place
// (phone-acts.ts). The desktop never comes here: main.ts draws this only
// when phone().

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { home, theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import { actionBar, barButton, chipRow, density, heldMenu, pressRoot, sheetHead } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { Presses } from "@fireflies/menu-place";
import type { Place } from "./keys.ts";
import { BINDINGS } from "./keys.ts";
import { MORE } from "./phone-acts.ts";
import { connState, stateWord } from "./connstate.ts";
import { counted, changesWord } from "./edits.ts";
import { toneColor, unzoomSize } from "./kit.ts";
import { mainPanel } from "./main-view.ts";
import { phoneList } from "./phone-lists.ts";
import type { Drawn } from "./phone-lists.ts";
import { cardForm, cardsBar, cardsList, filterChips, queryBar, queryChips } from "./phone-cards.ts";
import { phonePopup } from "./phone-popups.ts";
import type { default as DbView } from "./main.ts";

/** A menu the phone opened from the head (⋯): its first line, its entries. */
export interface Held {
  readonly title: string;
  readonly items: readonly HeldItem[];
}

/** What the phone's sheet keeps beside the window's state. */
export class Touch {
  readonly presses = new Presses<Context>();
  /** The head's ⋯ menu, open. */
  held: Held | null = null;
  /** The card opened as a form: its row in the shown grid. */
  card: number | null = null;
}

const touches = new WeakMap<DbView, Touch>();

/** The phone's state of a window (made on its first draw on a phone). */
export function touchOf(v: DbView): Touch {
  const known = touches.get(v);

  if (known !== undefined) return known;

  const made = new Touch();

  touches.set(v, made);

  return made;
}

/** The chips' panels: what each shows. */
export type Sheet = "conns" | "tables" | "rows" | "query" | "structure" | "log";

/** What the sheet shows now. */
export function sheetOf(v: DbView): Sheet {
  if (v.panel !== "main") return v.panel;

  return v.shownQuery() !== null ? "query" : "rows";
}

/** An action's words as the key table says them, without its note: "read again", "history". */
export function said(place: Place, action: string): string {
  const b = Option.getOrUndefined(Arr.findFirst([...BINDINGS[place], ...BINDINGS.window], ([, , a]) => a === action));
  const what = b === undefined ? action : Str.split(b[1], " (")[0] ?? b[1];

  return Str.capitalize(what);
}

/** The ⋯ menu: the window's acts, then the shown place's (MORE; a query tab's editor and results are one sheet). */
function moreItems(v: DbView): HeldItem[] {
  const place = v.place();
  const places: readonly Place[] = place === "editor" || place === "results" ? ["editor", "results"] : [place];

  return Arr.flatMap(MORE, ([p, a]) => (p === "window" || places.includes(p) ? [{ id: `dbp-more-${p}-${a}`, label: said(p, a), go: (cx: Context) => { v.act(p, a, cx); } }] : []));
}

/** The second line of the head: the connection and its state, its k8s forward (concept A's "platform-pg · k8s forward :5432"). */
function headSub(t: Theme, v: DbView): Element | string | null {
  const c = v.active;

  if (c === null) return v.folder !== null ? Str.replace(home(), "~")(v.folder) : null;

  const f = c.forward;

  return h_flex().gap(6).min_w(0).overflow_hidden()
    .child(div().flex_shrink(1).min_w(0).truncate().child(`${c.name} · ${stateWord(connState(v, c))}`))
    .when(f !== undefined, (el) => el.child(div().flex_none().text_color(t.ansi5).child(`· k8s forward :${f?.local ?? ""}`)));
}

/** The head's title: the shown table, query or connection. */
function headTitle(v: DbView, sheet: Sheet): string {
  const q = v.shownQuery();

  if (sheet === "query" && q !== null) return q.name;

  if ((sheet === "rows" || sheet === "structure") && v.rows.browse !== null) return v.rows.browse.table.name;

  return v.active?.name ?? "Databases";
}

/** The sheet's head: what's shown, where, ‹ out of a card's form, ⋯ the window's acts. */
function head(t: Theme, v: DbView, d: Density, sheet: Sheet): Element {
  const touch = touchOf(v);
  const card = touch.card;

  return sheetHead(t, d, {
    id: "dbp-head", title: card === null ? headTitle(v, sheet) : `${headTitle(v, sheet)} · row ${card + 1}`, sub: headSub(t, v), art: "database", plain: "database",
    back: card !== null ? () => { touch.card = null; } : null,
    more: () => { touch.held = { title: v.active?.name ?? "Databases", items: moreItems(v) }; },
  });
}

/** The chips: the panels, the shown one lit; tables counts them. */
function chips(t: Theme, v: DbView, d: Density, sheet: Sheet): Element {
  const n = v.catalog.tables.length;

  const go = (s: Sheet) => (cx: Context) => {
    touchOf(v).card = null;

    if (s === "rows") {
      v.mainTab = 0;
      v.setPanel("main");
    } else if (s === "query") {
      if (v.queries.length === 0) v.addQuery("");
      else {
        v.mainTab = Math.max(1, Math.min(v.queries.length, v.mainTab));
        v.setPanel("main");
      }
    } else v.setPanel(s);

    cx.notify();
  };

  const tabs: readonly (readonly [Sheet, string])[] = [
    ["conns", "connections"], ["tables", n > 0 ? `tables ${n}` : "tables"], ["rows", "rows"], ["query", "query"], ["structure", "structure"], ["log", "log"],
  ];

  return chipRow(t, d, "dbp-tabs", Arr.map(tabs, ([s, label]) => ({ id: `dbp-tab-${s}`, label, on: sheet === s, go: go(s) })));
}

/** The bar's line of save and discard while changes are staged on the shown table. */
function changesLine(t: Theme, v: DbView, d: Density): Element[] {
  const n = counted(v.edits).cells;

  if (n === 0) return [];

  return [h_flex().gap(10)
    .child(barButton(t, d, { id: "dbp-discard", label: "discard", danger: true, grow: 1, go: (cx) => { v.act("window", "discard", cx); } }))
    .child(barButton(t, d, { id: "dbp-save", label: `save ${changesWord(n)}`, solid: true, grow: 2, go: (cx) => { v.act("window", "save", cx); } }))];
}

/** The note the window says (connected, copied, failed), as a line over the bar. */
function noteLine(t: Theme, v: DbView, d: Density): Element[] {
  const note = v.note;

  if (note === null) return [];

  return [div().id("dbp-note").flex_none().px(d.gutter).py(6).text_size(d.small).text_color(toneColor(t, note.tone)).child(note.text)];
}

/** The shown sheet's body and its bar's rows. */
function bodyOf(t: Theme, v: DbView, d: Density, sheet: Sheet): Drawn {
  const card = touchOf(v).card;
  const wide = v.size.width > v.size.height;

  if (sheet === "rows" || sheet === "query") {
    const over = sheet === "rows" ? filterChips(t, v, d) : queryChips(t, v, d);
    const bar = sheet === "rows" ? cardsBar(t, v, d) : queryBar(t, v, d);

    // Turned sideways: the desktop's grid (concept A: "rotate: the grid").
    if (wide && card === null) return { over, list: div().id("dbp-grid").relative().flex_1().min_h(0).child(mainPanel(t, v)), bar };

    if (card !== null) return { over: [], list: cardForm(t, v, d, card), bar };

    return { over, list: cardsList(t, v, d), bar };
  }

  return phoneList(t, v, d, sheet);
}

/** The whole sheet: head, chips, the list or the cards, the bar; a popup or a held menu over it. */
export function phoneWindow(v: DbView): Element {
  const t = theme();
  const d = density();
  const touch = touchOf(v);
  const sheet = sheetOf(v);

  const root = pressRoot(v_flex().id("databases-phone").relative().size_full().bg(t.background).text_color(t.foreground), touch.presses)
    .on_key_down((e, cx) => v.key(e, cx))
    .on_size_change((drawn, cx) => {
      const size = unzoomSize(drawn);

      if (Math.abs(size.width - v.size.width) > 1 || Math.abs(size.height - v.size.height) > 1) {
        v.size = size;
        cx.notify();
      }
    });

  const { over, list, bar } = bodyOf(t, v, d, sheet);
  const rows = [...changesLine(t, v, d), ...bar];
  const handle = v.handle;

  const drawn = (handle === null ? root : root.track_focus(handle))
    .child(head(t, v, d, sheet))
    .child(chips(t, v, d, sheet))
    .children(over)
    .child(v_flex().id("dbp-list").flex_1().min_h(0).overflow_y_scroll().child(list))
    .children(noteLine(t, v, d))
    .children(Arr.isReadonlyArrayNonEmpty(rows) ? [actionBar(t, d, "dbp-bar", rows)] : []);

  const popup = phonePopup(t, v, d);

  if (popup !== null) return drawn.child(popup);

  const held = touch.held;

  return held === null ? drawn : drawn.child(heldMenu(t, d, { id: "dbp-held", title: held.title, items: held.items, close: () => { touch.held = null; } }, v.size));
}
