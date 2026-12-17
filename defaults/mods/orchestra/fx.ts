// The desk's runtime: the app's services it runs with (git, df and
// bin/orchestra through Exec; herdr-core's read and send through Hc; the log,
// reports, briefs and settings through Files; shared state; the window's
// terminals and agents; its commands; toasts), built once for every copy.
// Each copy attaches in `init`; `close()` interrupts what it started. A test
// gives the copies its own services (useServices).

import { Clock, Layer } from "effect";
import type { Effect } from "effect";
import { modRuntime } from "@fireflies/kit";
import type { Commands, Exec, Files, Hc, ModRuntime, Notify, Report, Shared, ViewFx, Workspace } from "@fireflies/kit";
import { CommandsLive, ExecLive, FilesLive, HcLive, NotifyLive, SharedLive, WorkspaceLive } from "@fireflies/kit/live";
import type { AsyncContext } from "gpui-kit";

/** What the desk's effects use of the app. */
export type DeskApp = Exec | Hc | Files | Shared | Workspace | Commands | Notify;

/** A copy's handle on the runtime. */
export type DeskFx = ViewFx<DeskApp>;

let current: ModRuntime<DeskApp> = modRuntime(Layer.mergeAll(ExecLive, HcLive, FilesLive, SharedLive, WorkspaceLive, CommandsLive, NotifyLive));

/** The mod's runtime: every copy attaches to it, a render reads through it. */
export const runtime = {
  attach: (cx: AsyncContext, report: Report): DeskFx => current.attach(cx, report),
  now: <A>(effect: Effect.Effect<A, never, DeskApp>): A => current.now(effect),
};

/** Copies attached from now on run on `layer`'s services (a test's). */
export function useServices(layer: Layer.Layer<DeskApp>): void {
  current = modRuntime(layer);
}

/** The time now (ms), from the runtime's Clock: one read per render or press. */
export const nowMs = (): number => runtime.now(Clock.currentTimeMillis);
