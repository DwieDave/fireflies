# touch-dialogs: menu, confirm, prompt, toast, help on a phone, from the same code

## The work, in Developer's words

2026-11-30:

> Also make the mods themeable and prepare them for the ios release so that the fireflies ios mods reuse the code and we can use the fireflies repo as submodule in the ios repo.

From his plan for the iOS app (scratchpad, items d, e):

> d) supports the bundled mods via touch-optimized versions of them (should extend the current mods code to let them support a touch optimized ui/ux inside the mods)
> e) the mods should be bundled into the ios app too to share code.

The orchestrator's reading: one code base per mod. The iOS app runs `defaults/mods/<mod>/main.ts` as it is; the mod asks the device what it runs on and draws a phone layout from the same state, reads and actions. No fork, no copy. The foundation and two model mods (git, file-tree) are on integrate; you do the same for: **menu, confirm, prompt, toast, help**.

## Read first

- docs/touch-mods.md, all of it: the how-to (pin the desktop trees first, branch on phone(), the look's touch parts, gestures, every action in one of four places with a test walking the key table, popups as sheets, insets, the manifest's forms, the tests) and your group's rows in "The checklist, per mod". It is your work list; tick its rows.
- The models: defaults/mods/git/phone*.ts with scripts/git-touch.test.ts, defaults/mods/file-tree/phone.ts with scripts/file-tree-touch.test.ts; defaults/AGENTS.md, "On a phone or tablet".
- The design: concept A, ~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept/README.md and its pages with the PNGs in shots/ (read-only). The concept shows sheets and holds, not these mods by name. Where the concept is silent, decide in its spirit as docs/touch-mods.md's decisions do, and list each decision in your report for Developer.

## Limits

- You own only your mods' folders, their tests and stand-ins under scripts/, and your rows in docs/touch-mods.md. @fireflies/look, kit and menu-place belong to ios-touch: a part two mods would want, or a bug there, goes to <orchestrator> as "need: …".
- Nothing under src/, vendor/, native/.
- The desktop must not change in look or behaviour: its element trees recorded before your first change, equal after.
- scripts/host-surface.test.ts fails when a mod's herdr use changes: run `bun scripts/host-surface.ts` and commit the table with such a change.
- Nothing can be seen on a phone or in a scratch app: draw tests at 393x852 with the phone test layer, in both looks, are the proof; what only a finger can tell goes under "Not verified".

## Done means

- Each of your mods draws its phone layout, with `"forms"` in its mod.json, every key-only, hover-only and right-click-only action given a drawn place (a test walks the key table), popups as sheets.
- The touch test per mod in the justfile's bun list; the whole bar green.
- Your rows ticked in docs/touch-mods.md, your decisions added to its list; defaults/AGENTS.md current for your mods.
- Report mod by mod when you have more than one.
