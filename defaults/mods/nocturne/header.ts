// A pane's header: name and folder, then a dithered band that fills the
// rest; the band turns moonfly blue on the pane with the keyboard. Hover
// shows text size (− / +, the % resets), float, split, even out (▦, with
// more than one pane: equalize.ts), gridify (with more than two:
// gridify.ts), park (pane.park, while another pane stays in place), zoom
// and close; a middle click on the bar closes the pane as close does (its
// asks stay; not on a button); a
// right-click opens the pane's menu (menu.ts: rename, split, zoom, move to
// another tab or a new one, close). Props from the app: { pane, terminal }.
// A terminal pane goes by the name a person gave it (kit.ts givenName), else
// its agent's or program's; double-click the name, or the menu's "Rename",
// to name it in place (enter: keep, esc: leave it, empty: the default back).
// A lazygit pane (lazygit.ts) gets its own: a git mark, the branch, and a
// band that fades out in steps toward ahead/behind and the changed files.
//
// Narrow panes give way in order, never overlapping: the folder shrinks
// first and goes under FOLDER_MIN px; the status word goes under WORD_MIN
// (the winged mark's colour still says it); the hover buttons fold into ⋯ (the pane menu):
// all of them from FULL_MIN, zoom, ⋯ and close from SOME_MIN, ⋯ alone
// below. Close is always the rightmost, ⋯ right before it. The name and the
// mark (winged for an agent) stay.
//
// Keys: the tab strip's cursor (tabs.ts, nav.ts) walks the focused pane's
// header as its second row: the name (rename), every button here (the
// header shows them all while the cursor is in it, the one under it in a
// blue ring), ⋯ and close; it says where through shared(nav.ts CURSOR).

import { div, svg } from "gpui-kit";
import type { Context, Element, MouseButtonEvent, Size, AsyncContext } from "gpui-kit";
import type { Props } from "gpui-shell";
import { h_flex, InputState } from "gpui-base";
import { panes, spaces, props, run, theme, home, keys } from "herdr";
import type { PaneInfo, Status, Theme } from "herdr";
import { NAME_PANE, openMenu } from "./menu.ts";
import { statusMark } from "./winged.ts";
import { ART, LOGO, dither, dropBelow, WORD, givenName, nameTerminal, navRing } from "./kit.ts";
import { CURSOR_KEY } from "./nav.ts";
import { field } from "./inline.ts";
import { isLazygit, gitState } from "./lazygit.ts";
import type { GitState } from "./lazygit.ts";
import { openEqualize } from "./equalize.ts";
import { launchers, launcherIcon } from "./launchers.ts";
import { edge } from "@fireflies/tones";
import { Array as Arr, Option, String as Str, Schema } from "effect";
import { sharedKey } from "@fireflies/kit";
import { readNow, writeNow } from "./draw.ts";
import { titlesKey } from "./schemas.ts";
import type { Fx } from "./fx.ts";
import { attach, nowMs } from "./fx.ts";

/** A pane as a header draws it: a pane (panes()), or a pane-less terminal (peek.ts). */
export interface HeaderPane {
  readonly pane: string | null;
  readonly terminal: string | null;
  readonly focused: boolean;
  readonly title: string;
  /** The name `pane.rename` gave the pane, or null. */
  readonly name?: string | null | undefined;
  readonly cwd?: string | null | undefined;
  readonly branch?: string | null | undefined;
  readonly status?: Status | null | undefined;
  readonly program?: { readonly key: string; readonly name?: string; readonly agent?: boolean; readonly shell?: boolean } | undefined;
  readonly mod?: string | undefined;
  readonly props?: unknown;
  readonly tab?: string;
}

// Mod panes: their name and mark (a workspace-chrome icon's name, or an svg path).
const MODS: ReadonlyMap<string, readonly [string, string]> = new Map([
  ["agent-graph", ["Agents", "layers"]], ["browser", ["Web", "monitor"]],
  ["diff", ["Diff", "git-compare"]], ["git", ["Git", "git-compare"]], ["file-tree", ["Files", "files"]],
  ["usage", ["Usage", "clock"]], ["pip", ["Picture in picture", "monitor"]],
  ["markdown", ["Markdown", "file-text"]], ["preview", ["Preview", "eye"]],
  ["editor", ["Editor", "file-text"]],
  ["nocturne", ["Worktrees", "git-branch"]],
  ["databases", ["Databases", `${ART}/database.svg`]],
]);

