// The tab strip: tabs sit on a dithered horizon line; the shown one is
// underlined in a blue checker. Where they end, a seam (seamFade, seam,
// SEAM): the tabs dissolve into the night in dithered steps (overflowing ones
// under it, never into the tools), and the tools stand on their own ground
// (kit.ts toolGround), on under the bell and "+ new". Right of the seam, icons only:
//   scripts ▶ and a jar of runs: the script runner (scripts.ts); runs the
//           deck's queued jobs (jobs.ts)
//   procs   a tree mark and the ports listening in this app's terminals
//           (":2"): the processes and ports manager (procs.ts, procs)
//   files   the files pane down the tab's right edge (files.ts); lit while open
//   git     one button for the repo: the changed files and how far the branch
//           is ahead / behind its upstream; a plain git mark when there's
//           nothing anywhere. Click floats the git window over the tab
//           (git.ts, git); again closes it. Its ▾ (or a right-click)
//           drops a menu: Git, Diff (Git's review) and GitHub.
// Then the bell (notifications, a block of its own) and "+ new",
// the toolbar's last control (newbutton.ts, the row's last block; the new
// menu, newmenu.ts). A layout without that block gets "+ new" here, before
// the bell, as before.
// Drag a tab along the strip to move it (tabdrag.ts): it lifts where it is
// and a stake marks the gap it drops into; leaving the strip drops nothing.
// The drop-downs (+ new, the script deck) hang under their button, right
// edges lined up (kit.ts dropBelow); a second press closes them. A rule like
// the ones between the groups closes the strip before the bell's block.
//
// Keys: the strip takes the keyboard from pane.go (cmd-alt-up from a top
// pane), nocturne.tabstrip or nocturne.header (layout.focus). Its cursor
// walks three rows (nav.ts STRIP_KEYS; ? lists them): the tabs, the buttons,
// the bell and "+ new"; the focused pane's header (header.ts headerControls); the
// shown tab's parked chips. j / ↓ past the last row, esc or q: back to the
// pane; h / ← past the first tab: the sidebar. The header, the chips and the
// bell and "+ new" draw the cursor from shared(nav.ts CURSOR).

import { div, svg, image } from "gpui-kit";
import type { Color, Context, Element, FocusHandle, KeyEvent, MouseButtonEvent, MouseMoveEvent } from "gpui-kit";
import type { Props } from "gpui-shell";
import { h_flex, ScrollHandle } from "gpui-base";
import type { ScrollHandle as Scroll } from "gpui-base";
import { spaces, panes, run, theme, shared, setShared, layout, focused, nextCommand } from "herdr";
import type { SpaceInfo, TabInfo, Theme } from "herdr";
import { isBoolean, readShared, writeShared } from "./guard.ts";
import { statusMark } from "./winged.ts";
import { byKey, dither, spaceFolder, givenName, dropBelow, navRing, toolGround, toolHover, TOOL_LOOK, pinTab } from "./kit.ts";
import type { ToolButton } from "./kit.ts";
import type { ToolLook } from "@fireflies/toolground";
import { openNewMenu, newMenuOpen, WIDTH as NEW_W } from "./newmenu.ts";
import { newButtonNode } from "./newbutton.ts";
import { openMenu, openKeys, toggleGitMenu, gitMenuOpen, openToSpace } from "./menu.ts";
import { keysHint } from "@fireflies/keyhelp";
import { headerControls, iconPath, modLook, paneMenu, renamePane } from "./header.ts";
import { CURSOR_KEY, STRIP_KEYS, STRIP_HELP, HEADER_HELP, PARKED_HELP, keyVerb, move, blockOf, hasMod, isLayoutNode } from "./nav.ts";
import type { ChromeCursor, LayoutNode } from "./nav.ts";
import { gitState } from "./lazygit.ts";
import type { GitState } from "./lazygit.ts";
import { gitOpen, toggleGit } from "./git.ts";
import { githubOpen } from "./github.ts";
import { filesPane, toggleFiles, focusFiles } from "./files.ts";
import { scriptsControl, scriptRuns, tellFailures, trackRuns, toggleDeck } from "./scripts.ts";
import type { ScriptsFolder } from "./scripts.ts";
import { procsControl, toggleProcs } from "./procs.ts";
import { runJobs, pendingJobs } from "./jobs.ts";
import { watchPrompts } from "./prompt.ts";
import { DRAG_START, gapAt, dropIndex, stakeAt, stake, lift } from "./tabdrag.ts";
import type { Gap, StakeAt } from "./tabdrag.ts";
import { readLaunchers } from "./launchers.ts";
import { edge } from "@fireflies/tones";
import { Array as Arr, Option, String as Str } from "effect";

