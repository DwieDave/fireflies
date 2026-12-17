// The process deck on a phone (docs/touch-mods.md): the same deck (main.ts:
// its reading, its tree, its acts) drawn as a sheet for a finger. The
// concept (~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept)
// has no screen for it; this one is drawn in its spirit: the head names whose
// processes (⋯ the deck's own: whose, the sort, tree or flat, read again),
// the readings as one line under it (a tap: every reading in full), the
// chips processes · ports, rows of 56 indented by depth (a tap folds a group
// or picks a row, the picked process's details under it; a tap on a port
// opens it, as enter does; a hold opens the row's menu, the desktop's
// right-click one, a port's with "open over https" too), the find field and the picked
// row's acts in the bar at the foot. Ending asks in a sheet at the foot, as
// the desktop's band does. Every key's place: phone-acts.ts.
// The desktop never comes here: main.ts draws this only when phone().

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Match, Option } from "effect";
import { keysView } from "@fireflies/keyhelp";
import { actionBar, barButton, chipRow, density, field, footSheet, heldMenu, hintLine, phone, pressRoot, pressable, sheetHead, touchRow } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { Presses } from "@fireflies/menu-place";
import type { Box } from "@fireflies/menu-place";
import { nowMs } from "./fx.ts";
import { guardOf } from "./logic.ts";
import type { Item } from "./state.ts";
import { CONTEXT, ESCAPE, deckKeys, isProcRow } from "./state.ts";
import { portList, procCount, procOf, procTree, moveTo } from "./listing.ts";
import { begin, confirm, copyRow, escapeKey, foldRow, killHard, openPortAt, openPortHttps, showTerminal, switchTab } from "./actions.ts";
import { beginIn, goTo, goal, runningIn } from "./menu.ts";
import { openMenu, pick, titleOf } from "./menu-view.ts";
import { askTitle, askWhy } from "./procs-view.ts";
import { emptyView } from "./bars.ts";
import { unzoom } from "./paint.ts";
import { VITALS, cellText, vitalLine } from "./vitals.ts";
import { moreItems } from "./phone-acts.ts";
import { detailLines, portParts, treeParts } from "./phone-rows.ts";
import type { default as ProcsDeck } from "./main.ts";

/** What the phone keeps beside the deck's state: the press, the ⋯ menu, the find field, the readings opened, the size drawn. */
export class Touch {
  readonly presses = new Presses<Context>();
  held: readonly HeldItem[] | null = null;
  find: InputState | null = null;
  wide = false;
  size: Box = { width: 393, height: 852 };
}

const touches = new WeakMap<ProcsDeck, Touch>();

/** This copy's phone state (made by touchInit, in init). */
export function touchOf(v: ProcsDeck): Touch {
  const known = touches.get(v);

  if (known !== undefined) return known;

  const made = new Touch();

  touches.set(v, made);

  return made;
}

/** On a phone, this copy's phone state and its find field, made in init: the app makes no input state during a draw. */
export function touchInit(v: ProcsDeck): void {
  if (phone()) findInput(v, touchOf(v));
}

/** The find field's state: what's typed is the deck's query (made once, by touchInit). */
function findInput(v: ProcsDeck, touch: Touch): InputState {
  if (touch.find !== null) return touch.find;

  const input = InputState.new({ placeholder: "find a process or port", value: v.query });

  input.on("change", (_e, cx) => {
    v.query = input.value();
    v.follow = true;
    cx.notify();
  });
  touch.find = input;

  return input;
}

/** The readings as one line (cpu, memory, network, disk); a tap opens every reading in full. */
function readings(v: ProcsDeck, t: Theme, d: Density, touch: Touch): Element {
  const cores = v.sysReading?.sysctl.ncpu ?? null;

  const short = Arr.join(Arr.map(VITALS, (k) => {
    const c = cellText(k, v.now);

    return `${c.name} ${c.value}${c.flag === null ? "" : ` ${c.flag}`}`;
  }), " · ");

  const lines = touch.wide ? Arr.map(VITALS, (k) => vitalLine(k, v.now, cores)) : [short];

  return v_flex().id("pp-readings").flex_none().min_h(d.hit).justify_center().gap(2).px(d.gutter).text_size(d.small).text_color(t.muted).cursor_pointer()
    .on_click((_e, cx) => {
      touch.wide = !touch.wide;
      cx.notify();
    })
    .children(Arr.map(lines, (l) => div().truncate().child(l)));
}

/** A row's press: a tap folds a group (a space, a tab), opens a port (the ports chip's: a web pane on it, as
 *  enter) or picks the row; a hold opens its menu at the foot. */
