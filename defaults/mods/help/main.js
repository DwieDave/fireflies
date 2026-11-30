// The keybind list (Fireflies' prefix+?), grouped, filterable by typing.
// Reads keys.json through keys(); edit keys.json to change any of them.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { keys, commands, props, closeOverlay, theme } from "herdr";
import { phone } from "@fireflies/look";
import { phoneHelp } from "./phone.ts";

const GROUPS = [
  ["spaces", /^space\./],
  ["tabs", /^tab\./],
  ["panes", /^pane\./],
  ["agents", /^agent\./],
  ["terminal", /^terminal\.|^send:/],
  ["window", /./],
];

/** An action in words: its command's own (commands() about, first sentence), else its name. */
function label(action, about = new Map()) {
  if (action.startsWith("send:")) return "type " + JSON.stringify(action.slice(5));
  const [name, arg] = action.split(":");
  const said = String(about.get(name) ?? "").split(/(?<=[.:;])\s|\s\(/)[0].replace(/[.:;]$/, "").trim();
  const words = said || name.replace(/[._]/g, " ");
  return arg ? `${words}${said ? ":" : ""} ${arg}` : words;
}

/** The keys the filter lets through, by group: [name, keys], the empty groups left out. */
function shown(filter, about) {
  const f = filter.toLowerCase();
  const all = keys().filter((k) => !f || k.keys.includes(f) || label(k.action, about).toLowerCase().includes(f));
  const seen = new Set();
  return GROUPS.map(([name, re]) => {
    const rows = all.filter((k) => !seen.has(k) && re.test(k.action) && (seen.add(k) || true));
    return [name, rows];
  }).filter(([, rows]) => rows.length > 0);
}

export default class Help extends View {
  init(_props, cx) {
    this.filter = "";
    this.input = InputState.new({ placeholder: "Type to filter…" });
    this.input.on("change", (_e, cx) => { this.filter = this.input.value(); cx.notify(); });
    // On a phone the list shows first: the field waits for a tap (the screen's keyboard would cover the list).
    const finger = phone();
    if (!finger) {
      this.input.focus();
      cx.timer.after(600, () => this.input.focus());
    }
    this.handle = cx.focus_handle();
    if (finger) this.handle.focus();
  }

  close() {
    closeOverlay(props().overlay);
  }

  key(e) {
    if (e.key === "escape") return this.close();
  }

  render(cx) {
    const t = theme();
    const about = new Map(commands().map((c) => [c.name, c.about]));
    const groups = shown(this.filter, about);
    // On a phone: a sheet, the filter at the foot (phone.ts).
    if (phone()) return phoneHelp(this, groups.map(([name, rows]) => [name, rows.map((k) => ({ words: label(k.action, about), keys: k.keys, section: k.section }))]));
    return v_flex()
      .id("help")
      .track_focus(this.handle)
      .on_key_down((e) => this.key(e))
      .size_full()
      .min_h(0)
      .p(18)
      .gap(14)
      .bg(t.popover)
      .text_size(12)
      .child(
        h_flex()
          .h(22)
          .items_center()
          .justify_between()
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Keybinds"))
          .child(div().id("help-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => closeOverlay(props().overlay)).child("Esc")),
      )
      .child(Input.new(this.input).h(36).flex_none().px(10).rounded(9).border_1().border_color(t.accent).bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .py(2)
          .gap(10)
          .children(
            groups.map(([name, rows]) =>
              v_flex()
                .gap(2)
                .child(div().text_size(11.5).font_medium().text_color(t.dim).child(name))
                .children(
                  rows.map((k) =>
                    h_flex()
                      .h(32)
                      .px(8)
                      .rounded(7)
                      .items_center()
                      .child(div().w(190).text_color(t.accent).child(k.keys + (k.section !== "global" ? `  (${k.section})` : "")))
                      .child(div().text_color(t.foreground).child(label(k.action, about))),
                  ),
                ),
            ),
          ),
      );
  }
}
