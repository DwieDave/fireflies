// What's over the Databases view and has the keyboard first: a connection's
// form, the export, the password asked before connecting, a query tab's new
// name, the ask in the bar
// (y; for a destructive statement then its name typed), a menu (over the whole
// view: at the press for a right click, at the cursor's cell or row for a key,
// else in the middle: menuLayer, menu-place.ts, menu-anchor.ts), the keys
// overview, the filter and find lines. modalKey() hands a key to whichever is
// up; overBody() and askBar() draw them.
//
// A key a text field types is answered "typing": the window must leave it
// unclaimed (no stop_propagation, none of its own keys), or GPUI counts it as
// handled and never hands its character to the focused input.

import { div } from "gpui-kit";
import type { Color, Context, Element, KeyEvent } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import type { Ask, Menu, Taken } from "./state.ts";
import { chip, dither, fieldBox, litRow, popupScrim, stop } from "./kit.ts";
import { dithered, glyph, menuBox } from "@fireflies/look";
import { keysKey, keysView } from "@fireflies/keyhelp";
import { helpSections, keyName, shown } from "./keys.ts";
import { keepRename } from "./menus.ts";
import { applyFilter } from "./act-grid.ts";
import { editKey } from "./cell-edit.ts";
import { reviewKey, reviewPanel } from "./review.ts";
import { forwardAskKey, forwardAskPanel } from "./forward-view.ts";
import type { default as DbView } from "./main.ts";
import type { Box, Rect } from "@fireflies/menu-place";
import { placeMenu } from "@fireflies/menu-place";
import { keyedAnchor, rowAnchor, tabAnchor } from "./menu-anchor.ts";
import { edge } from "@fireflies/tones";

/** The ask's answer to a key: always taken, but the name typed at step 2 is its input's. */
function askKey(v: DbView, ask: Ask, e: KeyEvent): Taken {
  const k = e.key;

  if (k === "escape" || (ask.step === 1 && k === "n")) {
    dropAsk(v);

    return true;
  }

  if (ask.step === 1 && (k === "y" || k === "enter")) {
    askYes(v, ask);

    return true;
  }

  if (ask.step !== 2) return true;

  if (k !== "enter") return "typing";

  askYes(v, ask);

  return true;
}

/** The ask answered yes (y, enter, the phone's button): a destructive one asks for its name next,
 *  then goes once the name typed is the one asked for. */
export function askYes(v: DbView, ask: Ask): void {
  if (ask.step === 1 && ask.verdict.risk === "destructive" && ask.input !== null) {
    ask.step = 2;
    ask.input.focus();

    return;
  }

  const want = ask.verdict.target ?? "yes";

  if (ask.step === 2 && Str.trim((ask.input?.value() ?? "")) !== want) {
    v.say(`type ${want} to go on, or esc`, "failed");

    return;
  }

  v.ask = null;
  v.focusShown();
  ask.go();
}

/** Each menu row's digit: a row with a key of its own shows that key alone; the others take 1-9 in
 *  order (one shortcut per row, of one kind or the other). */
export function digitsOf(rows: Menu["rows"]): (number | null)[] {
  let n = 0;

  return Arr.map(rows, (r) => ((r.key !== undefined && Str.isNonEmpty(r.key)) || n >= 9 ? null : ++n));
}

function menuKey(v: DbView, m: Menu, e: KeyEvent): void {
  const k = shown(keyName(e));
  const n = Number(k);

  if (k === "esc" || k === "q") v.menu = null;
  else if (k === "j" || k === "↓") m.at = Math.min(m.rows.length - 1, m.at + 1);
  else if (k === "k" || k === "↑") m.at = Math.max(0, m.at - 1);
  else if (k === "enter" || (n >= 1 && n <= 9 && digitsOf(m.rows).includes(n))) {
    const row = m.rows[k === "enter" ? m.at : digitsOf(m.rows).indexOf(n)];

    v.menu = null;
    row?.go();
  } else {
    // A row's own key (as the panel has it) runs it from the menu too.
    const row = Option.getOrUndefined(Arr.findFirst(m.rows, (r) => r.key === k));

    if (row !== undefined) {
      v.menu = null;
      row.go();
    }
  }
}

