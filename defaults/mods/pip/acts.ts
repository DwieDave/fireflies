// What a player copy does, as effects on its runtime (fx.ts): the native
// view's events and the key commands it hears, each control's action, going
// into a pane or a chip and back, out of Fireflies, and leaving. Each reads
// and sets the copy's fields (state.ts `Copy`) and reaches the app through
// the kit's services and the player (player.ts).

import { Array as Arr, Effect, Option, String as Str } from "effect";
import type { FocusHandle } from "gpui-kit";
import type { OverlaySpec, PaneInfo } from "herdr";
import { Commands, Shared, Workspace, redraw, sharedOr } from "@fireflies/kit";
import type { ViewServices } from "@fireflies/kit";
import { edge } from "@fireflies/look";
import { SKIP, parseCommand } from "./commands.ts";
import type { Command } from "./commands.ts";
import type { PipApp } from "./fx.ts";
import { closed, opened, ranWith, themeNow } from "./fx.ts";
import { seamTone } from "./look.ts";
import { Player } from "./player.ts";
import type { CallArgs } from "./player.ts";
import { MOD, PANE, PLAYER, RESIZE, SNAP, pipProps, readEvent, readState, sessionIn, windowSpec } from "./state.ts";
import type { Copy, NativeEvent, Session } from "./state.ts";

/** A copy's effect: the app's services and its own (redraw); nothing it can't handle. */
type Act = Effect.Effect<void, never, PipApp | ViewServices>;

/** Whether the player snaps (pip.snap; unset: yes). */
export const snapping = Effect.map(sharedOr(SNAP, null), (on) => on !== false);

/** One action on the view; a refusal shows in the bar's title. */
export const call = (v: Copy, action: string, args?: CallArgs): Act =>
  Player.use((p) => p.call(action, args)).pipe(Effect.asVoid, Effect.catchTag("PlayerRefused", (e) => Effect.sync(() => { v.error = e.message; })));

/** The session this player shows; none while the view has none, or isn't there (yet): its refusal is that. */
export const session: Effect.Effect<Option.Option<Session>, never, Player> = Player.use((p) => p.call("state")).pipe(
  Effect.map((answer) => Option.flatMap(readState(answer), sessionIn)),
  Effect.catchTag("PlayerRefused", () => Effect.succeedNone),
);

/** Closes this copy's own overlay (a window, a popup), if it is one. */
export const closeOwn = Effect.suspend(() => {
  const overlay = pipProps().overlay;

  return overlay === undefined ? Effect.void : closed(overlay);
});

/** This copy's pane: the one ◧/⤓ noted, else the only player pane there is. */
export const ownPane: Effect.Effect<Option.Option<PaneInfo>, never, Shared | Workspace> = Effect.gen(function* () {
  const panes = yield* Workspace.use((w) => w.panes);
  const mine = Arr.filter(panes, (p) => p.mod === MOD);
  const noted = yield* sharedOr(PANE, null);
  const byNote = noted !== null && noted.of === pipProps().of ? Arr.findFirst(mine, (p) => p.pane === noted.pane) : Option.none();

  return Option.orElse(byNote, () => (mine.length === 1 ? Arr.head(mine) : Option.none()));
});

/** This player goes: its window, or its pane. */
export const leave = (v: Copy): Act => Effect.gen(function* () {
  if (!v.inPane) {
    const shown = yield* sharedOr(PLAYER, null);

    if (shown !== null && shown === pipProps().of) yield* Shared.use((s) => s.set(PLAYER, null));

    return yield* closeOwn;
  }

  if (v.closing) return;

  v.closing = true;

  const pane = yield* ownPane;

  if (Option.isNone(pane)) return;

  const noted = yield* sharedOr(PANE, null);

  if (noted !== null && noted.pane === pane.value.pane) yield* Shared.use((s) => s.set(PANE, null));

  yield* Commands.use((c) => c.run("pane.close", { pane: pane.value.pane }));
});

/** Snapping on or off: the mode for every player (shared), and this window now. */
const setSnap = (v: Copy, on: boolean): Act => Effect.gen(function* () {
  yield* Shared.use((s) => s.set(SNAP, on));

  const overlay = pipProps().overlay;

  if (!v.inPane && overlay !== undefined) yield* Commands.use((c) => c.run("overlay.snap", { id: overlay, on }));
});