/** A mod pane's name and mark ([name, icon]): Nocturne's own (MODS), else
 *  what an optional mod's launcher declares in its mod.json (launchers.ts:
 *  its title and icon), else null (the bare mod name and the terminal mark). */
export function modLook(mod: string | null | undefined): readonly [string, string] | null {
  if (mod == null || mod === "") return null;

  const own = MODS.get(mod);

  if (own != null) return own;

  const l = Option.getOrUndefined(Arr.findFirst(launchers(), (x) => x.mod === mod));

  return l != null ? [l.title, launcherIcon(l)] : null;
}

/** An icon as panels name it (a workspace-chrome name, or an svg path) as svg() takes it. */
export const iconPath = (icon: string): string => (Str.includes("/")(icon) ? icon : `mods/workspace-chrome/${icon}.svg`);

// Header widths (px) at which parts give way.
const FOLDER_MIN = 260;
const WORD_MIN = 240;
const FULL_MIN = 380;
const SOME_MIN = 200;

/** "⌘⇧M" for the key bound to a command, if any. */
function keyLabel(action: string): string {
  const k = Option.getOrUndefined(Arr.findFirst(keys(), (b) => b.section === "global" && b.action === action))?.keys;

  if (k == null || k === "") return "";

  return Str.toUpperCase(Str.replace(/ctrl-/g, "⌃")(Str.replace(/alt-/g, "⌥")(Str.replace(/shift-/g, "⇧")(Str.replace(/cmd-/g, "⌘")(k)))));
}

/** Parking needs another pane left in place (as the pane menu's "Park pane"). */
export function parkable(p: PaneInfo, all: readonly PaneInfo[] = panes()): boolean {
  return !p.parked && Arr.filter(all, (x) => x.tab === p.tab && !x.parked).length > 1;
}

// Terminal programs with a fitting chrome icon; any other terminal gets "terminal".
const PROGRAMS: ReadonlyMap<string, string> = new Map([["nvim", "file-text"], ["vim", "file-text"], ["hx", "file-text"], ["htop", "server"], ["btop", "server"]]);

/** The pane's mark: an agent's dithered logo, else its mod's or program's icon. */
export function mark(t: Theme, p: HeaderPane): Element {
  const color = p.focused ? t.accent : t.dim;

  return svg(markPath(p)).size(11).flex_none().text_color(color);
}

/** What a mark is drawn from: a mod, a program. */
type Marked = Pick<HeaderPane, "program" | "mod">;

/** The svg of a pane's mark (mark()): also a pinned pane's tile on the shelf (shelf.ts). */
export function markPath(p: Marked | null | undefined): string {
  const logo = LOGO.get(p?.program?.key ?? "");

  return logo != null && logo !== "" ? `${ART}/logo-${logo}.svg`
    : p?.program?.agent === true ? `${ART}/logo-agent.svg`
    : iconPath(modLook(p?.mod)?.[1] ?? PROGRAMS.get(p?.program?.key ?? "") ?? "terminal");
}

/** A mod pane's kind in a word ("web", "editor", "files", "databases"), null for a terminal. */
export const modKind = (p: Marked | null | undefined): string | null => (p?.mod != null && p?.mod !== "" ? (modLook(p.mod)?.[0] ?? p.mod).toLowerCase() : null);

/** What a pane is called: the name a person gave its terminal, else the pane
 *  (`pane.rename`), its mod's name, its agent's or shell's, its title, its program's. */
