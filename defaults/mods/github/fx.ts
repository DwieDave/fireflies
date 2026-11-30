// The GitHub window's runtime: the app's services its effects use (programs
// for gh and git, the cache file, shared keys, its commands, notifications),
// built once for every copy of the window. Each copy attaches in `init`
// (main.ts) and runs its reads, its timers and its actions through that
// handle, so closing the copy interrupts them (docs/effect-mods.md, "Running
// effects from a view"). A test gives the window its services from the kit's
// test layers instead (`useServices`, scripts/github-host.ts).

import { Clock, Layer, Random, String as Str } from "effect";
import type { Effect, ManagedRuntime } from "effect";
import type { AsyncContext } from "gpui-kit";
import { modRuntime } from "@fireflies/kit";
import type { Commands, Exec, Files, ModRuntime, Notify, Report, Shared, ViewFx, ViewServices } from "@fireflies/kit";
import { CommandsLive, ExecLive, FilesLive, NotifyLive, SharedLive } from "@fireflies/kit/live";

/** What the window's effects use of the app. */
export type GithubApp = Exec | Files | Shared | Commands | Notify;

/** What an effect run from a copy may use: the app's services and the copy's own (redraw). */
export type GithubServices = GithubApp | ViewServices;

/** A copy's handle on the runtime. */
export type GithubFx = ViewFx<GithubApp>;

let current: ModRuntime<GithubApp> = modRuntime(Layer.mergeAll(ExecLive, FilesLive, SharedLive, CommandsLive, NotifyLive));

/** The window's runtime over the app's services: every copy attaches to it, a render reads through it. */
export const runtime = {
  attach: (cx: AsyncContext, report: Report): GithubFx => current.attach(cx, report),
  now: <A>(effect: Effect.Effect<A, never, GithubApp>): A => current.now(effect),
  /** The runtime itself, for an effect outside any copy (a close's last cache write, a test's edge). */
  managed: (): ManagedRuntime.ManagedRuntime<GithubApp, never> => current.runtime,
};

/** Copies attached from now on run on `layer`'s services (a test's: the kit's test layers). */
export function useServices(layer: Layer.Layer<GithubApp>): void {
  current = modRuntime(layer);
}

/** The time now (ms): one read per render or key, so everything drawn agrees. */
export const nowMs = (): number => runtime.now(Clock.currentTimeMillis);

/** A short random id: the clock's ms and a random part, base 36 (a pane's slot). */
export const randomId = (n: number): string => nowMs().toString(36) + Str.padStart(n, "0")(runtime.now(Random.nextIntBetween(0, 36 ** n)).toString(36));
