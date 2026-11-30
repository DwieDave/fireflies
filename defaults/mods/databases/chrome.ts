// The Databases view's frame: the top bar (the moon, the connection's state
// mark with its database and user (connmark.ts), the connection, its address
// and source, the move chip ◧ / ⧉, ↻, and in a window ✕), the
// body (wide: the three side panels left, the main view and the log right;
// narrow, under NARROW: one panel, the others folded into a row of numbered
// tabs), the ask bar and the key bar. What only a window has is here alone.
// The gaps between the wide view's panels are dividers (layout.ts): dragged,
// they resize the panels.

import { div, svg } from "gpui-kit";
import type { Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { home } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Match, String as Str } from "effect";
import { where } from "./kinds.ts";
import type { PanelId } from "./state.ts";
import { PANEL_KEY, PANEL_NAME } from "./state.ts";
import { chip, dither, isWindow, kindBadge, toneColor, unzoom } from "./kit.ts";
import { stateMark } from "./connmark.ts";
import { hint, keysHint } from "@fireflies/keyhelp";
import { barHints } from "./keys.ts";
import { connsPanel, logPanel, structPanel, tablesPanel, NARROW_ORDER } from "./panels.ts";
import { mainPanel } from "./main-view.ts";
import { askBar, overBody } from "./popups.ts";
import { divider } from "@fireflies/dividers";
import { GAP_X, GAP_Y, NARROW, wideDividers } from "./layout.ts";
import type { default as DbView } from "./main.ts";
import { edge } from "@fireflies/tones";
import { GUTTER, dithered, glyph, icon, rule, titleBar, titleShown } from "@fireflies/look";

/** The connection's parts of the top bar: which connection gives way before where it is (the mark's words). */
function connParts(t: Theme, v: DbView, narrow: boolean): Element {
  const c = v.active;
  // The server's address without the database: the mark names the database it's in.
  const server = c !== null ? where({ ...c, database: "" }, home()) : "";

  return h_flex().relative().flex_shrink(4).min_w(0).gap(8).items_center().overflow_hidden()
    .child(div().flex_none().text_color(t.muted).child("·"))
    .child(div().flex_shrink(1).min_w(0).truncate().text_color(t.muted).child(c?.name ?? ""))
    .child(c !== null ? kindBadge(t, c.kind) : div())
    .when(!narrow, (x) => x.child(div().flex_shrink(1).min_w(0).truncate().text_color(t.dim).child(server)))
    .when(Boolean(c?.from) && !narrow, (x) => x.child(div().flex_shrink(1).min_w(0).truncate().text_color(t.muted).child(`· ${c?.from ?? ""}`)))
    .map((x) => {
      // Where a cluster-secret connection's password came from (or why it didn't): never the value.
      const read = c !== null ? v.sourced.get(c.id) : undefined;

      return read !== undefined && !narrow ? x.child(div().id("db-sourced").flex_shrink(1).min_w(0).truncate().text_color(read.ok ? t.ansi6 : t.blocked).child(`· ${read.text}`)) : x;
    });
}

/** The top bar's controls, each with its hover. */
interface Controls {
  /** Where the window's ✕ is, the move (opening.ts): ◧ into a pane, from a pane ⧉ out to a window. */
  readonly move: Element;
  /** ↻: read it again. */
  readonly refresh: Element;
  /** ✕: a window's close (made only where it's drawn). */
  readonly close: () => Element;
}

/** The top bar's controls (see Controls). */
function controls(t: Theme, v: DbView): Controls {
  const win = isWindow(v);

  return {
    move: h_flex().id("db-move-tip").relative().flex_none().tooltip(win ? "Into a pane · ctrl-t" : "Out to a window · ctrl-t")
      .child(chip(t, "db-move", glyph(win ? "◧" : "⧉", win ? "panel-left" : "app-window"), false, () => v.move())),
    refresh: h_flex().id("db-refresh-tip").relative().flex_none().tooltip("Read it again · r").child(chip(t, "db-refresh", glyph("↻", "refresh-cw"), false, (cx) => v.act("window", "refresh", cx))),
    close: () => h_flex().id("db-close-tip").relative().flex_none().tooltip("Close · q, esc").child(chip(t, "db-close", glyph("✕", "x"), false, () => v.closeWindow())),
  };
}

/** The top bar in a plain layout's window: the shared title bar (look's titleBar), then the same parts. */
function plainHeader(t: Theme, v: DbView, live: boolean, narrow: boolean): Element {
  const c = v.active;
  const { move, refresh, close } = controls(t, v);

  return titleBar(t, { id: "db-head", art: "moon-6", plain: "database", title: "Databases" }, [
    stateMark(t, v, narrow),
    ...(c !== null ? [connParts(t, v, narrow)] : []),
    div().flex_1(),
    ...(live && !narrow ? [div().relative().flex_none().text_color(t.dim).child(`${v.catalog.tables.length} tables`)] : []),
    move, refresh,
    ...(isWindow(v) ? [close()] : []),
  ]);
}

/** The top bar: where the window drags from (presses on it aren't stopped). First after the
 *  title, the connection's state (connmark.ts); then which connection, where, from where. */