export function paneName(p: HeaderPane): string {
  return givenName(p.terminal) ?? (p.name != null && p.name !== "" ? p.name : null) ?? viewerName(p) ?? modLook(p.mod)?.[0] ?? (((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || (p.mod != null && p.mod !== "" ? p.mod : "shell"));
}

/** A viewer's props, as far as its name goes: its file or folder, and its slot. */
const ViewerPropsSchema = Schema.Struct({ path: Schema.optionalKey(Schema.String), slot: Schema.optionalKey(Schema.String) });

const isViewerProps = Schema.is(ViewerPropsSchema);

/** A file viewer (Markdown, preview) goes by the file it shows (it notes that by
 *  slot in shared `<mod>.titles`); a files pane of its own by its folder. */
const VIEWERS = new Set(["markdown", "preview", "editor", "file-tree"]);

function viewerName(p: HeaderPane): string | null {
  const pr = isViewerProps(p.props) ? p.props : {};

  if (p.mod == null || p.mod === "" || !VIEWERS.has(p.mod) || (p.mod === "file-tree" && (pr.path == null || pr.path === ""))) return null;

  const slot = pr.slot;

  return (slot && readNow(titlesKey(p.mod ?? ""), new Map()).get(slot)) || Str.split((pr.path ?? ""), "/").pop() || null;
}

const CHROME = (n: string) => `mods/workspace-chrome/${n}.svg`;

/** Where a middle press on a bar is kept until it's let go. */
export interface MiddleHeld {
  middle: boolean;
}

/** Stops a middle click here (a header's buttons: theirs is not the bar's). */
const keepMiddle = (el: Element): Element => el.on_mouse_down("middle", (_e, cx) => cx.stop_propagation()).on_mouse_up("middle", (_e, cx) => cx.stop_propagation());

/**
 * A middle click on `el` closes `pane` the way the header's close control
 * does (`pane.close` without `confirmed`, so every ask stays: a working agent,
 * a program in front of the shell, unsaved work). It closes on the release,
 * and only when the press was on `el` too (`held`): a slip can be dragged off
 * before letting go.
 */
export function middleCloses(el: Element, pane: string | null, held: MiddleHeld): Element {
  if (pane == null || pane === "") return el;

  return el
    .on_mouse_down("middle", (_e, cx) => {
      cx.stop_propagation();
      held.middle = true;
    })
    .on_mouse_down_out(() => {
      held.middle = false;
    })
    .on_mouse_up("middle", (_e, cx) => {
      cx.stop_propagation();

      if (!held.middle) return;

      held.middle = false;
      run("pane.close", { pane });
    });
}

/** The pane menu (menu.ts), as on a right-click (`centered`: from the keyboard; `press`: a click
 *  on the header's ⋯, which it hangs under). */
export function paneMenu(p: Pick<HeaderPane, "pane" | "terminal">, centered = false, press: MouseButtonEvent | null = null): void {
  const at = press != null ? dropBelow(press, 260) : null;

  // 260: its rows' names beside the longest keys ("Move right" by cmd-alt-shift-]).
  openMenu({ tab: "pane", target: { pane: p.pane, terminal: p.terminal } }, { width: 260, centered: centered && at == null, at });
}

/** The header's naming ask (menu.ts NAME_PANE): which terminal, and when. */
const NAME_ASK = sharedKey(NAME_PANE, Schema.NullOr(Schema.Struct({ terminal: Schema.String, at: Schema.Finite })));

/** Asks this pane's header to name its terminal in place (as the menu's Rename). */
export function renamePane(p: Pick<HeaderPane, "terminal"> | null | undefined): void {
  if (p?.terminal != null && p?.terminal !== "") writeNow(NAME_ASK, { terminal: p.terminal, at: nowMs() });
}

/** A header control: an icon or a text, its tooltip, what it does. */
export interface HeaderControl {
  readonly id: string;
  readonly icon?: string;
  readonly text?: string;
  readonly tip?: string;
  /** What a click (its press: where it hangs a menu from) or the strip's key does. */
  readonly go: (press?: MouseButtonEvent | null) => void;
}

/** A command's arguments for a header control. */
type ControlArgs = { pane: string; direction?: "right" | "down" };

/**
 * A pane's header controls, in the order drawn: { id, icon | text, tip?, go }.
 * The name (rename) leads when the pane has a terminal; ⋯ (the pane menu)
 * then close end it, close the rightmost.
 * The header draws the buttons from this; the tab strip's keyboard walks it.
 */
export function headerControls(p: PaneInfo | null | undefined, all: readonly PaneInfo[] = panes()): HeaderControl[] {
  if (p == null) return [];

  const pane = p.pane;
  const zoom = p.font_zoom ?? 1;
  const term = Boolean(p.terminal) && (p.mod == null || p.mod === "");
  const tab = Arr.filter(all, (x) => x.tab === p.tab);
  const c = (id: string, icon: string, command: string, args: ControlArgs | undefined, tip: string): HeaderControl => ({ id, icon, tip, go: () => run(command, args) });
  const park = keyLabel("pane.park");

  return [
    ...(p.terminal != null && p.terminal !== "" ? [{ id: "name", go: () => renamePane(p), tip: "Rename" }] : []),
    ...(term && zoom !== 1 ? [{ id: "fz", text: `${Math.round(zoom * 100)}%`, tip: "Text size back", go: () => run("pane.font_reset", { pane }) }] : []),
    ...(term ? [
      c("fs", CHROME("minus"), "pane.font_smaller", { pane }, "Smaller text"),
      c("fb", CHROME("plus"), "pane.font_bigger", { pane }, "Bigger text"),
      c("float", CHROME("square"), "pane.float", { pane }, "Float"),
    ] : []),
    c("split-right", "split-right", "pane.split", { direction: "right", pane }, "Split right"),
    c("split-down", "split-down", "pane.split", { direction: "down", pane }, "Split down"),
    ...(tab.length > 1 ? [{ id: "equalize", icon: "mods/equalize-panes/equalize.svg", tip: "Even out panes", go: () => openEqualize(pane) }] : []),
    ...(Arr.filter(tab, (x) => !x.parked).length > 2 ? [c("gridify", "mods/equalize-panes/grid.svg", "nocturne.gridify", undefined, "Gridify panes")] : []),
    ...(parkable(p, all) ? [c("park", CHROME("archive"), "pane.park", { pane }, `Park pane${park !== "" ? ` (${park})` : ""}`)] : []),
    c("zoom", p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }, p.zoomed ? "Unzoom" : "Zoom"),
    { id: "more", icon: `${ART}/more.svg`, tip: parkable(p, all) ? "More: split, even out, park, move, close" : "More: split, even out, move, close", go: (press) => paneMenu(p, true, press) },
    c("close", "close", "pane.close", { pane }, "Close"),
  ];
}

export function folder(cwd: string | null | undefined): string {
  if (cwd == null || cwd === "") return "";

  const h = home();

  return cwd === h ? "~" : Str.startsWith(h + "/")(cwd) ? "~" + Str.slice(h.length)(cwd) : cwd;
}

/** A header's props from the app: its pane (and terminal). */
const HeaderPropsSchema = Schema.Struct({ pane: Schema.optionalKey(Schema.String) });

const isHeaderProps = Schema.is(HeaderPropsSchema);

export default class Header {
  /** The copy's handle on the runtime (fx.ts): what this header runs ends with it. */
  fx: Fx | null = null;

  hovered = false;
  /** A middle press on the bar, until it's let go (middleCloses). */
  held: MiddleHeld = { middle: false };
  width = 1000; // the header's, as last drawn
  /** The press on a control, for its click (the ⋯ hangs its menu under it). */
  press: MouseButtonEvent | null = null;
  git: GitState | null = null;
  naming = false;
  nameInput: InputState | null = null;
  nameAsked: number | null = null;
  polling = false;

  init(_props: Props | undefined, cx: AsyncContext, fx: Fx = attach(cx)): void {
    this.fx = fx;
    this.hovered = false;
    this.width = 1000;
    this.git = null;
    this.naming = false;

    const input = InputState.new({ placeholder: "name" });

    this.nameInput = input;
    input.on("submit", (_e, later) => this.name(input.value(), later));
    // The pane menu (another copy of this mod) asks through shared(NAME_PANE);
    // a request from before this header was made is old.
    this.nameAsked = readNow(NAME_ASK, null)?.at ?? null;
    // Only a lazygit pane shows git state; every other header stays idle.
    this.poll(cx);
    cx.timer.every(4000, (later) => this.poll(later));
  }

  /** The pane this header is for (peek.ts describes a pane-less terminal instead). */
  target(): HeaderPane | null {
    const p = props();
    const pane = isHeaderProps(p) ? p.pane : undefined;

    return Option.getOrNull(Arr.findFirst(panes(), (x) => x.pane === pane));
  }

  /** The machine its terminal runs on. */
  machine(p: HeaderPane): string | null {
    return Option.getOrUndefined(Arr.findFirst(spaces(), (s) => Arr.some(s.tabs, (c) => c.id === p.tab)))?.machine ?? null;
  }

  poll(cx: Context): void {
    const p = this.target();
    const cwd = p?.cwd;

    if (p == null || !isLazygit(p) || cwd == null || cwd === "" || this.polling) return;

    const on = this.machine(p);

    this.polling = true;
    cx.spawn(async (later) => {
      try {
        const g = await gitState(cwd, on);

        if (JSON.stringify(g) !== JSON.stringify(this.git)) {
          this.git = g;
          later.notify();
        }
      } catch {
        /* unreachable: keep the last state */
      } finally {
        this.polling = false;
      }
    });
  }

  startNaming(p: HeaderPane): void {
    this.naming = true;
    this.nameInput?.set_value(givenName(p.terminal) ?? "");
    this.nameInput?.focus();
  }

  name(value: string, cx: Context): void {
    const p = this.target();

    this.naming = false;
    cx.notify();

    if (p?.terminal == null || p?.terminal === "") return;

    this.fx?.run(nameTerminal(p.terminal, value));
    run("pane.focus", { pane: p.pane });
  }

  /** Starts naming when the pane menu asked about this pane, once per request. */
  answerNaming(p: HeaderPane): void {
    const ask = readNow(NAME_ASK, null);

    if (ask == null || ask.at === this.nameAsked) return;

    this.nameAsked = ask.at;

    if (p.terminal != null && p.terminal !== "" && ask.terminal === p.terminal) this.startNaming(p);
  }

  button(t: Theme, id: string, icon: string, command: string, args: ControlArgs, tip: string | null): Element {
    const path = Str.includes("/")(icon) ? icon : `mods/pane/${icon}.svg`;

    return div().id(id).p(3).flex_none().text_color(t.dim)
      .hover((s) => s.text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip ?? ""))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(path).size(12));
  }

  /** The lazygit pane's header: mark, name, folder and branch, then a band
   *  that thins out in three dithered steps toward the repo's counts. */
  lazygit(t: Theme, p: HeaderPane): Element {
    const g = this.git;
    const on = p.focused;
    const band = on ? t.accent : edge(t);
    const step = (o: number) => div().flex_1().h_full().relative().opacity(o).child(dither(band, 2));
    const count = (s: string, c: Theme["accent"]) => div().flex_none().text_color(c).child(s);
    const branch = g?.branch || p.branch;

    const counted = this.frame(t, p)
      .child(svg("mods/workspace-chrome/git-branch.svg").size(11).flex_none().text_color(on ? t.ansi2 : t.dim))
      .child(div().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child("Lazygit"))
      .when(this.width >= FOLDER_MIN && !(this.hovered && this.width < FULL_MIN), (el) => el.child(div().min_w(0).max_w(200).flex_shrink(50).truncate().text_color(t.dim).child(folder(p.cwd))))
      .when(Boolean(branch), (el) => el.child(div().min_w(0).max_w(180).flex_shrink(10).truncate().text_color(on ? t.ansi2 : t.muted).child(branch ?? "")))
      .child(h_flex().flex_1().min_w(8).h(6).gap(2).child(step(1)).child(step(0.6)).child(step(0.3)));

    if (g == null) return counted;

    return counted
      .when(Boolean(g.ahead), (el) => el.child(count(`↑${g.ahead}`, t.ansi4)))
      .when(Boolean(g.behind), (el) => el.child(count(`↓${g.behind}`, t.ansi5)))
      .child(g.changed !== 0 ? count(`±${g.changed}`, t.ansi3) : count("clean", t.dim));
  }

  mark(t: Theme, p: HeaderPane): Element {
    return mark(t, p);
  }

  /** The row every header draws on: click focuses the pane, hover shows its
   *  buttons, a middle click closes it (middleCloses; not while it's being named).
   *  Name, folder and branch truncate so a narrow pane still has
   *  room for every button: close, the last, used to be pushed off the edge. */
  frame(t: Theme, p: HeaderPane): Element {
    return middleCloses(h_flex().id(`head-${p.pane ?? ""}`).size_full().overflow_hidden().px(10).gap(8).items_center().bg(t.background)
      .text_size(11)
      .on_size_change((size: Size, cx: Context) => {
        if (Math.abs(size.width - this.width) >= 1) {
          this.width = size.width;
          cx.notify();
        }
      })
      .on_hover((h, cx) => {
        this.hovered = h;
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.menu(p);
      })
      .on_click(() => run("pane.focus", { pane: p.pane })), this.naming ? null : p.pane, this.held);
  }

  /** The pane menu (menu.ts), as on a right-click: rename, split, zoom, even out, move, close. */
  menu(p: HeaderPane): void {
    paneMenu(p);
  }

  /** The tab strip's keyboard cursor in this header: the control's id, else null. */
  cursor(p: HeaderPane): string | null {
    const c = readNow(CURSOR_KEY, null);

    return c?.region === "head" && c.pane === p.pane ? (c.item ?? null) : null;
  }

  /** One control (headerControls) as drawn; `on`: the keyboard's cursor is on it. */
  control(t: Theme, p: HeaderPane, c: HeaderControl, on: boolean): Element {
    const el = div().id(`h-${c.id}-${p.pane ?? ""}`).relative().p(c.text != null && c.text !== "" ? 0 : 3).flex_none().text_color(on ? t.foreground : t.dim)
      .hover((s) => s.text_color(t.foreground))
      .when(Boolean(c.tip) && (c.text == null || c.text === ""), (b) => b.tooltip(c.tip ?? ""))
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        this.press = e;
      })
      .map(keepMiddle)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        c.go(this.press);
        this.press = null;
      });

    const path = c.icon != null && c.icon !== "" ? (Str.includes("/")(c.icon) ? c.icon : `mods/pane/${c.icon}.svg`) : "";

    return navRing(t, el.child(c.text ?? svg(path).size(12)), on);
  }

  /** The buttons: the text size while it differs; on hover all (wide) or
   *  zoom, ⋯ and close (narrow); with the keyboard's cursor here, all, ⋯ included. */
  buttons(t: Theme, el: Element, p: HeaderPane): Element {
    const pane = Option.getOrUndefined(Arr.findFirst(panes(), (x) => x.pane === p.pane));
    const all = Arr.filter(headerControls(pane), (c) => c.id !== "name");
    const at = this.cursor(p);
    const pick = (ids: readonly string[]) => Arr.filter(all, (c) => ids.includes(c.id));

    const shown = at != null && at !== "" ? all
      : !this.hovered ? pick(["fz"])
      : this.width >= FULL_MIN ? Arr.filter(all, (c) => c.id !== "more")
      : pick(this.width >= SOME_MIN ? ["fz", "zoom", "close", "more"] : ["fz", "more"]);

    return el.children(Arr.map(shown, (c) => this.control(t, p, c, at === c.id)));
  }

  render(cx: Context): Element {
    const t = theme();
    const p = this.target();

    if (p == null) return div();

    if (isLazygit(p)) return this.buttons(t, this.lazygit(t, p), p);

    // The pane menu's Rename is answered just after this render, from a task:
    // a render can't start the field and draw again (sky.ts does the same).
    const ask = readNow(NAME_ASK, null);

    if (ask != null && ask.at !== this.nameAsked) {
      cx.timer.after(0, (later) => {
        this.answerNaming(this.target() ?? p);
        later.notify();
      });
    }

    const name = paneName(p);
    const st = p.status;
    const input = this.nameInput;

    const label = this.naming && p.terminal != null && p.terminal !== "" && input != null
      ? h_flex().min_w(60).w(200).child(field(t, `name-${p.pane ?? ""}`, input, (later) => {
        this.naming = false;
        later.notify();
      }))
      : div().id(`h-n-${p.pane ?? ""}`).relative().min_w(24).max_w(220).flex_shrink(1).truncate().text_color(p.focused ? t.foreground : t.muted)
        .map((el) => navRing(t, el, this.cursor(p) === "name"))
        .when(Boolean(p.terminal), (el) => el.on_mouse_down("left", (e, later) => {
          if (e.click_count === 2) {
            later.stop_propagation();
            this.startNaming(p);
            later.notify();
          }
        }))
        .child(name);

    return this.buttons(t, this.frame(t, p)
      // An agent's one mark: the sidebar's winged one in its status colour (winged.ts).
      .child(st != null ? statusMark(t, p, st, `h-mark-${p.pane ?? ""}`) : this.mark(t, p))
      .child(label)
      // The folder gives way long before the name does (shrinks 50x faster), then goes.
      .when(this.width >= FOLDER_MIN && !(this.hovered && this.width < FULL_MIN) && (this.cursor(p) ?? "") === "" && Boolean(p.cwd), (el) => el.child(div().min_w(0).max_w(260).flex_shrink(50).truncate().text_color(t.dim).child(folder(p.cwd))))
      .child(div().flex_1().min_w(8).h(6).relative().child(dither(p.focused ? t.accent : edge(t), 2)))
      .when((st === "blocked" || st === "working") && this.width >= WORD_MIN, (el) => (st === "blocked" || st === "working" ? el.child(div().flex_none().text_color(t[st]).child(WORD[st])) : el)), p);
  }
}
