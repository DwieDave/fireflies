// The Databases window's popups on a phone (phone.ts): the same popups
// (their state and answers: popups.ts, review.ts, cell-edit.ts,
// forward-view.ts) drawn for a finger. A menu is a hold's menu at the foot
// (no keys shown); the ask before a run, the password, a tab's new name, a
// cell's new value, the save's review and the port-forward's ask are sheets
// at the foot with their buttons, over the veil; the connection and export
// forms are phone-forms.ts'. The keys overview opens only from a hardware
// keyboard's ?: it keeps the desktop's drawing.

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import { barButton, field, footSheet, heldMenu } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { keysView } from "@fireflies/keyhelp";
import type { Ask, Menu } from "./state.ts";
import { helpSections } from "./keys.ts";
import { askYes, dropAsk, dropPassword, leaveRename } from "./popups.ts";
import { keepRename } from "./menus.ts";
import { dropEdit, keepEdit, runSave, toggleNull } from "./cell-edit.ts";
import { changesWord } from "./edits.ts";
import { askActions, askTitle } from "./forward-view.ts";
import { tick } from "./kit.ts";
import { connFormSheet, exportSheet } from "./phone-forms.ts";
import type { default as DbView } from "./main.ts";

/** A sheet's title and its words. */
export const words = (t: Theme, d: Density, title: string, text: string | null, danger = false): Element[] => [
  div().text_size(d.title).text_color(danger ? t.blocked : t.foreground).child(title),
  ...(text === null || Str.isEmpty(text) ? [] : [div().text_size(d.small).text_color(t.muted).child(text)]),
];

/** A sheet's two buttons: the no and the yes. */
export const twoButtons = (t: Theme, d: Density, id: string, no: { readonly label: string; readonly go: (cx: Context) => void }, yes: { readonly label: string; readonly danger?: boolean; readonly off?: boolean; readonly go: (cx: Context) => void }): Element =>
  h_flex().gap(10)
    .child(barButton(t, d, { id: `${id}-no`, label: no.label, grow: 1, go: no.go }))
    .child(barButton(t, d, { id: `${id}-yes`, label: yes.label, solid: yes.danger !== true, danger: yes.danger === true, off: yes.off === true, grow: 1, go: yes.go }));

/** A menu's rows as a held menu's entries (no keys: the phone shows none). */
function menuSheet(t: Theme, v: DbView, d: Density, m: Menu): Element {
  const items = Arr.map(m.rows, (r, i): HeldItem => ({ id: `dbp-mi-${i}`, label: r.label, sub: r.sub ?? null, danger: r.danger === true, go: () => r.go() }));

  return heldMenu(t, d, { id: "dbp-menu", title: m.title, items, close: () => { v.menu = null; } }, v.size);
}

/** The ask before a run: its words; a destructive one's name typed at its second step; no and yes. */
function askSheet(t: Theme, v: DbView, d: Density, ask: Ask): Element {
  const danger = ask.verdict.risk === "destructive";
  const typing = ask.step === 2 && ask.input !== null;
  const want = ask.verdict.target ?? "yes";
  // What it does: a destructive statement's verb ("drop table"; "drop table…" while its name is still to type), the asker's word, else run.
  const yes = danger ? (typing ? ask.verdict.verb : `${ask.verdict.verb}…`) : ask.yes ?? "run";

  return footSheet(t, d, "dbp-ask", [
    ...words(t, d, ask.text, typing ? `type ${want} to go on` : null, danger),
    ...(typing && ask.input !== null ? [field(t, d, "dbp-ask-field", Input.new(ask.input).w_full().text_size(d.text).text_color(t.foreground))] : []),
    twoButtons(t, d, "dbp-ask", { label: "cancel", go: () => dropAsk(v) }, { label: yes, danger, go: () => askYes(v, ask) }),
  ], () => dropAsk(v));
}

/** The password asked before connecting. */
function passwordSheet(t: Theme, v: DbView, d: Density): Element {
  const pw = v.password;

  if (pw === null) return div();

  const c = Option.getOrUndefined(Arr.findFirst([...v.saved, ...v.sent, ...Arr.map(v.found, (f) => f.conn)], (x) => x.id === pw.conn));
  const read = c !== undefined ? v.sourced.get(c.id) : undefined;

  return footSheet(t, d, "dbp-password", [
    ...words(t, d, `Password for ${c?.name ?? "the connection"}`, read !== undefined && !read.ok ? read.text : c?.secret === "keychain" ? "kept in the system keychain" : "kept in this window's memory until it closes"),
    field(t, d, "dbp-pw-field", Input.new(pw.input).w_full().text_size(d.text).text_color(t.foreground)),
    twoButtons(t, d, "dbp-pw", { label: "cancel", go: () => dropPassword(v) }, { label: "connect", go: () => pw.done() }),
  ], () => dropPassword(v));
}

