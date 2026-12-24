// The script runner's footer, the keys overview, the password bar, a run's
// output and the hint to grant a terminal app management.

import { div, svg } from "gpui-kit";
import type { Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { Array as Arr, Effect } from "effect";
import { Exec, Hc, readShared, writeShared } from "@fireflies/kit";
import { closeOverlay, shared, setShared, window as appWindow } from "herdr";
import * as fireflies from "fireflies";
import type { Theme } from "herdr";
import { appManagement } from "./nix.ts";
import type { Run } from "./runs.ts";
import { elapsed, tone } from "./runs.ts";
import { keysHint, keysView } from "@fireflies/keyhelp";
import { CHORD, deckProps, SECTION, plain, FOOT, PROMPTS, HEAD, short, INPUT, NBSP, keepSpaces } from "./state.ts";
import type { PasswordBar, Output, Item } from "./state.ts";
import { toneColor } from "./paint.ts";
import { boxed, button, dithered, glyph, hairline, icon, pick, rule, titleBar } from "@fireflies/look";
import { asked } from "./actions.ts";
import { actionChip, badge, keyHint } from "./rows-view.ts";
import type { default as ScriptsDeck } from "./main.ts";
import { deckKeys } from "./main.ts";
import { inPane, move } from "./place.ts";


/** Opens the App Management setting and shows the core in Finder, on the run's machine; one that can't open is said (a toast). */
export function openGrant(v: ScriptsDeck, r: Run) {
  v.fx?.run(Effect.asVoid(Exec.use((x) => x.run("sh", ["-c", appManagement(fireflies.core()).open], { on: r.on }))), { redraw: false });
}

/** The bar along the bottom: what the cursor is on, quietly, and the keys
 *  that act on it as caps. Never the raw shell line: that's what the
 *  script row's own aside is for. */
export function footBar(v: ScriptsDeck, t: Theme, cur: Item | undefined) {
  const bar = h_flex().relative().h(FOOT).flex_none().px(12).gap(10).items_center().text_size(11)
    .child(rule(t, "top"));

  const left = (...kids: Element[]) => h_flex().flex_1().min_w(0).gap(6).items_center().children(kids);
  const keys = (...caps: (Element | null)[]) => h_flex().flex_none().gap(10).items_center().children(Arr.flatMap(caps, (c) => (c === null ? [] : [c])));
  // Every bar ends with the keys entry: ?, or cmd-k ? while the filter takes what's typed.
  const help = keysHint(t, "k-help", v.help, () => { v.help = !v.help; }, v.typing ? CHORD : "?");

  if (v.help) return bar.child(left(div().text_color(t.dim).child("every key"))).child(keys(keyHint(t, "k-esc", "esc", "back"), help));

  if (v.output !== null) {
    const r = v.output.r;

    return bar
      .child(left(div().flex_none().text_color(t.accent).child("↳"),
        badge(t, r.runner === "" ? "run" : r.runner, false),
        div().flex_none().text_color(toneColor(t, tone(r))).child(r.word),
        div().flex_none().text_color(t.dim).child(`after ${elapsed(r)}`)))
      .child(keys(v.output.grant ? keyHint(t, "k-grant", "o", "settings") : null, keyHint(t, "k-scroll", "j k", "scroll"), keyHint(t, "k-esc", "esc", "back"), help));
  }

  if (v.typing) {
    return bar
      .child(left(div().flex_none().text_color(t.accent).child("/"), div().min_w(0).truncate().text_color(t.muted).child(v.query === "" ? "type to filter" : `filtering "${v.query}"`)))
      .child(keys(keyHint(t, "k-enter", "enter", cur?.kind === "run" ? "watch" : "run"), keyHint(t, "k-esc", "esc", v.query === "" ? "list" : "clear"), help));
  }

  // q closes the deck (a pane: the pane) wherever the filter isn't typing; the
  // bar names it where it has room (? lists it always).
  if (cur === undefined) return bar.child(left(div().truncate().text_color(t.dim).child(v.folder === null || v.folder === "" ? "no folder here" : ""))).child(keys(keyHint(t, "k-close", "q", "close"), help));

  if (cur.kind === "run") {
    const r = cur.r;

    return bar
      .child(left(div().flex_none().text_color(t.accent).child("↳"), div().min_w(0).truncate().text_color(t.muted).child(r.name)))
      .child(keys(keyHint(t, "k-enter", "enter", r.live ? "watch" : "output"),
        keyHint(t, "k-stop", "x", asked(v, "stop", r) ? "x: stop it" : r.live ? "stop" : "remove"),
        keyHint(t, "k-again", "R", "again"), help));
  }

  return bar
    .child(left(div().flex_none().text_color(t.accent).child("↳"), div().min_w(0).truncate().text_color(t.muted)
      .child(cur.row.s.admin === undefined ? "in the background" : "asks for your password")))
    .child(keys(keyHint(t, "k-run", "enter", "run"), keyHint(t, "k-watch", "⇧enter", "& watch"), help));
}

/** ? : every key of the deck, in place of the scripts (keyhelp.ts). */
export function helpView(v: ScriptsDeck, t: Theme, h: number) {
  const rows = deckKeys(appWindow().platform === "macos" ? "⌘" : "ctrl-");

  return div().id("deck-help").relative().h(h).flex_none()
    .child(keysView(t, { id: "deck-keys", title: "scripts", list: rows, close: () => { v.help = false; } }));
}

/** The bar of a switch's password window (../nocturne/prompt.ts): its name,
 *  and cancel, which presses ctrl-c in the run (it ends "cancelled"). */
export function passwordBar(v: ScriptsDeck, t: Theme, bar: PasswordBar) {
  const { address, name } = bar;

  const cancel = () => {
    writeShared(setShared, PROMPTS, new Map([...readShared(shared, PROMPTS, new Map()), [address, { closed: true }]]));
    // ctrl-c in the run (it ends "cancelled"); hc that can't send it is said (a toast).
    v.fx?.run(Effect.asVoid(Hc.use((h) => h.run(["keys", address, "ctrl+c"]))), { redraw: false });

    const overlay = deckProps().overlay;

    if (overlay !== undefined) closeOverlay(overlay);
  };

  return h_flex().id("pw-bar").size_full().px(12).gap(8).items_center().text_size(12)
    .child(svg(icon("lock", "lock")).size(pick(9, 12)).flex_none().text_color(t.working))
    .child(div().min_w(0).truncate().text_color(t.foreground).child(name))
    .child(div().flex_none().text_color(t.dim).child("· password"))
    .child(hairline(t))
    .child(passwordHint(t))
    // Cancel always shows; the name truncates (an ellipsis) once the hint has gone.
    .child(actionChip(t, "pw-cancel", "cancel", t.blocked, cancel));
}

/** The password bar's height for its hint, and the line the hint wraps onto (hidden) without room. */
const HINT_H = 18;

/** "enter · ctrl-c", whole or not at all: it gives up its room before the
 *  name does (flex_shrink), and short of its full width it wraps past a
 *  zero-wide first item onto a second line the row's height hides, so it's
 *  never cut mid-word. */
function passwordHint(t: Theme) {
  return h_flex().id("pw-hint").flex_wrap().items_center().h(HINT_H).min_w(0).flex_shrink(1000).overflow_hidden()
    .child(div().w(0).h(HINT_H).flex_none())
    .child(div().flex_none().text_size(11).text_color(t.dim).child("enter · ctrl-c"));
}

/** The output panel: the run's state, then its lines, the last ones at the bottom. */
export function outputView(v: ScriptsDeck, t: Theme, h: number, o: Output) {
  const { r, lines, back, grant } = o;
  const LINE = 15;
  const HINT = 88;
  const shown = Math.max(1, Math.floor((h - SECTION - 12 - (grant ? HINT : 0)) / LINE));
  const all = lines ?? ["reading…"];
  const end = Math.max(0, all.length - back);
  const view = Arr.drop(Arr.take(all, end), Math.max(0, end - shown));

  o.shown = shown;

  return v_flex().id("output").h(h).flex_none()
    .on_scroll_wheel((e, cx) => {
      const step = Math.round(-e.delta.y / LINE);

      if (step === 0) return;

      o.back = Math.max(0, Math.min(all.length - shown, back - step));
      cx.notify();
    })
    .child(h_flex().h(SECTION).flex_none().px(12).pt(6).gap(8).items_center().text_size(11)
      .child(actionChip(t, "out-back", "‹ back", null, (cx) => { v.output = null; cx.notify(); }))
      .child(div().flex_none().text_color(t.foreground).child(r.name))
      .child(hairline(t))
      .child(div().flex_none().text_color(t.dim).child(back > 0 ? `${back} lines up` : "the end")))
    .when(grant, (el) => el.child(grantHint(v, t, r, HINT)))
    .child(v_flex().flex_1().min_h(0).overflow_hidden().px(12).pt(6).pb(6).justify_end()
      .children(Arr.map(view, (l, i) => div().id(`ol-${i}`).h(LINE).flex_none().text_size(11).text_color(t.muted).truncate()
        .child(outputLine(l)))));
}

/** Why a nix-darwin switch couldn't update its apps, and the way to fix it
 *  (nix.ts appManagement): open the setting and show the core in Finder. */
export function grantHint(v: ScriptsDeck, t: Theme, r: Run, h: number) {
  return boxed(t, v_flex().id("grant").h(h).flex_none().mx(12).mt(6).px(10).py(6).gap(4), t.blocked)
    .child(h_flex().h(22).flex_none().gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.blocked).child("Couldn't update Nix Apps"))
      .child(button(t, div().id("grant-open").flex_none().h(22).px(8).flex().items_center().text_size(11))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); openGrant(v, r); })
        .child("Open settings")))
    .child(div().text_size(11).line_height("15px").text_color(t.foreground).child(`${appManagement(fireflies.core()).hint}.`));
}

