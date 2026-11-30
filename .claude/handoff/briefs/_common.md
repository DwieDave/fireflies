
## This brief may reach you twice

The job has to survive a crash or a usage stop, so a fresh agent may get this same brief in a worktree that already holds work. Before anything else: `git status`, `git log --oneline integrate..HEAD`, and "Where I am" at the top of /Volumes/data/coding/fireflies-wt/<name>-report.md if that file exists. Continue from there; redo nothing that is committed and green.

To keep that true:
- Commit after every green step, and never hold more than about an hour of uncommitted work. A wip commit is fine when its message says what is red.
- With every commit, update "Where I am" at the top of your report file: what is finished, what you are in the middle of, what comes next, anything you learned that the next agent would have to find again.

## Rules from Developer that hold for this batch

- The mods are on Effect (docs/effect-mods.md). In mods, libraries and their tests: no async/await, no `new Promise`, no `.then(`, no setTimeout sleeps; decoding through Schema; one shared test stand-in per mod (scripts/<mod>-host.ts); no per-file or per-line lint disable. Invoke the `effect` skill before writing Effect code; Effect v4's sources are at /Volumes/data/coding/fireflies-wt/refs/effect (read-only).
- No scratch app, no faked input, and no fireflies, hc or herdr-app command except `fireflies send <orchestrator>` (Developer's stop since 2026-11-18, in the rules below: killing an app started from an agent's tab has killed his core and every agent with it). Draws are proven by draw tests; what only eyes can check goes under "Not verified". If your task cannot be proven without starting a program that shows a window, stop at that point and ask <orchestrator> with the exact command you propose.
- Nocturne's look must not change unless your task says so: prove it by draw tests or by the element tree recorded before and after.
- Context menus open through @fireflies/menu-place; keep that true.

## The others, working at the same time

| firefly | owns |
| --- | --- |
| chrome-sandbox | native/fireflies-native-view (Chromium), scripts/install-fork-macos, defaults/mods/browser, defaults/frame/settings |
| ios-seam | src/, vendor/, crates/, build.rs, Cargo.*, defaults/herdr.d.ts, defaults/types, docs/ios-submodule.md, scripts/host-surface* |
| ios-touch | defaults/lib/@fireflies/kit, look, menu-place; defaults/mods/git, defaults/mods/file-tree; the how-to of docs/touch-mods.md |
| touch-github, touch-databases, touch-decks, touch-viewers, touch-editor, touch-agents, touch-dialogs | the mods their names say (docs/touch-mods.md's table), and their rows there |

look-rest and look-k8s are finished (the plain look of every mod is on integrate).

Each also owns its mods' tests and stand-ins under scripts/. Everything else belongs to someone else: if you need a change there, send one line, `fireflies send <orchestrator> "need: <what, where, the signature you want>"`, go on with other files, and wait to be told it is on integrate.

Files several of you append to, and how they merge: the justfile's `effect_sources` line and its `bun test` lines (keep every entry of both sides), tests/mods_over_limits.txt (only ever shrinks), the tables in docs/plain-look.md and docs/effect-mods.md (keep both sides' rows), defaults/AGENTS.md and src/SKILL.md (your own sections only).

## Reporting

When a coherent part is finished: `git merge integrate`, resolve as above, run your whole bar again, commit, then send your line to <orchestrator> naming the exact commit to merge, and carry on with the next part while it is merged. On top of the rules below, a branch that changes mods or libraries runs `cargo test --locked --test mods_typescript` and `cargo test --locked --bin herdr-app render_tests` with `TMPDIR=/private/tmp/claude-501/t/` (after `mkdir -p`; export the zig PATH and MACOSX_DEPLOYMENT_TARGET first): the Effect lint, the size limits and the mods' first draws as cargo runs them. No program runs in a mod's first draw.

The report file holds: "Where I am", commits, verified, not verified (what only Developer's hands and eyes can check), left, core changes with the three AGENTS.md questions answered.
