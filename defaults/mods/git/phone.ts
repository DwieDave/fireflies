// The git window on a phone (concept A's git sheet, docs/touch-mods.md):
// the same window (main.ts: its state, reads and actions) drawn as a sheet
// for a finger. The head names the branch, ahead and behind; the chips are
// the window's tabs; the changes list groups Staged and Changes; a row
// taps into its lines (phone-staging.ts), holds for its menu (its keys' actions) and, on the
// changes list, swipes right to stage and left to discard (which asks);
// the commit field and buttons sit in the bar at the foot. Every key's
// action has a place (phone-acts.ts); popups are sheets (phone-popups.ts).
// The desktop never comes here: main.ts draws this only when phone().

import type { Color, Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, InputState, v_flex, h_flex } from "gpui-base";
import { theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Clock, Option, String as Str } from "effect";
import { actionBar, barButton, chipRow, density, field, groupHead, heldMenu, hintLine, phone, pressRoot, pressable, sheetHead, slideUnder, touchRow } from "@fireflies/look";
import type { Density, HeldItem, RowSpec } from "@fireflies/look";
import { Presses } from "@fireflies/menu-place";
import type { Action, Binding, ListContext } from "./keys.ts";
import { lookup } from "./keys.ts";
import { git, MSG_COMMIT } from "./acting.ts";
import { statusFileOf } from "./items.ts";
import type { StatusFile } from "./parse.ts";
import { empty, unzoomSize } from "./draw.ts";
import { mainPanel } from "./main-view.ts";
import { loadMain } from "./content.ts";
import { runtime } from "./fx.ts";
import { isTabbed } from "./state.ts";
import { BAR_ACTS, PHONE_TABS, holdActions, moreActions } from "./phone-acts.ts";
import { stagingSheet } from "./phone-staging.ts";
import { startStaging } from "./staging.ts";
import { listRow, nameAndDir } from "./phone-rows.ts";
import { phonePopup } from "./phone-popups.ts";
import type { default as GitView } from "./main.ts";

/** A menu the phone opened (a hold, ⋯): its first line, its entries. */
export interface Held {
  readonly title: string;
  readonly items: readonly HeldItem[];
}

/** What the phone's sheet keeps beside the window's state. */
export class Touch {
  readonly presses = new Presses<Context>();
  held: Held | null = null;
  /** The commit message in the bar (made by touchInit: the app makes no input state during a draw). */
  message: InputState | null = null;
}

/** What the sheet keeps that a view may make only outside a draw (its init), on a phone: the commit message's field. */
export function touchInit(v: GitView): void {
  if (phone()) v.touch.message ??= InputState.new({ placeholder: "commit message" });
}

/** The actions of `bs` as a held menu's entries, run as a key would run them. */
export function heldItems(v: GitView, bs: readonly Binding[]): HeldItem[] {
  return Arr.map(bs, (b) => ({ id: `gp-act-${b.action}`, label: b.label, danger: b.flags.has("danger"), go: (cx: Context) => v.run(b.action, cx) }));
}

/** Opens a held menu. */
export function hold(v: GitView, title: string, items: readonly HeldItem[]): void {
  v.touch.held = { title: Str.slice(0, 60)(title), items };
}

/** Row `i` of `ctx` the selected one, the main view following it (a tap, a hold). */
export function pick(v: GitView, ctx: ListContext, i: number): void {
  v.focus = "side";
  v.staging = null;
  v.sel[ctx] = i;
  loadMain(v);
}

/** The Files row of `path` selected (its folders opened in the tree): false when it isn't listed. */
function pickFile(v: GitView, path: string): boolean {
  const parts = Str.split(path, "/");

  for (let n = 1; n < parts.length; n++) v.collapsed.delete(Arr.join(parts.slice(0, n), "/"));

  return Option.match(Arr.findFirstIndex(v.items("files"), (x) => statusFileOf(x)?.path === path), {
    onNone: () => false,
    onSome: (i) => {
      pick(v, "files", i);

      return true;
    },
  });
}

