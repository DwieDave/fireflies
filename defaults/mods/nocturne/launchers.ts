// Mods Nocturne doesn't ship, in "+ new" and the palette: a mod installed in
// mods/ (an optional one, in its own repository) declares a `launcher` in its
// mod.json, and Nocturne lists it beside its own panels without knowing it by
// name:
//
//   "launcher": { "title": "Kubernetes", "icon": "icon.svg", "words": "k8s pods",
//                 "window": true, "pane": true, "key": "k" }
//
//   title    the tile's and the palette's name, and its panes' (header.ts modLook)
//   icon     an svg in the mod's folder (tinted as the tiles are), else a stock one;
//            also the mark of its panes, their tabs and their tiles on the shelf
//   words    what the palette also finds it by
//   window   it opens as its mod.json overlay (`mod.open`): the tile's pick and
//            the palette's plain entry toggle it
//   pane     it opens as a normal pane (`pane.split {mod, props: {slot}}`) or a
//            tab of its own: "+ new" lands it by its landing switch, the
//            palette lists "… in a pane" and "… in a new tab"
//   key      its tile's letter in "+ new": one letter or digit (launcherKey).
//            Nocturne's own tiles' letters and the menu's own keys (q, 1-9)
//            win; two launchers asking the same: the first by folder name
//            gets it, the other's tile has none
//
// The list is read from mods/*/mod.json when Nocturne starts and each time
// "+ new" or the palette opens, and kept in shared `nocturne.launchers`.

// herdr as a namespace (as scratchpad.ts): the tests that stand in for it without its files
// calls still load Nocturne; a read that can't run leaves the list as it was.
import * as herdr from "herdr";
import { run } from "herdr";
import type { Panel } from "./panels.ts";
import { Array as Arr, String as Str, Schema, Option, Effect } from "effect";
import { sharedKey, decodeJsonOption } from "@fireflies/kit";
import { readNow, writeNow } from "./draw.ts";
import { randomId } from "./fx.ts";
import { Files, Notify, decodeJson } from "@fireflies/kit";
import type { FileError } from "@fireflies/kit";

const LauncherSchema = Schema.Struct({ title: Schema.String, icon: Schema.optionalKey(Schema.String), words: Schema.optionalKey(Schema.String), window: Schema.optionalKey(Schema.Boolean), pane: Schema.optionalKey(Schema.Boolean), key: Schema.optionalKey(Schema.String) });

const ModJsonSchema = Schema.Struct({ launcher: Schema.optionalKey(LauncherSchema) });

/** A launcher as Nocturne keeps it: the mod's folder name and what its mod.json says. */
const KeptSchema = Schema.Struct({ mod: Schema.String, title: Schema.String, icon: Schema.optionalKey(Schema.String), words: Schema.optionalKey(Schema.String), window: Schema.optionalKey(Schema.Boolean), pane: Schema.optionalKey(Schema.Boolean), key: Schema.optionalKey(Schema.String) });

export type Launcher = typeof KeptSchema.Type;

export const LAUNCHERS = sharedKey("nocturne.launchers", Schema.Array(KeptSchema));

const sameLaunchers = Schema.toEquivalence(LAUNCHERS.schema);

/** The launchers last read. */
export function launchers(): readonly Launcher[] {
  return readNow(LAUNCHERS, []);
}

/** A mod folder's name as Fireflies takes it (no hidden ones, no paths). */
const plainName = (n: string): boolean => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(n);

/** mod.json, as far as a launcher goes: whether it has one, then its shape. */
const HasLauncherSchema = Schema.Struct({ launcher: Schema.optionalKey(Schema.Unknown) });

const decodeModJson = decodeJson(ModJsonSchema, "its launcher");

/** Mods whose mod.json's launcher was of another shape, said once each (a toast) for as long as the app runs. */
const toldOdd = new Set<string>();

/** A mod's launcher: none when it has none, or its mod.json can't be read or isn't JSON (that mod.json is
 *  someone else's to mend); one that is there in another shape is said once, then left out. */