const chrome = (n: string) => `mods/workspace-chrome/${n}.svg`;

// Where the tabs end and the tools begin (kit.ts toolGround, TOOL_LOOK): the
// tabs dissolve into the night under the seam in SEAM[look].steps dithered
// bands of SEAM.band px, then the seam itself, and the tools (with the bell
// and "+ new", blocks of their own) stand on their own ground to the strip's
// right edge. "ledge": a gap of night that cuts the tabs' horizon, then a
// raised, lit ledge. "plate": a dithered band the strip's height, then a plate.
export const SEAM = { band: 8, ledge: { steps: 5, gap: 12 }, plate: { steps: 6, band: 6 } } as const;

/** How much of the night covers band `i` of `n` (0..1, the last all). */
export const fadeCover = (i: number, n: number): number => (i + 1) / n;

/**
 * The tabs' fade under the seam, at the right of the tab area: the night
 * (the background) over them, thickening rightwards in dithered steps, as
 * much of it as fadeCover says: a checker of the night (half) at an opacity
 * below a half, the checker plus the solid night above it. Over the tab
 * area's end it shows nothing (the night on the night); over overflowing
 * tabs they dissolve into it rather than run into the tools. It takes no
 * pointer: a press goes through to the tab under it. The horizon stays.
 */
export function seamFade(t: Theme, look: ToolLook = TOOL_LOOK): Element {
  const n = SEAM[look].steps;

  const band = (i: number) => {
    const c = fadeCover(i, n);
    const el = div().absolute().top(0).bottom(0).left(i * SEAM.band).w(SEAM.band);

    if (c >= 1) return el.bg(t.background);

    if (c <= 0.5) return el.opacity(c * 2).child(dither(t.background, 1));

    // over half: the checker, and the solid night over the rest
    return el.child(dither(t.background, 1)).child(div().absolute().top(0).left(0).size_full().bg(t.background).opacity((c - 0.5) * 2));
  };

  return div().id("tab-fade").absolute().top(0).bottom(2).right(0).w(SEAM.band * n)
    .children(Array.from({ length: n }, (_, i) => band(i)));
}

/** The seam between the fade and the tools: "ledge", a gap of night over the
 *  tabs' horizon (it ends there); "plate", a dithered band the strip's height. */
export function seam(t: Theme, look: ToolLook = TOOL_LOOK): Element {
  if (look === "plate") {
    return div().id("tab-seam").relative().flex_none().w(SEAM.plate.band).h_full()
      .child(div().absolute().top(0).left(0).size_full().opacity(0.9).child(dither(t.muted, 1)));
  }

  return div().id("tab-seam").relative().flex_none().w(SEAM.ledge.gap).h_full().bg(t.background);
}

/** What a control of the strip's rows does for the verbs the keyboard gives it. */
type Act = (cx: Context) => void;

/** The verbs a control acts on itself. */
type ItemVerb = "go" | "menu" | "rename" | "close" | "move-left" | "move-right" | "pin" | "to-space";

/** A control the strip's cursor walks: a tab, a tool, a header control, a parked chip; what it does per verb. */
type StripItem = { readonly id: string; readonly active?: boolean; readonly pane?: string } & { readonly [V in ItemVerb]?: Act };

const ITEM_VERBS: ReadonlySet<string> = new Set<ItemVerb>(["go", "menu", "rename", "close", "move-left", "move-right", "pin", "to-space"]);

const isItemVerb = (verb: string): verb is ItemVerb => ITEM_VERBS.has(verb);

/** The strip's rows: its tabs and tools, the focused pane's header, the shown tab's parked chips. */
type Row = "tabs" | "head" | "parked";

/** Each row's controls, as last drawn. */
interface Rows {
  readonly tabs: StripItem[];
  readonly head: StripItem[];
  readonly parked: StripItem[];
}

/** A press on a tool button: where, and whether its drop-down was open then. */
interface Press {
  readonly e: MouseButtonEvent;
  readonly on: boolean;
}