/** A changed file's letter and its tone (concept A: A green, M yellow, D red). */
function letterOf(t: Theme, f: StatusFile, staged: boolean): readonly [string, Color] {
  if (f.conflict) return ["!", t.blocked];

  const l = staged ? f.x : f.untracked ? "?" : f.y;
  const tone = l === "A" || l === "?" ? t.done : l === "D" ? t.blocked : l === "M" || l === "R" ? t.working : t.muted;

  return [l, tone];
}

/** A file's paths git takes: a rename's old one too. */
const pathsOf = (f: StatusFile): readonly string[] => (f.from === null ? [f.path] : [f.path, f.from]);

/** One changed file, in the Staged group or the Changes one: tap opens its diff, hold its menu, swipes stage, unstage, discard. */
function fileRow(v: GitView, t: Theme, d: Density, f: StatusFile, staged: boolean): Element {
  const id = `gp-${staged ? "staged" : "change"}-${f.path}`;
  const [letter, tone] = letterOf(t, f, staged);
  const [name, dir] = nameAndDir(f.path);
  const presses = v.touch.presses;
  const slide = presses.offset(id);
  const right = staged ? null : { label: "stage ✓", color: t.done };
  const left = staged ? { label: "unstage", color: t.working } : { label: "discard…", color: t.blocked };

  const spec: RowSpec = {
    id, mark: letter, markColor: tone, title: name, sub: dir,
    trail: f.untracked ? "new" : null, trailColor: t.done, slide, under: slideUnder(t, d, slide, right, left, presses.ready(id)),
  };

  return pressable(touchRow(t, d, spec), presses, id, {
    // A Staged row opens its staged side; a Changes row its unstaged one (git's stage-lines).
    tap: (cx) => { if (pickFile(v, f.path)) { if (staged) startStaging(v, f, "staged"); else v.run("stage-lines", cx); } },
    hold: () => { if (pickFile(v, f.path)) hold(v, f.path, heldItems(v, holdActions("files"))); },
    swipe: (way, cx) => {
      if (staged) {
        if (way === "left") git(v, "Unstage", ["reset", "-q", "--", ...pathsOf(f)]);
      } else if (way === "right") git(v, "Stage", ["add", "-A", "--", ...pathsOf(f)]);
      else if (pickFile(v, f.path)) v.run("discard-menu", cx);
    },
  });
}

/** The changes list: Staged, then Changes (a file half staged is in both), each with its one action. */
function changesList(v: GitView, t: Theme, d: Density): Element[] {
  const files = v.data.status?.files ?? [];
  const staged = Arr.filter(files, (f) => f.staged);
  const changed = Arr.filter(files, (f) => f.unstaged || f.untracked);

  if (!Arr.isReadonlyArrayNonEmpty(files)) return [div().h(240).child(empty(t, "Nothing changed: the work tree is clean", null, { moon: 6 }))];

  const group = (label: string, list: readonly StatusFile[], act: { readonly id: string; readonly label: string; readonly go: (cx: Context) => void }, isStaged: boolean): Element[] =>
    (Arr.isReadonlyArrayNonEmpty(list) ? [groupHead(t, d, `${label} · ${list.length}`, act), ...Arr.map(list, (f) => fileRow(v, t, d, f, isStaged))] : []);

  return [
    ...group("staged", staged, { id: "gp-unstage-all", label: "unstage all", go: () => git(v, "Unstage all", ["reset", "-q"]) }, true),
    ...group("changes", changed, { id: "gp-stage-all", label: "stage all", go: () => git(v, "Stage all", ["add", "-A"]) }, false),
    hintLine(t, d, "swipe right: stage · left: discard (asks) · tap: the diff · hold: more"),
  ];
}

