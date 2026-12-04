// A changed file's lines on a phone (docs/touch-mods.md, decision 11): the
// staging view a tap on a changes row opens, drawn for a finger. The head
// names the file and the side shown; the side chips switch between the
// unstaged and staged changes when the file has both; the diff's lines fill
// the sheet without the desktop's frame (its title and its keys' line); a
// line under them says what is picked; the bar's buttons say what they do
// on this side: discard, by line / by hunk, stage (the unstaged side) or
// by line / by hunk, unstage (the staged side). A tap on a line picks it, or
// its hunk in hunk mode, which a phone starts in (a hunk is a finger's size;
// a line is 18 high). The rest of the staging keys are in ⋯.
// The desktop never comes here: phone.ts draws this only when phone().

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { settings } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import { actionBar, barButton, chipRow, hintLine, sheetHead } from "@fireflies/look";
import type { Density } from "@fireflies/look";
import type { Action, Binding } from "./keys.ts";
import type { Staging } from "./state.ts";
import { diffLine } from "./draw.ts";
import { mainList } from "./main-view.ts";
import { pickedKeys, switchSide } from "./staging.ts";
import { BAR_ACTS, holdActions } from "./phone-acts.ts";
import type { default as GitView } from "./main.ts";

/** A button of the staging bar: the act, its words for this side, its tone. */
export interface StagingAct {
  readonly action: Action;
  readonly label: string;
  readonly danger: boolean;
  readonly solid: boolean;
}

/** The bar's buttons on `s`'s side, each saying what it does there (the key table's labels name both sides). */
export function stagingActs(s: Pick<Staging, "side" | "hunkMode">): readonly StagingAct[] {
  const by: StagingAct = { action: "hunk-mode", label: s.hunkMode ? "by line" : "by hunk", danger: false, solid: false };

  return s.side === "staged"
    ? [by, { action: "stage-pick", label: "unstage", danger: false, solid: true }]
    : [{ action: "discard-pick", label: "discard", danger: true, solid: false }, by, { action: "stage-pick", label: "stage", danger: false, solid: true }];
}

/** What the bar acts on, in words: the picked hunk or lines, and how a finger picks. */
export function pickedWords(s: Pick<Staging, "hunkMode" | "rows" | "cur">, picked: number, hunks: number): string {
  const lines = `${picked} line${picked === 1 ? "" : "s"}`;

  if (picked === 0) return s.hunkMode ? "tap a changed line to pick its hunk" : "tap a changed line to pick it";

  if (s.hunkMode) return `hunk ${(s.rows[s.cur]?.hunk ?? 0) + 1} of ${hunks} picked: ${lines} · tap a line for another`;

  return `${lines} picked · tap a line for another`;
}

/** The head's ⋯ on the staging view: its keys' acts the bar and the chips don't draw. */
export function stagingMore(): readonly Action[] {
  const bar = BAR_ACTS.get("staging") ?? [];

  return Arr.map(Arr.filter(holdActions("staging"), (b) => !bar.includes(b.action)), (b) => b.action);
}

/** The staging view's sheet: head, the side chips, the lines, what's picked, the bar; `openMore` opens ⋯'s menu. */
export function stagingSheet(v: GitView, t: Theme, d: Density, s: Staging, openMore: (title: string, acts: readonly Binding[]) => void): Element[] {
  const name = Option.getOrElse(Arr.last(Str.split(s.file.path, "/")), () => s.file.path);
  const more = Arr.filter(holdActions("staging"), (b) => stagingMore().includes(b.action));

  const head = sheetHead(t, d, {
    id: "gp-head", title: name, art: "moon-6", plain: "git-branch",
    sub: `${s.side} · ${s.file.path}`,
    back: (cx: Context) => v.run("back", cx),
    more: () => openMore(name, more),
  });

  const other = s.other;
  const side = (x: "unstaged" | "staged") => ({ id: `gp-side-${x}`, label: x, on: s.side === x, go: () => { if (s.side !== x) switchSide(v); } });
  const chips = other === null ? [] : [chipRow(t, d, "gp-sides", [side("unstaged"), side("staged")])];

  const code = settings().font_family || "JetBrains Mono";
  const keys = pickedKeys(v);
  const active = !v.popups.open;
  const lines = mainList(v, t, "main-diff", s.rows, (r, i) => diffLine(t, r, { code, compact: true, pick: r.kind !== "@" && keys.has(`${r.hunk}:${r.line}`), cursor: i === s.cur, active, path: s.file.path }), { follow: s.cur, key: "staging" });

  const acts = Arr.map(stagingActs(s), (a) => barButton(t, d, { id: `gp-bar-${a.action}`, label: a.label, grow: 1, solid: a.solid, danger: a.danger, go: (cx) => v.run(a.action, cx) }));

  return [
    head,
    ...chips,
    div().id("gp-diff").relative().flex_1().min_h(0).child(lines),
    hintLine(t, d, pickedWords(s, keys.size, s.diff?.hunks.length ?? 0)),
    actionBar(t, d, "gp-bar", [h_flex().gap(10).children(acts)]),
  ];
}