/** The shown layout's tree, or null. */
const tree = (): LayoutNode | null => {
  const n = layout();

  return isLayoutNode(n) ? n : null;
};

export default class Tabs {
  pressed: { readonly id: string; readonly x: number } | null = null; // the tab a left press went down on, and where
  drag: { readonly id: string; gap: Gap | null } | null = null; // the tab being dragged and the gap it's over (tabdrag.ts)
  order: string[] = []; // the active space's tab ids, as last drawn
  git: GitState | null = null; // gitState() of the active space's folder, null outside a repo
  polling = false;
  press: Press | null = null;
  handle: FocusHandle | null = null;
  scroll: Scroll | null = null;
  row: Row = "tabs";
  cursor: string | null = null;
  want: Row | null = null;
  rows: Rows = { tabs: [], head: [], parked: [] };

  init(_props: Props | undefined, cx: Context): void {
    // Optional mods' launchers for "+ new" and the palette (launchers.ts), read once at the start.
    readLaunchers().catch(() => undefined);
    this.poll(cx);
    cx.timer.every(5000, (later) => this.poll(later));
    // Scripts that failed since the last look get a toast.
    // The deck's queued jobs (jobs.ts) run here, on the render queueing them
    // causes; the timer catches any that render missed.
    cx.timer.every(1500, () => {
      runJobs();
      trackRuns().then(() => tellFailures(scriptRuns()));
    });
    // A switch's sudo prompt gets its small window (prompt.ts); it reads only while one runs.
    cx.timer.every(700, () => {
      watchPrompts();
    });
    // The keyboard (nav.ts): the row and control the cursor is on, the rows as last drawn.
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.row = "tabs";
    this.cursor = null;
    this.rows = { tabs: [], head: [], parked: [] };
    // "focus" from Fireflies (pane.go, layout.focus, a popup over the strip closed);
    // nocturne.tabstrip / nocturne.header (keys.json): into the strip on that
    // row, or back out. Every nocturne.* command reaches every copy: the sky
    // takes its own.
    cx.spawn(async (later) => {
      for (;;) {
        const c = Str.replace(/^nocturne\./, "")((await nextCommand()));

        if (c === "focus") this.takeKeys();
        else if (c === "tabstrip") this.toggleKeys("tabs");
        else if (c === "header") this.toggleKeys("head");
        else continue;

        later.notify();
      }
    });
  }

  // ---- the keyboard (nav.ts)

  /** The strip's layout block (the one showing nocturne as the tabs). */
  get block(): string | null {
    return blockOf(tree(), "tabs");
  }

  /** The strip has the keyboard (pane.go or layout.focus gave it the block). */
  get navOn(): boolean {
    const b = this.block;

    return Boolean(b) && focused()?.block === b;
  }

  /** The rows with something in them, top to bottom. */
  liveRows(): Row[] {
    const all: Row[] = ["tabs", "head", "parked"];

    return Arr.filter(all, (r) => this.rows[r].length !== 0);
  }

  /** The cursor's control (an item of its row). */
  item(): StripItem | null {
    return Option.getOrNull(Arr.findFirst(this.rows[this.row], (x) => x.id === this.cursor));
  }

  /** Puts the cursor on `row` (its `id`, else where it was, else the row's natural start). */
  place(row: Row, id: string | null = null): void {
    const items = this.rows[row];

    if (items.length === 0) return;

    this.row = row;

    const start = row === "tabs" ? Option.getOrUndefined(Arr.findFirst(items, (x) => x.active === true))?.id : row === "head" ? Option.getOrUndefined(Arr.findFirst(items, (x) => x.id !== "name"))?.id : null;

    this.cursor = Arr.some(items, (x) => x.id === id) ? id : Arr.some(items, (x) => x.id === this.cursor) ? this.cursor : (start ?? items[0]?.id ?? null);
  }

  /** "focus": the keyboard is the strip's. */
  takeKeys(): void {
    this.handle?.focus();
    this.place(this.want ?? this.row, this.want != null ? null : this.cursor);

    if (this.item() == null) this.place("tabs");

    this.want = null;
  }

