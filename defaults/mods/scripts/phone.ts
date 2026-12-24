// The script runner on a phone (docs/touch-mods.md): the same deck
// (main.ts: its scripts, its runs, its acts) drawn as a sheet for a finger.
// The concept (~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept)
// has no screen for it; this one is drawn in its spirit: the head names the
// folder; the runs first (a pip in their state's tone, how long), a tap
// watches one (an ended one's output in the sheet, ‹ back), a hold opens its
// menu (watch, again, stop or remove: what the desktop's chips and
// right-click do); then the scripts by manifest, a tap picks one, a hold
// runs it; the filter and run / run and watch in the bar at the foot.
// Stopping a running one, or running it again, asks in a sheet at the foot.
// Every key's place: phone-acts.ts.
// The desktop never comes here: main.ts draws this only when phone().

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, InputState, ScrollHandle, h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import * as fireflies from "fireflies";
import type { Theme } from "herdr";
import { Array as Arr, Option } from "effect";
import { keysView } from "@fireflies/keyhelp";
import { actionBar, barButton, density, field, footSheet, groupHead, heldMenu, hintLine, phone, pressRoot, pressable, sheetHead, touchRow } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { Presses } from "@fireflies/menu-place";
import type { Box } from "@fireflies/menu-place";
import { nowMs } from "./fx.ts";
import type { Row } from "./detect.ts";
import { rank } from "./detect.ts";
import type { Run } from "./runs.ts";
import { allRuns, elapsed, tone } from "./runs.ts";
import type { Asked, Item, Output } from "./state.ts";
import { ASK_MS, CONTEXT, ESCAPE, aside, plain, short } from "./state.ts";
import { escapeKey, filtered } from "./actions.ts";
import { goTo, recent } from "./found.ts";
import { runEntries } from "./run-menu.ts";
import { emptyView } from "./rows-view.ts";
import { openGrant } from "./bars.ts";
import { appManagement } from "./nix.ts";
import { toneColor } from "./paint.ts";
import { unzoom } from "./place.ts";
import { SCRIPT_ENTRIES } from "./phone-acts.ts";
import type { default as ScriptsDeck } from "./main.ts";
import { deckKeys } from "./main.ts";

/** A question the phone asks before stopping a running one or running it again. */
export interface Ask {
  readonly what: Asked;
  readonly address: string;
}

/** A menu a hold opened: its first line, its entries. */
export interface Held {
  readonly title: string;
  readonly items: readonly HeldItem[];
}

/** What the phone keeps beside the deck's state: the press, a hold's menu, the question, the filter, the output's scroll, the size drawn. */
export class Touch {
  readonly presses = new Presses<Context>();
  held: Held | null = null;
  ask: Ask | null = null;
  filter: InputState | null = null;
  readonly output = ScrollHandle.new();
  /** The output's line count last scrolled to its end. */
  outputAt = -1;
  size: Box = { width: 393, height: 852 };
}

const touches = new WeakMap<ScriptsDeck, Touch>();

/** This copy's phone state (made by touchInit, in init). */
export function touchOf(v: ScriptsDeck): Touch {
  const known = touches.get(v);

  if (known !== undefined) return known;

  const made = new Touch();

  touches.set(v, made);

  return made;
}

/** On a phone, this copy's phone state (the output's scroll among it) and its filter field, made in init: the app makes no engine state during a draw. */
export function touchInit(v: ScriptsDeck): void {
  if (phone()) filterInput(v, touchOf(v));
}

/** The filter field: what's typed is the deck's query (made once, by touchInit). */
function filterInput(v: ScriptsDeck, touch: Touch): InputState {
  if (touch.filter !== null) return touch.filter;

  const input = InputState.new({ placeholder: "filter the scripts", value: v.query });

  input.on("change", (_e, cx) => {
    filtered(v, input.value());
    cx.notify();
  });
  touch.filter = input;

  return input;
}

/** What the list shows: the runs, then the scripts as ranked for the query. */
interface Listed {
  readonly runs: readonly Run[];
  readonly rows: readonly Row[];
}

/** The runs, then the scripts as ranked for the query; the cursor kept in them (the desktop's render keeps it the same way). */
function listed(v: ScriptsDeck): Listed {
  const runs = allRuns();
  const rows = v.scripts === null ? [] : rank(v.scripts, v.query, recent(v));
  const items: Item[] = [...Arr.map(runs, (r) => ({ kind: "run" as const, r })), ...Arr.map(rows, (row) => ({ kind: "script" as const, row }))];

  if (v.cursor < 0 || v.cursor >= items.length) {
    const safe = Option.getOrElse(Arr.findFirstIndex(rows, (r) => r.s.admin === undefined), () => 0);

    v.cursor = rows.length > 0 ? runs.length + safe : Math.max(0, Math.min(v.cursor, items.length - 1));
  }

  v.items = items;

  return { runs, rows };
}