function pressed(v: ProcsDeck, el: Element, items: readonly Item[], i: number, id: string, touch: Touch): Element {
  const item = items[i];
  const group = item !== undefined && !("port" in item) && (item.kind === "space" || item.kind === "tab");
  const port = item !== undefined && "port" in item && v.tab === "ports";

  return pressable(el, touch.presses, id, {
    tap: () => {
      moveTo(v, items, i);

      if (group) foldRow(v, items, i, null);
      else if (port) openPortAt(v, item);
    },
    hold: () => openMenu(v, items, i, null),
  });
}

/** The shown tab's rows (the picked process's details under it), or what's there instead. */
function list(v: ProcsDeck, t: Theme, d: Density, touch: Touch, items: readonly Item[], ci: number): Element[] {
  if (!Arr.isReadonlyArrayNonEmpty(items)) return [emptyView(v, t, 240)];

  const ports = new Map<number, number[]>();

  for (const x of v.snap?.ports ?? []) ports.set(x.pid, Arr.dedupe([...(ports.get(x.pid) ?? []), x.port]));

  const rows = Arr.flatMap(items, (x, i): Element[] => {
    const id = `pp-row-${x.key}`;
    const on = i === ci;

    if ("port" in x) return [pressed(v, touchRow(t, d, { ...portParts(t, x), id, lit: on }), items, i, id, touch)];

    const row = pressed(v, touchRow(t, d, { ...treeParts(v, t, x, ports), id, lit: on, indent: x.depth * 16 }), items, i, id, touch);
    const more = on && isProcRow(x) ? detailLines(v, t, d, x.node.pid) : null;

    return more === null ? [row] : [row, more];
  });

  const hint = v.tab === "ports" ? "tap: open it · hold: its menu (https, copy, end)" : "tap: fold a group or pick a row · hold: its menu (end, copy, go to)";

  return [...rows, hintLine(t, d, hint)];
}

/** The bar's buttons for the picked row: its main acts, the last solid. */
function rowActs(v: ProcsDeck, t: Theme, d: Density, item: Item | undefined): Element[] {
  if (item === undefined) return [];

  const b = (id: string, label: string, go: (cx: Context) => void, more: { readonly solid?: boolean; readonly danger?: boolean } = {}) =>
    barButton(t, d, { id: `pp-bar-${id}`, label, grow: 1, go, ...more });

  if ("port" in item) {
    return [b("copy", "copy address", (cx) => copyRow(v, item, cx)),
      ...(item.guard === null ? [b("end", "end…", () => begin(v, item, false), { danger: true })] : []),
      b("open", "open ↗", () => openPortAt(v, item), { solid: true })];
  }

  const n = item.node;
  const there = goal(v, item) !== null;

  if (n.kind === "proc") {
    const free = guardOf(procOf(v, n.pid), v.snap?.me) === null;

    return [...(free ? [b("end", "end…", () => begin(v, item, false), { danger: true })] : []),
      ...(there ? [b("go", "its terminal", () => showTerminal(v, item), { solid: true })] : [])];
  }

  const ends = n.kind === "term" && v.ix !== null && v.snap !== null && runningIn(n, v.ix, v.snap.me).length > 0;

  return [...(ends ? [b("end", "end what runs…", () => beginIn(v, item), { danger: true })] : []),
    ...(there ? [b("go", "go to it", () => goTo(v, item), { solid: true })] : [])];
}

/** The bar: the find field, then the picked row's acts. */
function bar(v: ProcsDeck, t: Theme, d: Density, touch: Touch, item: Item | undefined): Element[] {
  const input = findInput(v, touch);
  const acts = rowActs(v, t, d, item);

  return [
    field(t, d, "pp-find", Input.new(input).w_full().text_size(d.text).text_color(t.foreground)),
    ...(Arr.isReadonlyArrayNonEmpty(acts) ? [h_flex().gap(10).children(acts)] : []),
  ];
}

/** Ending, asked at the foot: what ends and why, keep it or end it; then what held on, leave it or kill -9. */
function askSheet(v: ProcsDeck, t: Theme, d: Density): Element | null {
  const a = v.ask;

  if (a === null) return null;

  const keep = (label: string) => barButton(t, d, { id: "pp-ask-no", label, grow: 1, go: () => { v.ask = null; } });

  const buttons = Match.value(a.phase).pipe(
    Match.when("ask", () => [keep("keep it"), barButton(t, d, { id: "pp-ask-yes", label: a.force === true ? "kill -9" : "end it", danger: true, grow: 1, go: () => confirm(v) })]),
    Match.when("held", () => [keep("leave it"), barButton(t, d, { id: "pp-ask-kill", label: "kill -9", danger: true, grow: 1, go: () => killHard(v) })]),
    Match.orElse(() => [keep("hide")]),
  );

  return footSheet(t, d, "pp-ask", [
    div().text_size(d.title).text_color(t.blocked).child(askTitle(a)),
    div().text_size(d.small).text_color(t.muted).child(askWhy(a)),
    h_flex().gap(10).children(buttons),
  ], () => { v.ask = null; });
}

