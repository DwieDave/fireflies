// The editor's runtime: the app's services it runs with (the files and
// their folders through Files, programs through Exec, its commands, the
// language servers through Lsp), built once for every pane. Each pane
// attaches in `init` (`runtime.attach(cx, report)`) and runs its reads,
// watches, saves, its servers' starts and messages, its timers and its
// command loop through that handle; `close()` interrupts them all
// (docs/effect-mods.md, "Running effects from a view"). A test gives the
// editor the kit's test layers and its own Lsp instead (useServices).

import { Clock, Effect, Layer } from "effect";
import { modRuntime } from "@fireflies/kit";
import type { Commands, Exec, Files, ModRuntime, Report, ViewFx, ViewServices } from "@fireflies/kit";
import { CommandsLive, ExecLive, FilesLive } from "@fireflies/kit/live";
import type { AsyncContext } from "gpui-kit";
import { Lsp } from "./lsp.ts";

/** What the editor's effects use of the app. */
export type EditorApp = Files | Exec | Commands | Lsp;

/** What its effects may use: the app's services and the pane's own (redraw). */
export type EditorServices = EditorApp | ViewServices;

/** A pane's handle on the runtime. */
export type EditorFx = ViewFx<EditorApp>;

/** The app's services. */
export const EditorLive: Layer.Layer<EditorApp> = Layer.mergeAll(FilesLive, ExecLive, CommandsLive, Lsp.layer);

let current: ModRuntime<EditorApp> = modRuntime(EditorLive);

/** The mod's runtime: every pane attaches to it; a key handler or a render reads through it. */
export const runtime = {
  attach: (cx: AsyncContext, report: Report): EditorFx => current.attach(cx, report),
  now: <A>(effect: Effect.Effect<A, never, EditorApp>): A => current.now(effect),
  /** The runtime itself, for running an effect outside any pane (a test's edge). */
  managed: () => current.runtime,
};

/** The time now (ms) on the runtime's clock: for the key handlers and renders that note a moment. */
export const nowMs = (): number => current.now(Clock.currentTimeMillis);

/** After the call that's running: a pane timer of a moment (as `cx.timer.after(0)` was), so what the
 *  editor does with a key is done by then. */
export const afterThis: Effect.Effect<void> = Effect.sleep("1 millis");

/** Panes attached from now on run on `layer`'s services (a test's: the kit's test layers and its own Lsp). */
export function useServices(layer: Layer.Layer<EditorApp>): void {
  current = modRuntime(layer);
}