/** ?: the keys, a popup centred on the player (its window, or its pane), never cut by the app window. */
export const openKeys = (v: Copy, size: { readonly width: number; readonly height: number }): Act => Effect.gen(function* () {
  const pane = v.inPane ? yield* ownPane : Option.none();
  const over = v.inPane ? Option.map(pane, (p) => p.pane) : Option.fromUndefinedOr(pipProps().overlay);
  const spec: OverlaySpec = { mod: MOD, kind: "popup", frame: "none", width: size.width, height: size.height, props: { keys: true } };

  yield* opened(Option.match(over, { onNone: () => spec, onSome: (o) => ({ ...spec, at: { over: o } }) }));
});

/** The window keeps the video's real shape (`videoWidth` × `videoHeight`). */
const fitVideo = (v: Copy, w: number, h: number): Act => Effect.suspend(() => {
  if (v.inPane || !(w > 0 && h > 0)) return Effect.void;

  const aspect = w / h;

  if (v.aspect !== null && Math.abs(v.aspect - aspect) < 0.001) return Effect.void;

  v.aspect = aspect;

  return ranWith("overlay.resizable", { id: pipProps().overlay, resizable: { ...RESIZE, aspect } });
});

/** Into a new pane beside the focused one, in the shown tab (`park`: one
 *  that parks itself, a chip). The new pane's player takes the video;
 *  this one then gets `pip.moved` and goes. */
export const intoPane = (v: Copy, park: boolean): Act => Effect.gen(function* () {
  const of = pipProps().of;

  if (of === undefined) return;

  const panes = yield* Workspace.use((w) => w.panes);
  const focused = yield* Workspace.use((w) => w.focused);
  const before = new Set(Arr.map(panes, (p) => p.pane));
  const focusedPane = Option.filter(Option.flatMap(focused, (f) => Option.fromNullishOr(f.pane)), (p) => p !== "");
  const at = Option.match(focusedPane, { onNone: () => ({ edge: "right" }), onSome: (pane) => ({ direction: "right", pane }) });

  // A chip is made parked (park: true): it never takes a place in the tab, so
  // no pane shows up among the others for a moment.
  yield* ranWith("pane.split", park ? { ...at, mod: MOD, props: { of, pane: true, park: true }, park: true } : { ...at, mod: MOD, props: { of, pane: true } });
  // Noted when the new pane takes the video (`pip.moved`).
  v.made = { of, before, park };
});

/** Notes the pane `intoPane` made, for it to find itself. */
const noteMade = (v: Copy): Act => Effect.gen(function* () {
  const m = v.made;

  v.made = null;

  if (m === null) return;

  const panes = yield* Workspace.use((w) => w.panes);
  const made = Arr.findFirst(panes, (p) => !m.before.has(p.pane) && p.mod === MOD);

  if (Option.isSome(made)) yield* Shared.use((s) => s.set(PANE, { of: m.of, pane: made.value.pane, park: m.park }));
});

/** The window again, on this video: it takes the video from this pane, which then gets `pip.moved` and closes. */
const windowAgain: Act = Effect.gen(function* () {
  const snap = yield* snapping;

  yield* opened(windowSpec(snap, pipProps().of));
});

/** The chip unparked (a click on it, pane.unpark): its mod's to answer, as the
 *  app never lays a chip made parked out in the tab. */
export const unpark = (v: Copy): Act => (!v.parks || v.closing ? Effect.void : windowAgain);

/** A parking pane: parks itself once the video is in it; when the chip is
 *  unparked (clicked, dragged back, focused), opens the window again. */
export const watchPark = (v: Copy): Act => Effect.gen(function* () {
  if (v.closing) return;

  const me = yield* ownPane;

  if (Option.isNone(me)) return;

  if (me.value.parked) {
    v.wasParked = true;

    return;
  }

  if (v.wasParked) {
    v.wasParked = false;

    return yield* windowAgain;
  }

  if (v.parkAsked) return;

  const shows = yield* session;

  if (Option.exists(shows, (s) => s.showing)) {
    v.parkAsked = true;
    yield* Commands.use((c) => c.run("pane.park", { pane: me.value.pane }));
  }
});

