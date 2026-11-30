// What a finger reaches on a phone (docs/touch-mods.md): every key of the
// pane (main.ts KEYS, what ? lists) has a place: a node's hold menu (its
// right-click menu: follow, oldest step, fold, ask, the terminal), the
// head's ⋯ (the session's steps, the next working agent, every agent's
// share, the terminal, the zoom), a details sheet's bar (follow), or a
// finger's own way, with the words that say how.
// scripts/agent-graph-touch.test.ts walks KEYS: none is left out.

/** Where an act is on a phone: an entry of the hold menu or ⋯ (its label), a control in a details sheet's bar, or a finger's own way. */
export type Place =
  | { readonly where: "hold"; readonly label: string }
  | { readonly where: "more"; readonly label: string }
  | { readonly where: "bar"; readonly id: string }
  | { readonly where: "finger"; readonly how: string };

const hold = (label: string): Place => ({ where: "hold", label });
const more = (label: string): Place => ({ where: "more", label });
const finger = (how: string): Place => ({ where: "finger", how });

/** Each key of KEYS (its first column) and where a finger finds what it does. */
export const PLACES: ReadonlyMap<string, readonly Place[]> = new Map<string, readonly Place[]>([
  ["h l", [finger("tap a node")]],
  ["j k", [finger("tap a node")]],
  ["H J K L", [finger("drag the graph")]],
  ["+ - 0", [more("Zoom in"), more("Zoom out"), more("Fit the width")]],
  ["enter space", [hold("Fold the run")]],
  ["G", [{ where: "bar", id: "agp-follow" }, hold("Follow its newest step")]],
  ["gg", [hold("Its oldest step")]],
  ["w", [more("Next working agent")]],
  ["s", [more("Every agent's time, tokens and cost"), finger("tap the line under the chips")]],
  ["f", [hold("Focus the terminal"), more("Focus the terminal")]],
  ["[ ]", [finger("the chips")]],
  ["m", [finger("hold a node; ⋯ on a node's sheet")]],
  ["esc", [finger("‹ in the details' head")]],
  ["?", [finger("no keys to list")]],
]);