  /** nocturne.tabstrip / nocturne.header: in on that row; pressed again there, back to the pane. */
  toggleKeys(row: Row): void {
    if (this.navOn) {
      if (this.row === row) this.back();
      else this.place(row, null);

      return;
    }

    const b = this.block;

    if (b == null || b === "") return;

    this.want = row;

    if (row !== this.row) this.cursor = null;

    run("layout.focus", { id: b });
  }

  /** Back to the pane (pane.focus clears the block). */
  back(): void {
    const pane = focused()?.pane;

    if (pane != null && pane !== "") run("pane.focus", { pane });
    else run("pane.go", { direction: "down" });
  }

  /** The rows' controls, as the strip, the header and the chips draw them. */
  collect(space: SpaceInfo | undefined, shown: readonly TabInfo[]): void {
    const tabOf = (s: SpaceInfo, c: TabInfo): StripItem => ({
      id: `tab:${c.id}`, active: c.active,
      go: () => (c.active ? this.back() : run("tab.select", { id: c.id })),
      menu: () => openMenu({ tab: "tab", target: { id: c.id, space: s.id } }, { centered: true }),
      rename: () => run("tab.rename", { id: c.id }),
      close: () => run("tab.close", { id: c.id }),
      "move-left": () => {
        if (c.index > 1) run("tab.move", { id: c.id, index: c.index - 1 });
      },
      "move-right": () => {
        if (c.index < s.tabs.length) run("tab.move", { id: c.id, index: c.index + 1 });
      },
      // The whole tab: a tile on the jar's shelf (kit.ts pinTab), or into another space (menu.ts openToSpace).
      pin: () => pinTab(c.id),
      "to-space": () => openToSpace(c.id),
    });

    const gitMenu = () => toggleGitMenu({ centered: true });
    // Left to right as drawn: "+ new" after the bell when it's a block of its own (newbutton.ts).
    const neu: StripItem = { id: "tab-new", go: () => openNewMenu({ centered: true }) };
    const bell: StripItem[] = hasMod(tree(), "notifications") ? [{ id: "bell", go: () => run("notifications.open") }] : [];

    const tools: StripItem[] = [
      { id: "tab-scripts-run", go: () => toggleDeck({ centered: true }) },
      { id: "tab-procs", go: () => toggleProcs({ centered: true }) },
      // As cmd-e: the panel with the keyboard in it (opened if need be); in it, closed.
      { id: "tab-files", go: () => focusFiles() },
      { id: "tab-git", go: () => toggleGit(), menu: gitMenu },
      { id: "tab-git-more", go: gitMenu, menu: gitMenu },
      ...(newButtonNode() != null ? [...bell, neu] : [neu, ...bell]),
    ];

    const all = panes();
    const fp = Option.getOrUndefined(Arr.findFirst(all, (p) => p.focused && !p.parked));

    const head = fp != null ? Arr.map(headerControls(fp, all), (c): StripItem => ({
      id: c.id, go: () => c.go(), menu: () => paneMenu(fp, true), rename: () => renamePane(fp), close: () => run("pane.close", { pane: fp.pane }),
    })) : [];

    const tab = space?.tabs.find((c) => c.active)?.id;

    const parked = Arr.map(Arr.filter(all, (p) => p.tab === tab && p.parked), (p): StripItem => ({
      id: `park:${p.pane}`, pane: p.pane,
      go: () => run("pane.unpark", { pane: p.pane }), menu: () => paneMenu(p, true), close: () => run("pane.close", { pane: p.pane }),
    }));

    this.rows = { tabs: [...(space != null ? Arr.map(shown, (c) => tabOf(space, c)) : []), ...tools], head, parked };
  }