/** What opens over the sheet: the row's menu, ⋯'s, or the question. */
function over(v: ProcsDeck, t: Theme, d: Density, touch: Touch, items: readonly Item[]): Element | null {
  const m = v.menu;

  if (m !== null) {
    // The held menu closes first (v.menu null), then runs the entry: pick reads it from the menu it closed.
    const entries = Arr.map(m.entries, (e, n): HeldItem => ({ id: `pp-mi-${n}`, label: e.label, danger: e.danger === true, go: (cx) => {
      v.menu = m;
      pick(v, n, cx);
    } }));

    const item = Option.getOrUndefined(Arr.findFirst(items, (x) => x.key === m.key));
    const title = titleOf(v, item);
    // A port's page over https too: the phone's (a tap opens http); after the first entry, open in a web pane.
    const https: HeldItem[] = item !== undefined && "port" in item && v.tab === "ports" ? [{ id: "pp-mi-https", label: "open over https", go: () => openPortHttps(v, item) }] : [];
    const all = [...Arr.take(entries, 1), ...https, ...Arr.drop(entries, 1)];

    return heldMenu(t, d, { id: "pp-menu", title, items: all, close: () => { v.menu = null; } }, touch.size);
  }

  const held = touch.held;

  if (held !== null) return heldMenu(t, d, { id: "pp-held", title: v.tab === "ports" ? "ports" : "processes", items: held, close: () => { touch.held = null; } }, touch.size);

  return askSheet(v, t, d);
}

/** The head: whose processes, where; ⋯ the deck's own. */
function head(v: ProcsDeck, t: Theme, d: Density, touch: Touch): Element {
  return sheetHead(t, d, {
    id: "pp-head", title: v.all ? `all of ${v.snap?.me ?? "yours"}` : "fireflies", art: "tree", plain: "list-tree",
    sub: v.all ? "every process of yours · this machine" : "this app's terminals · this machine",
    more: () => { touch.held = moreItems(v); },
  });
}

/** The chips: processes and ports with their counts. */
function chips(v: ProcsDeck, t: Theme, d: Density, nPorts: number): Element {
  return chipRow(t, d, "pp-tabs", [
    { id: "pp-tab-procs", label: `processes ${procCount(v)}`, on: v.tab === "procs", go: () => switchTab(v, "procs") },
    { id: "pp-tab-ports", label: `ports ${nPorts}`, on: v.tab === "ports", go: () => switchTab(v, "ports") },
  ]);
}

/** A note the deck said a moment ago (copied, ended, can't), over the bar. */
function noteLine(v: ProcsDeck, t: Theme, d: Density): Element[] {
  const n = v.note;

  if (n === null || nowMs() >= n.until) return [];

  return [div().flex_none().px(d.gutter).py(6).text_size(d.small).text_color(t[n.tone]).child(n.text)];
}

/** The whole sheet: head, readings, chips, the list, a note, the bar; the menu or the question over it. */
export function phoneDeck(v: ProcsDeck): Element {
  const t = theme();
  const d = density();
  const touch = touchOf(v);

  procTree(v);

  const ports = portList(v);
  const items: readonly Item[] = v.tab === "ports" ? ports : v.rows();
  const ci = v.at(items);

  const body = v.help
    ? [div().id("pp-keys").relative().flex_1().min_h(0).child(keysView(t, { id: "procs-keys", title: "processes and ports", list: deckKeys(), close: () => { v.help = false; } }))]
    : [v_flex().id("pp-list").flex_1().min_h(0).overflow_y_scroll().children(list(v, t, d, touch, items, ci))];

  const root = pressRoot(v_flex().id("procs-phone").relative().size_full().bg(t.background).text_color(t.foreground), touch.presses)
    .key_context(CONTEXT)
    .on_action(ESCAPE, (_e, cx) => escapeKey(v, cx))
    .on_key_down((e, cx) => v.onKey(e, cx))
    .on_size_change((drawn, cx) => {
      const size = { width: unzoom(drawn.width), height: unzoom(drawn.height) };

      if (Math.abs(size.width - touch.size.width) > 1 || Math.abs(size.height - touch.size.height) > 1) {
        touch.size = size;
        cx.notify();
      }
    })
    .child(head(v, t, d, touch))
    .child(readings(v, t, d, touch))
    .child(chips(v, t, d, ports.length))
    .children(body)
    .children(noteLine(v, t, d))
    .child(actionBar(t, d, "pp-bar", bar(v, t, d, touch, items[ci])));

  const top = over(v, t, d, touch, items);
  const shown = top === null ? root : root.child(top);

  return v.handle === null ? shown : shown.track_focus(v.handle);
}

