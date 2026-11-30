// The scripts the runner finds: looking in the folder (detect.ts), merging
// what's found with what was, a flake's apps (nix eval, kept a while), the
// recent runs, running one again.

import { Array as Arr, Effect, Option } from "effect";
import { Exec, Notify, Shared, decodeJsonOption, readShared, redraw, sharedOr, writeShared } from "@fireflies/kit";
import type { ViewServices } from "@fireflies/kit";
import { shared, setShared } from "herdr";
import type { Script } from "./detect.ts";
import { PROBE, parseProbe, detect } from "./detect.ts";
import type { ScriptsApp } from "./fx.ts";
import { nowMs } from "./fx.ts";
import { FLAKE_SHOW, JsonObjectSchema, nixScripts, oldId } from "./nix.ts";
import type { JsonObject } from "./nix.ts";
import { start } from "./runs.ts";
import { FOUND, short, FLAKE, FLAKE_FRESH, RECENT } from "./state.ts";
import type { default as ScriptsDeck } from "./main.ts";

/** A deck's effect: the app's services and its own (redraw); nothing it can't handle. */
type Act = Effect.Effect<void, never, ScriptsApp | ViewServices>;

/** The newest last, a dozen at most: `all` without `key`, then `key` with `value`. */
const keepLast = <A>(all: ReadonlyMap<string, A>, key: string, value: A): ReadonlyMap<string, A> =>
  new Map([...Arr.takeRight(Arr.filter(Arr.fromIterable(all), ([k]) => k !== key), 11), [key, value]]);

/** Reads the folder's manifests (one probe) and keeps what it found; a probe that can't run is said in the list. */
export const lookForScripts = (v: ScriptsDeck): Act => Effect.gen(function* () {
  const folder = v.folder;

  if (folder === null || folder === "") {
    v.looking = false;

    return;
  }

  const flake = yield* Exec.use((x) => x.run("sh", ["-c", PROBE], { cwd: folder, on: v.on, timeout: 15000 })).pipe(Effect.matchEffect({
    onFailure: (e) => Effect.sync(() => {
      v.failed = e.message;

      return false;
    }),
    onSuccess: (r) => found(v, r.stdout),
  }));

  v.looking = false;
  yield* redraw;

  // The list shows meanwhile: the flake's evaluation is the same run's next step (a fork would end with this one).
  if (flake) yield* evalFlake(v, folder);
});

/** What the probe printed: the folder's scripts, the last one again if asked. True: the folder has a flake to evaluate. */
const found = (v: ScriptsDeck, stdout: string): Effect.Effect<boolean, never, ScriptsApp | ViewServices> => Effect.gen(function* () {
  const probe = parseProbe(stdout);

  v.sys = probe.sys;
  v.base = detect(probe);
  v.failed = null;
  yield* mergeFound(v);
  yield* runAgain(v);

  return probe.ls.has("flake.nix");
});

/** nocturne.scripts-again: the last script picked here, picked again. */
const runAgain = (v: ScriptsDeck): Act => Effect.suspend(() => {
  if (!v.again) return Effect.void;

  v.again = false;

  const last = Arr.head(recent(v));
  const s = Option.flatMap(last, (id) => Arr.findFirst(v.scripts ?? [], (x) => x.id === id));

  if (Option.isSome(s)) return Effect.sync(() => goTo(v, s.value, false));

  return Notify.use((n) => n.post({ title: "nothing to run again", body: `no script picked in ${short(v.folder)} yet`, level: "info" }));
});

/** The folder's scripts and its flake's (the last evaluation), each group
 *  together in the order it first shows up; kept for the next open. */
export const mergeFound = (v: ScriptsDeck): Effect.Effect<void, never, Shared> => Effect.gen(function* () {
  const flakes = yield* sharedOr(FLAKE, new Map());
  const show = flakes.get(v.key)?.show;
  const all = [...(v.base ?? []), ...(show === undefined ? [] : nixScripts(show, v.sys))];
  // A group holding this machine's own configuration leads.
  const groups = Arr.dedupe(Arr.map(all, (s) => s.group));
  const mine = new Set(Arr.flatMap(all, (s) => (s.here === true ? [s.group] : [])));
  const order = [...Arr.filter(groups, (g) => mine.has(g)), ...Arr.filter(groups, (g) => !mine.has(g))];
  const scripts = Arr.flatMap(order, (g) => Arr.filter(all, (s) => s.group === g));
  const found = yield* sharedOr(FOUND, new Map());

  v.scripts = scripts;
  // The last dozen folders, the newest last.
  yield* Shared.use((s) => s.set(FOUND, keepLast(found, v.key, scripts)));
});

/** `nix flake show` in the background: the picker shows the last result
 *  meanwhile, and keeps it when nix is missing or the evaluation fails. */
const evalFlake = (v: ScriptsDeck, folder: string): Act => Effect.gen(function* () {
  const flakes = yield* sharedOr(FLAKE, new Map());
  const last = flakes.get(v.key);

  if (last !== undefined && nowMs() - (last.at ?? 0) < FLAKE_FRESH) return;

  v.nix = "evaluating";

  // nix that can't run at all: "missing"; one that ran and gave no flake: "failed".
  yield* Exec.use((x) => x.run("nix", FLAKE_SHOW, { cwd: folder, on: v.on, timeout: 180000 })).pipe(Effect.matchEffect({
    onFailure: () => Effect.sync(() => { v.nix = "missing"; }),
    onSuccess: (r) => flakeShown(v, r.code === 0 ? decodeJsonOption(JsonObjectSchema)(r.stdout) : Option.none()),
  }));
  yield* redraw;
});

/** A flake's outputs kept (for the next open too), or "failed" when nix gave none. */
const flakeShown = (v: ScriptsDeck, show: Option.Option<JsonObject>): Effect.Effect<void, never, Shared> => Effect.gen(function* () {
  if (Option.isNone(show)) {
    v.nix = "failed";

    return;
  }

  const now = yield* sharedOr(FLAKE, new Map());

  yield* Shared.use((s) => s.set(FLAKE, keepLast(now, v.key, { at: nowMs(), show: show.value })));
  v.nix = null;
  yield* mergeFound(v);
});

export function recent(v: ScriptsDeck) {
  return Arr.map(readShared(shared, RECENT, new Map()).get(v.key) ?? [], oldId);
}

/** Runs a script in the background; `look`: float its terminal too. The
 *  strip does the starting (runs.ts start queues it), so the deck can close
 *  at once without taking the start with it. */
export function goTo(v: ScriptsDeck, s: Script, look: boolean) {
  const ids = Arr.take([s.id, ...Arr.filter(recent(v), (x) => x !== s.id)], 20);

  writeShared(setShared, RECENT, new Map([...readShared(shared, RECENT, new Map()), [v.key, ids]]));
  start(s, v.folder, v.on, look);
  v.dismissDeck();
}
