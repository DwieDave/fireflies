// What a finger reaches on a phone (docs/touch-mods.md): every action of
// the key table (keys.ts) is in one of four places. A row's hold menu has
// its context's actions (the right-click menu's and the rest of that row's
// keys, the list's too); the head's ⋯ menu the window's own (push, pull,
// undo, the diff's options…); the action bar the screen's main acts
// (phone.ts); and what a finger does without a control (scroll, tap, the
// chips, ‹) is BY_FINGER, each with the words that say how. A popup's keys
// are its sheet's buttons. scripts/git-touch.test.ts walks the table: no
// action is left without one.

import { Array as Arr } from "effect";
import type { Action, Binding, KeyContext } from "./keys.ts";
import { bindings } from "./keys.ts";
import type { Panel, Tab } from "./state.ts";

/** What a finger does instead of these keys, in a word each (no control is drawn for them). */
export const BY_FINGER: ReadonlyMap<Action, string> = new Map<Action, string>([
  ["down", "scroll the list"], ["up", "scroll the list"], ["page-up", "scroll the list"], ["page-down", "scroll the list"],
  ["top", "scroll the list"], ["bottom", "scroll the list"], ["main-up", "scroll the diff"], ["main-down", "scroll the diff"],
  ["line-down", "scroll the diff"], ["line-up", "scroll the diff"], ["hunk-prev", "scroll the diff"], ["hunk-next", "scroll the diff"],
  ["tab-next", "the chips"], ["tab-prev", "the chips"], ["panel:status", "the chips"], ["panel:files", "the chips"], ["panel:branches", "the chips"],
  ["panel:commits", "the chips"], ["panel:stash", "the chips"], ["panel-prev", "the chips"], ["panel-next", "the chips"],
  ["focus-main", "tap a row"], ["back", "‹ in the head"], ["quit", "the app's sheet: swipe down"],
  ["screen-next", "one column on a phone"], ["screen-prev", "one column on a phone"], ["keys", "no keys to list"],
  ["move", "panes are the desktop's"], ["open-pane", "panes are the desktop's"], ["open-pane-tab", "panes are the desktop's"],
  ["tree", "the phone lists files flat"], ["collapse-all", "the phone lists files flat"], ["expand-all", "the phone lists files flat"],
  ["range-down", "range select, in the hold menu"], ["range-up", "range select, in the hold menu"], ["cherry-legacy", "an alias of copy"],
  ["switch-side", "the side chips over the lines"],
]);

/** A binding a control is drawn for: not a finger's own, not an alias. */
const drawn = (b: Binding): boolean => !BY_FINGER.has(b.action) && !b.flags.has("hidden");

/** Each action once, the first binding's label. */
const once = (bs: readonly Binding[]): readonly Binding[] => Arr.dedupeWith(bs, (a, b) => a.action === b.action);

/** A row's hold menu: its context's actions, then the list's (range select, filter). */
export function holdActions(ctx: KeyContext): readonly Binding[] {
  const list = ctx === "staging" || ctx === "main" ? [] : bindings("list");

  return once(Arr.filter([...bindings(ctx), ...list], drawn));
}

/** The head's ⋯ menu: the window's own actions. */
export function moreActions(): readonly Binding[] {
  return once(Arr.filter(bindings("global"), drawn));
}

/** The contexts whose keys a popup's sheet stands for (its buttons, its rows). */
export const SHEET_CONTEXTS: ReadonlySet<KeyContext> = new Set<KeyContext>(["menu", "confirm", "prompt", "commit"]);

/** A chip: the panel and tab it shows. */
export interface PhoneTab {
  readonly id: string;
  readonly label: string;
  readonly panel: Panel;
  readonly tab: Tab | null;
}

/** The chips, the concept's four first (changes, log, branches, stash), then the rest of the window's tabs. */
export const PHONE_TABS: readonly PhoneTab[] = [
  { id: "changes", label: "changes", panel: "files", tab: "files" },
  { id: "log", label: "log", panel: "commits", tab: "commits" },
  { id: "branches", label: "branches", panel: "branches", tab: "branches" },
  { id: "stash", label: "stash", panel: "stash", tab: null },
  { id: "tags", label: "tags", panel: "branches", tab: "tags" },
  { id: "remotes", label: "remotes", panel: "branches", tab: "remotes" },
  { id: "worktrees", label: "worktrees", panel: "files", tab: "worktrees" },
  { id: "review", label: "review", panel: "files", tab: "review" },
  { id: "reflog", label: "reflog", panel: "commits", tab: "reflog" },
  { id: "status", label: "status", panel: "status", tab: null },
];

/** The bar's acts of a list (the changes list has its commit bar of its own): each an action of the table. */
export const BAR_ACTS: ReadonlyMap<KeyContext, readonly Action[]> = new Map<KeyContext, readonly Action[]>([
  ["commits", ["pull", "push"]],
  ["reflog", ["pull", "push"]],
  ["subCommits", ["pull", "push"]],
  ["branches", ["branch-new", "checkout-by-name"]],
  ["remotes", ["remote-new", "fetch-remote"]],
  ["tags", ["tag-new"]],
  ["stash", ["stash"]],
  ["worktrees", ["worktree-new"]],
  ["review", ["review-scope", "review-all"]],
  ["staging", ["discard-pick", "hunk-mode", "stage-pick"]],
  ["main", ["file-prev", "file-next"]],
]);
