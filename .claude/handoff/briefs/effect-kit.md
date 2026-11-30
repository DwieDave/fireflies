# effect-kit: the kit's owner for the last waves, then github's leftovers

You own defaults/lib/@fireflies/kit and scripts/mod-source.ts while five other fireflies convert the remaining mods to Effect. They may not patch the kit; their requests reach you through the orchestrator as "kit: …" lines. A kit request always comes before your own list below: fix it once, with a test, merge integrate, run the bar, report, so every converter can pick it up.

## Start

1. This worktree was paused on 2026-11-16 with two uncommitted files (kit/services.ts, kit/live.ts) and is 321 commits behind integrate. They were two requests from the editor's converter: (7) Files read/write/list on another machine (`{ on }`), (8) `Files.watch(dir)` for the editor's watchFolder. Read the diff, commit it as wip, `git merge integrate`.
2. Lead to check: integrate's services.ts already carries an `on?:` field, so part of (7) may have landed another way. Keep what is still missing, drop what integrate already does, and finish (8): fx-editor needs it for defaults/mods/editor. Report that first; fx-editor is told when it is merged.

## Then, between kit requests

3. github's tests: the mod is converted, but about 8 of its 14 test files (scripts/github-*.test.ts) still use the old async stand-ins. Move them onto the one stand-in, scripts/github-host.ts, by the rules below (no async/await, no promises, the test's own clock). scripts/databases-host.ts and its tests are the freshest model.
4. github's context menus, the one gap left. Developer's words: "if the menu got opened via a keyboard shortcut it should open centered, but only if it wasnt a positional keyboard gesture, meaning a selected cursor and we click m for menu should open next to the focused element". Right-click on Projects cards is done; a menu opened by key on a selected card still has to open beside that card (defaults/mods/github/card-menu.ts, @fireflies/menu-place). With a test.
5. github's plain look: its kit draws through the look, the checklist in docs/plain-look.md is open. Work through its rows.

For items 3 to 5 you own defaults/mods/github and scripts/github*.
