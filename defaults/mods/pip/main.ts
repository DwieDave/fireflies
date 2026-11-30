// Nocturne picture in picture: the video a browser pane put in Picture in
// Picture, in a Fireflies window (drag it by its bar or anywhere on its video,
// resize it by its edges and corners: the video keeps its shape) that stays
// over every tab and space. The video is a native view that hands its left
// presses to Fireflies (fireflies-native-view Kind::gives_left_presses): a
// press that moves 4 px drags the window, a click gives the player the keyboard.
// Square, like the rest of Nocturne.
//
//   ↩    back to the pane it came from (it plays on there)
//   «  » 10 seconds back / on (commands pip.rewind / .forward)
//   ❚❚ ▶ pause / play (pip.toggle)
//   🔈   sound off / on (pip.mute)
//   ◧    into a pane: a new pane beside the focused one, in the shown tab
//        (pip.pane); the video plays on there
//   ⤓    park: a chip in the shown tab's parked row (pip.park); the
//        video plays on, unparking the chip brings the window back
//   ⇱    out of Fireflies: a window above every app and space, in the screen's
//        bottom right corner (pip.out; its ⇲ brings it back)
//   magnet  snapping on / off (pip.snap; pip.snap:on / :off set it), in the
//        accent while on, shared `pip.snap` (unset: on; browser opens the
//        window with it too). On, the window snaps to the shown tab's pane
//        grid (OverlaySpec snap, src/window/movable.rs): dragged within 64 px
//        of a corner or an edge's middle it lands exactly there and stays on
//        it as the grid changes; out of Fireflies, to its screen's usable area
//        (native pip.rs). pip.to:<place> (top-left … left, or the next one
//        left / right / up / down) puts the window on one (overlay.snap to).
//   ✕    close: the video goes back to its page, paused (pip.close)
//   ⋯    when the bar is too narrow for them all: the rest, as a menu.
//        Play/pause and close always stay on the bar.
// The bar is in sections, a dithered seam between them: ↩ where it came from ·
// « ❚❚ » 🔈 playback · ◧ ⤓ ⇱ where it goes · magnet ? ✕ the player's own (⋯
// joins these). A section with nothing left on a narrow bar takes its seam along; the
// ⋯ menu lists what went into it in the same sections, a dithered rule between.
// Seams and rules are in seamTone (a step darker than the icons' dim).
// Keys while it has the keyboard (overlay.focus to the window, pane.go to its
// pane, a click on it; its bar's edge turns blue meanwhile):
//   space k  pause / play   ← → (h l)  10 s back / on   m  sound   b  back
//   p  into a pane   P  park   o  out of Fireflies   s  snapping   x q  close
//   ⇧← ⇧→ ⇧↑ ⇧↓ (H L K J)  the window to the next corner or edge middle that way
//   esc  (the window) the keyboard back to the pane (overlay.focus none)
//   ?    these keys (KEYS), keyhelp.ts's overview in a popup: the video is a
//        native view, drawn over the panes and the overlays opened before it
//        (a popup, a dialog or a window raised after it cuts a hole in it and
//        its backdrop dims it); the bar's ? (before ✕) opens it too
// The ⋯ menu: ↑ ↓ (j k) move, enter picks, esc q close. The keys popup: esc q ? close.
//
// Opened by browser (`openOverlay` WINDOW below, props { of: the
// browser's web view key }). As a pane (◧): props { of, pane: true }; the pane
// closes when the video leaves it. Parked (⤓): props { of, pane: true, park:
// true }, a pane made parked (pane.split park: true: never laid out in the tab,
// it runs out of sight and takes the video there); unparking its chip sends it
// `unpark`, and it turns back into the window. The ⋯ menu: this mod as a popup, props { menu }.
// Any site's video works: the page itself moves into the player and its
// video is lifted to fill it (native view `pip`).
//
// On Effect (docs/effect-mods.md): state.ts has the Schemas and shared keys,
// player.ts and fx.ts the native view as a service and the runtime, acts.ts
// what a copy does; a copy attaches in init and close() ends its loops.

