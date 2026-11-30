// The GitHub window's popups on a phone (phone.ts): the same asks, menus
// and forms (their state and answers: main.ts confirm and picker, the tabs'
// composer, menus, drafts and forms) drawn for a finger. A yes / no is a
// sheet at the foot with its two buttons; the picker (a menu, L's links) and
// the Projects menus are a hold's menu at the foot without keys; a comment,
// a draft's title or a field's value is a sheet at the foot with its field;
// a form (a new pull request, a workflow run) takes the whole sheet, its
// review and send in the bar.

import type { Context, Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, Textarea, h_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import { actionBar, barButton, field, footSheet, heldMenu, sheetHead } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { valueText } from "./board-cards.ts";
import { choose, menuFields, options, submitValue } from "./projects-menus.ts";
import { addDraft } from "./projects-edits.ts";
import type { Menu } from "./projects.ts";
import type { PickRow } from "./host.ts";
import { item } from "./phone-acts.ts";
import type { default as GitHub } from "./main.ts";

/** A sheet's question and its words. */
const said = (t: Theme, d: Density, title: string, text: string | null = null, danger = false): Element[] => [
  div().text_size(d.title).text_color(danger ? t.blocked : t.foreground).child(title),
  ...(text === null || text === "" ? [] : [div().text_size(d.small).text_color(t.muted).child(text)]),
];

/** A sheet's two buttons: cancel and the yes. */
const twoButtons = (t: Theme, d: Density, id: string, no: { readonly label: string; readonly go: (cx: Context) => void }, yes: { readonly label: string; readonly go: (cx: Context) => void; readonly danger?: boolean }): Element =>
  h_flex().gap(10)
    .child(barButton(t, d, { id: `${id}-no`, label: no.label, grow: 1, go: no.go }))
    .child(barButton(t, d, { id: `${id}-yes`, label: yes.label, solid: yes.danger !== true, danger: yes.danger === true, grow: 1, go: yes.go }));

/** A yes / no the window asks (a re-run, a cancel, a checkout, an archive). */
function confirmSheet(v: GitHub, t: Theme, d: Density): Element | null {
  const c = v.confirm;

  if (c === null) return null;

  const danger = c.danger === true;
  const no = () => { v.confirm = null; };

  return footSheet(t, d, "ghp-confirm", [...said(t, d, c.text, null, danger), twoButtons(t, d, "ghp-cf", { label: "cancel", go: no }, {
    label: danger ? "yes, do it" : "yes", danger, go: (cx) => {
      v.confirm = null;
      c.go(cx);
    },
  })], no);
}

/** A picker row's second line: a URL or words, not the key the desktop shows there. */
const subOf = (r: PickRow): string | null => (r.sub === undefined || r.sub === "" || !Str.includes(" ")(r.sub) && r.sub.length <= 6 ? null : r.sub);

/** The window's picker (L's links, a menu) as a hold's menu. */
function pickerMenu(v: GitHub, t: Theme, d: Density): Element | null {
  const p = v.picker;

  if (p === null) return null;

  const items = Arr.map(p.rows, (r, i): HeldItem => item(`ghp-pick-${i}`, r.label, (cx) => r.go(cx), { sub: subOf(r) }));

  return heldMenu(t, d, { id: "ghp-picker", title: Str.toLowerCase(p.title), items, close: () => { v.picker = null; } }, v.size);
}

/** A comment being written on the shown pull request. */
function commentSheet(v: GitHub, t: Theme, d: Density): Element | null {
  const prs = v.prs, c = prs.composer;

  if (v.tab !== "prs" || c === null) return null;

  return footSheet(t, d, "ghp-comment", [
    ...said(t, d, `comment on #${prs.current()?.number ?? ""}`, "markdown"),
    field(t, d, "ghp-cm-field", Textarea.new(c).w_full().h(140).text_size(d.text).text_color(t.foreground)),
    twoButtons(t, d, "ghp-cm", { label: "cancel", go: () => prs.cancelComment() }, { label: "post", go: (cx) => prs.postComment(cx) }),
  ], null);
}

/** A Projects card's fields: the list of them, then the chosen one's values; a tap sets one. */
function fieldsMenu(v: GitHub, t: Theme, d: Density, m: Extract<Menu, { readonly kind: "fields" }>): Element | null {
  const proj = v.projects, b = proj.board();
  const it = b === null ? undefined : Option.getOrUndefined(Arr.findFirst(b.items, (i) => i.id === m.item));

  if (b === null || it === undefined) return null;

  const fields = menuFields(proj, b, m.fields);
  const close = () => { proj.menu = null; };
  const f = fields[m.at];

  if (m.side === "fields" || f === undefined) {
    const items = Arr.map(fields, (x, i) => item(`ghp-field-${i}`, x.name, () => {
      m.at = i;
      m.side = "opts";
      proj.menu = m;
    }, { sub: valueText(x, it.values.get(x.id)) || null }));

    return heldMenu(t, d, { id: "ghp-fields", title: `fields of ${it.content.title}`, items, close }, v.size);
  }

  const items = Arr.map(options(proj, b, it, f), (o, i) => item(`ghp-opt-${i}`, o.on === true ? `${o.label} ✓` : o.label, (cx) => choose(proj, it, f, o, cx), { off: o.id === undefined, sub: o.right ?? null }));

  return heldMenu(t, d, { id: "ghp-opts", title: f.name, items, close }, v.size);
}

/** The Projects tab's open menu (projects, views, a card's fields) or a value to type. */
function projectsMenu(v: GitHub, t: Theme, d: Density): Element | null {
  const proj = v.projects, m = proj.menu;

  if (v.tab !== "projects" || m === null) return null;

  if (m.kind === "fields") return fieldsMenu(v, t, d, m);

  if (m.kind === "pick") {
    const items = Arr.map(m.rows, (r, i) => item(`ghp-pm-${i}`, r.label, (cx) => r.go(cx), { sub: r.right ?? null }));

    return heldMenu(t, d, { id: "ghp-pmenu", title: Str.toLowerCase(m.title), items, close: () => { proj.menu = null; } }, v.size);
  }

  const cancel = () => {
    proj.typing = null;
    proj.menu = m.back ?? null;
    proj.app.focusSelf();
  };

  return footSheet(t, d, "ghp-value", [
    ...said(t, d, m.title),
    field(t, d, "ghp-value-field", Input.new(proj.valueInput).w_full().text_size(d.text).text_color(t.foreground)),
    twoButtons(t, d, "ghp-val", { label: "cancel", go: cancel }, { label: "save", go: (cx) => submitValue(proj, cx) }),
  ], null);
}

/** A draft's title, typed for the shown column. */
function draftSheet(v: GitHub, t: Theme, d: Density): Element | null {
  const proj = v.projects;

  if (v.tab !== "projects" || proj.typing !== "draft") return null;

  const lay = proj.lay();
  const col = lay === null ? "" : lay.columns[proj.at(lay).col]?.name ?? "";

  const cancel = () => {
    proj.typing = null;
    proj.draft.set_value("");
    proj.app.focusSelf();
  };

  return footSheet(t, d, "ghp-draft", [
    ...said(t, d, col === "" ? "a new draft" : `a new draft in ${col}`),
    field(t, d, "ghp-draft-field", Input.new(proj.draft).w_full().text_size(d.text).text_color(t.foreground)),
    twoButtons(t, d, "ghp-dr", { label: "cancel", go: cancel }, { label: "add", go: (cx) => addDraft(proj, cx) }),
  ], null);
}

/** What lies over the sheet now, if anything (the phone's own held menu is phone.ts'). */
export function phoneOver(v: GitHub, t: Theme, d: Density): Element | null {
  return confirmSheet(v, t, d) ?? pickerMenu(v, t, d) ?? commentSheet(v, t, d) ?? projectsMenu(v, t, d) ?? draftSheet(v, t, d);
}

/** A tab's open form. */
type OpenForm = NonNullable<ReturnType<GitHub["shown"]>["form"]>;

/** A form (a new pull request, a workflow run) as the whole sheet: its fields at the phone's width, review and send in the bar. */
export function formSheet(v: GitHub, t: Theme, d: Density, form: OpenForm): Element[] {
  const review = form.stage !== "edit";
  const room = { width: Math.max(200, v.size.width - 16), height: Math.max(200, v.size.height - d.head - 8 - (24 + d.button + d.insets.bottom)) };

  const buttons = form.stage === "sending"
    ? [barButton(t, d, { id: "ghp-form-sending", label: "sending…", grow: 1, off: true, go: () => {} })]
    : review
      ? [barButton(t, d, { id: "ghp-form-back", label: "back", grow: 1, go: (cx) => form.back(cx) }), barButton(t, d, { id: "ghp-form-send", label: form.spec.sendWord ?? "send", solid: true, grow: 1, go: (cx) => form.send(cx) })]
      : [barButton(t, d, { id: "ghp-form-cancel", label: "cancel", grow: 1, go: () => form.cancel() }), barButton(t, d, { id: "ghp-form-review", label: "review", solid: true, grow: 1, go: (cx) => form.review(cx) })];

  return [
    sheetHead(t, d, { id: "ghp-head", title: form.spec.title, sub: review ? "check what will be sent" : "fill in, then review", art: "moon-6", plain: "git-pull-request", back: (cx) => (review ? form.back(cx) : form.cancel()) }),
    div().id("ghp-form").flex_1().min_h(0).px(8).child(form.render(t, room)),
    actionBar(t, d, "ghp-bar", [h_flex().gap(10).children(buttons)]),
  ];
}
