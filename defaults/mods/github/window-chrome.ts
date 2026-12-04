// The GitHub window's chrome (main.ts places it): its tabs, the top bar,
// the keys overview (?), the picker over the body (L's links, a right-click
// menu) and the yes / no asked in the bar.

import { div, svg } from "gpui-kit";
import type { Color, Context, Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { placeMenu } from "@fireflies/menu-place";
import { Array as Arr, Schema, String as Str } from "effect";
import type { Hint } from "./kit.ts";
import type { PickRow } from "./host.ts";
import { dither, chip, stop, pip, lit, ART, veil, unzoom, dithered, glyph, hoverTone } from "./kit.ts";
import { TITLE_BAR, menuBox, tag, titleBar, titleShown } from "@fireflies/look";
import { keysView } from "@fireflies/keyhelp";
import Prs from "./prs.ts";
import Actions from "./actions.ts";
import Projects from "./projects.ts";
import type { default as GitHub } from "./main.ts";
import { inPane, move } from "./place.ts";
import { edge } from "@fireflies/tones";

/** Narrower than this (a pane), the tabs not shown say only their number. */
export const NARROW = 640;

/** The window's tabs. */
export const TabIdSchema = Schema.Literals(["prs", "actions", "projects"]);

export type TabId = typeof TabIdSchema.Type;

export const TABS: readonly (readonly [TabId, string])[] = [["prs", "Pull requests"], ["actions", "Actions"], ["projects", "Projects"]];

export const TAB_NAME = { prs: "pull requests", actions: "actions", projects: "projects" } as const satisfies { readonly [K in TabId]: string };

/** A yes / no asked in the bar. */
export interface Confirm {
  readonly text: string;
  /** Runs on yes, with the cx of the key or click that said it. */
  readonly go: (cx: Context) => void;
  /** It destroys (a cancel, an archive): a phone draws its yes in red. */
  readonly danger?: boolean;
  /** The yes button's words on a phone: what it does ("re-run failed", "archive"). */
  readonly yes: string;
  /** The no button's words on a phone, when "cancel" would read as the act ("let it run"). */
  readonly no: string | null;
}

/** What a yes / no says and does: its buttons' words on a phone, whether it destroys. */
export interface AskWords {
  readonly yes: string;
  readonly no?: string;
  readonly danger?: boolean;
}

/** A plain layout's pane: the tabs and the controls in a row of this height (the pane's header names the mod). */
const PANE_TABS = 32;

/** The top bar's height: nocturne's 36, the shared title bar's in a plain window, the tabs row in a plain pane. */
export const headHeight = (v: GitHub): number => (dithered() ? 36 : titleShown(inPane(v)) ? TITLE_BAR : PANE_TABS);

/** The top bar in a plain layout (docs/plain-look.md): the shared title bar with the repo, a fork's
 *  way across, the branch as a tag, the tabs, how fresh it is and the controls as line icons; in a
 *  pane (whose header names the mod) the tabs and the controls alone. */
function plainHeader(v: GitHub, t: Theme, tabs: readonly Element[], status: Element): Element {
  const r = v.repo, pane = inPane(v);
  const where = r === null ? v.folder ?? "" : r.full;
  const parent = r?.parent ?? "", child = r?.child ?? "", branch = r?.branch ?? "";
  const tabRow = h_flex().flex_none().gap(2).children(tabs);

  const controls = [
    div().flex_1(),
    div().flex_none().child(status),
    chip(t, "gh-refresh", glyph("↻", "refresh-cw"), false, (cx) => v.refresh(cx, true)),
    h_flex().id("gh-move-tip").flex_none().tooltip(pane ? "Out to a window · ctrl-t" : "Into a pane · ctrl-t")
      .child(chip(t, "gh-move", glyph(pane ? "⧉" : "◧", pane ? "app-window" : "panel-left"), false, (cx) => move(v, cx))),
    ...(v.overlay === null ? [] : [chip(t, "gh-close", glyph("✕", "x"), false, () => v.closeWindow())]),
  ];

  if (!titleShown(pane)) {
    return h_flex().id("gh-head").relative().h(PANE_TABS).flex_none().overflow_hidden().px(8).gap(10).items_center().text_size(12.5)
      .border_b(1).border_color(t.border).child(tabRow).children(controls);
  }

  const fork = parent === "" ? h_flex().gap(4).items_center().child(glyph("‹", "arrow-left")).child(child) : `fork of ${parent}`;

  const parts = [
    div().flex_shrink(1).min_w(0).max_w(320).truncate().text_color(t.muted).child(where),
    ...(parent !== "" || child !== "" ? [chip(t, "gh-fork", fork, false, (cx) => v.switchFork(cx), t.dim)] : []),
    ...(branch === "" ? [] : [tag(t, div().flex_none().text_color(t.ansi5).child(branch))]),
    tabRow,
    ...controls,
  ];

  return titleBar(t, { id: "gh-head", art: "moon-6", plain: "git-pull-request", title: "GitHub" }, parts);
}

/** The window's top bar: the moon, the repo (a fork's way across), the branch, the tabs, how fresh it is, ↻ and ✕. */
export function header(v: GitHub, t: Theme): Element {
  const live = v.state === "ready" && v.shown().interval() < 10000;
  const runningRuns = Arr.filter(v.actions.runs ?? [], (r) => r.status === "in_progress").length;
  const where = v.repo === null ? v.folder ?? "" : v.repo.full;
  const prs = v.prs.list?.length ?? 0;

  const compact = v.size.width < NARROW;

  const tabs = Arr.map(TABS, ([id, label], i) => chip(t, `tab-${id}`,
    h_flex().gap(6).items_center()
      .child(div().text_color(v.tab === id ? t.accent : t.dim).child(String(i + 1)))
      .when(!compact || v.tab === id, (el) => el.child(div().child(label)))
      .when(id === "actions" && runningRuns > 0, (el) => el.child(pip(t, "working", 6)))
      .when(id === "prs" && prs > 0, (el) => el.child(div().text_color(t.dim).child(String(prs)))),
    v.tab === id, (cx) => v.setTab(id, cx)));

  const said = v.readWord();

  const word = (tone: "working" | "failed" | "done", color: Color, text: string, breathe = false) => h_flex().gap(5).items_center()
    .child(breathe ? div().loop("opacity", { from: 0.35, to: 1, period: 1100 }).child(pip(t, tone, 6)) : pip(t, tone, 6))
    .child(div().text_color(color).truncate().max_w(260).child(text));

  // Quiet: what's shown is never taken away; the bar only says how old it is.
  const status = v.busy && v.loud ? word("working", t.dim, said === "" ? "updating…" : `updating… · ${Str.replace(/^updated /, "")(said)}`, true)
    : v.stale !== "" ? word("failed", t.dim, said === "" ? "couldn't update" : `couldn't update · ${said}`)
    : live ? word("working", t.working, "live")
    : said === "" ? div() : word("done", t.dim, said);

  if (!dithered()) return plainHeader(v, t, tabs, status);

  const r = v.repo;
  const parent = r?.parent ?? "", child = r?.child ?? "";

  // The bar is where the window drags from: presses on it aren't stopped.
  // Where the window's ✕ is, the move: ◧ into a pane, or from a pane ⧉ out to a window (place.ts).
  const pane = inPane(v);

  const moveChip = h_flex().id("gh-move-tip").relative().flex_none().tooltip(pane ? "Out to a window · ctrl-t" : "Into a pane · ctrl-t")
    .child(chip(t, "gh-move", pane ? "⧉" : "◧", false, (cx) => move(v, cx)));

  return h_flex().id("gh-head").relative().h(36).flex_none().overflow_hidden().pl(12).pr(6).gap(10).items_center().text_size(11)
    .child(div().absolute().inset_0().opacity(0.5).child(dither(edge(t), 2)))
    .child(div().absolute().left(0).right(0).bottom(0).h(2).child(dither(t.muted, 1)))
    // A firefly drifts along the bar while something runs.
    .when(live, (el) => el.child(svg(`${ART}/wings.svg`).absolute().top(4).size(10).text_color(t.working)
      .loop("left", { from: 140, to: Math.max(300, v.size.width - 260), period: 9000 })
      .loop("opacity", { from: 0.3, to: 1, period: 800 })))
    .child(h_flex().relative().flex_none().gap(8).items_center()
      .child(svg(`${ART}/moon-6.svg`).size(16).text_color(t.foreground))
      .child(div().text_color(t.foreground).child("GITHUB")))
    .child(div().relative().flex_shrink(1).min_w(0).max_w(320).truncate().text_color(t.muted).child(where))
    .when(Boolean(r?.parent || r?.child), (el) => el.child(chip(t, "gh-fork",
      parent === "" ? `‹ ${child}` : `fork of ${parent}`, false, (cx) => v.switchFork(cx), t.dim)))
    .when(Boolean(r?.branch), (el) => el.child(div().relative().flex_none().text_color(t.ansi5).child(r?.branch ?? "")))
    .child(h_flex().relative().flex_none().gap(2).children(tabs))
    .child(div().flex_1())
    .child(div().relative().flex_none().child(status))
    .child(chip(t, "gh-refresh", "↻", false, (cx) => v.refresh(cx, true)))
    .child(moveChip)
    .when(Boolean(v.overlay), (el) => el.child(chip(t, "gh-close", "✕", false, () => v.closeWindow())));
}

/** The window's own keys as ? lists them (the tab's come from its help()). */
export function windowHelp(v: GitHub): Hint[] {
  const fork = v.tab === "projects" ? "F" : "p F";
  const parent = v.repo?.parent ?? "", child = v.repo?.child ?? "";
  const forkRow: Hint[] = parent !== "" ? [[fork, `the parent, ${parent}`]] : child !== "" ? [[fork, `back to the fork, ${child}`]] : [];

  return [["1 2 3 [ ]", "pull requests / actions / projects"], ["r", "read again now"], ...forkRow, inPane(v) ? ["q", "close the pane (from the top)"] : ["esc q", "close (from the top)"], ["ctrl-t", inPane(v) ? "out to a window" : "into a pane"], ["?", "keys"]];
}

/** ?: every key of the tab and the window (keyhelp.ts). */
export function helpPanel(v: GitHub, t: Theme): Element {
  const all = windowHelp(v);
  const tab = TAB_HELP[v.tab]();
  const name = TAB_NAME[v.tab];

  return keysView(t, {
    id: "gh-help", title: `GitHub · ${name}`, list: [{ title: name, keys: tab }, { title: "window", keys: all }], close: () => {
      v.help = false;
    },
  });
}

/** Each tab's keys, for ?. */
const TAB_HELP = { prs: () => Prs.help(), actions: () => Actions.help(), projects: () => Projects.help() } as const satisfies { readonly [K in TabId]: () => ReturnType<typeof Prs.help> };

/** A picker row's height: two lines when it has a second. */
const rowHeight = (r: PickRow): number => (r.sub === undefined || r.sub === "" ? 24 : 34);

/** The picker (L's links, a right-click menu) over the body, its cursor kept in view. */
export function pickerPanel(v: GitHub, t: Theme): Element {
  const p = v.picker;

  if (p === null) return div();

  // The cursor stays in view in a long list (the box's first child is the title).
  if (p.shownAt !== p.at) {
    p.shownAt = p.at;
    v.pickerScroll.scroll_to_item(p.at + 1);
  }

  const rows = Arr.map(p.rows, (r, i) => h_flex().id(`pick-${i}`).relative().h(rowHeight(r)).flex_none().px(10).gap(10).items_center().cursor_pointer()
    .hover((s) => s.bg(hoverTone(t)))
    .when(i === p.at, (el) => lit(t, el, true))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      v.picker = null;
      r.go(cx);
      cx.notify();
    })
    .child(div().relative().w(14).flex_none().text_color(i === p.at ? t.accent : t.dim).child(i < 9 ? String(i + 1) : ""))
    .child(v_flex().relative().flex_1().min_w(0)
      .child(div().truncate().text_color(i === p.at ? t.foreground : t.muted).child(r.label))
      .when(Boolean(r.sub), (el) => el.child(div().truncate().text_size(10).text_color(t.dim).child(r.sub ?? "")))));

  // A right-click's at the press, a key's beside the row or card it was opened for (flipped near
  // the body's edges: menu-place.ts), narrower; else in the middle.
  const near = p.near ?? null;
  const w = near === null ? 560 : 380;
  const h = Math.min(420, 14 + 8 + Arr.reduce(p.rows, 0, (n, r) => n + rowHeight(r)));
  const b = v.bodyBox;
  const at = near !== null && b !== null ? placeMenu({ width: w, height: h }, { width: unzoom(b.w), height: unzoom(b.h) }, near) : null;
  const layer = div().id("gh-picker").absolute().inset_0().text_size(12);

  return (at === null ? layer.flex().items_center().justify_center() : layer)
    .on_mouse_down("left", (_e, cx) => {
      cx.stop_propagation();
      v.picker = null;
      cx.notify();
    })
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      v.picker = null;
      cx.notify();
    })
    .child(veil("gh-picker-scrim"))
    .child(menuBox(t, v_flex().id("gh-picker-box").when(at !== null, (el) => el.absolute().left(at?.x ?? 0).top(at?.y ?? 0)).w(w).max_h(420)).py(4).overflow_y_scroll().track_scroll(v.pickerScroll)
      .on_mouse_down("left", stop)
      .child(div().px(10).pb(4).text_size(10).text_color(t.muted).child(p.title))
      .children(rows));
}

/** A yes / no asked in the bar. */
export function confirmBar(v: GitHub, t: Theme, c: Confirm): Element {
  return h_flex().id("gh-confirm").relative().h(30).flex_none().px(12).gap(12).items_center().text_size(12)
    .child(dither(`${t.ansi3}44`, 1))
    .child(div().relative().flex_1().min_w(0).truncate().text_color(t.foreground).child(c.text))
    .child(chip(t, "gh-yes", "y  yes", false, (cx) => {
      v.confirm = null;
      c.go(cx);
    }, t.ansi3))
    .child(chip(t, "gh-no", "esc  no", false, () => {
      v.confirm = null;
    }));
}