/** A line input's keys (the filter, the find): enter keeps it, esc drops it; the rest is typing. */
function lineKey(v: DbView, e: KeyEvent): Taken {
  if (v.rows.filtering) {
    if (e.key === "enter") applyFilter(v);
    else if (e.key === "escape") {
      v.rows.filtering = false;
      v.filterInput = null;
      v.focusSelf();
    } else return "typing";

    return true;
  }

  const find = v.tableFind;

  if (find === null) return false;

  if (e.key === "escape") {
    v.tableFind = null;
    v.findTyping = false;
    v.focusSelf();

    return true;
  }

  // The list has the keyboard (the find left by enter or ↓, a click on a row): enter opens the
  // cursor's table there, as a double click does (it used to be swallowed while the find showed).
  if (!v.findTyping) return false;

  // Typing: enter and ↓ leave the find (its filter stays) and go on to the list: enter opens the
  // cursor's match, ↓ moves to the next one.
  if (e.key === "enter" || e.key === "down") {
    v.findTyping = false;
    v.focusSelf();

    return false;
  }

  v.tableAt = 0;

  return "typing";
}

// A dialog's input had the keyboard: closed (by a key, its chip or a click beside it), the
// keyboard comes back to the view. GPUI hands keys to a focused element only while it's drawn, so
// without this every key, enter on a table too, went nowhere until a click.

/** The rename left as it was. */
export function leaveRename(v: DbView): void {
  v.rename = null;
  v.focusShown();
}

/** The password not given. */
export function dropPassword(v: DbView): void {
  v.password = null;
  v.focusShown();
}

/** The ask answered no. */
export function dropAsk(v: DbView): void {
  v.ask = null;
  v.focusShown();
}

/** A query tab's new name: enter keeps it, esc leaves it; the rest is typed. */
function renameKey(v: DbView, e: KeyEvent): Taken {
  if (e.key === "enter") keepRename(v);
  else if (e.key === "escape") leaveRename(v);
  else return "typing";

  return true;
}

/** The password asked before connecting: enter takes it, esc drops it; the rest is typed. */
function passwordKey(v: DbView, e: KeyEvent): Taken {
  if (e.key === "enter") v.password?.done();
  else if (e.key === "escape") dropPassword(v);
  else return "typing";

  return true;
}

/** Hands a key to what's over the view: taken, "typing" (the focused field's), or not. */
export function modalKey(v: DbView, e: KeyEvent, cx: Context): Taken {
  if (v.forwardAsk !== null) return forwardAskKey(v, v.forwardAsk, e, cx);

  if (v.form !== null) return v.form.key(e, cx);

  if (v.exporting !== null) return v.exporting.key(e, cx);

  if (v.password !== null) return passwordKey(v, e);

  if (v.rename !== null) return renameKey(v, e);

  if (v.review !== null) {
    reviewKey(v, e);

    return true;
  }

  const ask = v.ask;

  if (ask !== null) return askKey(v, ask, e);

  const m = v.menu;

  if (m !== null) {
    menuKey(v, m, e);

    return true;
  }

  const edit = editKey(v, e);

  if (edit !== false) return edit;

  // The SQL editor has the keyboard: its typing (a ? too) is its own, not the window's.
  if (!v.help && v.place() === "editor" && v.shownQuery()?.editor.focused() === true) return "typing";

  // A line being typed in (the WHERE filter, the find) takes its ? too.
  if (v.rows.filtering || v.findTyping) return lineKey(v, e);

  const help = keysKey(e, v.help);

  if (help !== null || v.help) {
    if (help !== null) v.help = help === "toggle" ? !v.help : false;

    return true;
  }

  return lineKey(v, e);
}