  /** A key while the strip has the keyboard. */
  key(e: KeyEvent, cx: Context): void {
    const verb = keyVerb(e, STRIP_KEYS);

    if (verb == null) return;

    cx.stop_propagation();

    const items = this.rows[this.row];
    const item = this.item();
    const rows = this.liveRows();
    const r = rows.indexOf(this.row);

    switch (verb) {
      case "left":
        if (this.row === "tabs" && items[0]?.id === this.cursor) {
          run("pane.go", { direction: "left" });

          return;
        }

        this.cursor = move(items, this.cursor, -1);
        break;
      case "right":
        this.cursor = move(items, this.cursor, 1);
        break;
      case "first":
        this.cursor = items[0]?.id ?? null;
        break;
      case "last":
        this.cursor = items.at(-1)?.id ?? null;
        break;
      case "down": {
        const next = rows[r + 1];

        if (r < 0 || next == null) {
          this.back();

          return;
        }

        this.place(next);
        break;
      }

      case "up": {
        const prev = rows[r - 1];

        if (r > 0 && prev != null) this.place(prev);

        break;
      }

      case "next":
      case "prev": {
        const flat = Arr.flatMap(rows, (row) => Arr.map(this.rows[row], (x) => ({ row, id: x.id })));
        const i = Option.getOrElse(Arr.findFirstIndex(flat, (x) => x.row === this.row && x.id === this.cursor), () => -1);
        const n = flat[(i + (verb === "next" ? 1 : -1) + flat.length) % flat.length];

        if (n != null) {
          this.row = n.row;
          this.cursor = n.id;
        }

        break;
      }

      case "back":
        this.back();

        return;
      // The row the cursor is on says which keys: the strip's, the header's, the chips'.
      case "help":
        this.openHelp();

        return;
      case "new": {
        const sp = Option.getOrUndefined(Arr.findFirst(spaces(), (s) => s.active));

        run("tab.new", sp != null ? { space: sp.id } : {});

        return;
      }

      default:
        if (/^n[1-9]$/.test(verb)) {
          run("tab.select", { index: Number(Str.slice(1)(verb)) });

          return;
        }

        // A menu or deck the key opens hangs from the cursor's thing (kit.ts keyedSpec).
        if (item != null && isItemVerb(verb)) byKey(() => item[verb]?.(cx));
    }

    this.reveal();
    cx.notify();
  }

  /** Scrolls the strip to the tab under the cursor. */
  reveal(): void {
    if (this.row !== "tabs") return;

    const i = Option.getOrElse(Arr.findFirstIndex(Arr.filter(this.rows.tabs, (x) => Str.startsWith("tab:")(x.id)), (x) => x.id === this.cursor), () => -1);

    if (i >= 0) this.scroll?.scroll_to_item(i);
  }

  /** Where the cursor is for the header, the chips and the bell (shared CURSOR), only when it changes. */
  tell(on: boolean): void {
    const want: ChromeCursor | null = !on ? null
      : this.row === "head" ? { region: "head", pane: Option.getOrUndefined(Arr.findFirst(panes(), (p) => p.focused && !p.parked))?.pane ?? null, item: this.cursor }
      : this.row === "parked" ? { region: "parked", pane: this.item()?.pane ?? null, item: this.cursor }
      : this.cursor === "bell" ? { region: "bell", item: "bell" }
      // "+ new" in its own block (newbutton.ts) draws its own ring.
      : this.cursor === "tab-new" && newButtonNode() != null ? { region: "new", item: "tab-new" } : null;

    if (JSON.stringify(want) !== JSON.stringify(readShared(shared, CURSOR_KEY, null))) writeShared(setShared, CURSOR_KEY, want);
  }

  /** Is the cursor on this control of the strip's own row? */
  at(id: string): boolean {
    return this.navOn && this.row === "tabs" && this.cursor === id;
  }

  // ---- dragging a tab (tabdrag.ts)

  /** The pointer moved over a gap while a press is down: past DRAG_START it's
   *  a drag, and the gap it's over is where the stake stands. */
  dragOver(gap: Gap, e: MouseMoveEvent, cx: Context): void {
    const p = this.pressed;

    if (p == null) return;

    if (this.drag == null) {
      if (Math.abs(e.position.x - p.x) < DRAG_START) return;

      this.drag = { id: p.id, gap: null };
    }

    if (this.drag.gap?.id === gap.id && this.drag.gap.after === gap.after) return;

    this.drag.gap = gap;
    cx.notify();
  }

  /** The press let go in the strip: a drag drops where its stake stands. */
  drop(cx: Context): void {
    const d = this.drag;

    this.drag = null;
    this.pressed = null;

    if (d == null) return;

    const index = dropIndex(this.order, d.id, d.gap);

    if (index != null) run("tab.move", { id: d.id, index });

    cx.notify();
  }

  /** The pointer left the strip: the drag ends where it started. */
  cancelDrag(cx: Context): void {
    const dragging = Boolean(this.drag);

    this.drag = null;
    this.pressed = null;

    if (dragging) cx.notify();
  }

