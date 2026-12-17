// The desk's right column: [4] the selected firefly (its report, brief, diff,
// screen or its part of the log, each one key away from the mod that shows it
// in full), [5] each integration branch with its test bar, merge queue and the
// ship gate, [6] the disks and the build slots.

import { div } from "gpui-kit";
import type { Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { Array as Arr, Option, String as Str } from "effect";
import type { Theme } from "herdr";
import { dot, hairline, panel } from "@fireflies/look";
import type { Batch, Firefly, Repo } from "./batch.ts";
import { baseName, minutes } from "./batch.ts";
import type { Detail } from "./detail.ts";
import { barColor, barWords, caps, cells, gauge, stateColor, text } from "./parts.ts";
import type { Tab } from "./state.ts";
import { TABS } from "./state.ts";

/** What the right column reads of the desk. */
export interface RightHost {
  readonly batch: Batch;
  readonly tab: Tab;
  readonly detail: Detail | null;
  readonly now: number;
  /** The firefly [4] shows, or null. */
  shown(): Firefly | null;
  /** The mod `o` hands this tab to, or null (none there for it). */
  opener(tab: Tab): string | null;
  setTab(tab: Tab): void;
  /** The follow-up being typed (its field), or null. */
  compose(): Element | null;
}

/** The tabs of [4]: r report · b brief · d diff · s screen · l log. */
function tabs(t: Theme, h: RightHost): Element {
  return h_flex().id("detail-tabs").w_full().px(6).gap(12).children(Arr.map(TABS, (x) => {
    const on = x === h.tab;

    return h_flex().id(`tab-${x}`).gap(4).cursor_pointer()
      .on_click((_e, cx) => {
        cx.stop_propagation();
        h.setTab(x);
        cx.notify();
      })
      .child(text(t.accent, Str.charAt(x, 0).pipe(Option.getOrElse(() => ""))))
      .child(text(on ? t.foreground : t.dim, x).when(on, (el) => el.border_b(1).border_color(t.accent)));
  }));
}

/** The line over the tab's content: what it shows, of which firefly. */
export function meta(f: Firefly, tab: Tab, d: Detail | null): string {
  switch (tab) {
    case "report": return f.report === null ? "no report in the log yet" : `${f.report.t} · item ${f.item ?? "?"} · ${f.report.line}`;
    case "brief": return f.brief ?? "no brief known";
    case "diff": return `${f.branch ?? "its branch"} against ${f.base ?? "integrate"}`;
    case "screen": return `${f.terminal ?? "?"} · its screen now`;
    case "log": return `${d?.lines.length ?? 0} events`;
  }
}

/** The tab's lines: a report's headings in the accent, a diff's commits in yellow. */
function body(t: Theme, d: Detail | null, tab: Tab): Element {
  if (d === null) return text(t.dim, "reading…").px(6);

  if (d.note !== null) return text(t.dim, d.note).px(6);

  return v_flex().id("detail-lines").w_full().px(6).overflow_hidden().children(Arr.map(d.lines, (l, i) => {
    const tone = Str.startsWith("#")(l) || (tab === "diff" && Str.startsWith("●")(l)) ? t.accent : tab === "screen" ? t.foreground : t.muted;

    return div().id(`line-${i}`).min_h(14).text_color(tone).truncate().child(l);
  }));
}

/** [4] The selected firefly. */
export function detailPanel(t: Theme, h: RightHost): Element {
  const f = h.shown();

  if (f === null) return panel(t, "panel-detail", [text(t.dim, "[4]"), text(t.muted, "No firefly")], false, text(t.dim, "Select a firefly in [2].").px(6));

  const d = h.detail !== null && h.detail.name === f.name && h.detail.tab === h.tab ? h.detail : null;
  const opener = h.opener(h.tab);
  const open = opener === null ? text(t.dim, h.tab === "log" ? "" : `nothing installed shows its ${h.tab}`) : h_flex().gap(4).child(text(t.accent, "o")).child(text(t.dim, `opens in ${opener}`));
  const compose = h.compose();
  const where = f.repo === null ? "" : baseName(f.repo);

  return panel(t, "panel-detail", [text(t.dim, "[4]"), dot(stateColor(t, f.state), 6), text(t.foreground, f.name)], false,
    v_flex().size_full().gap(4)
      .child(tabs(t, h))
      .child(text(t.dim, meta(f, h.tab, d)).px(6).truncate())
      .child(div().flex_1().min_h(0).overflow_hidden().child(body(t, d, h.tab)))
      .child(h_flex().px(6).gap(8).child(open))
      .when(compose !== null, (el) => (compose === null ? el : el.child(compose))),
    { foot: Str.trim(`${f.terminal ?? ""} · ${where}`) });
}

/** A merge in the bar or held by a red one. */
function mergeRow(t: Theme, r: Repo, i: number): Element {
  const m = r.merges[i];

  if (m === undefined) return div();

  return h_flex().id(`merge-${r.name}-${i}`).w_full().gap(6)
    .child(text(m.held ? t.ansi1 : t.ansi3, "⤷").flex_none())
    .child(text(t.foreground, m.name).flex_none())
    .child(text(t.muted, m.item).flex_none())
    .child(text(t.dim, m.commit).flex_none())
    .child(text(m.held ? t.ansi1 : t.ansi3, m.held ? "red: integrate held" : "in the bar").min_w(0).truncate());
}

/** One repository's integration branch: its head, what main lacks, the bar, the merges in it. */
function repoBox(t: Theme, r: Repo): Element {
  const facts = r.facts;
  const push = facts === null || facts.toPush === null ? "" : facts.toPush === 0 ? `${facts.main} even` : `${facts.main} ↓${facts.toPush}`;
  const bar = r.bar;

  return v_flex().id(`integ-${r.name}`).w_full().px(6).py(2).gap(3)
    .child(h_flex().w_full().gap(8)
      .child(text(t.accent, r.name).flex_none())
      .child(text(t.muted, facts === null ? "" : `${facts.base} ${facts.head ?? ""}`).flex_none())
      .child(div().flex_1())
      .child(text(t.dim, push).flex_none()))
    .child(bar === null ? text(t.dim, "no bar in the log yet") : cells(t, `cells-${r.name}`, bar))
    .when(bar !== null, (el) => (bar === null ? el : el.child(text(barColor(t, bar.state), barWords(bar)).truncate())))
    .children(Arr.map(r.merges, (_m, i) => mergeRow(t, r, i)));
}

/** The ship line's colour: held red, shipped green, else dim. */
const SHIP_TONE = {
  held: (t: Theme) => t.ansi1,
  ok: (t: Theme) => t.ansi2,
  wait: (t: Theme) => t.dim,
  none: (t: Theme) => t.dim,
} as const satisfies { readonly [K in Batch["ship"]["state"]]: (t: Theme) => Theme["dim"] };

/** [5] Integrate and ship. */
export function integratePanel(t: Theme, h: RightHost): Element {
  const b = h.batch;
  const ship = b.ship;
  const tone = SHIP_TONE[ship.state](t);
  const repos = Arr.map(b.repos, (r) => repoBox(t, r));

  return panel(t, "panel-integrate", [text(t.dim, "[5]"), text(t.muted, "Integrate")], false,
    v_flex().w_full().gap(4)
      .children(repos.length === 0 ? [text(t.dim, "No repository in the batch.").px(6)] : repos)
      .child(h_flex().w_full().px(6).gap(6).child(text(tone, "ship").flex_none()).child(text(tone, ship.text).min_w(0).truncate())),
    { foot: "and ship" });
}

/** A build slot: its holder (since when), the queue behind it. */
function slotRow(t: Theme, h: RightHost, s: Batch["slots"][number]): Element {
  const holder = s.holder;
  const head = h_flex().id(`slot-${s.slot}`).w_full().px(6).gap(6).items_center().child(text(t.muted, s.slot).w(70).flex_none().truncate());

  if (holder === null && s.queue.length === 0) return head.child(text(t.dim, "free · nobody waits"));

  const held = holder === null
    ? [text(t.dim, "free").flex_none()]
    : [dot(t.ansi3, 6).loop("opacity", { from: 0.4, to: 1, period: 1400 }), text(t.ansi3, holder).flex_none(), text(t.dim, minutes(h.now, s.since)).flex_none()];

  return head.children(held).children(Arr.flatMap(s.queue, (q, i) => [text(t.dim, "▸").flex_none(), text(i === 0 ? t.foreground : t.muted, q).flex_none()]));
}

/** [6] The disks and the build slots. */
export function buildsPanel(t: Theme, h: RightHost): Element {
  const b = h.batch;
  const disks = Arr.map(b.disks, (d) => gauge(t, d).px(6));
  const slots = Arr.map(b.slots, (s) => slotRow(t, h, s));
  const why = Option.getOrNull(Option.map(Arr.findFirst(b.slots, (s) => Str.isNonEmpty(s.why)), (s) => s.why));

  return panel(t, "panel-builds", [text(t.dim, "[6]"), text(t.muted, "Builds")], false,
    v_flex().w_full().gap(4)
      .children(disks.length === 0 ? [text(t.dim, "No disk to watch.").px(6)] : disks)
      .child(div().px(6).child(h_flex().child(hairline(t))))
      .children(slots.length === 0 ? [text(t.dim, b.tier === 2 ? "No build slot in the log." : "Build slots come from the batch log.").px(6)] : slots),
    { foot: why ?? caps("slots") });
}