/** The ask, in the bar over the keys: y / esc, then for a destructive one the name typed. */
export function askBar(t: Theme, v: DbView, ask: Ask): Element {
  const danger = ask.verdict.risk === "destructive";
  const tint: Color = danger ? `${t.ansi1}44` : `${t.ansi3}44`;

  const bar = h_flex().id("db-ask").relative().h(32).flex_none().px(12).gap(12).items_center().text_size(12)
    .child(div().absolute().inset_0().child(dither(tint, 1)))
    .child(div().relative().text_color(danger ? t.ansi1 : t.ansi3).child(danger ? glyph("✕", "x") : "!"))
    .child(div().relative().flex_1().min_w(0).truncate().text_color(t.foreground).child(ask.text));

  if (ask.step === 2 && ask.input !== null) {
    return bar.child(div().relative().text_color(t.dim).child(`type ${ask.verdict.target ?? "yes"}`))
      .child(fieldBox(div().relative().w(180), t.ansi1).px(6).child(Input.new(ask.input).text_size(12).text_color(t.foreground)))
      .child(chip(t, "db-ask-no", "esc  no", false, () => dropAsk(v)));
  }

  return bar
    .child(chip(t, "db-ask-yes", danger ? "y  yes, then its name" : "y  run", false, () => {
      if (danger && ask.input !== null) {
        ask.step = 2;
        ask.input.focus();
      } else {
        v.ask = null;
        ask.go();
      }
    }, danger ? t.ansi1 : t.ansi3))
    .child(chip(t, "db-ask-no", "esc  no", false, () => dropAsk(v)));
}

/** The dim over the body or the view: a press on it (either button) closes what's on it. */
function dimLayer(id: string, close: (cx: Context) => void): Element {
  return div().id(id).absolute().inset_0().text_size(12)
    .on_mouse_down("left", (_e, cx) => {
      cx.stop_propagation();
      close(cx);
      cx.notify();
    })
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      close(cx);
      cx.notify();
    })
    .child(popupScrim(`${id}-scrim`));
}

/** A box over the dim, in the middle of the body. */
function centered(id: string, box: Element, close: (cx: Context) => void): Element {
  return dimLayer(id, close).flex().items_center().justify_center().child(box.relative().on_mouse_down("left", stop));
}

/** What a key's menu stands at now (menu-anchor.ts): the cursor's cell, row, or the main panel's
 *  title; null: the middle. */
export function keyedAt(v: DbView, m: Menu): Rect | null {
  if (m.keyed === "cell") return keyedAnchor(v);

  if (m.keyed === "tab") return tabAnchor(v);

  return m.keyed !== null && m.keyed !== undefined ? rowAnchor(v, m.keyed) : null;
}

/** The menu's size: narrower when it stands at something (a press, a cell, a row), as tall as its rows. */
export function menuSize(v: DbView, m: Menu): Box {
  return {
    width: Math.min((m.near !== null && m.near !== undefined) || keyedAt(v, m) !== null ? 380 : 560, v.size.width - 40),
    height: Math.min(440, v.size.height - 80, 26 + Arr.reduce(m.rows, 0, (n, r) => n + (r.sub !== undefined && Str.isNonEmpty(r.sub) ? 34 : 24))),
  };
}

/** The menu over the whole view (its top left corner is the view's, where presses and cells are
 *  measured from): at the press, at the cursor's cell, or in the middle (menu-place.ts). */
export function menuLayer(t: Theme, v: DbView): Element | null {
  const m = v.menu;

  if (m === null) return null;

  const digits = digitsOf(m.rows);
  const { width: w, height: h } = menuSize(v, m);
  // What a key's menu stands at is found now, not when it opened: the window may have been resized since.
  const at = placeMenu({ width: w, height: h }, v.size, m.near ?? keyedAt(v, m));

  const rows = Arr.map(m.rows, (r, i) => rowGround(t, h_flex().id(`menu-${i}`).relative().h(r.sub !== undefined && Str.isNonEmpty(r.sub) ? 34 : 24).flex_none().px(10).gap(10).items_center().cursor_pointer())
    .when(i === m.at, (el) => litRow(t, el, true))
    .on_click((_e, cx) => {
      v.menu = null;
      r.go();
      cx.notify();
    })
    .child(div().relative().w(14).flex_none().text_color(i === m.at ? t.accent : t.dim).child(digits[i] !== null && digits[i] !== undefined && digits[i] !== 0 ? String(digits[i]) : ""))
    .child(v_flex().relative().flex_1().min_w(0)
      .child(div().truncate().text_color(r.danger === true ? t.blocked : i === m.at ? t.foreground : t.muted).child(r.label))
      .when(Boolean(r.sub), (el) => el.child(div().truncate().text_size(10).text_color(t.dim).child(r.sub ?? ""))))
    .when(Boolean(r.key), (el) => el.child(div().relative().flex_none().text_color(t.accent).child(r.key ?? ""))));

  return dimLayer("db-menu", () => { v.menu = null; })
    .child(menuBox(t, v_flex().id("db-menu-box").absolute().left(at.x).top(at.y).w(w).max_h(h)).py(4).overflow_y_scroll()
      .on_mouse_down("left", stop)
      .child(div().px(10).pb(4).text_size(10).text_color(t.muted).truncate().child(m.title))
      .children(rows));
}

