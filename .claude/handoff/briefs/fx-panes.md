# fx-panes: finish file-tree, then browser

Two mods to convert to Effect on @fireflies/kit, each with its plain look.

## file-tree (half done, on integrate)

Done: conditions, arrays, strings, schemas; guard.ts is gone. Open, as of 2026-11-30: async code in 8 files (state.ts, file-ops.ts, search.ts, main.ts, opening.ts, drag.ts, look.ts, tree.ts): 19 async functions, spawns and timers that become fx runs, with its 3 test files moved onto one stand-in (scripts/file-tree-host.ts). Then the full Effect pass (add defaults/mods/file-tree to `effect_sources`), then its plain look (18 rows in docs/plain-look.md; it should fall back to the shown space's folder when opened without one). Its right-click menu is placed and tested: keep it so.

## browser (not started)

3.4k lines, 17 uses of async code. Developer has not said whether it should wait for the Chromium panes work any longer; the orchestrator's choice is to convert it now, since the conversion is about the mod's own code and the engine choice sits behind the app's web pane. Leads: its row in docs/effect-mods.md; the pinned tabs' status, the address bar following navigation and the PiP button are behavior with tests, keep them. Native web views don't show in tests: say under "Not verified" what only a real page can prove.

## Start

Your worktree is clean and 22 commits behind: `git merge integrate` (a fast-forward), then file-tree.
