// Even out panes, in Nocturne's look: a small square popup over a pane with
//
//   ▦  All panes     every row and column of the tab gets an even share
//   ▥  This row      the panes side by side with this one
//   ▤  This column   the panes stacked with it
//   ▦  As a grid     every pane of the tab rearranged into an even grid
//                    (nocturne.gridify; Nocturne's sky runs it)
//
// Each is pane.equalize {scope, pane}; fixed widths (a px size) stay. The
// row under the cursor sits on a dithered band with a blue edge, like
// Nocturne's menus. a / r / c / g pick, ↑/↓ (j / k, tab) move, Enter or
// Space runs, Esc closes.
//
// Opened by the nocturne pane header's ▦ button and the pane menu's
// "Even out panes…" (props { pane, overlay }); without a pane it works on the
// focused one. The palette and keys run pane.equalize directly.
//
// On Effect (docs/effect-mods.md): its props through a Schema, the panes and
// the command it runs through the kit's services. Nothing waits: a render
// reads and a pick runs through the runtime at once (`runtime.now`).

import { View, div, svg } from "gpui-kit";
import type { AsyncContext, Element, FocusHandle, KeyEvent } from "gpui-kit";
import type { Props } from "gpui-shell";
import { h_flex, v_flex } from "gpui-base";
import { Array as Arr, Effect, Layer, Option, Schema } from "effect";
import { Commands, Workspace, modRuntime } from "@fireflies/kit";
import { CommandsLive, WorkspaceLive } from "@fireflies/kit/live";
import { closeOverlay, keys, props, theme } from "herdr";
import type { Theme } from "herdr";
import { dithered, frameBox, kbd, lit, pick, rule } from "@fireflies/look";
import type { ScopeRow } from "./scopes.ts";
import { rows, shortcut } from "./scopes.ts";

const ROW = 26;
const HERE = "mods/equalize-panes";

/** What it is opened with (see the top); props of another shape are no props. */
const EqualizePropsSchema = Schema.Struct({ pane: Schema.optionalKey(Schema.String), overlay: Schema.optionalKey(Schema.String) });

type EqualizeProps = typeof EqualizePropsSchema.Type;

const readProps = Schema.decodeUnknownOption(EqualizePropsSchema);

const equalizeProps = (): EqualizeProps => Option.getOrElse(readProps(props()), () => ({}));

/** What the popup uses of the app. */
type EqualizeApp = Commands | Workspace;

let runtime = modRuntime<EqualizeApp>(Layer.mergeAll(CommandsLive, WorkspaceLive));

/** The runtime runs on `layer`'s services from now on (a test's: the kit's test layers). */
export function useServices(layer: Layer.Layer<EqualizeApp>): void {
  runtime = modRuntime(layer);
}

/** The pane the popup works on (null: none) and how many panes its tab has. */
interface Target {
  readonly pane: string | null;
  readonly count: number;
}

/** The pane it's for: the one it was opened on, else the focused one. */
const target = (wanted: string | undefined): Effect.Effect<Target, never, Workspace> => Effect.map(Workspace.use((w) => w.panes), (all) => {
  const p = Option.orElse(Arr.findFirst(all, (x) => wanted !== undefined && x.pane === wanted), () => Arr.findFirst(all, (x) => x.focused));

  return Option.match(p, {
    onNone: () => ({ pane: null, count: 0 }),
    onSome: (x) => ({ pane: x.pane, count: Arr.filter(all, (y) => y.tab === x.tab).length }),
  });
});

/** A row's key: the keys bound to it, else its letter; a chip in a plain layout. */
function hintOf(t: Theme, hint: string, on: boolean, off: boolean): Element {
  if (!dithered() && hint !== "") return kbd(t, hint);

  return div().relative().flex_none().text_size(11).text_color(on && !off ? t.accent : t.dim).child(hint);
}

/** A key that moves the cursor: +1, -1, or 0 for any other. */
function step(e: KeyEvent): number {
  const k = e.key;
  const shift = e.modifiers.shift;

  if (k === "down" || k === "j" || (k === "tab" && !shift)) return 1;

  if (k === "up" || k === "k" || (k === "tab" && shift)) return -1;

  return 0;
}

