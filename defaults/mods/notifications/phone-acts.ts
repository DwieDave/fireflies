// What a finger reaches on a phone (docs/touch-mods.md): every key of the
// overview (overview.ts KEYS, what ? lists) and every command the overview
// and the question dialog take (open.ts COMMAND_KEYS, keys.json's
// notifications.<command>) has a place: the action bar at the foot (a
// request's answers, "answer…", submit), a request's hold menu (its menu's
// entries: peek, go to, put away and the answers again), the head's ⋯ (read
// again), or a finger's own way, with the words that say how.
// scripts/notifications-touch.test.ts walks both tables: none is left out.

/** Where an act is on a phone: a control in the bar, an entry of the hold menu or ⋯ (its label), or a finger's own way. */
export type Place =
  | { readonly where: "bar"; readonly id: string }
  | { readonly where: "hold"; readonly label: string }
  | { readonly where: "more"; readonly label: string }
  | { readonly where: "finger"; readonly how: string };

const bar = (id: string): Place => ({ where: "bar", id });
const hold = (label: string): Place => ({ where: "hold", label });
const finger = (how: string): Place => ({ where: "finger", how });

/** The overview's keys (KEYS' first column) by place. */
export const KEY_PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["j k [ ]", finger("scroll the list; tap a request")],
  ["↑↓", finger("the answers are the bar's buttons; scroll the list")],
  ["↵ 1-9", bar("np-opt-1")],
  ["⇥ ⇧⇥", bar("np-but-yes")],
  ["p", hold("Peek")],
  ["g", hold("Go to")],
  ["x", hold("Put away")],
  ["m", finger("hold a request, or ⋯ on one shown in full")],
  ["esc q", finger("‹ in the head; the app's sheet: swipe down")],
  ["?", finger("no keys to list")],
]);

/** The commands (COMMAND_KEYS, and 1 to 9) by place. */
export const COMMAND_PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["next", finger("scroll the list; tap a request")],
  ["prev", finger("scroll the list; tap a request")],
  ["up", finger("scroll; the answers are the bar's buttons")],
  ["down", finger("scroll; the answers are the bar's buttons")],
  ["enter", bar("np-opt-1")],
  ["space", finger("a question's row: tap it")],
  ["tab", finger("the question dialog's chips")],
  ["back", finger("the question dialog's chips")],
  ["yes-but", bar("np-but-yes")],
  ["no-but", bar("np-but-no")],
  ["peek", hold("Peek")],
  ["goto", hold("Go to")],
  ["put-away", hold("Put away")],
  ["menu", finger("hold a request, or ⋯ on one shown in full")],
  ["close", finger("‹ in the head; the app's sheet: swipe down")],
  ["keys", finger("no keys to list")],
  ...Array.from({ length: 9 }, (_, i): [string, Place] => [String(i + 1), bar(`np-opt-${i + 1}`)]),
]);

/** The question dialog's own acts by place (ask.ts' keys). */
export const ASK_PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["pick", finger("tap an option")],
  ["other", finger("tap “other”: the bar takes the typed answer")],
  ["keep", bar("na-other-keep")],
  ["drop", bar("na-other-drop")],
  ["submit", bar("na-submit")],
  ["move", finger("the chips")],
  ["close", finger("‹ in the head")],
]);