/** Any other list: its rows (phone-rows.ts); a tap does what enter does there, a hold opens the row's menu. */
function plainList(v: GitView, t: Theme, d: Density, ctx: ListContext): Element[] {
  const rows = v.items(ctx);

  if (!Arr.isReadonlyArrayNonEmpty(rows)) return [div().h(240).child(empty(t, "Nothing here", null, { moon: 6 }))];

  const enter = lookup(ctx, "enter");
  const sel = v.sel[ctx] ?? 0;

  return [
    ...Arr.map(rows, (x, i) => {
      const id = `gp-${ctx}-${i}`;

      return pressable(touchRow(t, d, { ...listRow(v, t, x), id, lit: v.range?.ctx === ctx ? (i - v.range.anchor) * (i - sel) <= 0 : false }), v.touch.presses, id, {
        tap: (cx) => {
          pick(v, ctx, i);

          if (enter !== null && v.range?.ctx !== ctx) v.run(enter.action, cx);
        },
        hold: () => {
          pick(v, ctx, i);
          hold(v, listRow(v, t, x).titleText, heldItems(v, holdActions(ctx)));
        },
      });
    }),
    hintLine(t, d, enter === null ? "hold a row: its actions" : `tap: ${Str.toLowerCase(enter.label)} · hold: more`),
  ];
}

/** The changes list's bar: the commit message, then amend and commit (or push what's ahead). */
function commitBar(v: GitView, t: Theme, d: Density): Element[] {
  const files = v.data.status?.files ?? [];
  const staged = Arr.filter(files, (f) => f.staged).length;
  const ahead = v.data.status?.ahead ?? 0;
  const input = v.touch.message;
  const message = input === null ? "" : Str.trim(input.value());

  const commit = (cx: Context) => {
    git(v, "Commit", [], { env: { NOCTURNE_GIT_MSG: message }, shell: MSG_COMMIT(""), shown: "git commit -m <message>" });
    input?.set_value("");
    cx.notify();
  };

  const main = staged === 0 && ahead > 0
    ? barButton(t, d, { id: "gp-push", label: `push ↑${ahead}`, solid: true, grow: 2, go: (cx) => v.run("push", cx) })
    : barButton(t, d, { id: "gp-commit", label: `commit ${staged}`, solid: true, grow: 2, off: staged === 0 || Str.isEmpty(message), go: commit });

  const buttons = h_flex().gap(10).child(barButton(t, d, { id: "gp-amend", label: "amend", grow: 1, go: (cx) => v.run("amend", cx) })).child(main);

  return input === null ? [buttons] : [field(t, d, "gp-message", Input.new(input).w_full().text_size(d.text).text_color(t.foreground)), buttons];
}

/** A list's or the diff's bar: its acts as buttons (BAR_ACTS), the destructive one in red. */
function actsBar(v: GitView, t: Theme, d: Density, ctx: ListContext | "staging" | "main"): Element[] {
  const acts = BAR_ACTS.get(ctx) ?? [];

  if (!Arr.isReadonlyArrayNonEmpty(acts)) return [];

  const button = (a: Action, i: number) => {
    const b = Arr.findFirst([...holdActions(ctx), ...moreActions(), ...holdActions("files")], (x) => x.action === a);
    const label = Option.match(b, { onNone: () => a, onSome: (x) => Str.toLowerCase(x.label) });

    return barButton(t, d, { id: `gp-bar-${a}`, label, grow: 1, solid: i === acts.length - 1, danger: Option.exists(b, (x) => x.flags.has("danger")) && i !== acts.length - 1, go: (cx) => v.run(a, cx) });
  };

  return [h_flex().gap(10).children(Arr.map(acts, button))];
}

