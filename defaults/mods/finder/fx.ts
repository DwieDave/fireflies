// The picker's runtime: the app's services it runs with (`test` and git
// through Exec, the preview's reads through Files, its commands, the shown
// space through Workspace) and fff's search, built once for every copy. Each
// copy attaches in `init` (`runtime.attach(cx, report)`) and runs its
// folder, searches, previews and command loop through that handle; `close()`
// interrupts them all (docs/effect-mods.md, "Running effects from a view").
// A test gives the picker the kit's test layers instead (useServices).

import { Layer } from "effect";
import type { Effect } from "effect";
import { modRuntime } from "@fireflies/kit";
import type { Commands, Exec, Files, ModRuntime, Report, ViewFx, ViewServices, Workspace } from "@fireflies/kit";
import { CommandsLive, ExecLive, FilesLive, WorkspaceLive } from "@fireflies/kit/live";
import type { AsyncContext } from "gpui-kit";
import { Search } from "./search.ts";

/** What the picker's effects use of the app, and fff's search. */
export type PickerApp = Search | Exec | Files | Commands | Workspace;

/** What its effects may use: the app's services and the copy's own (redraw). */
export type PickerServices = PickerApp | ViewServices;

/** A copy's handle on the runtime. */
export type PickerFx = ViewFx<PickerApp>;

/** The app's services and fff's. */
export const PickerLive: Layer.Layer<PickerApp> = Layer.mergeAll(ExecLive, CommandsLive, FilesLive, WorkspaceLive, Search.layer);

let current: ModRuntime<PickerApp> = modRuntime(PickerLive);

/** The mod's runtime: every copy attaches to it. */
export const runtime = {
  attach: (cx: AsyncContext, report: Report): PickerFx => current.attach(cx, report),
  now: <A>(effect: Effect.Effect<A, never, PickerApp>): A => current.now(effect),
  /** The runtime itself, for running an effect outside any copy (a test's edge). */
  managed: () => current.runtime,
};

/** Copies attached from now on run on `layer`'s services (a test's: the kit's test layers and its own search). */
export function useServices(layer: Layer.Layer<PickerApp>): void {
  current = modRuntime(layer);
}