/** Out of Fireflies: the popped-out window takes the video, this player goes. */
const popOut = (v: Copy): Act => Effect.gen(function* () {
  const t = yield* themeNow;
  const colors = { background: t.background, foreground: t.foreground, dim: t.dim, border: t.border, hover: edge(t), accent: t.accent, seam: seamTone(t) };

  const snap = yield* snapping;

  yield* Player.use((p) => p.call("pip.popOut", { colors, snap })).pipe(
    Effect.andThen(leave(v)),
    Effect.catchTag("PlayerRefused", (e) => Effect.sync(() => { v.error = e.message; })),
  );
});

/** What a key, a click or a command asks of the player. */
export const command = (v: Copy, c: Command, keys: { readonly width: number; readonly height: number }): Act => Effect.gen(function* () {
  if (v.menu !== null) return;

  if (c === "toggle") return yield* call(v, "pip.toggle");

  if (c === "rewind" || c === "forward") return yield* call(v, "pip.seek", { by: c === "rewind" ? -SKIP : SKIP });

  if (c === "mute") return yield* call(v, "pip.mute");

  if (c === "back" || c === "close") {
    yield* call(v, c === "back" ? "pip.back" : "pip.close");

    return yield* leave(v);
  }

  if (c === "out") return yield* popOut(v);

  if (c === "pane" || c === "park") return yield* goTo(v, c);

  if (c === "keys") return yield* openKeys(v, keys);

  if (c === "snap" || c === "snap:on" || c === "snap:off") return yield* setSnap(v, c === "snap" ? !(yield* snapping) : c === "snap:on");

  const overlay = pipProps().overlay;

  if (Str.startsWith("to:")(c) && !v.inPane) yield* Commands.use((x) => x.run("overlay.snap", { id: overlay, to: Str.slice(3)(c) }));
});

/** ◧ into a pane (from the window), ⤓ park (a pane parks itself; the window goes into a pane that does). */
const goTo = (v: Copy, c: "pane" | "park"): Act => Effect.suspend(() => {
  if (c === "pane") return v.inPane ? Effect.void : intoPane(v, false);

  if (v.parks) return Effect.void;

  if (!v.inPane) return intoPane(v, true);

  v.parks = true;

  return Effect.void;
});

/** One event of the view: the video went (home, or into another player) or how it plays now. True: this player is done. */
const heard = (v: Copy, e: NativeEvent): Effect.Effect<boolean, never, PipApp | ViewServices> => Effect.gen(function* () {
  // The video went home (here, in its page or elsewhere), or into another
  // player (a pane, a chip, out of Fireflies): nothing left to show here.
  if (e.event === "pip.moved") yield* noteMade(v);

  if (e.event === "pip.ended" || e.event === "pip.moved") {
    yield* leave(v);

    return true;
  }

  const data = e.data ?? null;

  if (e.event === "pip.state" && data !== null && data.result !== undefined && data.result !== "none") {
    v.playing = data.result === "playing";

    if (data.muted !== undefined) v.muted = data.muted;

    yield* fitVideo(v, data.width ?? 0, data.height ?? 0);
  }

  yield* redraw;

  return false;
});

/** The view's events, until the video goes; an event of another shape is passed over. */
export const events = (v: Copy): Act => Effect.gen(function* () {
  const player = yield* Player;
  let done = false;

  while (!done) {
    const text = yield* player.next;
    const e = readEvent(text);

    done = Option.isSome(e) && (yield* heard(v, e.value));
  }
}).pipe(Effect.catchTag("PlayerGone", () => Effect.void)); // no events can be heard (no native views, the view went): nothing more comes

/** The key commands for this copy: "focus" takes the keyboard, "unpark" (a chip) brings the window, the rest as `command`. */
export const commands = (v: Copy, handle: FocusHandle, keys: { readonly width: number; readonly height: number }): Act =>
  Effect.forever(Effect.gen(function* () {
    const next = yield* Commands.use((x) => x.next);
    const c = Str.replace(/^pip\./, "")(next);
    const asked = parseCommand(c);

    if (c === "focus") handle.focus();
    // A chip (pane.split park: true) unparked: the window again, which takes the video.
    else if (c === "unpark") yield* unpark(v);
    else if (asked !== null) yield* command(v, asked, keys);

    yield* redraw;
  }));
