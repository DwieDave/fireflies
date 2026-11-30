// The agent graph on a phone (docs/touch-mods.md): the same pane (main.ts:
// its session, reads, graph and acts) drawn as a sheet for a finger. The
// concept has no screen for it; this one is drawn in its spirit: the head
// names the session (⋯ the pane's own acts), the sessions as chips, every
// agent's totals in a line under them (a tap: each agent's share), and the
// graph fitted to the phone's width (75% at the least; past that a finger
// drags it). A tap on a node opens its details as a sheet (phone-detail.ts,
// ‹ back to the graph), a hold its menu at the foot (the right-click one,
// without keys).
// The desktop never comes here: main.ts draws this only when phone().

import { div } from "gpui-kit";
import type { Context, Element } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import { chipRow, density, heldMenu, pressRoot, pressable, sheetHead } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { Presses } from "@fireflies/menu-place";
import type { Box } from "@fireflies/menu-place";
import { count, span } from "./claude.ts";
import type { Snapshot } from "./claude.ts";
import { canvas, dims, place, sky, tree, WORDS, ZOOM } from "./graph.ts";
import type { GraphNode } from "./graph.ts";
import { claudePanes, money, PLACEHOLDER, STATS } from "./state.ts";
import type { ClaudePane } from "./state.ts";
import { pickNode, showSession, zoomTo } from "./navigate.ts";
import { startFollowing, toWorking } from "./reading.ts";
import { panFor } from "./viewport.ts";
import { totals } from "./stats-view.ts";
import { nowMs } from "./fx.ts";
import { detailSheet } from "./phone-detail.ts";
import type { default as Agents } from "./main.ts";

/** The least zoom the graph is fitted at: below it a node's second line goes. */
export const FIT_MIN = 0.75;

/** What the phone keeps beside the pane's state. */
export interface Touch {
  readonly presses: Presses<Context>;
  /** The selected node's details are open as a sheet. */
  detail: boolean;
  /** ⋯'s menu is open. */
  more: boolean;
  /** The graph was fitted to the width (⋯ fits it again). */
  fitted: boolean;
  /** The sheet's size (layout px), for a hold's menu. */
  size: Box;
}

const touches = new WeakMap<Agents, Touch>();

/** `v`'s phone state (made the first time it is asked for). */
export function touchOf(v: Agents): Touch {
  const known = touches.get(v);

  if (known !== undefined) return known;

  const made: Touch = { presses: new Presses<Context>(), detail: false, more: false, fitted: false, size: { width: 393, height: 852 } };

  touches.set(v, made);

  return made;
}

/** The zoom at which `root` is as wide as `width`, between FIT_MIN and 1. */
export function fitZoom(root: GraphNode, width: number): number {
  const w = place(root, dims(1)).width;

  return w <= 0 ? 1 : Math.min(1, Math.max(FIT_MIN, Math.floor((width / w) * 100) / 100));
}

/** Selects `n` and opens its details. */
function openDetails(v: Agents, tc: Touch, n: GraphNode): void {
  pickNode(v, n, false);
  tc.detail = true;
}

/** Every agent together in a line (the desktop's strip): a tap opens each agent's share. */
function totalsLine(v: Agents, t: Theme, d: Density, tc: Touch): Element {
  const s = totals(v);

  const parts = Arr.filter([
    `${s.n} agent${s.n === 1 ? "" : "s"}`, s.working > 0 ? `${s.working} working` : "", s.done > 0 ? `${s.done} done` : "",
    `Σ ${span(s.time)}`, s.all.tokens > 0 ? `${count(s.all.tokens)} tok · ${money(s.all)}` : "",
  ], Str.isNonEmpty);

  return div().id("agp-totals").flex_none().min_h(d.hit).px(d.gutter).flex().items_center().truncate().text_size(d.small).text_color(t.muted).cursor_pointer()
    .on_click((_e, cx) => {
      v.selected = STATS;
      v.detail = null;
      tc.detail = true;
      cx.notify();
    })
    .child(Arr.join(parts, " · "));
}

