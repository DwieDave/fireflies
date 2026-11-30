// What a finger reaches on a phone (docs/touch-mods.md): every key of the
// runner (main.ts deckKeys, what ? lists) is in one of the four places. A
// run's hold menu is the desktop's run menu (run-menu.ts: watch, again,
// stop or remove); a script's hold menu runs it, or runs it and watches;
// the action bar the filter field, the picked script's run, and an ended
// run's output's acts; and what a finger does without a control (scroll, a
// tap, ‹) is said in words. scripts/scripts-touch.test.ts walks deckKeys:
// no key is left without a place.

/** Where a key's act is on a phone: a row's hold menu (the entry with that key), the bar (the id
 *  of its button or field), or a finger's own way (its words). */
export type Place =
  | { readonly where: "hold"; readonly entry: string }
  | { readonly where: "bar"; readonly id: string }
  | { readonly where: "finger"; readonly how: string };

const hold = (entry: string): Place => ({ where: "hold", entry });
const bar = (id: string): Place => ({ where: "bar", id });
const finger = (how: string): Place => ({ where: "finger", how });

/** The command key ? spells the keys with here (deckKeys(CMD)): the walk reads the same rows. */
export const CMD = "⌘";

/** Each row of deckKeys(CMD) (by its keys), and where a finger finds it. */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["j k ↑ ↓", finger("scroll the list; a tap picks a script")], ["g G home end", finger("scroll the list")], ["pgup pgdn", finger("scroll the list")],
  ["tab ⇧tab", finger("scroll to the group's head")], ["enter", bar("sp-run")], ["⇧enter", bar("sp-run-watch")], ["/", bar("sp-filter")],
  ["w", hold("w")], [`x ${CMD}⌫`, hold("x")], [`R ${CMD}R`, hold("R")], ["m", finger("hold a run")],
  ["j k pgup pgdn", finger("scroll the output")], ["g G", finger("scroll the output")], ["o", bar("sp-grant")],
  ["esc ⌫ h ←", finger("‹ in the head")], ["q esc", finger("the app's sheet: swipe down")], ["ctrl-t", finger("panes are the desktop's")],
  ["? cmd-k ?", finger("no keys to list")],
]);

/** A script's hold menu: run it, or run it and watch it (enter, ⇧enter on the desktop). */
export const SCRIPT_ENTRIES: readonly { readonly key: string; readonly label: string; readonly look: boolean }[] = [
  { key: "enter", label: "Run it", look: false },
  { key: "⇧enter", label: "Run it and watch it", look: true },
];
