// Nocturne diff moved into the git window: git's Review tab (the
// Files panel's second tab) does what this mod did, scopes, reviewed marks
// (kept: the same shared keys) and hidden kinds included. This stub keeps
// every old way in working (a mod can't load another mod's files, so it
// hands over through commands):
//   an overlay window (the GitHub window's d, { pr, repo, back }) reopens as
//   the git window in the same place, on that review;
//   a pane (saved in a tab, pane.split { mod: "diff" }) is replaced
//   by a git pane on Review, same props;
//   anywhere else (a layout block, an old lazygit float's second view) it
//   says where the diff went and opens it on enter or a click.
//
// On Effect (docs/effect-mods.md): its props through a Schema, the hand-over
// and the command loop runs on the mod's runtime, ended by close().

import { View, div, svg } from "gpui-kit";
import type { AsyncContext, FocusHandle } from "gpui-kit";
import type { Props } from "gpui-shell";
import { h_flex, v_flex } from "gpui-base";
import { Array as Arr, Clock, Effect, Equal, Layer, Option, Record as Rec, Schema } from "effect";
import { Commands, Shared, Workspace, modRuntime, sharedKey } from "@fireflies/kit";
import type { ViewFx, ViewServices } from "@fireflies/kit";
import { CommandsLive, SharedLive, WorkspaceLive, toast } from "@fireflies/kit/live";
import { closeOverlay, openOverlay, props, run, theme } from "herdr";
import type { OverlaySpec } from "herdr";
import { button, dithered, edge, icon, kbd, pick } from "@fireflies/look";

/** Props are JSON: the fields git reads are handed on as they are. */
const Rest = [Schema.Record(Schema.String, Schema.Json)] as const;

/** The GitHub window to put back ({ mod, props }). */
const BackSchema = Schema.StructWithRest(Schema.Struct({ mod: Schema.String }), Rest);

/** The props this mod was opened with, the fields read here: git's own
 *  (folder, on, pr, repo, scope, …) are kept as they are, to hand on. */
export const DiffPropsSchema = Schema.StructWithRest(Schema.Struct({
  overlay: Schema.optionalKey(Schema.String),
  folder: Schema.optionalKey(Schema.NullOr(Schema.String)),
  back: Schema.optionalKey(Schema.NullOr(BackSchema)),
}), Rest);

export type DiffProps = typeof DiffPropsSchema.Type;

const NO_PROPS: DiffProps = {};

const readProps = Schema.decodeUnknownOption(DiffPropsSchema);

/** The open window, for the toggles (nocturne's git.ts and github.ts read these). */
const GIT_WINDOW = sharedKey("git.window", Schema.NullOr(Schema.Struct({ id: Schema.String, beat: Schema.Finite, folder: Schema.NullOr(Schema.String) })));

const GITHUB_WINDOW = sharedKey("github.window", Schema.NullOr(Schema.Struct({ id: Schema.String, beat: Schema.Finite })));

/** diff's props as git's: Review, same folder, scope, PR and way back. */
export function gitProps(p: DiffProps) {
  return { ...Rec.remove(p, "overlay"), review: true };
}

/** What the stub uses of the app. */
type DiffApp = Commands | Shared | Workspace;

let runtime = modRuntime<DiffApp>(Layer.mergeAll(CommandsLive, SharedLive, WorkspaceLive));

/** Copies attached from now on run on `layer`'s services (a test's: the kit's test layers). */
export function useServices(layer: Layer.Layer<DiffApp>): void {
  runtime = modRuntime(layer);
}

/** The app's overlays and commands that take objects (props), at the edge. */
const opened = (spec: OverlaySpec) => Effect.sync(() => openOverlay(spec));

const closed = (id: string) => Effect.sync(() => closeOverlay(id));

/** What herdr's `run` takes: a command's arguments, objects included (the kit's `Commands.run` takes flat values). */
type RunArgs = NonNullable<Parameters<typeof run>[1]>;

const ran = (name: string, args: RunArgs) => Effect.sync(() => run(name, args));