/** A menu row's ground under the pointer: nocturne's edge tone; a plain layout's row inset in the
 *  popover, rounded, the theme's hover. */
function rowGround(t: Theme, el: Element): Element {
  return dithered() ? el.hover((s) => s.bg(`${edge(t)}55`)) : el.mx(4).rounded(6).hover((s) => s.bg(t.hover));
}

/** A query tab's name asked for. */
function renamePanel(t: Theme, v: DbView): Element {
  const r = v.rename;

  if (r === null) return div();

  return centered("db-rename", menuBox(t, v_flex().id("db-rename-box").w(Math.min(380, v.size.width - 40))).p(14).gap(10)
    .child(div().text_color(t.foreground).child(`Rename ${r.tab.name}`))
    .child(fieldBox(div(), t.accent).px(8).py(4).child(Input.new(r.input).text_size(12).text_color(t.foreground)))
    .child(h_flex().gap(8).justify_end()
      .child(chip(t, "db-rename-ok", "enter  rename", false, () => keepRename(v), t.accent))
      .child(chip(t, "db-rename-no", "esc  leave it", false, () => leaveRename(v)))), () => leaveRename(v));
}

function passwordPanel(t: Theme, v: DbView): Element {
  const pw = v.password;

  if (pw === null) return div();

  const c = Option.getOrUndefined(Arr.findFirst([...v.saved, ...v.sent, ...Arr.map(v.found, (f) => f.conn)], (x) => x.id === pw.conn));

  return centered("db-password", menuBox(t, v_flex().id("db-password-box").w(Math.min(420, v.size.width - 40))).p(14).gap(10)
    .child(div().text_color(t.foreground).child(`Password for ${c?.name ?? "the connection"}`))
    .map((el) => {
      // Asked because a cluster's secret couldn't be read (or was refused): why, in words.
      const read = c !== undefined ? v.sourced.get(c.id) : undefined;

      return read !== undefined && !read.ok ? el.child(div().id("db-pw-why").text_size(10).text_color(t.blocked).child(read.text)) : el;
    })
    .child(fieldBox(div(), t.accent).px(8).py(4).child(Input.new(pw.input).text_size(12).text_color(t.foreground)))
    .child(div().text_size(10).text_color(t.dim).child(c?.secret === "keychain" ? "kept in the system keychain" : "kept in this window's memory until it closes; never written anywhere"))
    .child(h_flex().gap(8).justify_end()
      .child(chip(t, "db-pw-ok", "enter  connect", false, () => pw.done(), t.accent))
      .child(chip(t, "db-pw-no", "esc  cancel", false, () => dropPassword(v)))), () => dropPassword(v));
}

/** What's drawn over the body, top last. */
export function overBody(t: Theme, v: DbView): Element[] {
  const out: Element[] = [];

  if (v.help) {
    out.push(keysView(t, { id: "db-help", title: "Databases", list: helpSections(v.place()), close: () => { v.help = false; } }));
  }

  if (v.review !== null) out.push(reviewPanel(t, v));

  if (v.password !== null) out.push(passwordPanel(t, v));

  if (v.rename !== null) out.push(renamePanel(t, v));

  if (v.form !== null) out.push(v.form.draw(t));

  if (v.exporting !== null) out.push(v.exporting.draw(t));

  if (v.forwardAsk !== null) out.push(forwardAskPanel(t, v, v.forwardAsk, (id, box, close) => centered(id, box, close)));

  return out;
}
