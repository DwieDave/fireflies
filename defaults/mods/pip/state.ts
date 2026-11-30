// What the player reads and keeps, as Schemas: its props, the shared keys
// it shares with browser (pip.snap, pip.pane, pip.player), the native view's
// events and its `state` answer; the window it opens; and the fields of a copy
// the effects (acts.ts) read and set.

import { Option, Schema } from "effect";
import { decodeJsonOption, readShared, sharedKey } from "@fireflies/kit";
import { props, shared } from "herdr";
import type { OverlaySpec } from "herdr";

export const MOD = "pip";

/** What this mod is opened with (main.ts's top): props of another shape are no props. */
export const PipPropsSchema = Schema.Struct({
  of: Schema.optionalKey(Schema.String),
  pane: Schema.optionalKey(Schema.Boolean),
  park: Schema.optionalKey(Schema.Boolean),
  // Popped back in from out of Fireflies by its ◧ or ⤓: on into a pane or a chip.
  after: Schema.optionalKey(Schema.Literals(["pane", "park"])),
  overlay: Schema.optionalKey(Schema.String),
  menu: Schema.optionalKey(Schema.Array(Schema.String)),
  keys: Schema.optionalKey(Schema.Boolean),
  playing: Schema.optionalKey(Schema.Boolean),
  muted: Schema.optionalKey(Schema.Boolean),
  snap: Schema.optionalKey(Schema.Boolean),
});

export type PipProps = typeof PipPropsSchema.Type;

const readProps = Schema.decodeUnknownOption(PipPropsSchema);

/** This copy's props, read when asked (the app may hand new ones). */
export const pipProps = (): PipProps => Option.getOrElse(readProps(props()), () => ({}));

// Snapping (on unless set false): the window snaps to the shown tab's pane grid
// (OverlaySpec snap), out of Fireflies to its screen's usable area. Shared with
// browser, which opens the player too and keeps the window out of Fireflies' toggle.
export const SNAP = sharedKey("pip.snap", Schema.NullOr(Schema.Boolean));

/** Whether the player snaps (pip.snap; unset: yes), for a render. */
export const snapOn = (): boolean => readShared(shared, SNAP, null) !== false;

// The pane a ◧ or ⤓ made: { of, pane, park }, so that pane can find itself (a mod isn't told
// its pane id), and the page's browser knows whether the video went into a pane or a chip.
export const PANE = sharedKey("pip.pane", Schema.NullOr(Schema.Struct({ of: Schema.String, pane: Schema.String, park: Schema.Boolean })));

// The video the player window shows now (the palette offers its commands meanwhile).
export const PLAYER = sharedKey("pip.player", Schema.NullOr(Schema.String));

/** One event of the native view, the fields read here. */
const NativeEventSchema = Schema.Struct({
  event: Schema.String,
  data: Schema.optionalKey(Schema.NullOr(Schema.Struct({
    result: Schema.optionalKey(Schema.String),
    muted: Schema.optionalKey(Schema.Boolean),
    width: Schema.optionalKey(Schema.Finite),
    height: Schema.optionalKey(Schema.Finite),
  }))),
});

export type NativeEvent = typeof NativeEventSchema.Type;

/** An event's JSON text, or none when it isn't one this mod reads. */
export const readEvent = decodeJsonOption(NativeEventSchema);

/** The view's `state` answer: whether it shows the video now. */
const PipStateSchema = Schema.Struct({
  content: Schema.optionalKey(Schema.NullOr(Schema.Struct({
    session: Schema.optionalKey(Schema.NullOr(Schema.Struct({ showing: Schema.optionalKey(Schema.Boolean) }))),
  }))),
});

type PipState = typeof PipStateSchema.Type;

/** The view's `state` answer, or none when it isn't one. */
export const readState = Schema.decodeUnknownOption(PipStateSchema);

/** The session a player shows. */
export interface Session {
  readonly showing: boolean;
}

/** The session in the view's `state` answer; none when it shows none. */
export const sessionIn = (s: PipState): Option.Option<Session> =>
  Option.map(Option.flatMap(Option.fromNullishOr(s.content), (c) => Option.fromNullishOr(c.session)), (x) => ({ showing: x.showing === true }));

// How the window resizes: the video's shape (16:9 until the video says) under
// a 22 px bar in a 1 px border.
export const RESIZE = { min: [240, 158], aspect: 16 / 9, chrome: [2, 24] } satisfies OverlaySpec["resizable"];

// The window, as browser opens it too (its away.ts PLAYER).
const WINDOW = { mod: MOD, kind: "window", key: MOD, frame: "none", width: 384, height: 238, resizable: RESIZE } satisfies OverlaySpec;

/** The window as it opens: snapping as the mode is, on the video `of`. */
export const windowSpec = (snap: boolean, of: string | undefined): OverlaySpec => ({ ...WINDOW, snap, props: of === undefined ? {} : { of } });

/** The pane intoPane asked for, until it takes the video (`pip.moved`). */
export interface Made {
  readonly of: string;
  readonly before: ReadonlySet<string>;
  readonly park: boolean;
}

/** A copy's fields the effects read and set (main.ts's view). */
export interface Copy {
  playing: boolean;
  muted: boolean;
  /** What the view refused last: shown in the bar's title. */
  error: string | null;
  aspect: number | null;
  inPane: boolean;
  parks: boolean;
  closing: boolean;
  wasParked: boolean;
  parkAsked: boolean;
  made: Made | null;
  menu: readonly string[] | null;
}