  // Where the git button looks: the active space's folder, on its machine.
  target(): ScriptsFolder {
    const space = Option.getOrUndefined(Arr.findFirst(spaces(), (s) => s.active));

    return { folder: spaceFolder(space, panes()), on: space?.machine ?? null };
  }

  poll(cx: Context): void {
    const { folder, on } = this.target();

    if (folder == null || folder === "" || this.polling) return;

    this.polling = true;
    cx.spawn(async (later) => {
      try {
        const g = await gitState(folder, on);

        if (JSON.stringify(g) !== JSON.stringify(this.git)) {
          this.git = g;
          later.notify();
        }
      } catch {
        /* not reachable: keep the last state */
      } finally {
        this.polling = false;
      }
    });
  }

  /** A square icon button on the strip; `on`: its panel is open (a dithered band, a blue foot).
   *  `action(e, wasOpen)` gets the press's event, for a drop-down to hang under
   *  the button (dropBelow), and whether the button was lit when pressed: an
   *  open drop-down closes on that very press (a popup closes on any press
   *  beside it, and the press goes on to the button), so by the click nothing
   *  is open; a toggle goes by `wasOpen` and stays closed (scripts.ts
   *  toggleDeck, newmenu.ts openNewMenu). No `tip`: no tooltip (one over an
   *  open drop-down would sit on it). */
  tool: ToolButton = (t, id, state, tip, action, ...kids) => {
    const on = isBoolean(state) ? state : state.lit;
    const open = isBoolean(state) ? state : state.open;

    return this.toolFrame(t, id, on, tip, kids)
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        this.press = { e, on: open };
      })
      .on_click(() => action(this.press?.e, Boolean(this.press?.on)));
  };

  /** A tool button's look: lit (a dithered band, a blue foot), its tooltip, its contents, the keyboard's ring. */
  toolFrame(t: Theme, id: string, on: boolean, tip: string | null, kids: readonly Element[]): Element {
    return h_flex().id(id).relative().flex_none().h(24).px(7).gap(5).items_center().text_size(11)
      .text_color(on ? t.foreground : t.muted)
    .hover((s) => s.text_color(t.foreground).bg(toolHover(t)))
      .when(Boolean(tip), (el) => el.tooltip(tip ?? ""))
      .when(on, (el) => el.child(dither(edge(t), 1)).child(div().absolute().left(4).right(4).bottom(0).h(2).bg(t.accent)))
      .children(Arr.map(kids, (k) => k.relative()))
      .map((el) => navRing(t, el, this.at(id)));
  }

  filesButton(t: Theme): Element {
    const on = Boolean(filesPane());

    return this.tool(t, "tab-files", on, on ? "Close files" : "Files", () => toggleFiles(),
      svg(chrome("files")).size(14).text_color(on ? t.accent : t.muted));
  }

  /** Changes and branch state in one: ±n, ↑ahead, ↓behind; else the git mark alone. */
  gitButton(t: Theme): Element {
    const g = this.git;
    const open = Boolean(gitOpen());
    const busy = Boolean(g && (g.changed || g.ahead || g.behind));

    const tip = g == null ? "Git (⌘G)"
      : Arr.join(Arr.flatMap([g.changed !== 0 ? `${g.changed} changed` : "clean", g.ahead !== 0 ? `${g.ahead} ahead` : null, g.behind !== 0 ? `${g.behind} behind` : null], (x) => (x != null && x !== "" ? [x] : [])), " · ") + (g.branch != null && g.branch !== "" ? ` on ${g.branch}` : "") + " · Git (⌘G)";

    const num = (s: string, c: Color) => div().flex_none().text_color(c).child(s);
    // Its menu, hanging under the ▾; pressed again (or right-clicked again), closed.
    const menu = (e: MouseButtonEvent | undefined, wasOpen = false) => toggleGitMenu({ at: dropBelow(e, 220), wasOpen });
    const github = Boolean(githubOpen());

    const counts = [
      ...(g?.changed != null && g?.changed !== 0 ? [num(String(g.changed), t.ansi3)] : []),
      ...(g?.ahead != null && g?.ahead !== 0 ? [num(`↑${g.ahead}`, t.ansi4)] : []),
      ...(g?.behind != null && g?.behind !== 0 ? [num(`↓${g.behind}`, t.ansi5)] : []),
    ];

    return h_flex().id("tab-git-group").flex_none().items_center()
      .on_mouse_down("right", (e, cx) => {
        cx.stop_propagation();
        menu(e);
      })
      .child(this.tool(t, "tab-git", open, tip, () => toggleGit(),
        svg(chrome(busy ? "git-compare" : "git-branch")).size(14).text_color(open ? t.accent : g?.changed != null && g?.changed !== 0 ? t.ansi3 : t.muted),
        ...counts))
      .child(this.tool(t, "tab-git-more", { lit: github, open: gitMenuOpen() }, null, (e, wasOpen) => menu(e, wasOpen), div().text_size(9).text_color(github ? t.accent : t.dim).child("▾")).px(3));
  }

  /** "+ new": its menu hangs under it; lit (the open look) while it's open. */
  newButton(t: Theme): Element {
    const open = newMenuOpen();

    return this.tool(t, "tab-new", open, open ? null : "New (⌘N)", (e, wasOpen) => openNewMenu({ at: dropBelow(e, NEW_W), wasOpen }),
      div().text_color(open ? t.foreground : t.muted).child("+ new"));
  }

  /** ?: the keys of the row the cursor is on (menu.ts openKeys, keyhelp.ts's overview). */
  openHelp(): string {
    return this.row === "head" ? openKeys("pane header keys", HEADER_HELP)
      : this.row === "parked" ? openKeys("parked pane keys", PARKED_HELP) : openKeys("tab strip keys", STRIP_HELP);
  }

  /** A tab on the strip: its number, icon and name (an unnamed tab goes by its
   *  lead pane), its status, lit when shown; pressed, dragged, closed with the
   *  middle button, its menu on the right; the stake where a drag would land. */
  tabItem(t: Theme, c: TabInfo, space: SpaceInfo | undefined, at: StakeAt | null): Element {
    const lead = Option.getOrElse(Arr.findFirst(panes(), (p) => p.tab === c.id && p.program?.agent === true), () => Option.getOrUndefined(Arr.findFirst(panes(), (p) => p.tab === c.id)));
    const prog = lead?.program;
    // A mod pane's name and mark (header.ts modLook: Databases, a launcher's mod such as Kubernetes).
    const look = modLook(lead?.mod);
    // An unnamed tab goes by its lead pane: the name it was given, else its agent's, mod's or program's.
    const name = c.named ? c.name : givenName(lead?.terminal) ?? (prog?.agent === true ? prog.name : look?.[0] || lead?.title || prog?.name || c.name);
    const lifted = this.drag?.id === c.id;
    const icon = prog?.icon;
    const tint = c.active ? t.foreground : t.dim;

    // An agent's tab wears its one mark: the sidebar's winged one in its status
    // colour (winged.ts statusMark); a mod pane's tab its mod's mark, as the
    // pane's header; any other tab its program's icon.
    const mark = c.status != null ? statusMark(t, lead ?? {}, c.status, `tab-mark-${c.id}`)
      : look != null ? svg(iconPath(look[1])).size(12).flex_none().text_color(tint)
      : icon != null && icon !== "" ? (prog?.tint === true ? svg(icon).size(12).text_color(tint) : image(icon).size(12)) : null;

    return h_flex().id(`tab-${c.id}`).relative().h_full().px(12).gap(7).items_center().flex_none()
      .text_size(11).text_color(c.active || lifted ? t.foreground : t.muted)
      .hover((s) => s.text_color(t.foreground))
      // Dragged: lifted where it is, behind its words.
      .when(lifted, (el) => el.children(lift(t)))
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        this.pressed = { id: c.id, x: e.position.x };

        if (e.click_count === 2) run("tab.rename", { id: c.id });
      })
      .on_mouse_move((e, cx) => this.dragOver(gapAt(c.id, e.local_position.x, e.bounds.width), e, cx))
      // A click (no drag) shows the tab; a drag drops in the strip's mouse up.
      .on_mouse_up("left", () => {
        if (this.drag == null && this.pressed?.id === c.id) run("tab.select", { id: c.id });
      })
      // Middle click closes the tab, as in a browser.
      .on_mouse_down("middle", (_e, cx) => {
        cx.stop_propagation();
        run("tab.close", { id: c.id });
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();

        if (space != null) openMenu({ tab: "tab", target: { id: c.id, space: space.id } });
      })
      .child(div().text_color(c.active || lifted ? t.accent : t.dim).child(String(c.index)))
      .when(Boolean(mark), (el) => (mark != null ? el.child(mark) : el))
      .child(div().max_w(180).truncate().child(c.zoomed ? `${name} [z]` : name))
      .when(c.active, (el) => el.child(div().absolute().left(8).right(8).bottom(0).h(4).child(dither(t.accent, 2))))
      .map((el) => navRing(t, el, this.at(`tab:${c.id}`)))
      .when(at?.before === c.id, (el) => el.child(stake(t)));
  }

  render(): Element {
    if (pendingJobs()) runJobs();

    const t = theme();
    const space = Option.getOrUndefined(Arr.findFirst(spaces(), (s) => s.active));
    const shown = (space?.tabs ?? []).filter((c) => !c.settled || c.active);
    const on = this.navOn;

    this.collect(space, shown);

    if (on && this.item() == null) this.place(this.liveRows().includes(this.row) ? this.row : "tabs");

    this.tell(on);
    this.order = (space?.tabs ?? []).map((c) => c.id);

    const drag = this.drag;
    const at = drag != null ? stakeAt(this.order, Arr.map(shown, (c) => c.id), drag.id, dropIndex(this.order, drag.id, drag.gap)) : null;

    const item = (c: TabInfo): Element => this.tabItem(t, c, space, at);

    // Past the last tab: the gap at the end, at least wide enough to aim at.
    const end = div().id("tab-end").relative().flex_1().min_w(24).h_full()
      .on_mouse_move((e, cx) => this.dragOver({ id: null, after: false }, e, cx))
      .when(Boolean(at) && at?.before === null, (el) => el.child(stake(t)));

    const rule = () => div().w(1).h(14).mx(4).flex_none().bg(edge(t));
    const handle = this.handle;
    const scroll = this.scroll;
    const strip = h_flex().id("tab-scroll").flex_1().min_w(0).h_full().pl(4).items_center().overflow_x_scrollbar();

    return h_flex().id("tabs").relative().size_full().min_w(0).pr(0).items_center().bg(t.background)
      .when(Boolean(handle), (el) => (handle != null ? el.track_focus(handle) : el))
      .on_key_down((e, cx) => this.key(e, cx))
      .on_mouse_up("left", (_e, cx) => this.drop(cx))
      .on_hover((hovered, cx) => {
        if (!hovered) this.cancelDrag(cx);
      })
      .when(Boolean(drag), (el) => el.cursor_grabbing())
      .on_scroll_wheel((e) => {
        if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next");
      })
      // The horizon: a 2 px dithered line the tabs stand on.
      .child(div().absolute().left(0).right(0).bottom(0).h(2).child(dither(edge(t), 1)))
      // Its left padding inside the scroll, so a stake before the first tab isn't cut.
      .child(h_flex().id("tab-area").relative().flex_1().min_w(0).h_full()
        .child((scroll != null ? strip.track_scroll(scroll) : strip).children(Arr.map(shown, item)).child(end))
        .child(seamFade(t)))
      // The seam, then the tools on their own ground (kit.ts toolGround),
      // which the bell's and "+ new"'s blocks carry on to the strip's end.
      .child(seam(t))
      .child(h_flex().id("tab-tools").relative().flex_none().h_full().pl(4).gap(2).items_center()
        .children(toolGround(t))
        .child(scriptsControl(t, this.tool))
        .child(procsControl(t, this.tool))
        .child(rule())
        .child(this.filesButton(t))
        .child(this.gitButton(t))
        .child(rule())
        // "+ new" is the row's last block (newbutton.ts), after the bell; here in a layout without it.
        .when(newButtonNode() == null, (el) => el.child(this.newButton(t)).child(rule())))
      // While the strip has the keyboard: which row its cursor is on, and ? for
      // the keys, the strip's last word (after its buttons, as every keys bar).
      .when(on, (el) => el.child(h_flex().flex_none().px(6).gap(6).items_center().text_size(11).text_color(t.dim)
        .when(this.row !== "tabs", (e2) => e2.child(div().child(this.row === "head" ? "pane ←→ ⏎ ·" : "parked ⏎ ·")))
        .child(keysHint(t, "strip-keys", false, () => this.openHelp()))));
  }
}