export default class EqualizePanes extends View {
  cursor = 0;
  handle: FocusHandle | null = null;

  override init(_p: Props | undefined, cx: AsyncContext) {
    const handle = cx.focus_handle();

    this.handle = handle;
    handle.focus();
  }

  /** Closes the popup (the overlay it was opened as). */
  override close() {
    const id = equalizeProps().overlay;

    if (id !== undefined && id !== "") closeOverlay(id);
  }

  pick(row: ScopeRow | undefined) {
    if (row === undefined || row.off) return;

    this.close();
    runtime.now(Commands.use((c) => c.run(row.command, row.args)));
  }

  /** The popup's keys: move, run, close, or a row's letter. */
  key(e: KeyEvent, live: readonly ScopeRow[], current: ScopeRow | undefined): "moved" | "done" {
    const by = step(e);

    if (by !== 0 && live.length > 0) {
      this.cursor = (this.cursor + by + live.length) % live.length;

      return "moved";
    }

    const k = e.key;

    if (k === "enter" || k === "space") this.pick(current);
    // q closes too, as in every menu (no row is q's).
    else if (k === "escape" || (k === "q" && !e.modifiers.shift && !Arr.some(live, (r) => r.key === "q"))) this.close();
    else this.pick(Option.getOrUndefined(Arr.findFirst(live, (r) => r.key === k)));

    return "done";
  }

  row(t: Theme, r: ScopeRow, live: readonly ScopeRow[], current: ScopeRow | undefined, bound: ReturnType<typeof keys>): Element {
    const on = r === current;
    const hint = shortcut(bound, r.scope);
    const base = h_flex().id(`eq-${r.scope}`).relative().h(ROW).px(12).gap(10).items_center().flex_none().text_size(pick(12, 12.5));
    const placed = dithered() ? base : base.mx(4);

    return placed
      .text_color(r.off ? t.dim : on ? t.foreground : t.muted)
      .when(!r.off, (el) => el.on_hover((h, cx) => {
        if (h) {
          this.cursor = Option.getOrElse(Arr.findFirstIndex(live, (x) => x === r), () => 0);
          cx.notify();
        }
      }))
      .on_click(() => this.pick(r))
      .when(on, (el) => lit(t, el, true))
      .child(svg(`${HERE}/${r.icon}.svg`).relative().size(14).flex_none().text_color(r.off ? t.dim : t.accent))
      .child(div().relative().flex_1().min_w(0).truncate().child(r.name))
      .child(hintOf(t, hint === "" ? r.key : hint, on, r.off));
  }

  override render() {
    const t = theme();
    const { pane, count } = runtime.now(target(equalizeProps().pane));
    const list = rows(pane, count);
    const bound = keys();
    const live = Arr.filter(list, (r) => !r.off);

    this.cursor = Math.min(this.cursor, Math.max(0, live.length - 1));

    const current = live[this.cursor];
    const root = frameBox(t, v_flex().id("nocturne-equalize").size_full().bg(t.background)).pb(4);

    return (this.handle === null ? root : root.track_focus(this.handle))
      .on_key_down((e, cx) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;

        if (this.key(e, live, current) === "moved") {
          cx.stop_propagation();
          cx.notify();
        }
      })
      .child(h_flex().relative().h(26).mb(2).flex_none().px(12).items_center()
        .child(div().relative().text_size(pick(11, 12.5)).text_color(t.foreground).child("Even out"))
        .child(div().flex_1())
        .child(div().relative().text_size(pick(11, 11.5)).text_color(t.dim).child(count < 2 ? "one pane" : `${count} panes`))
        .child(rule(t, "bottom")))
      .children(Arr.map(list, (r) => this.row(t, r, live, current, bound)))
      .child(div().px(12).pt(4).flex_none().text_size(pick(10, 11)).text_color(t.dim).child("fixed widths stay"));
  }
}