const launcherOf = (dir: string, mod: string): Effect.Effect<Option.Option<Launcher>, never, Files | Notify> => {
  const path = `${dir}/${mod}/mod.json`;

  return Files.use((f) => f.read(path)).pipe(
    Effect.map(Option.filter((text) => Option.isSome(Option.flatMap(decodeJsonOption(HasLauncherSchema)(text), (m) => Option.fromUndefinedOr(m.launcher))))),
    Effect.flatMap(Option.match({
      onNone: () => Effect.succeed(Option.none<Launcher>()),
      onSome: (text) => Effect.map(decodeModJson(text), (m) => Option.filter(Option.map(Option.fromUndefinedOr(m.launcher), (l) => ({ ...l, mod })), (l) => l.window === true || l.pane === true)),
    })),
    Effect.catchTags({ DecodeError: (e) => {
      if (toldOdd.has(mod)) return Effect.succeed(Option.none<Launcher>());

      toldOdd.add(mod);

      return Effect.as(Notify.use((n) => n.post({ title: `${mod}: its launcher is left out`, body: `mods/${mod}/mod.json: ${e.message}`, level: "warning" })), Option.none<Launcher>());
    }, FileError: () => Effect.succeed(Option.none<Launcher>()) }),
  );
};

/** Reads every mod's mod.json for a launcher and keeps the list (written only when it changed). A mods folder that
 *  can't be listed leaves the list as it was. */
export const readLaunchers: Effect.Effect<void, FileError, Files | Notify> = Effect.gen(function* () {
  const dir = `${herdr.appHome()}/mods`;
  const listed = yield* Files.use((f) => f.list(dir));
  const read = yield* Effect.forEach(Arr.filter(Option.getOrElse(listed, () => []), plainName), (mod) => launcherOf(dir, mod), { concurrency: 1 });
  const found = Arr.getSomes(read);

  if (!sameLaunchers(found, launchers())) writeNow(LAUNCHERS, found);
});

/** A new pane's or tab's slot (the mod finds its own pane by it). */
const slot = (): string => randomId();

/** A launcher's icon: the svg in its mod's folder, else the stock "layers"
 *  (as panels name icons). Also its mod's panes', tabs' and tiles' mark (header.ts modLook). */
export const launcherIcon = (l: Pick<Launcher, "mod" | "icon">): string => (l.icon != null && l.icon !== "" && plainName(l.icon) ? `mods/${l.mod}/${l.icon}` : "layers");

/** "+ new"'s own keys, which no launcher gets: q closes it, 1-9 start the
 *  agents (newmenu.ts key). */
export const MENU_KEYS: readonly string[] = ["q", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** A launcher's asked-for letter as "+ new" takes it: one letter or digit,
 *  lower case; anything else none. */
export function launcherKey(key: string | undefined): string | null {
  return key != null && key !== "" && /^[A-Za-z0-9]$/.test(key) ? Str.toLowerCase(key) : null;
}

/** The launchers as panels (panels.ts lists them after Nocturne's own).
 *  `taken`: the letters Nocturne's own tiles have; a launcher's key goes to the
 *  first by folder name that asks, when neither they nor the menu (MENU_KEYS) have it. */
export function launcherPanels(taken: readonly string[] = []): Panel[] {
  const used = new Set([...MENU_KEYS, ...Arr.map(taken, (k) => Str.toLowerCase(k))]);

  return Arr.map(launchers(), (l): Panel => {
    const icon = launcherIcon(l);
    const asked = launcherKey(l.key);
    const key = asked != null && asked !== "" && !used.has(asked) ? asked : "";

    if (key !== "") used.add(key);

    const inPane = () => run("pane.split", { direction: "auto", mod: l.mod, props: { slot: slot() } });
    const inTab = () => run("tab.new", { name: Str.toLowerCase(l.title), mod: l.mod, props: { slot: slot() } });
    const words = Str.trim(`${l.words ?? ""} ${l.mod}`);

    const asWindow = () => run("mod.open", { name: l.mod });
    const id = `mod:${l.mod}`;

    // Both: a window over the tab (the tile's and the palette's plain pick), a pane or tab beside (as Git's).
    if (l.window === true && l.pane === true) return { id, name: l.title, icon, key, words, fixed: "float", pane: asWindow, beside: inPane, tab: inTab };

    // One of them: every pick opens it that way.
    return l.window === true ? { id, name: l.title, icon, key, words, pane: asWindow, tab: asWindow } : { id, name: l.title, icon, key, words, pane: inPane, tab: inTab };
  });
}