import { View, div, svg } from "gpui-kit";
import type { AsyncContext, Color, Context, Element, FocusHandle, KeyEvent } from "gpui-kit";
import type { Props } from "gpui-shell";
import { h_flex, v_flex } from "gpui-base";
import { Array as Arr, Effect, Option, Schedule, String as Str } from "effect";
import * as herdr from "herdr";
import { setShared, shared, theme } from "herdr";
import type { Theme } from "herdr";
import { Commands, readShared, writeShared } from "@fireflies/kit";
import type { ViewServices } from "@fireflies/kit";
import { PLAIN, dithered, edge, fill, frameBox, glyph, lit, menuBox, pick } from "@fireflies/look";
import { keysView, keysKey, keysHeight } from "@fireflies/keyhelp";
import type { Command, ControlId } from "./commands.ts";
import { KEYS, keyControl, menuMove, parseCommand } from "./commands.ts";
import { BAR, CONTROLS, SEAM, fit, label, sections } from "./controls.ts";
import type { Control, PlayerState } from "./controls.ts";
import { GLYPH_DROP, lift, mix, seamTone } from "./look.ts";
import { call, closeOwn, command, commands, events, intoPane, leave, openKeys, session, unpark, watchPark } from "./acts.ts";
import { opened, runtime } from "./fx.ts";
import type { PipApp, PipFx } from "./fx.ts";
import { Player } from "./player.ts";
import { MOD, PLAYER, pipProps, snapOn } from "./state.ts";
import type { Copy, Made } from "./state.ts";

const ICONS = "mods/pip/icons";
const ROW = 26;

// The ⋯ menu's rule between two sections.
const RULE = 9;

// The keys popup's width, and its height: the list in KEYS_W, and its 1 px border.
const KEYS_W = 340;
const KEYS_H = keysHeight(KEYS, KEYS_W) + 2;
const KEYS_SIZE = { width: KEYS_W, height: KEYS_H };

// A seam between two sections: 1 px of dither, 8 px tall (the icons are
// 12, the bar 21), in seamTone: half its dots lit, so quieter than the
// icons are. Its place on the bar is SEAM, the seam in the middle.
const SEAM_H = 8;

/** The seam between two sections of the bar: a short, quiet dithered upright. */
function seam(t: Theme) {
  return div().relative().flex_none().w(1).h(SEAM_H).mx((SEAM - 1) / 2).child(fill(seamTone(t), 1));
}

/** Under the pointer: nocturne's edge tone, upstream's hover. */
const hoverBg = (t: Theme): Color => (dithered() ? edge(t) : t.hover);

/** Whether this app has native views (stock Herdr has none). */
const available = (): boolean => runtime.now(Player.use((p) => p.available));

// What the tests read here too.
export { GLYPH_DROP, KEYS, fit, keyControl, lift, menuMove, mix, parseCommand, seamTone, sections };

export { useServices } from "./fx.ts";

export { snapOn } from "./state.ts";

export default class Pip extends View implements Copy {
  menu: readonly string[] | null = null;
  keysList = false;
  handle: FocusHandle | null = null;
  fx: PipFx | null = null;
  playing = true;
  muted = false;
  error: string | null = null;
  width = 384;
  // The control under the pointer: its name shows in the title (a tooltip
  // isn't an overlay: it would be drawn under the video, a native view).
  hover: { readonly id: string; readonly name: string } | null = null;
  aspect: number | null = null;
  inPane = false;
  parks = false;
  closing = false;
  wasParked = false;
  parkAsked = false;
  made: Made | null = null;
  // The ⋯ menu's cursor.
  cursor = 0;

