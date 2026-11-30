# fx-editor: land finder, finish markdown, then the editor

Three mods to convert to Effect on @fireflies/kit, each with its plain look. Report each as it finishes; the first two are small and should merge early.

## Start

This worktree was paused on 2026-11-16 and is 323 commits behind integrate. It holds one commit (finder, converted and on the plain look) and uncommitted markdown work (bars.ts, links.ts, main.ts, a new app.ts). Commit the markdown work as wip, then `git merge integrate`. integrate has not touched finder or markdown since, so the merge should be clean there; it has changed 17 files of the editor, which this branch never touched.

1. finder: after the merge, check it against today's kit and lint (both moved on since it was written: git, github and databases are the current models), get its bar green, report.
2. markdown (1.1k lines): finish it, report.
3. editor (16.4k lines, 64 uses of async code): the big one. Work file by file, commit often, report when a coherent part is green if the whole takes long. It needs `Files.watch(dir)` for watchFolder and Files on another machine (`{ on }`) from the kit: effect-kit is finishing both and you are told when they are on integrate. Until then, convert what doesn't depend on them.

Leads for the editor: its row in docs/effect-mods.md; the language servers, the Markdown live preview's frame budget (scripts/editor-mdlive tests time it) and reload-keeps-scroll are behavior with tests, keep them green and unchanged.
