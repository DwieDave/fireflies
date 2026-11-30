// The process deck's header (the tabs, the count) and footer (the find line,
// the keys, a note), and the empty states.

import { div, svg } from "gpui-kit";
import type { Color, Context, Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr } from "effect";
import { dithered, glyph, icon, pick, rule } from "@fireflies/look";
import { nowMs } from "./fx.ts";
import { hint, keysHint } from "@fireflies/keyhelp";
import { guardOf, address } from "./logic.ts";
import type { Tab, Item } from "./state.ts";
import { FOOT, HEAD } from "./state.ts";
import { vitalLine } from "./vitals.ts";
import { arrow as sortArrow } from "./sort.ts";
import { procOf } from "./listing.ts";
import { begin, confirm, escapeKey, foldRow, killHard, openPortAt, showTerminal, sortKey, switchTab, toggleAll } from "./actions.ts";
import { badge } from "./procs-view.ts";
import { openMenu } from "./menu-view.ts";
import { inPane, move } from "./place.ts";
import type { default as ProcsDeck } from "./main.ts";
import { edge } from "@fireflies/tones";

export function emptyView(v: ProcsDeck, t: Theme, h: number): Element {
  const box = v_flex().h(h).flex_none().items_center().justify_center().gap(8).px(24).text_size(11).text_color(t.dim);

  if (v.failed !== null) return box.child(div().text_color(t.blocked).child("Couldn't read the processes")).child(div().child(v.failed));

  if (v.snap === null) return box.child(div().child("reading…"));

  if (v.query !== "") return box.child(div().child(`Nothing matches "${v.query}".`));

  if (v.tab === "ports") {
    return box.child(svg(icon("plug", "plug")).size(22).text_color(dithered() ? edge(t) : t.dim))
      .child(div().mt(6).text_size(12).text_color(t.muted).child("Nothing of yours listens on a port."))
      .child(div().child("a dev server shows here as it starts"));
  }

  return box.child(div().text_size(12).text_color(t.muted).child("No terminals here on this machine."))
    .child(div().child("a lists every process of yours"));
}

/** The bar along the bottom: what the cursor is on and its keys, each a button too. */
export function footBar(v: ProcsDeck, t: Theme, items: readonly Item[], ci: number): Element {
  const item = items[ci];

  const bar = h_flex().relative().h(FOOT).flex_none().px(12).gap(10).items_center().text_size(pick(11, 11.5))
    .child(rule(t, "top"));

  const left = (...kids: (Element | null)[]): Element => h_flex().flex_1().min_w(0).gap(6).items_center().children(Arr.flatMap(kids, (k) => (k === null ? [] : [k])));
  const keys = (...caps: (Element | null)[]): Element => h_flex().flex_none().gap(8).items_center().children(Arr.flatMap(caps, (k) => (k === null ? [] : [k])));

  // A key's hint, and a click does what the key does.
  const k = (id: string, key: string, what: string, go: (cx: Context) => void): Element => hint(t, id, key, what).px(2).cursor_pointer().hover((s) => s.bg(dithered() ? edge(t) : t.hover))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      go(cx);
      v.follow = true;
      v.focus();
      cx.notify();
    });

  const help = keysHint(t, "k-help", v.help, () => {
    v.help = !v.help;
  });

  const arrow = div().flex_none().text_color(t.accent).child("↳");
  const word = (s: string, c: Color | null = null): Element => div().min_w(0).truncate().text_color(c ?? t.muted).child(s);

  const find = k("k-find", "/", "find", () => {
    v.typing = true;
  });

  const all = k("k-all", "a", v.all ? "this app" : "all", () => toggleAll(v));

  // s: the next column to sort by (what sorts now, with its arrow); S turns it.
  const sorted = v.tab === "ports" ? v.sorts.ports : v.sorts.procs;
  const sort = k("k-sort", "s", sorted === null ? "sort" : `${sorted.col} ${sortArrow(sorted.dir)}`, () => sortKey(v, false));

  // m: the row's menu, under the selected row.
  const menu = k("k-menu", "m", "menu", () => openMenu(v, items, ci, null));

  const keep = (what: string): Element => k("k-no", "esc", what, () => {
    v.ask = null;
  });

  if (v.help) {
    return bar.child(left(word("every key", t.dim))).child(keys(k("k-esc", "esc", "back", () => {
      v.help = false;
    }), help));
  }

  if (v.ask?.phase === "ask") {
    const force = v.ask.force === true;

    return bar.child(left(arrow, word(`${force ? "force end" : "end"} ${v.ask.name}`, t.blocked)))
      .child(keys(k("k-yes", "enter", force ? "kill -9" : "end", () => confirm(v)), keep("keep")));
  }

  if (v.ask?.phase === "held") return bar.child(left(arrow, word("still running", t.blocked))).child(keys(k("k-kill", "K", "kill -9", () => killHard(v)), keep("leave")));

  if (v.ask !== null) return bar.child(left(arrow, word("ending…", t.dim))).child(keys(keep("hide")));

  if (v.typing) {
    return bar.child(findField(v, t))
      .child(keys(k("k-enter", "enter", "keep", () => {
        v.typing = false;
      }), k("k-esc", "esc", v.query === "" ? "back" : "clear", (cx) => escapeKey(v, cx)), help));
  }

  const note = v.note !== null && nowMs() < v.note.until ? word(v.note.text, t[v.note.tone]) : null;

  // The pointer on a graph: its whole reading, in place of the row's name.
  if (v.hoverVital !== null) return bar.child(left(word(vitalLine(v.hoverVital, v.now, v.sysReading?.sysctl.ncpu ?? null), t.muted))).child(keys(help));

  const q = v.query === "" ? null : queryChip(v, t);

  if (v.tab === "ports") {
    if (item === undefined || !("port" in item)) return bar.child(left(note ?? word(""), q)).child(keys(k("k-a", "tab", "processes", () => switchTab(v, "procs")), find, sort, help));

    return bar.child(left(arrow, note ?? word(address(item.port)), q))
      .child(keys(k("k-open", "enter", "open", () => openPortAt(v, item)),
        item.guard === null ? k("k-end", "x", "end", () => begin(v, item, false)) : null, menu, sort, help));
  }

  if (item === undefined || "port" in item) return bar.child(left(note ?? word(""), q)).child(keys(all, find, sort, help));

  const n = item.node;

  if (n.kind === "proc") {
    const p = procOf(v, n.pid);
    const guard = guardOf(p, v.snap?.me);

    if (guard !== null) return bar.child(left(arrow, note ?? word(`${p?.name ?? ""} · ${guard}`, t.dim), q)).child(keys(k("k-show", "enter", "show", () => showTerminal(v, item)), menu, sort, help));

    return bar.child(left(arrow, note ?? word(p?.name ?? ""), q))
      .child(keys(k("k-end", "x", "end", () => begin(v, item, false)), n.kids.length > 0 ? k("k-tree", "X", "tree", () => begin(v, item, true)) : null, find, menu, sort, help));
  }

  return bar.child(left(arrow, note ?? word(n.name), q))
    .child(keys(n.kind === "term" ? k("k-show", "enter", "show", () => showTerminal(v, item)) : null,
      item.open === null ? null : k("k-fold", "←→", "fold", () => foldRow(v, items, ci, null)), menu, sort, help));
}

