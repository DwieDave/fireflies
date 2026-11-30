// The GitHub window's forms on a phone (phone.ts): the same forms (form.ts:
// a new pull request, prForm.ts; a workflow run, dispatchForm.ts: their
// fields, checks, review and send) drawn for a finger, as the databases
// window's connection form is (databases/phone-forms.ts). The form takes the
// sheet: each field under its name at the touch sizes (the look's field(),
// text 14, 48 tall), a toggle a row as tall as a finger, a list field a
// field that opens its list as a sheet at the foot (rows 44 tall, the filter
// on top; a multi stays open until done); the review shows the commands at
// the phone's sizes; cancel / review and back / send sit in the bar. The
// tab order and the keys stay the desktop's (a hardware keyboard still
// reaches them).

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, Textarea, h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, String as Str } from "effect";
import { actionBar, barButton, field, footSheet, groupHead, sheetHead } from "@fireflies/look";
import type { Density } from "@fireflies/look";
import type { Field, ListField } from "./form-fields.ts";
import type { default as GitHub } from "./main.ts";

/** A tab's open form. */
export type OpenForm = NonNullable<ReturnType<GitHub["shown"]>["form"]>;

/** A list field's value in words (none: its placeholder). */
function shownValue(f: ListField): string {
  const say = (x: string) => f.display?.(x) ?? x;

  if (f.kind === "choice") return f.value === "" ? f.placeholder ?? "" : say(f.value);

  return Arr.isReadonlyArrayNonEmpty(f.value) ? Arr.join(Arr.map(f.value, say), ", ") : f.placeholder ?? "none";
}

/** A field's name over it: its hint beside the name, what's wrong under it. */
function labelled(t: Theme, d: Density, form: OpenForm, f: Field, part: Element): Element {
  const error = form.errors.get(f.id) ?? null;

  return v_flex().id(`ghp-fl-${f.id}`).gap(6)
    .child(h_flex().gap(8).items_baseline().text_size(d.small)
      .child(div().text_color(t.muted).child(f.required === true ? `${f.label} *` : f.label))
      .when(f.hint !== undefined, (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(f.hint ?? ""))))
    .child(part)
    .when(error !== null, (el) => el.child(div().text_size(d.small).text_color(t.blocked).child(error ?? "")));
}

/** A toggle as a row a finger can hit: its box, its name, its note. */
function toggleRow(t: Theme, d: Density, form: OpenForm, f: Extract<Field, { readonly kind: "toggle" }>): Element {
  return h_flex().id(`ghp-ff-${f.id}`).min_h(d.hit).gap(12).items_center().text_size(d.text).text_color(t.foreground).cursor_pointer()
    .on_click((_e, cx) => {
      form.flip(f, cx);
      cx.notify();
    })
    .child(div().w(18).flex_none().text_color(f.value ? t.accent : t.muted).child(f.value ? "■" : "□"))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(div().child(f.label))
      .when(f.note !== undefined, (el) => el.child(div().text_size(d.small).text_color(t.dim).child(f.note ?? ""))));
}

/** One field, drawn for a finger. */
function fieldPart(t: Theme, d: Density, form: OpenForm, f: Field): Element {
  const id = `ghp-ff-${f.id}`;

  switch (f.kind) {
    case "toggle": return toggleRow(t, d, form, f);
    case "text":
    case "number": return labelled(t, d, form, f, field(t, d, id, Input.new(form.inputOf(f)).w_full().text_size(d.text).text_color(t.foreground)));
    case "area": return labelled(t, d, form, f, field(t, d, id, Textarea.new(form.areaOf(f)).w_full().h(140).text_size(d.text).text_color(t.foreground)));
    default: {
      const said = shownValue(f);
      const empty = f.kind === "choice" ? f.value === "" : !Arr.isReadonlyArrayNonEmpty(f.value);

      const box = field(t, d, id, h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_color(empty ? t.dim : t.foreground).child(said))
        .child(div().flex_none().text_color(t.muted).child("▾")))
        .cursor_pointer()
        .on_click((_e, cx) => {
          form.openPicker(f, "", cx);
          cx.notify();
        });

      return labelled(t, d, form, f, box);
    }
  }
}

/** The fields in a column, each group under its name. */
function editBody(t: Theme, d: Density, form: OpenForm): Element {
  const parts = Arr.flatMap(form.fields, (f) => [...(f.group === undefined ? [] : [groupHead(t, d, f.group)]), fieldPart(t, d, form, f)]);

  return v_flex().id("ghp-form").flex_1().min_h(0).overflow_y_scroll().px(d.gutter).pb(16).gap(14).children(parts);
}

