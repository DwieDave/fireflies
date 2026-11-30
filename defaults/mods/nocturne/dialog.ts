// Fireflies' own dialogs in Nocturne's look: square, 1-bit, a title over a
// dithered horizon line. The layout's prompt_mod and confirm_mod (DwieDave
// fork) open this mod with the shipped dialogs' props plus `dialog`:
//   prompt   { title, value, hint, command }  a name (rename tab / space);
//            Enter saves (runs command with { name }), Esc cancels; Tab /
//            Shift-Tab go name → cancel → save, wrapping, ← → between the
//            buttons, Enter (or Space) presses the focused one, cmd-enter
//            saves from anywhere; on a button (not in the field) q cancels
//   confirm  { title, detail, command }       before something destructive;
//            Enter confirms (runs command), Esc keeps; Tab / ← → / h l move
//            between keep and confirm (confirm first), Enter / Space press,
//            y confirms, n or q keeps
// Both take their keys the way every form does (form-keys.ts) and name them
// in the button row.
// Colors from theme() only.

import { div } from "gpui-kit";
import type { ClickEvent, Color, Context, Element, FocusHandle, KeyEvent, MouseButtonEvent } from "gpui-kit";
import type { Props } from "gpui-shell";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme, window as appWindow } from "herdr";
import type { Theme } from "herdr";
import { dither, tracked } from "./kit.ts";
import { formKey, formHints, bindTab, tabActions } from "@fireflies/form-keys";
import type { FormHint, Stop } from "@fireflies/form-keys";
import { edge } from "@fireflies/tones";
import { Array as Arr, Option, String as Str, Schema } from "effect";
import { StoredCommandSchema, commandOf, argsOf } from "./schemas.ts";
import type { Command } from "./schemas.ts";
import { replaceWith } from "@fireflies/kit";
import { CARD_HEAD, button as lookButton, dithered, frameBox, kbd, pick } from "@fireflies/look";

const stop = (_e: MouseButtonEvent, cx: Context) => cx.stop_propagation();
const cap = (s: string | undefined) => replaceWith(/^./, (m) => Str.toUpperCase(m[0]))(s ?? "");

/** The props Fireflies opens the dialogs with (the shipped dialogs' own): the command
 *  a dialog runs (the prompt adds { name } to its arguments). */
const DialogPropsSchema = Schema.Struct({ title: Schema.optionalKey(Schema.String), value: Schema.optionalKey(Schema.String), hint: Schema.optionalKey(Schema.String), detail: Schema.optionalKey(Schema.String), command: Schema.optionalKey(StoredCommandSchema), overlay: Schema.optionalKey(Schema.String) });

const isDialogProps = Schema.is(DialogPropsSchema);

type DialogProps = typeof DialogPropsSchema.Type;

/** This dialog's props, proven (else none). */
const dialogProps = (): DialogProps => {
  const p = props();

  return isDialogProps(p) ? p : {};
};

/** The command this dialog runs, or null. */
const commandNow = (): Command | null => {
  const c = dialogProps().command;

  return c != null ? commandOf(c) : null;
};

/** Closes this dialog's overlay. */
const closeMe = (): void => {
  const id = dialogProps().overlay;

  if (id != null && id !== "") closeOverlay(id);
};

/** The title row: the words, "esc" at the right, the horizon under it; in a
 *  plain layout upstream's header row (the words, an esc key, a 1 px line). */
function titleRow(t: Theme, title: string, danger = false): Element {
  if (!dithered()) {
    return h_flex().h(CARD_HEAD + 4).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().font_semibold().text_size(12.5).text_color(danger ? t.blocked : t.foreground).child(title))
      .child(kbd(t, "esc"));
  }

  return h_flex().relative().h(34).flex_none().px(14).items_center()
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(title))
    .child(div().text_size(11).text_color(t.dim).child("esc"))
    .child(div().absolute().left(0).right(0).bottom(0).h(2).child(dither(edge(t), 1)));
}

/** A square button: `strong` fills on hover in its color, the other is a quiet
 *  chip. `focused` (the keyboard's) looks hovered, edged in the accent. */
function button(t: Theme, id: string, label: string, color: Color, strong: boolean, action: () => void, focused = false): Element {
  if (!dithered()) return plainButton(t, id, label, color, strong, action, focused);

  return div().id(id).flex_none().h(24).px(10).flex().items_center().text_size(11)
    .border(1).border_color(focused ? (strong ? color : t.accent) : strong ? color : edge(t)).text_color(strong ? color : t.muted)
    .when(focused, (el) => (strong ? el.bg(color).text_color(t.background) : el.text_color(t.foreground).bg(edge(t))))
    .hover((s) => (strong ? s.bg(color).text_color(t.background) : s.text_color(t.foreground).bg(edge(t))))
    .on_mouse_down("left", stop)
    .on_click((_e: ClickEvent, cx: Context) => {
      cx.stop_propagation();
      action();
    })
    .child(label);
}

