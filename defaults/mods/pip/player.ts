// The player's native view as a service: the video the window shows is a
// native view (`herdr` `nativeView`, kind "pip"), driven by actions
// (`nativeViewCall`) and heard through its events (`nextNativeViewEvent`).
// Here the service and its errors only (no herdr import: a test loads it as it
// is); fx.ts has the live layer, a test its own.

import { Context, Schema } from "effect";
import type { Effect } from "effect";
import type { nativeViewCall } from "herdr";

/** The player's native view id. */
export const PLAYER_ID = "pip";

/** The view's events can't be heard (no native views, the view went): the loop that waits on them ends. */
export class PlayerGone extends Schema.TaggedError<PlayerGone, { readonly brand: unique symbol }>()("PlayerGone", {
  message: Schema.String,
}) {}

/** The view refused an action (it isn't there yet, or no longer): the app's words. */
export class PlayerRefused extends Schema.TaggedError<PlayerRefused, { readonly brand: unique symbol }>()("PlayerRefused", {
  action: Schema.String,
  message: Schema.String,
}) {}

/** An action's arguments, as the app takes them. */
export type CallArgs = NonNullable<Parameters<typeof nativeViewCall>[2]>;

/** The player's native view. */
export class Player extends Context.Service<Player, {
  /** Whether this app has native views at all (stock Herdr has none). */
  readonly available: Effect.Effect<boolean>;
  /** The view's next event, as the JSON text the app hands over. */
  readonly next: Effect.Effect<string, PlayerGone>;
  /** One action on the view; its answer. */
  readonly call: (action: string, args?: CallArgs) => Effect.Effect<unknown, PlayerRefused>;
}>()("@fireflies/pip/Player") {}
