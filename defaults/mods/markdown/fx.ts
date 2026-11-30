// The Markdown viewer's runtime: the app's services it runs with (the file
// and its folder's changes through Files, a picture's copy and the system's
// opener through Exec, its commands), built once for every copy. Each copy
// attaches in `init` (`runtime.attach(cx, report)`) and runs its reads, the
// folder's watch (or the poll of a file it can't watch), a task's write,
// the pictures' copies and its command loop through that handle; `close()`
// interrupts them all (docs/effect-mods.md, "Running effects from a view").
// A test gives the viewer the kit's test layers instead (useServices).

import { Layer } from "effect";
import type { Effect } from "effect";
import { modRuntime } from "@fireflies/kit";
import type { Commands, Exec, Files, ModRuntime, Report, ViewFx, ViewServices } from "@fireflies/kit";
import { CommandsLive, ExecLive, FilesLive } from "@fireflies/kit/live";
import type { AsyncContext } from "gpui-kit";

/** What the viewer's effects use of the app. */
export type MarkdownApp = Files | Exec | Commands;

/** What its effects may use: the app's services and the copy's own (redraw). */
export type MarkdownServices = MarkdownApp | ViewServices;

/** A copy's handle on the runtime. */
export type MarkdownFx = ViewFx<MarkdownApp>;

/** The app's services. */
export const MarkdownLive: Layer.Layer<MarkdownApp> = Layer.mergeAll(FilesLive, ExecLive, CommandsLive);

let current: ModRuntime<MarkdownApp> = modRuntime(MarkdownLive);

/** The mod's runtime: every copy attaches to it, a key handler reads the clock through it. */
export const runtime = {
  attach: (cx: AsyncContext, report: Report): MarkdownFx => current.attach(cx, report),
  now: <A>(effect: Effect.Effect<A, never, MarkdownApp>): A => current.now(effect),
  /** The runtime itself, for running an effect outside any copy (a test's edge). */
  managed: () => current.runtime,
};

/** Copies attached from now on run on `layer`'s services (a test's: the kit's test layers). */
export function useServices(layer: Layer.Layer<MarkdownApp>): void {
  current = modRuntime(layer);
}