/** The sheet's head: the branch (or what a drill-in shows), where, ahead and behind; ‹ out of a drill-in; ⋯ the window's actions. */
function head(v: GitView, t: Theme, d: Density, diff: boolean): Element {
  const s = v.data.status;
  const sub = v.sub();
  const where = `${v.on ?? "this computer"} · ${Option.getOrElse(Arr.last(Str.split(v.folder ?? "", "/")), () => "")}`;
  const title = diff ? v.main?.title ?? v.itemPath() ?? "diff" : sub?.title ?? s?.head ?? "detached";
  const back = diff || sub !== null ? (cx: Context) => v.run("back", cx) : null;
  const ctx = v.staging !== null ? "staging" : "main";

  return sheetHead(t, d, {
    id: "gp-head", title, art: "moon-6", plain: "git-branch", back,
    sub: diff ? null : `${where} · ↑${s?.ahead ?? 0} ↓${s?.behind ?? 0}`,
    more: () => hold(v, diff ? title : "git", heldItems(v, diff ? holdActions(ctx) : moreActions())),
  });
}

/** The chips: the window's tabs, the shown one lit; changes counts its files. */
function chips(v: GitView, t: Theme, d: Density): Element {
  const n = v.data.status?.files.length ?? 0;

  return chipRow(t, d, "gp-tabs", Arr.map(PHONE_TABS, (x) => ({
    id: `gp-tab-${x.id}`, label: x.id === "changes" && n > 0 ? `changes ${n}` : x.label,
    on: v.panel === x.panel && (x.tab === null || (isTabbed(x.panel) && v.tabOf[x.panel] === x.tab)),
    go: () => {
      v.setPanel(x.panel);

      if (x.tab !== null) v.setTab(x.tab);

      v.saveState();
    },
  })));
}

/** The whole sheet: head, chips, the list or the diff, the bar; a popup or a held menu over it. */
export function phoneWindow(v: GitView): Element {
  const t = theme();
  const d = density();

  v.nowS = runtime.now(Clock.currentTimeMillis) / 1000;

  const root = pressRoot(v_flex().id("git-phone").relative().size_full().bg(t.background), v.touch.presses)
    .on_key_down((e, cx) => v.key(e, cx))
    .on_size_change((drawn, cx) => {
      const size = unzoomSize(drawn);

      if (Math.abs(size.width - v.size.width) > 1 || Math.abs(size.height - v.size.height) > 1) {
        v.size = size;
        cx.notify();
      }
    });

  const sheet = v.state === "ready" ? ready(v, t, d) : [div().flex_1().child(empty(t, v.state === "loading" ? "Reading the repo…" : "Not a git repository", v.state === "loading" ? null : v.openError ?? v.folder, { moon: 3 }))];
  const handle = v.handle;
  const drawn = (handle === null ? root : root.track_focus(handle)).children(sheet);
  const over = v.popups.open ? phonePopup(v, t, d) : v.touch.held === null ? null : heldMenu(t, d, { id: "gp-held", title: v.touch.held.title, items: v.touch.held.items, close: () => { v.touch.held = null; } }, v.size);

  return over === null ? drawn : drawn.child(over);
}

/** The sheet of a read repo: the list (or the diff a tap opened) and its bar. */
function ready(v: GitView, t: Theme, d: Density): Element[] {
  const diff = v.focus === "main" || v.staging !== null;
  const ctx = v.ctxOf(v.panel);

  if (v.staging !== null) return stagingSheet(v, t, d, v.staging, (title, acts) => hold(v, title, heldItems(v, acts)));

  if (diff) {
    return [head(v, t, d, true), div().id("gp-diff").relative().flex_1().min_h(0).child(mainPanel(v, t)), actionBar(t, d, "gp-bar", actsBar(v, t, d, v.staging === null ? "main" : "staging"))];
  }

  const list = ctx === "files" ? changesList(v, t, d) : plainList(v, t, d, ctx);
  const bar = ctx === "files" ? commitBar(v, t, d) : actsBar(v, t, d, ctx);

  return [
    head(v, t, d, false),
    chips(v, t, d),
    v_flex().id("gp-list").flex_1().min_h(0).overflow_y_scroll().children(list),
    ...(Arr.isReadonlyArrayNonEmpty(bar) ? [actionBar(t, d, "gp-bar", bar)] : []),
  ];
}
