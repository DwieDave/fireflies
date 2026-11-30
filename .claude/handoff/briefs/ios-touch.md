# ios-touch: the mods on a phone, from the same code

## The work, in Developer's words

2026-11-30:

> Also make the mods themeable and prepare them for the ios release so that the fireflies ios mods reuse the code and we can use the fireflies repo as submodule in the ios repo.

From his plan for the iOS app (scratchpad, items d, e, g):

> d) supports the bundled mods via touch-optimized versions of them (should extend the current mods code to let them support a touch optimized ui/ux inside the mods)
> e) the mods should be bundled into the ios app too to share code.
> g) it should support the norcturne dithered theme (in a mobile/touch friendly version) and the default herdr-theme we are implementing in the Themeable task

The orchestrator's reading: one code base per mod. The iOS app (GPUI, the same QuickJS engine, its own `herdr` host module over SSH) runs `defaults/mods/<mod>/main.ts` as it is; the mod asks what it runs on and draws a phone layout from the same state, reads and actions. No fork of a mod, no `ios/` copy. You build the foundation and two model mods, and write the checklist the next wave of fireflies follows for the other mods (as docs/plain-look.md did for the look). A parallel firefly, ios-seam, makes the repository usable as a submodule and adds the host function below.

## The design is given

Developer picked concept A on 2026-11-22. Read ~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept/README.md (navigation, gestures, reach, what changed from desktop nocturne) and open the pages and their PNGs in `shots/`: concept-a.html (git), a-panes.html (browser, GitHub, databases, k8s as touch mods), a-states.html. Key numbers from it: rows 52 to 56 px (desktop about 28), text 14 px, hit targets 44 px or more, actions in the bottom third, dither at 1 CSS px, hold a row for its actions (drawn where the thumb is), swipe a git row right to stage and left to discard (asks). Also ~/Documents/personal/coding/fireflies-ios/docs/ios-app.md rows d, e, g and docs/status-and-gaps.md. That repository is read-only for you.

Where the concept is silent, decide in its spirit and list the decision in your report for Developer.

## The device contract (shared with ios-seam, same text in its brief)

A new function of the `herdr` module:
`device(): { form: "desktop" | "phone" | "tablet"; pointer: "fine" | "coarse"; insets: { top: number; right: number; bottom: number; left: number } }`.
The desktop answers `{ form: "desktop", pointer: "fine", insets: all 0 }`. ios-seam adds it to the app; you build the kit's `Device` service on it, reading `herdr.device` only if the host has it (an older host is a desktop), with a test layer that says "phone". So you do not wait for ios-seam.

## Your parts

1. **Foundation** in the libraries you own:
   - @fireflies/kit: the `Device` service and its test layer.
   - @fireflies/look: a density beside the look, so a mod writes one row, button, input or sheet and gets the desktop's sizes or the phone's (row height, text size, hit target, gutters, the bottom action bar, safe-area insets). Both looks (nocturne, plain) on both densities.
   - @fireflies/menu-place: on a coarse pointer a menu opens from a hold on the row, placed by the thumb; nothing depends on hover or a right-click to be reachable. Key hints hide where there is no keyboard.
   - What a mod without a keyboard needs: every action that today only a key reaches gets a drawn control on the phone (the action bar, the row's hold menu). Say how a mod declares it.
   - A mod's manifest (mod.json) says which forms it supports, so the iOS app bundles only those; desktop-only mods (pip, win98, native browser views as they are) say so. Document the key in defaults/AGENTS.md.
2. **Two model mods**: git, then file-tree, drawn for the phone as the concept shows, from the same state and actions. Draw tests at 393x852 with the phone test layer, in both looks; the desktop draw unchanged (element tree before and after).
3. **docs/touch-mods.md**: the how-to, and a checklist per shipped mod (what it draws, what is hover-, right-click- or key-only today, what its phone layout is in the concept or that the concept has none, an estimate), in the shape of docs/plain-look.md's checklist. The next wave works from it, one firefly per group of mods, so it must be enough on its own.

Report after part 1, after each model mod, and after part 3.

## Limits

- No change under src/, vendor/, native/: what you need from the app goes to <orchestrator> as "need: …" (ios-seam owns it).
- The desktop must not change in look or behaviour.
- Nothing can be seen on a phone or in a scratch app in this batch: draw tests are the proof, and what only a finger can tell goes under "Not verified".

## Done means

- The three parts, each with tests in the justfile's bun list; the whole bar green.
- defaults/AGENTS.md current (the device, the density, the manifest key, the menu rule).
- A list of decisions you made where the concept was silent.