/** Asks (a sheet) before stopping a running one or running it again; else does it. */
function act(v: ScriptsDeck, touch: Touch, what: "watch" | "again" | "stop" | "dismiss", r: Run, cx: Context): void {
  if (r.live && (what === "stop" || what === "again")) {
    touch.ask = { what, address: r.address };

    return;
  }

  v.act(what, r, cx);
}

/** A run's row: its state's pip, name, runner and word, how long; a tap watches it, a hold opens its menu. */
function runRow(v: ScriptsDeck, t: Theme, d: Density, touch: Touch, r: Run, i: number): Element {
  const id = `sp-run-${i}`;
  const color = toneColor(t, tone(r));
  const row = touchRow(t, d, { id, mark: "●", markColor: color, title: r.name, sub: Arr.join(Arr.filter([r.runner, r.word, ...(r.admin === null ? [] : ["as root"])], (x) => x !== ""), " · "), trail: elapsed(r), trailColor: t.dim, lit: v.cursor === i });

  return pressable(row, touch.presses, id, {
    tap: (cx) => {
      v.cursor = i;
      v.act("watch", r, cx);
    },
    hold: () => {
      v.cursor = i;
      touch.held = { title: r.name, items: Arr.map(runEntries(r), (e, n): HeldItem => ({ id: `sp-mi-${n}`, label: e.label, danger: e.act === "stop" || e.act === "dismiss", go: (cx) => act(v, touch, e.act, r, cx) })) };
    },
  });
}

/** A script's row: its name, what it runs, its runner; a tap picks it, a hold runs it (or runs and watches). */
function scriptRow(v: ScriptsDeck, t: Theme, d: Density, touch: Touch, row: Row, i: number, running: boolean): Element {
  const s = row.s;
  const id = `sp-script-${s.id}`;
  const sub = Arr.join(Arr.filter([...(s.admin === undefined ? [] : ["asks for a password"]), aside(s)], (x) => x !== ""), " · ");
  const drawn = touchRow(t, d, { id, mark: running ? "●" : null, markColor: t.working, title: s.name, sub: sub === "" ? null : sub, trail: s.runner, trailColor: t.dim, lit: v.cursor === i });

  return pressable(drawn, touch.presses, id, {
    tap: () => { v.cursor = i; },
    hold: () => {
      v.cursor = i;
      touch.held = { title: s.name, items: Arr.map(SCRIPT_ENTRIES, (e, n): HeldItem => ({ id: `sp-si-${n}`, label: e.label, go: () => run(v, row, e.look) })) };
    },
  });
}

/** Runs a script (the desktop's enter); `look`: and floats its terminal. */
function run(v: ScriptsDeck, row: Row, look: boolean): void {
  if (v.gone) return;

  v.gone = true;
  goTo(v, row.s, look);
}

/** The list: the runs, then each manifest's scripts under its head; a hint at its foot. */
function list(v: ScriptsDeck, t: Theme, d: Density, touch: Touch, runs: readonly Run[], rows: readonly Row[]): Element[] {
  const running = new Set(Arr.flatMap(runs, (r) => (r.live && r.folder === v.folder ? [r.id] : [])));
  const shownRuns = Arr.isReadonlyArrayNonEmpty(runs) ? [groupHead(t, d, `runs · ${runs.length}`), ...Arr.map(runs, (r, i) => runRow(v, t, d, touch, r, i))] : [];

  const scripts = Arr.flatMap(rows, (row, i) => {
    const drawn = scriptRow(v, t, d, touch, row, runs.length + i, running.has(row.s.id));

    return row.head === null ? [drawn] : [groupHead(t, d, row.head), drawn];
  });

  const empty = Arr.isReadonlyArrayNonEmpty(rows) ? [] : [div().py(12).child(emptyView(v, t))];

  return [...shownRuns, ...scripts, ...empty, hintLine(t, d, "tap a run: watch it · tap a script: pick it · hold: more")];
}

/** The bar: the filter, then run and watch / run for the picked script. */
function bar(v: ScriptsDeck, t: Theme, d: Density, touch: Touch): Element[] {
  const input = filterInput(v, touch);
  const cur = v.items[v.cursor];
  const row = cur?.kind === "script" ? cur.row : null;

  return [
    field(t, d, "sp-filter", Input.new(input).w_full().text_size(d.text).text_color(t.foreground)),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "sp-run-watch", label: "run and watch", grow: 1, off: row === null, go: () => { if (row !== null) run(v, row, true); } }))
      .child(barButton(t, d, { id: "sp-run", label: row === null ? "run" : `run ${row.s.name}`, solid: true, grow: 1, off: row === null, go: () => { if (row !== null) run(v, row, false); } })),
  ];
}