/** `el` with its corners rounded `n` px in a plain layout (nocturne's stay square, untouched). */
const roundIn = (el: Element, n: number): Element => (dithered() ? el : el.rounded(n));

/** A dialog's button as upstream draws it: 28 px, rounded; `strong` filled in its
 *  color, the other raised; the keyboard's ringed in the accent. */
function plainButton(t: Theme, id: string, label: string, color: Color, strong: boolean, action: () => void, focused: boolean): Element {
  const base = div().id(id).flex_none().h(28).px(12).flex().items_center().text_size(12);
  const look = strong ? base.bg(color).text_color(t.background).rounded(6).border(1).border_color(color).hover((s) => s.opacity(0.9)) : lookButton(t, base);

  return (focused ? look.border_color(t.accent) : look)
    .on_mouse_down("left", stop)
    .on_click((_e: ClickEvent, cx: Context) => {
      cx.stop_propagation();
      action();
    })
    .child(label);
}

const mac = () => appWindow().platform === "macos";

/** The keys, named on the left of the button row (the dialog keeps its height). */
function hintLine(t: Theme, hs: readonly FormHint[]): Element {
  // A key: nocturne's accent letters, or upstream's key chip.
  const key = (k: string) => (dithered() ? div().text_color(t.accent).child(k) : kbd(t, k));

  return h_flex().flex_1().min_w(0).gap(8).items_center().text_size(10).overflow_hidden()
    .children(Arr.map(hs, ([k, w], i) => h_flex().id(`dh-${i}`).flex_none().gap(4).child(key(k)).child(div().text_color(t.dim).child(w))));
}

/** The hints with q beside esc, where q cancels too (not while the field types). */
const withQ = (hs: readonly FormHint[]): FormHint[] => Arr.map(hs, ([k, w]) => [k === "esc" ? "esc q" : k, w]);

/** The dialog's box: nocturne's square edge-toned frame, or upstream's rounded popover. */
function frame(t: Theme, id: string): Element {
  if (!dithered()) return frameBox(t, v_flex().id(id).w_full().min_h(0).text_color(t.foreground));

  return v_flex().id(id).w_full().min_h(0).bg(t.background).border(1).border_color(edge(t)).text_color(t.foreground);
}

/** The prompt's stops. */
type PromptAt = "input" | "cancel" | "save";

// The prompt's stops in tab order (form-keys.ts).
const PROMPT: readonly (Stop & { readonly id: PromptAt })[] = [{ id: "input", kind: "text" }, { id: "cancel", kind: "button" }, { id: "save", kind: "button", submit: true }];

/** The confirm's buttons. */
type ConfirmAt = "go" | "keep";

// The confirm's: confirm first (it has the keyboard when the dialog opens).
const CONFIRM: readonly (Stop & { readonly id: ConfirmAt })[] = [{ id: "go", kind: "button", submit: true }, { id: "keep", kind: "button" }];

export class Prompt {
  input: InputState | null = null;
  handle: FocusHandle | null = null;
  at: PromptAt = "input"; // the keyboard's

  init(_props: Props | undefined, cx: Context): void {
    const value = dialogProps().value ?? "";
    const input = InputState.new({ value, placeholder: "name" });

    this.input = input;

    if (value !== "") input.set_selected_range({ start: 0, end: value.length });

    input.on("submit", () => this.save());
    input.focus();
    // The overlay takes focus once it's shown; take it back.
    cx.timer.after(600, () => {
      if (this.at === "input") input.focus();
    });
    this.handle = cx.focus_handle();
    bindTab(cx); // tab / shift-tab reach the key handler (form-keys.ts)
    this.at = "input";
  }

  close(): void {
    closeMe();
  }

  /** The keys the dialog takes before the name field (form-keys.ts):
   *  moving between the field and the buttons, and pressing a button. */
  key(e: KeyEvent, cx: Context): void {
    const at = Option.getOrElse(Arr.findFirstIndex(PROMPT, (s) => s.id === this.at), () => -1);
    const a = formKey(PROMPT, at, e.key, e.modifiers, e.key_char ?? null);

    // The field's own: letters, and a plain enter (its "submit" saves).
    if (a == null || a.act === "type" || (a.act === "submit" && this.at === "input" && !e.modifiers.platform && !e.modifiers.control)) return;

    const go = (i: number) => {
      this.at = PROMPT[i]?.id ?? "input";

      if (this.at === "input") this.input?.focus();
      else this.handle?.focus();
    };

    if (a.act === "cancel") this.close();
    else if (a.act === "move") go(a.to);
    else if (a.act === "submit" || (a.act === "press" && this.at === "save")) this.save();
    else if (a.act === "press") this.close();
    else if (this.at !== "input" && e.key === "q" && !e.modifiers.shift) this.close();
    else if (this.at !== "input" && (e.key === "h" || e.key === "l")) go(Option.getOrElse(Arr.findFirstIndex(PROMPT, (s) => s.id === (this.at === "save" ? "cancel" : "save")), () => -1));

    cx.stop_propagation();
    cx.notify();
  }

