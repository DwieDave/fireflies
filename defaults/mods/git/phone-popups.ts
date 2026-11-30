// The git window's popups on a phone (phone.ts): the same popups (popups.ts:
// their options, their answers) drawn for a finger. A menu is a hold's menu
// at the foot (no keys shown); a confirm, a prompt and the commit message are
// sheets at the foot with their buttons, over the veil. The keys overview
// can't open there (no key reaches it): it keeps the desktop's drawing.

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, Textarea, h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { barButton, field, heldMenu, menuBox, veil } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import type { CommitPopup, ConfirmPopup, MenuItem, PromptPopup } from "./popup-types.ts";
import type { default as GitView } from "./main.ts";

/** A menu's rows as a held menu's entries: a section a greyed line, an item run as its key would. */
function menuItems(v: GitView, items: readonly MenuItem[]): HeldItem[] {
  return Arr.map(items, (it, i): HeldItem => {
    if (it.section !== undefined) return { id: `gp-mi-${i}`, label: Str.toUpperCase(it.section), off: true, go: () => {} };

    return { id: `gp-mi-${i}`, label: it.label, sub: it.sub ?? null, danger: it.danger === true, off: it.off === true, go: (cx: Context) => v.popups.runItem(it, cx) };
  });
}

/** A sheet at the foot of the view over the veil: `kids` in the look's menu frame; a press on the veil runs `close` (null: it stays). */
function footSheet(t: Theme, d: Density, id: string, kids: readonly Element[], close: ((cx: Context) => void) | null): Element {
  const box = v_flex().id(`${id}-box`).absolute().left(8 + d.insets.left).right(8 + d.insets.right).bottom(8 + d.insets.bottom).gap(12).p(16)
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); })
    .children(kids);

  const shade = veil(`${id}-veil`).on_mouse_down("left", (_e, cx) => {
    cx.stop_propagation();
    close?.(cx);
    cx.notify();
  });

  return div().id(id).absolute().inset_0().child(shade).child(menuBox(t, box));
}

/** A sheet's title and its words. */
const said = (t: Theme, d: Density, title: string, text: string | null, danger = false): Element[] => [
  div().text_size(d.title).text_color(danger ? t.blocked : t.foreground).child(title),
  ...(text === null || Str.isEmpty(text) ? [] : [div().text_size(d.small).text_color(t.muted).child(text)]),
];

/** A confirm: its words, its toggles as rows, cancel and the yes (red when it destroys). */
function confirmSheet(v: GitView, t: Theme, d: Density, p: ConfirmPopup): Element {
  const checks = Arr.map(p.checks, (c, i) => h_flex().id(`gp-cf-c-${i}`).h(d.hit).gap(12).items_center().text_size(d.text).text_color(t.foreground)
    .child(div().w(18).text_color(c.on ? t.accent : t.muted).child(c.on ? "■" : "□")).child(c.label)
    .on_click((_e, cx) => {
      c.on = !c.on;
      cx.notify();
    }));

  const lines = Arr.map(p.lines, ([text]) => div().text_size(d.small).text_color(t.muted).child(text));
  const yes = (cx: Context) => v.popups.yes(p, cx);

  const buttons = p.error
    ? [barButton(t, d, { id: "gp-cf-yes", label: "close", solid: true, grow: 1, go: yes })]
    : [barButton(t, d, { id: "gp-cf-no", label: "cancel", grow: 1, go: () => v.popups.close() }),
      barButton(t, d, { id: "gp-cf-yes", label: p.danger ? "yes, do it" : "confirm", solid: !p.danger, danger: p.danger, grow: 1, go: yes })];

  return footSheet(t, d, "gp-confirm", [...said(t, d, p.title, p.text, p.danger), ...lines, ...checks, h_flex().gap(10).children(buttons)], () => v.popups.close());
}

/** A prompt: its field, its note, its completions (a tap puts one in), cancel and ok. */
function promptSheet(v: GitView, t: Theme, d: Density, p: PromptPopup): Element {
  const picks = Arr.map(v.popups.suggestions(p), (s, i) => h_flex().id(`gp-pr-s-${i}`).h(d.hit).gap(10).items_center().text_size(d.text).text_color(t.foreground)
    .child(s.value).child(div().text_size(d.small).text_color(t.dim).child(s.sub ?? ""))
    .on_click((_e, cx) => {
      p.input.set_value(s.value);
      cx.notify();
    }));

  return footSheet(t, d, "gp-prompt", [
    ...said(t, d, p.title, p.note),
    field(t, d, "gp-pr-field", Input.new(p.input).w_full().text_size(d.text).text_color(t.foreground)),
    ...picks,
    h_flex().gap(10)
      .child(barButton(t, d, { id: "gp-pr-no", label: "cancel", grow: 1, go: () => v.popups.close() }))
      .child(barButton(t, d, { id: "gp-pr-ok", label: "ok", solid: true, grow: 1, go: (cx) => v.popups.submit(cx) })),
  ], null);
}

/** The commit message: the summary, the description, keep the draft and commit. */
function commitSheet(v: GitView, t: Theme, d: Density, p: CommitPopup): Element {
  return footSheet(t, d, "gp-commit", [
    ...said(t, d, p.title, v.commitWhat()),
    field(t, d, "gp-cm-sum", Input.new(p.input).w_full().text_size(d.text).text_color(t.foreground)),
    field(t, d, "gp-cm-desc", Textarea.new(p.desc).w_full().h(120).text_size(d.text).text_color(t.foreground)),
    h_flex().gap(10)
      .child(barButton(t, d, { id: "gp-cm-no", label: p.draft ? "keep draft" : "cancel", grow: 1, go: () => v.popups.cancelCommit(p) }))
      .child(barButton(t, d, { id: "gp-cm-ok", label: "commit", solid: true, grow: 1, go: (cx) => v.popups.submit(cx) })),
  ], null);
}

/** The open popup, drawn for a finger. */
export function phonePopup(v: GitView, t: Theme, d: Density): Element | null {
  const p = v.popups.top;

  if (p === null) return null;

  switch (p.kind) {
    case "menu": {
      const items = Arr.isReadonlyArrayNonEmpty(p.items) ? menuItems(v, p.items) : [{ id: "gp-mi-empty", label: p.empty ?? "Nothing here", off: true, go: () => {} }];

      return heldMenu(t, d, { id: "gp-menu", title: p.title, items, close: () => v.popups.close() }, v.size);
    }

    case "confirm": return confirmSheet(v, t, d, p);
    case "prompt": return promptSheet(v, t, d, p);
    case "commit": return commitSheet(v, t, d, p);
    default: return v.popups.render(t, v.size);
  }
}
