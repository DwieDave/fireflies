// The player's runtime: the app's services it runs with (its commands,
// shared state, the panes and focus) and its native view (player.ts), built
// once for every copy. Each copy attaches in `init` and runs its event loop,
// command loop, timers and actions through that handle; `close()` interrupts
// them all (docs/effect-mods.md, "Running effects from a view"). A test gives
// the copies its own services (useServices).

import { Effect, Layer } from "effect";
import * as herdr from "herdr";
import type { OverlaySpec } from "herdr";
import { causeMessage, modRuntime } from "@fireflies/kit";
import type { Commands, ModRuntime, Report, Shared, ViewFx, Workspace } from "@fireflies/kit";
import { CommandsLive, SharedLive, WorkspaceLive } from "@fireflies/kit/live";
import type { AsyncContext } from "gpui-kit";
import { PLAYER_ID, Player, PlayerGone, PlayerRefused } from "./player.ts";

/** The player's native view over the app. */
export const PlayerLive = Layer.succeed(Player, Player.of({
  // Not on stock Herdr: the module has no nativeView there.
  available: Effect.sync(() => typeof herdr.nativeView !== "undefined"),
  next: Effect.tryPromise({ try: () => herdr.nextNativeViewEvent(), catch: (cause) => PlayerGone.make({ message: causeMessage(cause) }) }),
  call: (action, args = {}) => Effect.try({ try: () => herdr.nativeViewCall(PLAYER_ID, action, args), catch: (cause) => PlayerRefused.make({ action, message: causeMessage(cause) }) }),
}));

/** What the player's effects use of the app. */
export type PipApp = Commands | Shared | Workspace | Player;

/** A copy's handle on the runtime. */
export type PipFx = ViewFx<PipApp>;

let current: ModRuntime<PipApp> = modRuntime(Layer.mergeAll(CommandsLive, SharedLive, WorkspaceLive, PlayerLive));

/** The mod's runtime: every copy attaches to it, a render reads through it. */
export const runtime = {
  attach: (cx: AsyncContext, report: Report): PipFx => current.attach(cx, report),
  now: <A>(effect: Effect.Effect<A, never, PipApp>): A => current.now(effect),
};

/** Copies attached from now on run on `layer`'s services (a test's). */
export function useServices(layer: Layer.Layer<PipApp>): void {
  current = modRuntime(layer);
}

/** What herdr's `run` takes: arguments with objects in them (pane.split's props, a window's size), which `Commands.run` doesn't. */
type RunArgs = NonNullable<Parameters<typeof herdr.run>[1]>;

/** The app's calls the kit has no service for, at the edge. */
export const opened = (spec: OverlaySpec): Effect.Effect<string> => Effect.sync(() => herdr.openOverlay(spec));

export const closed = (id: string): Effect.Effect<void> => Effect.sync(() => { herdr.closeOverlay(id); });

export const ranWith = (name: string, args: RunArgs): Effect.Effect<void> => Effect.sync(() => { herdr.run(name, args); });

/** The theme, for what the player sends out of Fireflies. */
export const themeNow = Effect.sync(() => herdr.theme());
