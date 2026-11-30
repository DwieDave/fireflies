// The web pane's runtime (docs/effect-mods.md): the app's services, built once;
// each copy attaches in its init and runs its loops (its web views' events, its
// commands, the tabs shown lately), its timers and the favicons' fetches through
// it, and `close()` interrupts them all. The web views' event stream, which the
// kit has no service for, is `WebViews`, wrapped here at the edge; a test gives
// the pane its own (useServices).

import { Clock, Context, Effect, Layer, Random, Schema } from "effect";
import * as herdr from "herdr";
import { modRuntime } from "@fireflies/kit";
import type { Commands, Exec, Files, ModRuntime, Shared, ViewFx, ViewServices, Workspace } from "@fireflies/kit";
import { Live, toast } from "@fireflies/kit/live";
import type { AsyncContext } from "gpui-kit";

/** The copy's web views sent no more events (none here, or the stream ended): its event loop ends. */
export class EventsEnded extends Schema.TaggedError<EventsEnded, { readonly brand: unique symbol }>()("EventsEnded", {
  message: Schema.String,
}) {}

/** The native web views of this copy. */
export class WebViews extends Context.Service<WebViews, {
  /** The next event of this copy's views, as the app sends it (JSON text). */
  readonly next: Effect.Effect<string, EventsEnded>;
}>()("browser/fx/WebViews") {}

/** The views' events over `herdr` (nextNativeViewEvent rejects once there are none). */
export const WebViewsLive = Layer.succeed(WebViews, WebViews.of({
  next: Effect.tryPromise({
    try: () => herdr.nextNativeViewEvent(),
    catch: (cause) => EventsEnded.make({ message: cause instanceof Error ? cause.message : String(cause) }),
  }),
}));

/** What this mod's effects use of the app. */
export type BrowserApp = Exec | Files | Shared | Commands | Workspace | WebViews;

/** What its effects may use: the app's services and the copy's own (redraw). */
export type BrowserServices = BrowserApp | ViewServices;

/** A copy's handle on the runtime. */
export type BrowserFx = ViewFx<BrowserApp>;

/** The app's services. */
export const BrowserLive: Layer.Layer<BrowserApp> = Layer.merge(Live, WebViewsLive);

let current: ModRuntime<BrowserApp> = modRuntime(BrowserLive);

/** Copies attached from now on run on `layer`'s services (a test's). */
export function useServices(layer: Layer.Layer<BrowserApp>): void {
  current = modRuntime(layer);
}

/** Attaches a copy (its init): its failures as a toast titled Web. */
export const attach = (cx: AsyncContext): BrowserFx => current.attach(cx, toast("Web"));

/** The time now (ms), for a render or a handler. */
export const nowMs = (): number => current.now(Clock.currentTimeMillis);

/** A pane's slot, when its props give none: a random base-36 word. */
export const newSlot = (): string => current.now(Effect.map(Random.nextIntBetween(0, 36 ** 6), (n) => n.toString(36)));
