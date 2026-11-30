// Nocturne's Effect runtime (@fireflies/kit, docs/effect-mods.md): the app's
// services, built once for the mod, and the usage endpoints its sidebar's
// usage section reads (@fireflies/usage-limits).
//
// - A copy (main.ts) attaches in its init (`attach(cx)`) and hands the
//   handle to its role: the role's loops, timers and reads are runs on it,
//   interrupted when the copy closes.
// - An act that must finish whoever asked for it (a label written from a
//   menu that closes as it acts, the jar's order, a toast's action) runs on
//   the mod's runtime (`act`): closing the copy doesn't cut it off.
// - A render or a key reads the clock and the random numbers through the
//   runtime (`nowMs`, `randomId`), never Date or Math.random.

import { Clock, Effect, Exit, Layer, Random, Schema, String as Str } from "effect";
import * as herdr from "herdr";
import type { AsyncContext } from "gpui-kit";
import { causeMessage, describe, modRuntime } from "@fireflies/kit";
import type { ViewFx } from "@fireflies/kit";
import { Live, toast } from "@fireflies/kit/live";
import { UsageEndpoint } from "@fireflies/usage-limits";
import type { HttpClient } from "effect/http";

const layer = Layer.provideMerge(UsageEndpoint.layer, Live);

export const runtime = modRuntime(layer);

/** What Nocturne's effects may use: the app's services and the usage endpoints (Effect's HttpClient,
 *  marked unstable, stays inside the usage endpoints). */
export type Services = Exclude<Layer.Success<typeof layer>, HttpClient.HttpClient>;

/** A copy's handle on the runtime (main.ts attaches one per copy). */
export type Fx = ViewFx<Services>;

/** How Nocturne says a failure: a toast titled Nocturne, one line. */
const report = toast("Nocturne");

/** A copy's handle: its runs use its clock, redraw it, and end when it closes. */
export const attach = (cx: AsyncContext): Fx => runtime.attach(cx, report);

/** Runs an act on the mod's runtime: it finishes even if the copy that asked closes meanwhile; a failure is a toast. */
export function act<A, E>(effect: Effect.Effect<A, E, Services>): void {
  runtime.runtime.runFork(effect).addObserver((exit) => {
    if (Exit.isSuccess(exit)) return;

    const said = describe(exit.cause);

    if (said !== null) report(said);
  });
}

/** A call to the app failed: the folder picker, the agents it knows, the clipboard, the app's folder. */
export class HostError extends Schema.TaggedError<HostError, { readonly brand: unique symbol }>()("HostError", {
  what: Schema.String,
  message: Schema.String,
}) {}

/** An app call that may throw, as an effect failing with a HostError naming it. */
export const host = <A>(what: string, call: () => A): Effect.Effect<A, HostError> =>
  Effect.try({ try: call, catch: (cause) => HostError.make({ what, message: causeMessage(cause) }) });

/** The system's folder picker: the folder picked, null when none was. */
export const pickFolder = (options: Parameters<typeof herdr.pickFolder>[0]): Effect.Effect<string | null, HostError> =>
  Effect.tryPromise({ try: () => herdr.pickFolder(options), catch: (cause) => HostError.make({ what: "the folder picker", message: causeMessage(cause) }) });

/** The agents herdr-core knows on a machine (`on`; null: this one). */
export const knownAgents = (on: string | null): Effect.Effect<readonly unknown[], HostError> =>
  Effect.tryPromise({ try: () => herdr.knownAgents({ on }), catch: (cause) => HostError.make({ what: "the agents", message: causeMessage(cause) }) });

/** `f` every `ms` on the copy's clock, the first after `ms` (what cx.timer.every was): run it with fx.run, it ends with the copy. */
export const every = (ms: number, f: () => void): Effect.Effect<never> => Effect.forever(Effect.andThen(Effect.sleep(ms), Effect.sync(f)));

/** The time now (ms), from the runtime's clock: one read per render, a key or a click. */
export const nowMs = (): number => runtime.now(Clock.currentTimeMillis);

/** A short random word for a new pane's slot: the time and a random part, base 36. */
export const randomId = (): string => runtime.now(Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis;
  const n = yield* Random.nextIntBetween(0, 36 ** 4);

  return now.toString(36) + Str.padStart(4, "0")(n.toString(36));
}));