/** The deck's head: its mark, "Scripts", the folder (and machine). */
/** ◧ into a pane, or from a pane ⧉ out over the tab (place.ts). */
function moveChip(v: ScriptsDeck, t: Theme): Element {
  const pane = inPane(v);

  return h_flex().id("scripts-move").flex_none().h(20).px(6).items_center().text_size(11).text_color(t.dim)
    .hover((s) => s.text_color(t.foreground))
    .tooltip(pane ? "Out over the tab · ctrl-t" : "Into a pane · ctrl-t")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      move(v);
      cx.notify();
    })
    .child(glyph(pane ? "⧉" : "◧", pane ? "app-window" : "panel-left"));
}

export function deckHead(v: ScriptsDeck, t: Theme): Element {
  const where = div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).flex().justify_end().child(short(v.folder) + (v.on !== null && v.on !== "" ? ` on ${v.on}` : ""));

  // A plain layout's window: the shared title bar (@fireflies/look, concept A).
  if (!dithered()) return titleBar(t, { id: "scripts-head", art: "play", plain: "play", title: "Scripts" }, [where, moveChip(v, t)]);

  return h_flex().relative().h(HEAD).flex_none().px(12).gap(10).items_center()
        .child(svg(icon("play", "play")).size(9).flex_none().text_color(t.accent))
        .child(div().flex_none().text_size(12).text_color(t.foreground).child("Scripts"))
        .child(where)
        .child(moveChip(v, t))
        .child(rule(t, "bottom"));
}