function header(t: Theme, v: DbView): Element {
  const c = v.active;
  const narrow = v.size.width < NARROW;
  const live = c !== null && !v.catalog.busy && (v.catalog.error === null || Str.isEmpty(v.catalog.error)) && v.alive?.conn === c.id && v.alive.ok;

  if (!dithered()) return plainHeader(t, v, live, narrow);

  const { move, refresh, close } = controls(t, v);

  return h_flex().id("db-head").relative().h(34).flex_none().pl(12).pr(6).gap(10).items_center().text_size(11)
    .child(div().absolute().inset_0().opacity(0.5).child(dither(edge(t), 2)))
    .child(div().absolute().left(0).right(0).bottom(0).h(2).child(dither(t.muted, 1)))
    .child(h_flex().relative().flex_none().gap(8).items_center()
      .child(svg(icon("moon-6", "database")).size(16).text_color(t.foreground))
      .when(!narrow, (el) => el.child(div().text_color(t.foreground).child("DATABASES"))))
    .child(stateMark(t, v, narrow))
    .when(c !== null, (el) => el.child(connParts(t, v, narrow)))
    .child(div().flex_1())
    .when(live && !narrow, (el) => el.child(div().relative().flex_none().text_color(t.dim).child(`${v.catalog.tables.length} tables`)))
    .child(move)
    .child(refresh)
    .when(Boolean(v.overlay), (el) => el.child(close()));
}

/** The key bar: what the focused place's keys do, the note, ? keys. */
function keyBar(t: Theme, v: DbView): Element {
  const note = v.note;
  const place = v.place();
  const list = v.help ? [["esc", "close keys"] as const] : barHints(place);

  const named = Match.value(place).pipe(
    Match.when("rows", () => "Rows"),
    Match.when("results", () => "Result"),
    Match.when("editor", () => "Query"),
    Match.orElse(() => PANEL_NAME[v.panel]),
  );

  // Nocturne's caps; a plain layout's name as written.
  const word = dithered() ? Str.toUpperCase(named) : named;

  return h_flex().id("db-keys").relative().h(22).flex_none().px(10).gap(12).items_center().text_size(11).overflow_hidden()
    .child(rule(t, "top"))
    .child(div().relative().flex_none().text_color(t.dim).child(word))
    .children(Arr.map(list, ([k, what], i) => hint(t, `db-hint-${i}`, k, what).relative()))
    .child(div().flex_1())
    .when(note !== null, (el) => el.child(div().relative().flex_shrink(1).min_w(0).truncate().text_color(toneColor(t, note?.tone ?? "working")).child(note?.text ?? "")))
    .when(v.size.width >= NARROW, (el) => el.child(hint(t, "db-hint-panels", "1-4 0", "panels").relative()))
    .child(keysHint(t, "db-hint-keys", v.help, () => {
      v.help = !v.help;
    }).relative());
}

/** The narrow view's row of panels: each its number and name, the shown one bright. */
function panelTabs(t: Theme, v: DbView): Element {
  return h_flex().id("db-panel-tabs").relative().h(24).flex_none().px(6).gap(2).items_center()
    .children(Arr.map(NARROW_ORDER, (p) => chip(t, `db-ptab-${p}`, `${PANEL_KEY[p]} ${PANEL_NAME[p]}`, v.panel === p, () => v.setPanel(p))));
}

/** One panel by its id. */
function panelOf(t: Theme, v: DbView, p: PanelId): Element {
  switch (p) {
    case "conns": return connsPanel(t, v);
    case "tables": return tablesPanel(t, v);
    case "structure": return structPanel(t, v);
    case "main": return mainPanel(t, v);
    case "log": return logPanel(t, v);
  }
}

/** The body: wide, the git window's layout with a divider in each gap; narrow, one panel. */
function body(t: Theme, v: DbView): Element {
  const { width } = v.size;

  if (width < NARROW) {
    const room = dithered() ? div().flex_1().min_h(0).pt(8).px(4).pb(4) : div().flex_1().min_h(0).p(GUTTER);

    const column = dithered() ? v_flex().size_full() : v_flex().size_full().bg(t.canvas);

    return column.child(panelTabs(t, v)).child(room.flex().flex_col().child(panelOf(t, v, v.panel).flex_1()));
  }

  const ds = v.dividers;
  const w = wideDividers(v.room(), (d) => ds.size(d));
  const log = w.log;

  // Nocturne's frames need room above for their titles; a plain layout's cards stand on the canvas.
  const ground = dithered() ? h_flex().size_full().p(6).pt(12) : h_flex().size_full().p(GUTTER).bg(t.canvas);

  return ground
    .child(v_flex().w(ds.size(w.left)).flex_none().h_full()
      .child(connsPanel(t, v).h(ds.size(w.conns)).flex_none())
      .child(divider(t, "db-split-conns", w.conns, ds, GAP_Y))
      .child(tablesPanel(t, v).flex_1())
      .child(divider(t, "db-split-struct", w.struct, ds, GAP_Y))
      .child(structPanel(t, v).h(ds.size(w.struct)).flex_none()))
    .child(divider(t, "db-split-left", w.left, ds, GAP_X))
    .child(v_flex().flex_1().min_w(0).h_full()
      .child(mainPanel(t, v).flex_1())
      .when(log !== null, (el) => (log !== null ? el.child(divider(t, "db-split-log", log, ds, GAP_Y)).child(logPanel(t, v).h(ds.size(log)).flex_none()) : el)));
}

/** The view's children: the top bar, the body (with what's over it), the ask, the key bar. */
export function frame(v: DbView, t: Theme): Element[] {
  const ask = v.ask;

  return [
    ...(titleShown(!isWindow(v)) ? [header(t, v)] : []),
    div().id("db-body").relative().flex_1().min_h(0)
      .on_size_change((drawn, cx) => {
        const h = unzoom(drawn.height);

        if (Math.abs(h - v.bodyH) > 1) {
          v.bodyH = h;
          cx.notify();
        }
      })
      .on_mouse_down("left", (_e, cx) => {
        v.focusShown();
        cx.stop_propagation();
      })
      .child(body(t, v))
      .children(overBody(t, v)),
    ...(ask !== null ? [askBar(t, v, ask)] : []),
    keyBar(t, v),
  ];
}