/** Reopens an overlay as the git window, or puts a git pane in a pane's place; once. */
export const handOver = (v: DiffMoved): Effect.Effect<void, never, DiffApp | ViewServices> => Effect.gen(function* () {
  if (v.done) return;

  const p = v.p;
  const overlay = p.overlay;

  if (overlay !== undefined) {
    v.done = true;

    const back = p.back ?? null;
    const id = yield* opened({ mod: "git", kind: "window", key: back === null ? "git" : "github", frame: "none", scrim: true, width: 0.85, height: 0.85, props: gitProps(p) });
    const beat = yield* Clock.currentTimeMillis;

    if (back === null) yield* Shared.use((s) => s.set(GIT_WINDOW, { id, beat, folder: p.folder ?? null }));
    else yield* Shared.use((s) => s.set(GITHUB_WINDOW, { id, beat }));

    yield* closed(overlay);

    return;
  }

  // A pane of its own: a git pane takes its place. Its props compared as
  // values (the order of their keys doesn't matter).
  const panes = yield* Workspace.use((w) => w.panes);
  const mine = Arr.filter(panes, (x) => x.mod === "diff" && Equal.equals(x.props ?? {}, p));
  const pane = mine.length === 1 ? Arr.head(mine) : Option.none();

  if (Option.isSome(pane)) {
    v.done = true;
    yield* ran("pane.split", { direction: "right", pane: pane.value.pane, mod: "git", props: gitProps(p) });
    yield* ran("pane.close", { pane: pane.value.pane });
  }
});

/** The copy's key commands: "focus" (pane.go, a popup over it closed) takes the keyboard. */
const commands = (handle: FocusHandle) => Effect.forever(Effect.gen(function* () {
  const c = yield* Commands.use((x) => x.next);

  if (c === "focus") handle.focus();
}));

export default class DiffMoved extends View {
  p: DiffProps = NO_PROPS;
  handle: FocusHandle | null = null;
  fx: ViewFx<DiffApp> | null = null;
  done = false;

  override init(p: Props | undefined, cx: AsyncContext) {
    this.p = Option.getOrElse(readProps(props() ?? p), () => NO_PROPS);

    const handle = cx.focus_handle();
    const fx = runtime.attach(cx, toast("Diff"));

    this.handle = handle;
    this.fx = fx;
    // After init: the window opens and closes overlays only once this copy is in place.
    fx.run(Effect.andThen(Effect.yieldNow, handOver(this)));
    fx.run(commands(handle));
  }

  override close() {
    return this.fx?.close();
  }

  open() {
    this.fx?.run(ran("pane.split", { direction: "auto", mod: "git", props: gitProps(this.p) }), { redraw: false });
  }

  override render() {
    const t = theme();
    const handle = this.handle;
    const view = v_flex().id("diff-moved").size_full().bg(t.background).items_center().justify_center().gap(10).text_size(pick(11, 12.5));
    const moon = icon("moon-8", null);

    const open = () => this.open();

    // Nocturne: the accent-framed line; plain: upstream's button, the key a chip.
    const go = dithered()
      ? div().id("diff-moved-open").px(8).py(3).border(1).border_color(t.accent).text_color(t.accent).hover((s) => s.bg(edge(t))).on_click(open).child("enter  open the review")
      : button(t, h_flex().id("diff-moved-open").h(28).px(10).gap(8).items_center()).on_click(open).child(kbd(t, "enter")).child("Open the review");

    const keyed = (handle === null ? view : view.track_focus(handle))
      .on_key_down((e, cx) => { if (e.key === "enter") { this.open(); cx.stop_propagation(); } });

    // The moon is nocturne's art: a plain layout has no picture there.
    return (moon === null ? keyed : keyed.child(svg(moon).w(40).h(40).text_color(t.muted).opacity(0.6)))
      .child(div().text_color(t.foreground).child("The diff lives in Git now"))
      .child(div().text_color(t.muted).child("Git's Files panel, Review tab: cmd-g, then 2 and ]"))
      .child(go);
  }
}