/** An output line as drawn: its escapes gone, its spaces kept, an empty one a space wide. */
function outputLine(l: string): string {
  const shown = keepSpaces(plain(l));

  return shown === "" ? NBSP : shown;
}

/** What the filter line says at its end: what is being read (nix, the folder), else the count. */
function countWords(v: ScriptsDeck, n: number): string {
  if (v.nix === "evaluating") return "nix…";

  if (v.looking && v.scripts !== null) return "looking…";

  if (v.nix === "failed") return `nix eval failed · ${n}`;

  return n > 0 ? `${n}` : "";
}

/** The filter line: / and what's typed (a caret while typing), what's being
 *  read (nix, the folder) or the count of `n` scripts. */
export function filterLine(v: ScriptsDeck, t: Theme, n: number): Element {
  return h_flex().relative().h(INPUT).flex_none().mx(12).gap(8).items_center()
        .on_mouse_down("left", (_e, cx) => { v.typing = true; cx.notify(); })
        .child(div().flex_none().text_size(12).text_color(v.typing ? t.accent : t.dim).child("/"))
        .child(h_flex().flex_1().min_w(0).h_full().items_center().text_size(12)
          .when(v.query !== "", (el) => el.child(div().flex_none().text_color(t.foreground).child(keepSpaces(v.query))))          .when(v.typing, (el) => el.child(div().flex_none().w(1).h(14).bg(t.accent).loop("opacity", { from: 0, to: 1, period: 1000 })))
          .when(v.query === "" && !v.typing, (el) => el.child(div().text_color(t.dim).child("filter"))))
        .child(div().flex_none().text_size(10).text_color(t.dim).child(countWords(v, n)))
        .child(rule(t, "bottom", { height: 1, color: t.muted, opacity: 0.6 }));
}
