// The sidebar's keyboard (sky.ts draws the sky): the cursor's place among the
// controls (nav.ts), the keys it takes, and what each row's keys do: a firefly's,
// a tile's on the shelf, a space's on the rail.

import type { Context, KeyEvent } from "gpui-kit";
import { spaces, run, focused } from "herdr";
import type { AgentInfo, SpaceInfo } from "herdr";
import { pin, movePin, goToPin, unpin, pinFocused, moveFocused, pinShownTab, byKey } from "./kit.ts";
import type { JarItem } from "./pins.ts";
import { paneMenu } from "./header.ts";
import { isDock } from "./dock.ts";
import { openKeys, newWorktree, tabTileMenu, openToSpace } from "./menu.ts";
import { SIDEBAR_KEYS, SIDEBAR_HELP, keyVerb, move, moveSection, keep } from "./nav.ts";
import type { NavActs } from "./nav.ts";
import { openSpacePicker } from "./newspace.ts";
import { isActVerb, paneOf } from "./sky-plan.ts";
import type Sky from "./sky.ts";
import { Array as Arr, Option } from "effect";

/** A cursor on a live control: where it was, else its neighbor (a space closed), else the shown space. */
export function placeCursor(sky: Sky): boolean {
  if (Arr.some(sky.navList, (x) => x.id === sky.cursor)) return false;

  const shown = Option.getOrUndefined(Arr.findFirst(spaces(), (s) => s.active));

  sky.cursor = sky.cursor == null
    ? (Option.getOrUndefined(Arr.findFirst(sky.navList, (x) => x.id === `space:${shown?.id ?? ""}`))?.id ?? keep(sky.navList, null))
    : keep(sky.navList, sky.cursor, sky.navAt);

  return true;
}

/** nocturne.sidebar: into the sidebar, or back out to the pane. */
export function toggleKeys(sky: Sky): void {
  if (sky.navOn) {
    back();

    return;
  }

  const b = sky.block;

  if (b != null && b !== "") run("layout.focus", { id: b });
}

/** Back to the pane the keyboard came from (pane.focus clears the block). */
export function back(): void {
  const pane = focused()?.pane;

  if (pane != null && pane !== "") run("pane.focus", { pane });
  else run("pane.go", { direction: "right" });
}

/** A key while the sidebar has the keyboard. */
export function sidebarKey(sky: Sky, e: KeyEvent, cx: Context): void {
  if (sky.spaces.confirmKey(e, cx)) {
    cx.stop_propagation();
    cx.notify();

    return;
  }

  // A field inside (a name, a folder) has the keyboard: its keys are its own.
  if (sky.naming != null && sky.naming !== "" || sky.spaces.mode != null) return;

  const verb = keyVerb(e, SIDEBAR_KEYS);

  if (verb == null) return;

  cx.stop_propagation();

  const items = sky.navList;
  const item = Option.getOrUndefined(Arr.findFirst(items, (x) => x.id === sky.cursor));

  switch (verb) {
    case "down":
    case "up":
      sky.cursor = move(items, sky.cursor, verb === "down" ? 1 : -1);
      break;
    case "first":
      sky.cursor = items[0]?.id ?? null;
      break;
    case "last":
      sky.cursor = items.at(-1)?.id ?? null;
      break;
    case "next":
    case "prev":
      sky.cursor = moveSection(items, sky.cursor, verb === "next" ? 1 : -1);
      break;
    case "right":
      run("pane.go", { direction: "right" });

      return;
    case "back":
      back();

      return;
    case "help":
      openKeys("sidebar keys", SIDEBAR_HELP);

      return;
    case "new":
      openSpacePicker();
      break;
    default:
      // A menu or picker the key opens hangs from the cursor's thing (kit.ts keyedSpec).
      if (item != null && isActVerb(verb)) byKey(() => item[verb]?.(cx));
  }

  sky.navAt = Math.max(0, Option.getOrElse(Arr.findFirstIndex(items, (x) => x.id === sky.cursor), () => -1));
  cx.notify();
}

/** The jar's commands (nocturne.<c>): the focused pane pinned (pin) or moved in
 *  the jar (pin-up, pin-down), the shown tab pinned whole (pin-tab) or sent to a
 *  space (tab-to-space). False: not one of them. */
export function jarCommand(c: string): boolean {
  const go = JAR_COMMANDS.get(c);

  go?.();

  return Boolean(go);
}

const JAR_COMMANDS: ReadonlyMap<string, () => void> = new Map([
  ["pin", pinFocused], ["pin-up", () => moveFocused(-1)], ["pin-down", () => moveFocused(1)], ["pin-tab", pinShownTab], ["tab-to-space", () => openToSpace()],
]);

/** The verbs on a firefly. */
export function flyActs(sky: Sky, a: AgentInfo): NavActs {
  return {
    go: () => run("agent.focus", { terminal: a.address }),
    menu: () => sky.flyMenu(a, true),
    rename: (cx) => {
      if (!sky.folded) sky.startNaming(a, cx);
    },
    pin: () => pin(a.address),
    "pin-up": () => movePin(a.address, -1),
    "pin-down": () => movePin(a.address, 1),
  };
}

/** The verbs on a pinned pane that isn't an agent's, or a whole tab's tile (pinLane, railPin). */
export function pinActs(it: JarItem): NavActs {
  const p = paneOf(it);

  return {
    go: () => goToPin(it),
    menu: () => {
      if (it.kind === "tab") tabTileMenu(it.tabInfo.id, true);
      else if (p != null) paneMenu(p, true);
    },
    pin: () => unpin(it),
    "pin-up": () => movePin(it.key, -1),
    "pin-down": () => movePin(it.key, 1),
  };
}

/** The verbs on a space's rail row: Fireflies' own dialogs, as the folded menu uses. */
export function railActs(sky: Sky, s: SpaceInfo): NavActs {
  const acts: NavActs = {
    go: () => run("space.select", { id: s.id }),
    menu: () => sky.spaces.menu(s, true),
    rename: () => run("space.rename", { id: s.id }),
    tab: () => run("tab.new", { space: s.id }),
  };

  // The dock (dock.ts) keeps no folder and isn't deleted by a key.
  return isDock(s) ? acts : { ...acts, folder: () => sky.spaces.folder(s), delete: () => run("space.close", { id: s.id }), worktree: () => newWorktree(s.id) };
}
