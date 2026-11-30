// The connection's and the export's forms on a phone (phone-popups.ts): the
// same forms (conn-form.ts, export-form.ts: their fields, toggles, test,
// save and export) drawn as sheets at the foot for a finger: the kind and
// the choices as chips, each field under its name, the toggles as rows as
// tall as a finger, the buttons at the foot. The tab order and the keys stay
// the desktop's (a hardware keyboard still reaches them).

import type { Element } from "gpui-kit";
import { div } from "gpui-kit";
import { Input, h_flex, v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr } from "effect";
import { barButton, chipRow, field, footSheet } from "@fireflies/look";
import type { Density } from "@fireflies/look";
import { KINDS, KIND_NAME } from "./kinds.ts";
import type { ConnForm } from "./conn-form.ts";
import { LABEL, fieldsOf, sslWords, toggleLabel } from "./conn-form.ts";
import type { ExportForm } from "./export-form.ts";
import { WHICH_NAME } from "./export-form.ts";
import { FORMATS, FORMAT_NAME } from "./export.ts";
import { clientOf } from "./session.ts";
import { tick } from "./kit.ts";
import { twoButtons, words } from "./phone-popups.ts";
import type { default as DbView } from "./main.ts";

/** A labelled part of a form: its name over it. */
const labelled = (t: Theme, d: Density, id: string, label: string, part: Element): Element =>
  v_flex().id(id).gap(6).child(div().text_size(d.small).text_color(t.muted).child(label)).child(part);

/** The connection's form: the kind as chips, its fields, its toggles, test, cancel and save. */
export function connFormSheet(t: Theme, v: DbView, d: Density, f: ConnForm): Element {
  const kinds = chipRow(t, d, "dbp-form-kind", Arr.map(KINDS, (k) => ({
    id: `dbp-form-kind-${k}`, label: KIND_NAME[k], on: f.kind === k,
    go: () => {
      f.kind = k;
      f.at = 0;
      v.run(clientOf(v, k));
    },
  })));

  const fields = Arr.map(fieldsOf(f.kind, f.remote), (name) => {
    const input = f.inputs.get(name);
    const box = field(t, d, `dbp-form-${name}`, input !== undefined ? Input.new(input).w_full().text_size(d.text).text_color(t.foreground) : div());

    return labelled(t, d, `dbp-form-f-${name}`, LABEL[name], name === "path" ? h_flex().gap(10).child(div().flex_1().min_w(0).child(box)).child(barButton(t, d, { id: "dbp-form-pick", label: "pick…", go: () => v.run(f.pick()) })) : box);
  });

  const toggles = Arr.map(Arr.filter(f.stops(), (s) => s.kind === "toggle"), (s) => {
    const on = f.toggled(s.id);

    return h_flex().id(`dbp-form-t-${s.id}`).min_h(d.hit).gap(12).items_center().text_size(d.text).text_color(t.foreground).cursor_pointer()
      .on_click((_e, cx) => {
        f.flip(s.id);
        cx.notify();
      })
      .child(div().text_color(on ? t.accent : t.muted).child(tick(on)))
      .child(div().flex_1().min_w(0).child(toggleLabel(s.id)))
      .when(s.id === "ssl", (el) => el.child(div().text_size(d.small).text_color(t.dim).child(sslWords(f.sslmode))));
  });

  return footSheet(t, d, "dbp-form", [
    ...words(t, d, f.editing?.origin === "saved" ? `Edit ${f.editing.name}` : "New connection", null),
    v_flex().id("dbp-form-body").max_h(Math.max(200, v.size.height - 260)).overflow_y_scroll().gap(12)
      .child(labelled(t, d, "dbp-form-f-kind", "kind", kinds)).children(fields).children(toggles)
      .when(f.error !== null, (el) => el.child(div().text_size(d.small).text_color(t.blocked).child(f.error ?? ""))),
    barButton(t, d, { id: "dbp-form-test", label: "test", go: () => v.run(f.test()) }),
    twoButtons(t, d, "dbp-form", { label: "cancel", go: () => f.close() }, { label: "save", go: () => v.run(f.save()) }),
  ], null);
}

/** The export's form: what, the format and where as chips, the file's name; cancel and export. */
export function exportSheet(t: Theme, v: DbView, d: Density, x: ExportForm): Element {
  const which = x.whichList();
  const title = "table" in x.of ? `Export · ${x.of.table.name}` : `Export · ${x.of.name}`;

  return footSheet(t, d, "dbp-export", [
    ...words(t, d, title, null),
    ...(which.length > 1 ? [labelled(t, d, "dbp-exp-which", "what", chipRow(t, d, "dbp-exp-w", Arr.map(which, (w) => ({ id: `dbp-exp-w-${w}`, label: WHICH_NAME[w], on: x.which === w, go: () => { x.which = w; } }))))] : []),
    labelled(t, d, "dbp-exp-format", "format", chipRow(t, d, "dbp-exp-f", Arr.map(FORMATS, (fm) => ({ id: `dbp-exp-f-${fm}`, label: FORMAT_NAME[fm], on: x.format === fm, go: () => { if (x.format !== fm) x.step("format", (FORMATS.indexOf(fm) - FORMATS.indexOf(x.format) + FORMATS.length) % FORMATS.length); } })))),
    labelled(t, d, "dbp-exp-to", "to", chipRow(t, d, "dbp-exp-t", [
      { id: "dbp-exp-to-clip", label: "the clipboard", on: !x.toFile, go: () => { x.toFile = false; } },
      { id: "dbp-exp-to-file", label: "a file…", on: x.toFile, go: () => { x.toFile = true; } },
    ])),
    ...(x.toFile ? [labelled(t, d, "dbp-exp-name", "named (the folder is asked next)", field(t, d, "dbp-exp-name-field", Input.new(x.name).w_full().text_size(d.text).text_color(t.foreground)))] : []),
    ...(x.error !== null ? [div().text_size(d.small).text_color(t.blocked).child(x.error)] : []),
    twoButtons(t, d, "dbp-export", { label: "cancel", go: () => x.close() }, { label: x.busy ? "exporting…" : "export", off: x.busy, go: () => v.run(x.go()) }),
  ], () => x.close());
}