/** A query tab's new name. */
function renameSheet(t: Theme, v: DbView, d: Density): Element {
  const r = v.rename;

  if (r === null) return div();

  return footSheet(t, d, "dbp-rename", [
    ...words(t, d, `Rename ${r.tab.name}`, null),
    field(t, d, "dbp-rename-field", Input.new(r.input).w_full().text_size(d.text).text_color(t.foreground)),
    twoButtons(t, d, "dbp-rename", { label: "leave it", go: () => leaveRename(v) }, { label: "rename", go: () => keepRename(v) }),
  ], () => leaveRename(v));
}

/** A cell's new value: the field, NULL as a toggle, cancel and keep (staged until the save). */
function cellSheet(t: Theme, v: DbView, d: Density): Element {
  const e = v.cellEdit;

  if (e === null) return div();

  const isNull = e.isNull && Str.isEmpty(e.input.value());

  return footSheet(t, d, "dbp-cell", [
    ...words(t, d, `${e.column} · row ${e.row + 1}`, "staged until you save: the review shows the statements first"),
    field(t, d, "dbp-cell-field", Input.new(e.input).w_full().text_size(d.text).text_color(t.foreground)),
    h_flex().id("dbp-cell-null").h(d.hit).gap(12).items_center().text_size(d.text).text_color(t.foreground).cursor_pointer()
      .on_click((_e, cx) => {
        toggleNull(v);
        cx.notify();
      })
      .child(div().text_color(isNull ? t.accent : t.muted).child(tick(isNull))).child("NULL"),
    twoButtons(t, d, "dbp-cell", { label: "cancel", go: () => dropEdit(v) }, { label: "keep", go: () => { keepEdit(v); } }),
  ], null);
}

/** The save's review: what it runs (one transaction), how it went; back and commit. */
function reviewSheet(t: Theme, v: DbView, d: Density): Element {
  const r = v.review;

  if (r === null) return div();

  const err = r.error;
  const back = () => { if (!r.busy) v.review = null; };

  const list = v_flex().id("dbp-review-list").max_h(Math.max(120, v.size.height - 360)).overflow_y_scroll().gap(6).text_size(d.small)
    .children(Arr.map(r.statements, (s, i) => div().id(`dbp-review-${i}`).text_color(err?.index === i ? t.blocked : s.role === "guard" ? t.dim : t.ansi5).child(s.text)));

  return footSheet(t, d, "dbp-review", [
    ...words(t, d, `Save ${changesWord(r.cells)} to ${r.table}`, "one transaction: each row found by its key, checked it still holds what was read"),
    list,
    ...(err !== null ? [div().text_size(d.small).text_color(t.blocked).child(`nothing was saved: ${err.message}`)] : []),
    twoButtons(t, d, "dbp-review", { label: "back", go: back }, { label: r.busy ? "saving…" : err !== null ? "try again" : `commit to ${v.active?.name ?? "the database"}`, off: r.busy, go: () => runSave(v) }),
  ], back);
}

/** The ask before a connection whose port-forward is down: its words, its buttons one under the other. */
function forwardSheet(t: Theme, v: DbView, d: Density): Element {
  const a = v.forwardAsk;

  if (a === null) return div();

  const acts = askActions(v, a);

  return footSheet(t, d, "dbp-forward", [
    ...words(t, d, askTitle(a), a.starting !== null ? "starting the forward…" : a.note),
    ...Arr.map(acts, (x, i) => barButton(t, d, { id: `dbp-fw-${x.key}`, label: x.label, solid: i === 0 && x.key !== "esc", go: x.go })),
  ], () => { v.forwardAsk = null; });
}

/** The popup that's up, top first (as the keys reach them: popups.ts modalKey), drawn for a finger. */
export function phonePopup(t: Theme, v: DbView, d: Density): Element | null {
  if (v.forwardAsk !== null) return forwardSheet(t, v, d);

  if (v.form !== null) return connFormSheet(t, v, d, v.form);

  if (v.exporting !== null) return exportSheet(t, v, d, v.exporting);

  if (v.password !== null) return passwordSheet(t, v, d);

  if (v.rename !== null) return renameSheet(t, v, d);

  if (v.review !== null) return reviewSheet(t, v, d);

  if (v.ask !== null) return askSheet(t, v, d, v.ask);

  if (v.menu !== null) return menuSheet(t, v, d, v.menu);

  if (v.cellEdit !== null) return cellSheet(t, v, d);

  return v.help ? keysView(t, { id: "db-help", title: "Databases", list: helpSections(v.place()), close: () => { v.help = false; } }) : null;
}