/** The graph, fitted to the width once it is measured: a tap on a node opens its details, a hold its menu; a finger drags the rest. */
function graphView(v: Agents, t: Theme, tc: Touch, root: GraphNode): Element {
  if (!tc.fitted && v.view.width >= PLACEHOLDER) {
    v.zoom = fitZoom(root, v.view.width);
    v.pan = null;
    tc.fitted = true;
  }

  const d = dims(v.zoom);
  const probe = place(root, d);

  v.rootY = root.y + root.h / 2;
  v.graphH = probe.height;
  v.layout = probe.nodes;

  const at = panFor(v, probe.height);

  const press = (n: GraphNode, el: Element) => pressable(el, tc.presses, `agp-node-${n.key}`, {
    tap: () => openDetails(v, tc, n),
    hold: () => {
      pickNode(v, n, false);
      v.openMenu(n, null);
    },
  });

  const { el } = canvas(t, root, v.selected, () => undefined, () => undefined, at.x, at.y, d, press);

  return div().id("agp-graph").relative().flex_1().min_h(0).overflow_hidden()
    .on_bounds_change((b) => {
      v.origin = { x: b.x, y: b.y };
    })
    .on_size_change((size, cx) => {
      if (size.width >= PLACEHOLDER && size.height >= PLACEHOLDER) {
        v.view = size;
        cx.notify();
      }
    })
    // A finger on the sky: dragged by the mouse path's moves, or the arena's scroll phases.
    .on_mouse_down("left", (e, cx) => {
      v.drag = { x: e.position.x, y: e.position.y, from: panFor(v, probe.height) };
      cx.notify();
    })
    .on_mouse_move((e, cx) => {
      const g = v.drag;

      if (g === null) return;

      v.pan = { x: Math.round(g.from.x + e.position.x - g.x), y: Math.round(g.from.y + e.position.y - g.y) };
      cx.notify();
    })
    .on_mouse_up("left", (_e, cx) => {
      v.drag = null;
      cx.notify();
    })
    .on_scroll_wheel((e, cx) => {
      const p = panFor(v, probe.height);

      v.pan = { x: Math.round(p.x + e.delta.x), y: Math.round(p.y + e.delta.y) };
      cx.notify();
    })
    .child(sky(t, at.x, at.y))
    .child(el);
}

/** ⋯: what belongs to no node: the session's steps, the next working agent, every agent's share, the terminal, the zoom. */
export function moreItems(v: Agents, tc: Touch, pane: ClaudePane): HeldItem[] {
  const item = (id: string, label: string, go: () => void): HeldItem => ({ id: `agp-x-${id}`, label, go });
  const main = Arr.findFirst(v.layout ?? [], (n) => n.kind === "main");

  return [
    ...Option.toArray(Option.map(main, (n) => item("session", "The session's own steps", () => {
      openDetails(v, tc, n);
      startFollowing(v);
    }))),
    item("working", "Next working agent", () => {
      if (toWorking(v)) {
        tc.detail = true;
        v.poll();
      }
    }),
    item("stats", "Every agent's time, tokens and cost", () => {
      v.selected = STATS;
      v.detail = null;
      tc.detail = true;
    }),
    item("focus", "Focus the terminal", () => v.focusTerminal(pane)),
    item("in", "Zoom in", () => zoomTo(v, v.zoom * ZOOM.step)),
    item("out", "Zoom out", () => zoomTo(v, v.zoom / ZOOM.step)),
    item("fit", "Fit the width", () => { tc.fitted = false; }),
  ];
}

/** The open menu (a node's hold, ⋯) at the foot, without keys. */
function menuSheet(v: Agents, t: Theme, d: Density, tc: Touch, pane: ClaudePane | null): Element | null {
  const m = v.menu;

  if (m !== null) {
    const items = Arr.map(m.entries, (e, i): HeldItem => ({ id: `agp-mi-${i}`, label: e.label, go: () => e.go() }));

    return heldMenu(t, d, { id: "agp-menu", title: m.title, items, close: () => v.closeMenu() }, tc.size);
  }

  if (!tc.more || pane === null) return null;

  return heldMenu(t, d, { id: "agp-more", title: pane.name, items: moreItems(v, tc, pane), close: () => { tc.more = false; } }, tc.size);
}

