// The window mods in normal panes (docs/mods-in-panes.md): git, GitHub and
// the script runner open as a pane beside the focused one, a tab of their
// own, or their window, by one command form for all:
//
//   nocturne.<mod>                       the window, toggled (as before)
//   nocturne.<mod>:pane | :tab | :window
//   nocturne.<mod>:{"as": "pane" | "tab" | "window", "folder"?, "on"?}
//
// (<mod>: git (lazygit too), github, scripts, procs, databases.) "+ new"'s tiles and the
// palette's "… in a pane" run the same. A pane or tab gets props
// { slot, folder, on? }: slot is unique (the pane finds itself and keeps
// what it shows), folder the one a window would show now, fixed for the pane.

import { run } from "herdr";
import { isString, literal, nullable, object, parseJson } from "./guard.ts";
import type { Guarded } from "./guard.ts";
import { here } from "./panels.ts";
import { gitOpen, toggleGit } from "./git.ts";
import { githubOpen, toggleGithub } from "./github.ts";
import { deckOpen, toggleDeck } from "./scripts.ts";
import { procsOpen, toggleProcs } from "./procs.ts";
import { connectArgsOf, connectDatabases, databasesOpen, openDatabases, toggleDatabases } from "./databases.ts";
import type { ConnectArgs } from "./databases.ts";
import { String as Str } from "effect";

/** The mods that open in panes this way. */
export type PaneMod = "git" | "github" | "scripts" | "procs" | "databases";

/** Where one opens. */
export type As = "pane" | "tab" | "window";

const AsSchema = Schema.Literals(["pane", "tab", "window"]);

const isAs = Schema.is(AsSchema);

/** A command's value: where, and optionally which folder on which machine. */
const AskSchema = Schema.Struct({ as: AsSchema, folder: Schema.optionalKey(Schema.NullOr(Schema.String)), on: Schema.optionalKey(Schema.NullOr(Schema.String)) });

export type Ask = typeof AskSchema.Type;

/** What each mod's tab is called. */
const TAB_NAME = { git: "git", github: "github", scripts: "scripts", procs: "processes", databases: "databases" } as const satisfies { readonly [M in PaneMod]: string };

/** The command names that reach each mod (nocturne.lazygit is git's old name). */
const NAMES: ReadonlyMap<string, PaneMod> = new Map([["git", "git"], ["lazygit", "git"], ["github", "github"], ["scripts", "scripts"], ["procs", "procs"], ["databases", "databases"]]);

/** A new pane's slot. */
export const newSlot = () => Date.now().toString(36) + Str.slice(2, 6)(Math.random().toString(36));

/** `pane`, `tab`, `window`, or JSON `{as, folder?, on?}`; null for anything else. */
export function parseAsk(value: string): Ask | null {
  const v = Str.trim(value);

  if (isAs(v)) return { as: v };

  return Str.startsWith("{")(v) ? Option.getOrUndefined(decodeJsonOption(AskSchema)(v)) ?? null : null;
}

/** The props a pane or tab of `mod` opens with (databases: a connection sent to it, too). */
function paneProps(ask: Ask, connect: Omit<ConnectArgs, "as"> | null = null) {
  const h = here();
  // A space attached to a folder shows that repo; otherwise the focused pane's (the windows' rule).
  const folder = ask.folder ?? ((h.space?.attached && h.space.folder) || h.folder);
  const on = ask.on === undefined ? h.on : ask.on;
  const base = { slot: newSlot(), folder };
  const placed = on != null && on !== "" ? { ...base, on } : base;

  return connect != null ? { ...placed, connect } : placed;
}

/** The window, opened (an open one stays). */
function openWindow(mod: PaneMod): void {
  if (mod === "git" && (gitOpen() ?? "") === "") toggleGit();
  else if (mod === "github" && (githubOpen() ?? "") === "") toggleGithub();
  else if (mod === "scripts" && (deckOpen() ?? "") === "") toggleDeck({ centered: true });
  else if (mod === "procs" && (procsOpen() ?? "") === "") toggleProcs({ centered: true });
  else if (mod === "databases" && (databasesOpen() ?? "") === "") openDatabases();
}

/** Opens `mod` where `ask` says: beside the focused pane, in a tab of the shown space, or its window. */
export function openAs(mod: PaneMod, ask: Ask, connect: Omit<ConnectArgs, "as"> | null = null): void {
  if (ask.as === "window") return openWindow(mod);

  const props = paneProps(ask, connect);
  const h = here();

  if (ask.as === "tab") run("tab.new", h.space != null ? { space: h.space.id, name: TAB_NAME[mod], mod, props } : { name: TAB_NAME[mod], mod, props });
  else run("pane.split", h.pane != null && h.pane !== "" ? { direction: "auto", pane: h.pane, mod, props } : { direction: "auto", mod, props });
}

/** A command `<name>:<value>` for one of these mods (the sky's loop): opened, true; else false. */
export function openAsCommand(command: string): boolean {
  const at = command.indexOf(":");

  if (at < 0) return false;

  const mod = NAMES.get(Str.slice(0, at)(command));
  const ask = mod != null ? parseAsk(Str.slice(at + 1)(command)) : null;

  if (mod == null || ask == null) return false;

  openAs(mod, ask);

  return true;
}

/** nocturne.databases (the window, toggled) and nocturne.databases:{"kind", …} (a connection another
 *  mod sends: the window, or where its "as" says); the rest (:pane, :tab, {as}) is openAsCommand's. */
export function databasesCommand(command: string): boolean {
  if (command === "databases") {
    toggleDatabases();

    return true;
  }

  if (!Str.startsWith("databases:")(command)) return false;

  const args = connectArgsOf(Str.slice("databases:".length)(command));

  if (args == null) return false;

  const { as, ...connect } = args;

  if (as === "pane" || as === "tab") openAs("databases", { as }, connect);
  else connectDatabases(args);

  return true;
}
