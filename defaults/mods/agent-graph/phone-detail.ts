// A node's details on a phone (phone.ts): the sheet that a tap on a node
// opens, ‹ back to the graph. An agent's (or the session's) steps, oldest
// first, kept at the newest while following (the desktop's feed); a run's
// or a phase's agents as rows (a tap opens that agent's); every agent's
// share (the desktop's stats). The bar holds what the desktop's details
// head does: follow, the terminal, ask; a run's fold.

import { div } from "gpui-kit";
import type { Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import { actionBar, barButton, sheetHead, touchRow } from "@fireflies/look";
import type { Density } from "@fireflies/look";
import type { Snapshot } from "./claude.ts";
import { count, ranFor, span } from "./claude.ts";
import { toneOf, tree, WORDS } from "./graph.ts";
import type { GraphNode } from "./graph.ts";
import type { ClaudePane } from "./state.ts";
import { STATS } from "./state.ts";
import { askAgent, flipRun, pickNode } from "./navigate.ts";
import { startFollowing } from "./reading.ts";
import { feedList, saidOf } from "./feed-view.ts";
import { statsBody, tokens, totals } from "./stats-view.ts";
import type { Touch } from "./phone.ts";
import type { default as Agents } from "./main.ts";

/** The node selected, in the graph as it stands. */
function selectedNode(v: Agents, pane: ClaudePane, data: Snapshot): GraphNode | null {
  const root = tree(data, { label: pane.name, sub: "", status: pane.status ?? "idle" }, v.open, v.now);
  const find = (n: GraphNode): Option.Option<GraphNode> => (n.key === v.selected ? Option.some(n) : Arr.findFirst(n.children, find));

  return Option.getOrNull(find(root));
}

/** A run's or a phase's agents as rows: a tap opens that agent's steps. */
function agentRows(v: Agents, t: Theme, d: Density, n: GraphNode, data: Snapshot): Element[] {
  if (n.kind !== "run" && n.kind !== "phase") return [];

  const r = n.run;
  const ids = n.kind === "run" ? r.agents : Arr.filter(r.agents, (id) => data.agents.get(id)?.phase === n.label);
  const list = Arr.flatMap(ids, (id) => Option.toArray(Option.fromUndefinedOr(data.agents.get(id))));

  return [
    ...(n.kind === "run" && Str.isNonEmpty(r.summary) ? [div().px(d.gutter).pt(8).text_size(d.small).text_color(t.muted).child(r.summary)] : []),
    ...(n.kind === "run" ? [div().px(d.gutter).pt(4).pb(4).text_size(d.small).text_color(t.dim).child(`phases: ${r.phases.length === 0 ? "-" : Arr.join(r.phases, " → ")}`)] : []),
    ...Arr.map(list, (a) => touchRow(t, d, {
      id: `agp-r-${a.id}`, mark: "■", markColor: toneOf(t, a.status), title: a.label,
      sub: Arr.join(Arr.filter([a.phase ?? "", WORDS[a.status], tokens(v, a.file) ?? ""], Str.isNonEmpty), " · "), trail: span(ranFor(a, v.now)), trailColor: a.status === "working" ? t.working : t.muted,
    }).cursor_pointer().on_click((_e, cx) => {
      pickNode(v, { key: a.id, kind: "agent" });
      cx.notify();
    })),
  ];
}

/** The bar: follow (an agent's or the session's steps), the terminal, ask (not the session); a run's fold. */
function detailBar(v: Agents, t: Theme, d: Density, n: GraphNode, pane: ClaudePane): Element[] {
  const steps = n.kind === "agent" || n.kind === "main";

  const line = h_flex().gap(10)
    .when(steps, (el) => el.child(barButton(t, d, { id: "agp-follow", label: v.follow ? "● follow" : "○ follow", solid: v.follow, grow: 1, go: () => {
      if (v.follow) v.follow = false;
      else startFollowing(v);
    } })))
    .when(n.kind === "run", (el) => (n.kind !== "run" ? el : el.child(barButton(t, d, { id: "agp-fold", label: n.folded ? "open the run" : "fold the run", grow: 1, go: () => flipRun(v, n) }))))
    .child(barButton(t, d, { id: "agp-focus", label: "terminal", grow: 1, go: () => v.focusTerminal(pane) }))
    .when(n.kind !== "main", (el) => (n.kind === "main" ? el : el.child(barButton(t, d, { id: "agp-ask", label: "ask", grow: 1, go: () => askAgent(v, n, pane) }))));

  return [line];
}

/** Every agent's share: the desktop's table, and what the strip's tooltips say of the tokens. */
function statsSheet(v: Agents, t: Theme, d: Density, tc: Touch, data: Snapshot): Element[] {
  const s = totals(v);

  const head = sheetHead(t, d, {
    id: "agp-detail-head", title: "Every agent", sub: "time, tokens and cost, by run",
    back: () => {
      v.selected = null;
      tc.detail = false;
    },
  });

  const split = s.all.tokens === 0 ? [] : [div().px(d.gutter).pt(8).text_size(d.small).text_color(t.dim)
    .child(`in ${count(s.all.input)} · out ${count(s.all.output)} · cache write ${count(s.all.cache5m + s.all.cache1h)} · cache read ${count(s.all.cacheRead)}`)];

  return [head, ...split, v_flex().id("agp-stats").flex_1().min_h(0).pb(d.insets.bottom).child(statsBody(v, t, data))];
}

/** The selected node's sheet: its head (‹ the graph, ⋯ its menu), its steps or agents, the bar. */
export function detailSheet(v: Agents, t: Theme, d: Density, tc: Touch, pane: ClaudePane, data: Snapshot): Element[] | null {
  if (v.selected === STATS) return statsSheet(v, t, d, tc, data);

  const n = selectedNode(v, pane, data);

  if (n === null) return null;

  const head = sheetHead(t, d, {
    id: "agp-detail-head", title: n.kind === "main" ? pane.name : n.label, sub: Arr.join(saidOf(v, n, data), " · "),
    back: () => {
      v.selected = null;
      v.detail = null;
      tc.detail = false;
    },
    more: () => v.openMenu(n, null),
  });

  const steps = n.kind === "agent" || n.kind === "main";
  const body = steps ? feedList(v, t, v.detail) : v_flex().id("agp-run").flex_1().min_h(0).overflow_y_scroll().children(agentRows(v, t, d, n, data));

  return [head, div().id("agp-detail").relative().flex_1().min_h(0).flex().flex_col().text_size(d.small).child(body), actionBar(t, d, "agp-bar", detailBar(v, t, d, n, pane))];
}
