# fx-wave2: procs, scripts, pip, diff, equalize-panes, win98

Wave 2 of the plan in docs/effect-mods.md: the six small mods nobody has started, each converted to Effect on @fireflies/kit with its plain look. Fresh worktree, on integrate's head.

| mod | lines | uses of async code | notes |
| --- | --- | --- | --- |
| procs | 4.5k | 21 | has menus (placed); plain look open |
| scripts | 3.0k | 9 | its plain look is done: it is the reference, keep it |
| pip | 1.0k | 5 | native video doesn't show in tests: list what only eyes can check |
| diff | 0.3k | 2 | |
| equalize-panes | 0.4k | 0 | |
| win98 | 0.2k | 1 | a layout; check what "plain look" even means for it and say so |

Order: the four small ones first (diff, equalize-panes, win98, pip), each reported as it finishes, then scripts, then procs. Counts are from grep on 2026-11-30 and are leads, not the measure: the measure is the Effect lint on the mod's folder.