  save(): void {
    const command = commandNow();
    const name = Str.trim(this.input?.value() ?? "");

    this.close();

    if (command != null) run(command.name, argsOf(command, new Map([["name", name]])));
  }

  render(): Element {
    const t = theme();
    const p = dialogProps();
    const input = this.input;
    const hints = formHints(PROMPT, Option.getOrElse(Arr.findFirstIndex(PROMPT, (s) => s.id === this.at), () => -1), { mac: mac(), submit: "save" });

    return tracked(frame(t, "nocturne-prompt"), this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .map((el) => tabActions(el, (e, cx) => this.key(e, cx)))
      .child(titleRow(t, cap(p.title)))
      .child(v_flex().px(14).pt(12).pb(12).gap(6)
        .child(roundIn(div().h(pick(26, 30)).px(pick(6, 8)).flex().items_center().border(1).border_color(this.at === "input" ? t.accent : pick(edge(t), t.input)).bg(t.background), 6)
          .on_mouse_down("left", stop)
          .when(Boolean(input), (el) => (input != null ? el.child(Input.new(input).flex_1().h_full().text_size(12).text_color(t.foreground)) : el)))
        .when(Boolean(p.hint), (el) => el.child(div().text_size(11).text_color(t.dim).child(p.hint ?? "")))
        .child(h_flex().pt(6).gap(6).items_center()
          .child(hintLine(t, this.at === "input" ? hints : withQ(hints)))
          .child(button(t, "pm-cancel", "cancel", t.muted, false, () => this.close(), this.at === "cancel"))
          .child(button(t, "pm-save", "save", t.accent, true, () => this.save(), this.at === "save"))));
  }
}

export class Confirm {
  handle: FocusHandle | null = null;
  at: ConfirmAt = "go"; // the keyboard's button: "go" (confirm) | "keep"

  init(_props: Props | undefined, cx: Context): void {
    const handle = cx.focus_handle();

    this.handle = handle;
    bindTab(cx); // tab / shift-tab reach the key handler (form-keys.ts)
    handle.focus();
    // The overlay takes focus once it's shown; take it back.
    cx.timer.after(600, () => handle.focus());
    this.at = "go";
  }

  key(e: KeyEvent, cx: Context): void {
    const k = e.key;
    const m = e.modifiers;
    const a = formKey(CONFIRM, Option.getOrElse(Arr.findFirstIndex(CONFIRM, (s) => s.id === this.at), () => -1), k, m, e.key_char ?? null);

    if (a == null) return;

    const plain = !m.control && !m.shift;

    if (plain && k === "y") this.yes();
    else if (plain && (k === "n" || k === "q")) this.close();
    else if (plain && (k === "h" || k === "l")) this.at = this.at === "go" ? "keep" : "go";
    else if (a.act === "move") this.at = CONFIRM[a.to]?.id ?? "go";
    else if (a.act === "submit" || (a.act === "press" && this.at === "go")) this.yes();
    else if (a.act === "cancel" || a.act === "press") this.close();
    else return;

    cx.stop_propagation();
    cx.notify();
  }

  close(): void {
    closeMe();
  }

  yes(): void {
    const command = commandNow();

    this.close();

    if (command != null) run(command.name, argsOf(command));
  }

  render(): Element {
    const t = theme();
    const p = dialogProps();

    const box = tracked(frame(t, "nocturne-confirm").relative(), this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .map((el) => tabActions(el, (e, cx) => this.key(e, cx)));

    // Destructive: a red edge down the left, like the sidebar's inline confirms (plain: the title in red).
    return (dithered() ? box.child(div().absolute().left(0).top(0).bottom(0).w(2).bg(t.blocked)) : box)
      .child(titleRow(t, p.title ?? "Are you sure?", true))
      // As tall as its words (the dialog fits its content), scrolling past 240 px.
      .child(div().id("confirm-detail").max_h(240).px(14).pt(10).overflow_y_scrollbar()
        .text_size(11).line_height("17px").text_color(t.muted).child(p.detail ?? ""))
      .child(h_flex().px(14).pb(12).pt(6).gap(6).items_center()
        .child(hintLine(t, withQ(formHints(CONFIRM, Option.getOrElse(Arr.findFirstIndex(CONFIRM, (s) => s.id === this.at), () => -1), { mac: mac(), submit: "confirm", cancel: "keep" }))))
        .child(button(t, "cf-keep", "keep", t.muted, false, () => this.close(), this.at === "keep"))
        .child(button(t, "cf-go", "confirm", t.blocked, true, () => this.yes(), this.at === "go")));
  }
}