  override init(_props: Props | undefined, cx: AsyncContext) {
    const p = pipProps();
    const handle = cx.focus_handle();

    this.menu = p.menu ?? null;
    this.keysList = p.keys === true;
    this.handle = handle;
    // What the view refused shows in the bar's title.
    this.fx = runtime.attach(cx, (message) => { this.error = message; });

    if (this.menu !== null || this.keysList) return this.initMenu(handle);

    this.inPane = p.pane === true;
    this.parks = p.park === true;

    if (!available()) return;

    if (!this.inPane) writeShared(setShared, PLAYER, p.of ?? null);

    this.start(handle, p.after);
  }

  /** The copy's loops and first moves, on its runtime. */
  start(handle: FocusHandle, after: "pane" | "park" | undefined) {
    const run = (effect: Effect.Effect<void, never, PipApp | ViewServices>) => this.fx?.run(effect);

    run(events(this));
    // How the video is (playing, sound), once the view holds it; not there yet: the next state event says it.
    run(Effect.andThen(Effect.sleep(500), Effect.ignore(Player.use((x) => x.call("pip.sync", {})))));

    // Popped back in by the window out of Fireflies' ◧ or ⤓: on into a pane or a chip.
    if (!this.inPane && after !== undefined) run(Effect.andThen(Effect.sleep(400), command(this, after, KEYS_SIZE)));

    if (this.inPane) {
      // A pane from an earlier run (it is saved with its tab): no video comes.
      run(Effect.andThen(Effect.sleep(1500), Effect.flatMap(session, (s) => (Option.isNone(s) ? leave(this) : Effect.void))));
      // A chip: parks once it holds the video; unparked, the window comes back.
      run(Effect.repeat(Effect.suspend(() => (this.parks ? watchPark(this) : Effect.void)), Schedule.spaced(250)));
    }

    run(commands(this, handle, KEYS_SIZE));
  }

  key(e: KeyEvent, cx: Context) {
    const c = keyControl(e);

    if (c === null || ((c === "pane" || c === "unfocus" || Str.startsWith("to:")(c)) && this.inPane) || (c === "park" && this.parks)) return;

    if (c === "unfocus") this.fx?.run(Commands.use((x) => x.run("overlay.focus", { dir: "none" })));
    else this.command(c);

    cx.stop_propagation();
    cx.notify();
  }

  command(c: Command) {
    this.fx?.run(command(this, c, KEYS_SIZE));
  }

  /** One action on the player's native view; a refusal shows in the bar's title. */
  call(action: string) {
    this.fx?.run(call(this, action));
  }

  intoPane(park: boolean) {
    this.fx?.run(intoPane(this, park));
  }

  unpark() {
    this.fx?.run(unpark(this));
  }

  openKeys() {
    this.fx?.run(openKeys(this, KEYS_SIZE));
  }

  leave() {
    this.fx?.run(leave(this));
  }

  /** The copy ends (its window or pane closed, by us or by Fireflies): its loops with it. */
  override close() {
    const of = pipProps().of;

    if (this.menu === null && !this.inPane && of !== undefined && readShared(shared, PLAYER, null) === of) writeShared(setShared, PLAYER, null);

    return this.fx?.close();
  }

  controls(): readonly Control[] {
    return Arr.filter(CONTROLS, (c) => !(c.window === true && this.inPane));
  }

  /** A control's mark at text size `size`: its svg; its glyph lifted onto the middle line (GLYPH_DROP); in a plain layout its line icon where there is one. */
  mark(c: Control, color: Color, s: PlayerState, size = 11): Element {
    const m = c.mark;

    if ("icon" in m) return svg(`${ICONS}/${m.icon(s)}.svg`).size(12).text_color(color);

    if (!dithered() && m.plain !== null) return svg(`${PLAIN}/${m.plain}.svg`).size(12).flex_none().text_color(color);

    const text = label(m.glyph, s);

    return div().relative().top(-lift(text, size)).text_color(color).child(text);
  }