/** An ended run's output in the sheet: its lines (scrolled to the end as they arrive), the setting it asks for, again in the bar. */
function outputSheet(v: ScriptsDeck, t: Theme, d: Density, touch: Touch, o: Output): Element[] {
  const lines = o.lines ?? ["reading…"];

  if (lines.length !== touch.outputAt) {
    touch.outputAt = lines.length;
    touch.output.scroll_to_item(lines.length - 1);
  }

  const grant = o.grant ? [div().px(d.gutter).py(8).text_size(d.small).text_color(t.blocked).child(`Couldn't update Nix Apps. ${appManagement(fireflies.core()).hint}.`)] : [];

  const buttons = [
    ...(o.grant ? [barButton(t, d, { id: "sp-grant", label: "open settings", grow: 1, go: () => openGrant(v, o.r) })] : []),
    barButton(t, d, { id: "sp-again", label: "run it again", solid: true, grow: 1, go: (cx) => act(v, touch, "again", o.r, cx) }),
  ];

  return [
    sheetHead(t, d, { id: "sp-head", title: o.r.name, sub: `${o.r.word} · ${elapsed(o.r)}`, art: "play", plain: "play", back: () => { v.output = null; } }),
    ...grant,
    v_flex().id("sp-output").flex_1().min_h(0).overflow_y_scroll().track_scroll(touch.output).px(d.gutter).py(8)
      .children(Arr.map(lines, (l, i) => div().id(`sp-ol-${i}`).flex_none().text_size(d.small).text_color(t.muted).child(plain(l) === "" ? " " : plain(l)))),
    actionBar(t, d, "sp-bar", [h_flex().gap(10).children(buttons)]),
  ];
}

/** Stopping a running one, or running it again, asked at the foot. */
function askSheet(v: ScriptsDeck, t: Theme, d: Density, touch: Touch): Element | null {
  const a = touch.ask;
  const r = a === null ? null : Option.getOrNull(Arr.findFirst(allRuns(), (x) => x.address === a.address));

  if (a === null || r === null) return null;

  const stop = a.what === "stop";

  const yes = (cx: Context) => {
    touch.ask = null;
    v.asking = { what: a.what, address: r.address, until: nowMs() + ASK_MS };
    v.act(a.what, r, cx);
  };

  return footSheet(t, d, "sp-ask", [
    div().text_size(d.title).text_color(stop ? t.blocked : t.foreground).child(stop ? `Stop ${r.name}?` : `Run ${r.name} again?`),
    div().text_size(d.small).text_color(t.muted).child(stop ? "It is still running." : "It is still running: this one stops first."),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "sp-ask-no", label: "cancel", grow: 1, go: () => { touch.ask = null; } }))
      .child(barButton(t, d, { id: "sp-ask-yes", label: stop ? "stop it" : "run it again", solid: !stop, danger: stop, grow: 1, go: yes })),
  ], () => { touch.ask = null; });
}

/** The list's sheet: the head, the runs and scripts (or the keys a keyboard asked for), the bar. */
function listSheet(v: ScriptsDeck, t: Theme, d: Density, touch: Touch): Element[] {
  const { runs, rows } = listed(v);
  const where = v.folder === null ? "no folder" : `${short(v.folder)}${v.on !== null && v.on !== "" ? ` on ${v.on}` : ""}`;

  const body = v.help
    ? div().id("sp-keys").relative().flex_1().min_h(0).child(keysView(t, { id: "scripts-keys", title: "scripts", list: deckKeys("⌘"), close: () => { v.help = false; } }))
    : v_flex().id("sp-list").flex_1().min_h(0).overflow_y_scroll().children(list(v, t, d, touch, runs, rows));

  return [sheetHead(t, d, { id: "sp-head", title: "scripts", sub: where, art: "play", plain: "play" }), body, actionBar(t, d, "sp-bar", bar(v, t, d, touch))];
}

/** The whole sheet: the list or a run's output; a hold's menu or the question over it. */
export function phoneDeck(v: ScriptsDeck): Element {
  const t = theme();
  const d = density();
  const touch = touchOf(v);
  const o = v.output;

  const root = pressRoot(v_flex().id("scripts-phone").relative().size_full().bg(t.background).text_color(t.foreground), touch.presses)
    .key_context(CONTEXT)
    .on_action(ESCAPE, (_e, cx) => escapeKey(v, cx))
    .on_key_down((e, cx) => v.onKey(e, cx, v.items))
    .on_size_change((drawn, cx) => {
      const size = { width: unzoom(drawn.width), height: unzoom(drawn.height) };

      if (Math.abs(size.width - touch.size.width) > 1 || Math.abs(size.height - touch.size.height) > 1) {
        touch.size = size;
        cx.notify();
      }
    })
    .children(o === null ? listSheet(v, t, d, touch) : outputSheet(v, t, d, touch, o));

  const held = touch.held;
  const top = held !== null ? heldMenu(t, d, { id: "sp-held", title: held.title, items: held.items, close: () => { touch.held = null; } }, touch.size) : askSheet(v, t, d, touch);
  const shown = top === null ? root : root.child(top);

  return v.handle === null ? shown : shown.track_focus(v.handle);
}