export function headBar(v: ProcsDeck, t: Theme, nProcs: number, nPorts: number): Element {
  const tabBtn = (id: string, to: Tab, label: string, n: number | string): Element => {
    const on = v.tab === to;

    return h_flex().id(id).relative().h_full().px(8).gap(6).items_center().text_size(pick(11, 12)).cursor_pointer()
      .text_color(on ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        switchTab(v, to);
        v.focus();
        cx.notify();
      })
      .child(div().child(label)).child(div().text_color(t.dim).child(String(n)))
      .when(on, (el) => el.child(div().absolute().left(4).right(4).bottom(0).h(2).bg(t.accent)));
  };

  return h_flex().relative().h(HEAD).flex_none().pl(12).pr(12).gap(10).items_center()
    .child(svg(icon("tree", "list-tree")).size(pick(9, 13)).flex_none().text_color(t.accent))
    .child(h_flex().h_full().flex_none().child(tabBtn("tab-procs", "procs", "processes", nProcs)).child(tabBtn("tab-ports", "ports", "ports", nPorts)))
    .child(div().flex_1())
    .child(div().id("scope").flex_none().text_size(11).text_color(t.dim).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        toggleAll(v);
        v.focus();
        cx.notify();
      })
      .child(v.all ? `all of ${v.snap?.me ?? "yours"}` : "fireflies"))
    .child(badge(v, t, "a", false))
    .child(moveChip(v, t))
    .child(rule(t, "bottom"));
}

/** ◧ into a pane, or from a pane ⧉ out over the tab (place.ts), as ctrl-t. */
function moveChip(v: ProcsDeck, t: Theme): Element {
  const pane = inPane();

  return h_flex().id("procs-move").flex_none().h(20).px(4).items_center().text_size(11).text_color(t.dim).cursor_pointer()
    .hover((s) => s.text_color(t.foreground))
    .tooltip(pane ? "Out over the tab · ctrl-t" : "Into a pane · ctrl-t")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      move(v);
      cx.notify();
    })
    .child(glyph(pane ? "⧉" : "◧", pane ? "app-window" : "panel-left"));
}

/** A click that puts the find line back to typing. */
function typeAgain(v: ProcsDeck, cx: Context): void {
  cx.stop_propagation();
  v.typing = true;
  v.focus();
  cx.notify();
}

/** The find field: what's typed and a blinking caret; a click on it keeps it taking letters. */
function findField(v: ProcsDeck, t: Theme): Element {
  return h_flex().id("find-field").flex_1().min_w(0).gap(6).items_center().cursor_text()
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => typeAgain(v, cx))
    .child(div().flex_none().text_color(t.accent).child("/"))
    .child(div().min_w(0).truncate().text_color(v.query === "" ? t.dim : t.foreground).child(v.query === "" ? "type to find" : v.query))
    .child(div().flex_none().w(1).h(14).bg(t.accent).loop("opacity", { from: 0, to: 1, period: 1000 }));
}

/** The query, kept after enter: a click on it opens the field again. */
function queryChip(v: ProcsDeck, t: Theme): Element {
  return div().id("find-query").flex_none().text_color(t.accent).cursor_text()
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => typeAgain(v, cx))
    .child(`/${v.query}`);
}

