// The script runner's runtime: the app's services it runs with (programs
// through Exec, herdr-core through Hc, its commands, shared state, the
// window's spaces and panes), built once for every copy. Each copy attaches in
// `init` and runs its reads, timers and command loop through that handle;
// `close()` interrupts them all (docs/effect-mods.md, "Running effects from a
// view"). A test gives the copies its own services (useServices).

import { Clock, Layer, Random, String as Str } from "effect";
import type { Effect } from "effect";
import { modRuntime } from "@fireflies/kit";
import type { Commands, Exec, Hc, ModRuntime, Notify, Report, Shared, ViewFx, Workspace } from "@fireflies/kit";
import { CommandsLive, ExecLive, HcLive, NotifyLive, SharedLive, WorkspaceLive } from "@fireflies/kit/live";
import type { AsyncContext } from "gpui-kit";

/** What the deck's effects use of the app. */
export type ScriptsApp = Exec | Hc | Commands | Shared | Workspace | Notify;

/** A copy's handle on the runtime. */
export type ScriptsFx = ViewFx<ScriptsApp>;

let current: ModRuntime<ScriptsApp> = modRuntime(Layer.mergeAll(ExecLive, HcLive, CommandsLive, SharedLive, WorkspaceLive, NotifyLive));

/** The mod's runtime: every copy attaches to it, a render reads through it. */
export const runtime = {
  attach: (cx: AsyncContext, report: Report): ScriptsFx => current.attach(cx, report),
  now: <A>(effect: Effect.Effect<A, never, ScriptsApp>): A => current.now(effect),
};

/** Copies attached from now on run on `layer`'s services (a test's). */
export function useServices(layer: Layer.Layer<ScriptsApp>): void {
  current = modRuntime(layer);
}

/** The time now (ms), from the runtime's Clock: one read per render or press. */
export const nowMs = (): number => runtime.now(Clock.currentTimeMillis);

/** An id: the time and `n` random base-36 digits (a pane's slot). */
export const randomId = (n: number): string => nowMs().toString(36) + Str.padStart(n, "0")(runtime.now(Random.nextIntBetween(0, 36 ** n)).toString(36));