/** A line in the middle of the sheet (nothing to show yet). */
const note = (t: Theme, d: Density, text: string, sub: string): Element => v_flex().id("agp-note").flex_1().items_center().justify_center().gap(6).px(d.gutter)
  .child(div().text_size(d.text).text_color(t.foreground).child(text))
  .child(div().text_center().text_size(d.small).text_color(t.muted).child(sub));

/** The body under the head and the chips: a note, the details sheet, or the totals and the graph. */
function body(v: Agents, t: Theme, d: Density, tc: Touch, pane: ClaudePane | null, data: Snapshot | null): Element[] {
  if (pane === null) return [note(t, d, "No Claude Code in this space", "Start one, then its agents and workflows show here.")];

  if (data === null) return [Str.isNonEmpty(v.error) ? note(t, d, v.error, "") : note(t, d, "Reading the session…", pane.cwd ?? "")];

  const sub = Arr.filter([v.session?.name ?? "", WORDS[pane.status ?? "idle"]], Str.isNonEmpty);
  const root = tree(data, { label: pane.name, sub: Arr.join(sub, " · "), status: pane.status ?? "idle" }, v.open, v.now);

  return [
    ...(data.agents.size > 0 ? [totalsLine(v, t, d, tc)] : []),
    graphView(v, t, tc, root),
    ...(root.children.length === 0 ? [div().flex_none().px(d.gutter).pt(8).pb(8 + d.insets.bottom).text_size(d.small).text_color(t.muted).child("No subagents or workflows in this session yet.")] : []),
    div().flex_none().px(d.gutter).pt(10).pb(8 + d.insets.bottom).text_size(11).text_color(t.dim).child("tap a node: its steps · hold: its menu · drag: the graph"),
  ];
}

/** The whole sheet: the head, the sessions, the totals and the graph (or a node's details); a menu over it. */
export function phoneAgents(v: Agents): Element {
  const t = theme();
  const d = density();
  const tc = touchOf(v);
  const list = claudePanes();
  const pane = v.target();
  const data = v.data;

  v.now = nowMs();

  // The details sheet once its node is gone (or closed by esc) shows the graph again.
  if (v.selected === null) tc.detail = false;

  const working = data === null ? 0 : Arr.filter(Arr.fromIterable(data.agents.values()), (a) => a.status === "working").length;

  const head = sheetHead(t, d, {
    id: "agp-head", title: pane?.name ?? "agents", art: "logo-claude", plain: "sparkles",
    sub: Arr.join(Arr.filter([v.session?.name ?? "", WORDS[pane?.status ?? "idle"], working > 0 ? `${working} working` : ""], Str.isNonEmpty), " · "),
    more: pane === null ? null : () => { tc.more = true; },
  });

  const chips = list.length < 2 ? [] : [chipRow(t, d, "agp-sessions", Arr.map(list, (p) => ({ id: `agp-s-${p.terminal}`, label: p.name, on: p.terminal === pane?.terminal, go: () => showSession(v, p.terminal) })))];
  const details = tc.detail && pane !== null && data !== null ? detailSheet(v, t, d, tc, pane, data) : null;

  const root = pressRoot(v_flex().id("agent-graph-phone").relative().size_full().bg(t.background).text_color(t.foreground), tc.presses)
    .on_key_down((e, cx) => v.key(e, cx))
    .on_size_change((size) => {
      tc.size = { width: size.width, height: size.height };
    })
    .children(details ?? [head, ...chips, ...body(v, t, d, tc, pane, data)]);

  const over = menuSheet(v, t, d, tc, pane);
  const drawn = over === null ? root : root.child(over);

  return v.handle === null ? drawn : drawn.track_focus(v.handle);
}
