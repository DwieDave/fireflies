// What the mod runs on: the desktop, a phone or a tablet, its pointer (a
// mouse's fine one, a finger's coarse one) and what the screen's edges take
// (the safe-area insets). The app answers `herdr`'s `device()`; a host
// without it (an older app) is a desktop. One code base per mod: the mod asks
// and draws the phone's layout from the same state, reads and actions
// (docs/touch-mods.md).
//
//   const d = yield* Device.use((x) => x.current);     // in an effect
//   deviceNow() / density()                            // in a render (@fireflies/look)
//
// This file imports nothing from the app: `readDevice` takes whatever holds
// `device` (the `herdr` namespace in live.ts and @fireflies/look, a test's
// stand-in), so it loads in any test.

import { Context, Option, Predicate, Schema } from "effect";
import type { Effect } from "effect";
import { decodeJsonOption } from "./schema.ts";

export const FormSchema = Schema.Literals(["desktop", "phone", "tablet"]);

/** What kind of screen: the desktop app, a phone, a tablet. */
export type Form = typeof FormSchema.Type;

export const FORMS: readonly Form[] = FormSchema.literals;

/** What the screen's edges take, in layout px (the notch, the home indicator). */
export const InsetsSchema = Schema.Struct({ top: Schema.Finite, right: Schema.Finite, bottom: Schema.Finite, left: Schema.Finite });

export type Insets = typeof InsetsSchema.Type;

/** What `herdr`'s `device()` answers. */
export const DeviceSchema = Schema.Struct({
  form: FormSchema,
  /** "fine": a mouse or trackpad (hover, right-click); "coarse": a finger (holds and swipes, no hover). */
  pointer: Schema.Literals(["fine", "coarse"]),
  insets: InsetsSchema,
});

export type DeviceInfo = typeof DeviceSchema.Type;

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The desktop app: what a host without `device()` is. */
export const DESKTOP: DeviceInfo = { form: "desktop", pointer: "fine", insets: NO_INSETS };

const decodeDevice = Schema.decodeUnknownOption(DeviceSchema);

/** What a call answers, or none when it threw (a window going away). */
function attempt<A>(call: () => A): Option.Option<A> {
  try {
    return Option.some(call());
  } catch {
    return Option.none();
  }
}

/**
 * The device as `host` (the `herdr` module, or a test's stand-in) says
 * it: its `device()` decoded, else the desktop (no `device`, an answer in
 * another shape, or one that threw).
 */
export function readDevice<H extends object>(host: H): DeviceInfo {
  if (!("device" in host) || !Predicate.isFunction(host.device)) return DESKTOP;

  const read = host.device;

  return Option.getOrElse(Option.flatMap(attempt(() => read()), decodeDevice), () => DESKTOP);
}

/** A finger: no hover, no right-click; menus open from a hold, rows swipe. */
export const isTouch = (d: DeviceInfo): boolean => d.pointer === "coarse";

/** The device, read when asked (it can change: the insets turn with the phone). */
export class Device extends Context.Service<Device, {
  readonly current: Effect.Effect<DeviceInfo>;
}>()("@fireflies/kit/device") {}

/** The device now. */
export const device: Effect.Effect<DeviceInfo, never, Device> = Device.use((d) => d.current);

// ---- the manifest: which forms a mod is drawn for

/** What the app reads of a mod.json's `forms` (the rest isn't looked at here). */
const ManifestFormsSchema = Schema.Struct({ forms: Schema.optionalKey(Schema.Array(FormSchema)) });

const decodeManifest = decodeJsonOption(ManifestFormsSchema);

/**
 * The forms a mod.json (its text) says its mod is drawn for (`"forms":
 * ["desktop", "phone"]`): what the iOS app bundles. Left out, or in another
 * shape: the desktop only (a mod nobody drew for a phone stays off it).
 */
export function formsOf(manifest: string): readonly Form[] {
  return Option.match(Option.flatMap(decodeManifest(manifest), (m) => Option.fromUndefinedOr(m.forms)), {
    onNone: () => [DESKTOP.form],
    onSome: (forms) => forms,
  });
}