  /** Under the pointer: bright on the hover color, its `name` in the title. */
  hovers<E extends Element>(el: E, id: string, name: string): E {
    return el.on_hover((h, cx) => {
      if (h) this.hover = { id, name };
      else if (this.hover?.id === id) this.hover = null;

      cx.notify();
    });
  }

  button(t: Theme, c: Control) {
    const s: PlayerState = { playing: this.playing, muted: this.muted, snap: snapOn() };
    const on = this.hover?.id === c.id;
    const tone = on ? t.foreground : c.lit?.(s) === true ? t.accent : t.dim;

    return this.hovers(div().id(`pip-${c.id}`).flex_none().w(BAR).h_full().flex().items_center().justify_center()
      .when(on, (el) => el.bg(hoverBg(t))), c.id, label(c.name, s))
      // A press on a button isn't a drag of the window.
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.command(c.id); cx.notify(); })
      .child(this.mark(c, tone, s));
  }

  /** ⋯: the controls that didn't fit, as a popup under the pointer. */
  more(t: Theme, ids: readonly ControlId[]) {
    const on = this.hover?.id === "more";

    return this.hovers(div().id("pip-more").flex_none().w(BAR).h_full().flex().items_center().justify_center()
      .text_color(on ? t.foreground : t.dim).when(on, (el) => el.bg(hoverBg(t))), "more", "More")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.openMore(ids); })
      .child(glyph("⋯", "ellipsis", 12));
  }

  openMore(ids: readonly ControlId[]) {
    const parts = sections(Arr.filter(CONTROLS, (c) => Arr.contains(ids, c.id))).length;
    const height = ids.length * ROW + Math.max(0, parts - 1) * RULE + 10;

    this.fx?.run(Effect.asVoid(opened({ mod: MOD, kind: "popup", frame: "none", width: 240, height, props: { menu: ids, playing: this.playing, muted: this.muted, snap: snapOn() } })));
  }

  bar(t: Theme) {
    const { shown, more } = fit(this.controls(), this.width);
    // Section by section, a seam between; the ⋯ goes before ✕, the last on the bar.
    const items: Element[] = Arr.flatMap(sections(shown), (part, i) => [...(i > 0 ? [seam(t)] : []), ...Arr.map(part, (c) => this.button(t, c))]);

    if (more.length > 0) items.splice(items.length - 1, 0, this.more(t, Arr.map(more, (c) => c.id)));

    const focused = this.handle?.is_focused() === true;
    const title = this.error ?? this.hover?.name ?? "picture in picture";
    const tone = this.error !== null ? t.blocked : this.hover !== null ? t.foreground : t.dim;

    // The bar's edge turns blue while the player has the keyboard.
    return h_flex().id("pip-bar").h(BAR).flex_none().pl(8).items_center().text_size(pick(11, 11.5)).bg(t.background)
      .border_b(1).border_color(focused ? t.accent : t.border)
      .child(div().flex_1().min_w(0).truncate().text_color(tone).child(title))
      .children(items);
  }

  override render() {
    const t = theme();

    if (this.keysList) return this.renderKeys(t);

    if (this.menu !== null) return this.renderMenu(t);

    const of = pipProps().of;

    const body = available() && of !== undefined
      ? herdr.nativeView.new("pip", { kind: "pip", of }).child(div().size_full().bg("#000000"))
      : div().size_full().flex().items_center().justify_center().text_size(pick(11, 12)).text_color(t.dim).child("Picture in picture needs native views (macOS).");

    const handle = this.handle;

    // A 1 px line around the window in either look, square: a native video can't be clipped round.
    return v_flex().id("pip").size_full().bg(t.background).when(!this.inPane, (el) => el.border(1).border_color(t.border))
      .when(handle !== null, (el) => (handle === null ? el : el.track_focus(handle).on_key_down((e, cx) => this.key(e, cx)).on_mouse_down("left", () => handle.focus())))
      .on_size_change((size, cx) => { if (Math.abs(size.width - this.width) >= 1) { this.width = size.width; cx.notify(); } })
      .child(this.bar(t))
      .child(div().flex_1().min_h(0).relative().child(body));
  }

  // ---- the ⋯ menu (props { menu: control ids, playing, muted }) and the keys popup (props { keys })

  initMenu(handle: FocusHandle) {
    this.cursor = 0;
    handle.focus();
  }

  pick(c: Control) {
    // To the player (commands reach the shown copies; this one ignores them).
    this.fx?.run(Effect.andThen(closeOwn, Commands.use((x) => x.run(`pip.${c.id}`))));
  }

  /** The keys, keyhelp's overview in a popup: ? esc q close it. A popup is
   *  as tall as what's in it, and the overview fills its host absolutely (it
   *  adds no height): so the host is as tall as the list itself, KEYS_H. */
  renderKeys(t: Theme) {
    const handle = this.handle;
    const close = () => this.fx?.run(closeOwn);
    const view = frameBox(t, div().id("pip-keys").relative().w_full().h(KEYS_H).flex_none().bg(t.background));

    return (handle === null ? view : view.track_focus(handle))
      .on_key_down((e, cx) => { if (keysKey(e, true) !== null) { cx.stop_propagation(); close(); } })
      .child(keysView(t, { id: "pip-keys-view", title: "picture in picture", list: KEYS, narrow: true, close }));
  }

  menuRow(t: Theme, c: Control, i: number, s: PlayerState) {
    const on = i === this.cursor;
    const base = h_flex().id(`pm-${c.id}`).relative().h(ROW).px(12).gap(10).items_center().flex_none().text_size(pick(12, 12.5));

    return (dithered() ? base : base.mx(4))
      .text_color(on ? t.foreground : t.muted)
      .on_hover((h, cx) => { if (h) { this.cursor = i; cx.notify(); } })
      .on_click(() => this.pick(c))
      .when(on, (el) => lit(t, el, true))
      .child(div().relative().w(14).flex_none().flex().items_center().justify_center().child(this.mark(c, on || c.lit?.(s) === true ? t.accent : t.dim, s, 12)))
      .child(div().relative().flex_1().min_w(0).truncate().child(label(c.name, s)));
  }

  menuKey(e: KeyEvent, cx: Context, items: readonly Control[]) {
    const k = e.key;
    const to = menuMove(k, this.cursor, items.length);

    if (to !== null) {
      this.cursor = to;

      return cx.notify();
    }

    const picked = items[this.cursor];

    if (k === "enter" && picked !== undefined) return this.pick(picked);

    if (k === "escape" || k === "q") this.fx?.run(closeOwn);
  }

  renderMenu(t: Theme) {
    const menu = this.menu ?? [];
    const p = pipProps();
    const s: PlayerState = { playing: p.playing === true, muted: p.muted === true, snap: snapOn() };
    const items = Arr.filter(CONTROLS, (c) => Arr.contains(menu, c.id));

    this.cursor = Math.min(this.cursor, Math.max(0, items.length - 1));

    const handle = this.handle;
    const base = v_flex().id("pip-menu").size_full().bg(t.background);
    const view = (dithered() ? frameBox(t, base) : menuBox(t, base)).py(4);
    // The bar's seam lying down: as quiet, and short of the edges.
    const rule = () => div().relative().h(RULE).flex_none().mx(24).child(div().absolute().left(0).right(0).top(4).h(1).child(fill(seamTone(t), 1)));

    return (handle === null ? view : view.track_focus(handle))
      .on_key_down((e, cx) => this.menuKey(e, cx, items))
      .children(Arr.flatMap(sections(items), (part, n) => [
        ...(n > 0 ? [rule()] : []),
        ...Arr.map(part, (c) => this.menuRow(t, c, Option.getOrElse(Arr.findFirstIndex(items, (x) => x === c), () => 0), s)),
      ]));
  }
}