/** The review: the commands that will run, in order, at the phone's sizes; why a send failed. */
function reviewBody(t: Theme, d: Density, form: OpenForm): Element {
  const cmds = form.spec.commands?.() ?? [];
  const note = form.spec.confirmNote?.() ?? "";

  const lines = Arr.map(cmds, (c, i) => v_flex().id(`ghp-fc-${i}`).gap(6)
    .child(h_flex().gap(8).text_size(d.small).text_color(t.muted).child(div().flex_none().text_color(t.accent).child(String(i + 1))).child(div().flex_1().min_w(0).child(c.label)))
    .child(div().px(12).py(10).text_size(13).text_color(t.foreground).bg(t.canvas).child(c.line)));

  return v_flex().id("ghp-form").flex_1().min_h(0).overflow_y_scroll().px(d.gutter).py(12).gap(16)
    .children(lines)
    .when(note !== "", (el) => el.child(div().text_size(d.small).text_color(t.muted).child(note)))
    .when(form.sendError !== "", (el) => el.child(div().text_size(d.small).text_color(t.blocked).child(`failed: ${form.sendError}`)));
}

/** A form (a new pull request, a workflow run) as the whole sheet: its fields for a finger, review and send in the bar. */
export function formSheet(t: Theme, d: Density, form: OpenForm): Element[] {
  const review = form.stage !== "edit";

  const buttons = form.stage === "sending"
    ? [barButton(t, d, { id: "ghp-form-sending", label: "sending…", grow: 1, off: true, go: () => {} })]
    : review
      ? [barButton(t, d, { id: "ghp-form-back", label: "back", grow: 1, go: (cx) => form.back(cx) }), barButton(t, d, { id: "ghp-form-send", label: form.sendError === "" ? form.spec.sendWord ?? "send" : "try again", solid: true, grow: 1, go: (cx) => form.send(cx) })]
      : [barButton(t, d, { id: "ghp-form-cancel", label: "cancel", grow: 1, go: () => form.cancel() }), barButton(t, d, { id: "ghp-form-review", label: "review", solid: true, grow: 1, go: (cx) => form.review(cx) })];

  return [
    sheetHead(t, d, { id: "ghp-head", title: form.spec.title, sub: review ? "check what will be sent" : "fill in, then review", art: "moon-6", plain: "git-pull-request", back: (cx) => (review ? form.back(cx) : form.cancel()) }),
    review ? reviewBody(t, d, form) : editBody(t, d, form),
    actionBar(t, d, "ghp-bar", [h_flex().gap(10).children(buttons)]),
  ];
}

/** A list field's list, open: a sheet at the foot with the filter and the rows; a tap picks (a multi's flips and stays). */
export function formPicker(t: Theme, d: Density, form: OpenForm, height: number): Element | null {
  const p = form.picker;

  if (p === null) return null;

  const f = p.field;
  const rows = form.rows(f, p.query.value());

  const close = (cx: Context) => {
    p.query.release();
    form.picker = null;
    form.focusField(cx);
  };

  const on = (value: string) => (f.kind === "choice" ? f.value === value : f.value.includes(value));

  const list = rows === null ? [div().min_h(d.hit).flex().items_center().text_size(d.text).text_color(t.dim).child("reading…")]
    : !Arr.isReadonlyArrayNonEmpty(rows) ? [div().min_h(d.hit).flex().items_center().text_size(d.text).text_color(t.dim).child("nothing matches")]
    : Arr.map(rows, (r, i) => h_flex().id(`ghp-fpick-${i}`).min_h(d.hit).gap(12).items_center().text_size(d.text).cursor_pointer()
      .on_click((_e, cx) => {
        form.pick(f, r, cx);
        cx.notify();
      })
      .child(div().w(18).flex_none().text_color(on(r.value) ? t.accent : t.muted).child(f.kind === "multi" ? (on(r.value) ? "■" : "□") : on(r.value) ? "●" : ""))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_color(t.foreground).child(r.label))
        .when(r.sub !== undefined && !Str.isEmpty(r.sub ?? ""), (el) => el.child(div().truncate().text_size(d.small).text_color(t.dim).child(r.sub ?? ""))))
      .when(r.right !== undefined, (el) => el.child(div().flex_none().text_size(d.small).text_color(t.dim).child(r.right ?? ""))));

  return footSheet(t, d, "ghp-fpick", [
    div().text_size(d.title).text_color(t.foreground).child(f.label),
    field(t, d, "ghp-fpick-query", Input.new(p.query).w_full().text_size(d.text).text_color(t.foreground)),
    v_flex().id("ghp-fpick-list").max_h(Math.max(160, height - 320)).overflow_y_scroll().children(list),
    barButton(t, d, { id: "ghp-fpick-done", label: f.kind === "multi" ? "done" : "cancel", grow: 1, go: close }),
  ], close);
}
