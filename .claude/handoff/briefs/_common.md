
## The work, in Developer's words

> The last item is an Effect v4 Refactor of all Typescript mods. But this needs developing common tools to e.g. run effects, common abstracted context services to make a clean codebase. Everything that needs decoding/parsing should run through Schema. Everything HTTP should use Effects client with sane retry rules etc. The goal is not only a mechanical refactor but improving the code, finding weaknesses and improving on them using a more typesafe solution that allows us to have common patterns too.

On the lint findings: "yes youre expected to fix all findings too". On the look: the conversion fireflies also apply the plain look (concept A) to the mod they rewrite. On this batch (2026-11-30): "Make sure to make the job resumeable in case anything runs out or crashes. In the end the worktrees should be combined and any conflicts resolved."

The orchestrator's reading: behavior, keys, commands and the nocturne look stay as they are; this is neither a mechanical rewrite nor a redesign. There is no usage budget this time, so do it properly rather than fast.

## This brief may reach you twice

The job has to survive a crash or a usage stop, so a fresh agent may get this same brief in a worktree that already holds work. Before anything else: `git status`, `git log --oneline integrate..HEAD`, and "Where I am" at the top of /Volumes/data/coding/fireflies-wt/<name>-report.md if that file exists. Continue from there; redo nothing that is committed and green.

To keep that true:
- Commit after every green step, and never hold more than about an hour of uncommitted work. A wip commit is fine when its message says what is red.
- With every commit, update "Where I am" at the top of your report file: what is finished, what you are in the middle of, what comes next, anything you learned that the next agent would have to find again.

## Read first

- AGENTS.md, then docs/effect-mods.md: "The kit", "The lint", your mods' rows in "Each mod: what it decodes, runs, fetches and times", "In waves" (git, github and databases are the finished models), 'What "done" means for a converted mod'.
- docs/plain-look.md: the look library, the how-to, and your mods' rows in "The checklist, per mod". scripts and git are the done references.
- The models: defaults/mods/git, defaults/mods/github, defaults/mods/databases; scripts/git-host.ts, scripts/databases-host.ts, scripts/notifications-host.ts (one shared test stand-in per mod); /Volumes/data/coding/fireflies-wt/fx-git-report.md (the shape of a report).
- Invoke the `effect` skill. Effect v4's sources are at /Volumes/data/coding/fireflies-wt/refs/effect (read-only): check an API there before writing it from memory.

## Rules from Developer for this work

- In mods and their tests: no async/await, no `new Promise`, no `.then(`, no setTimeout sleeps, no `Effect.promise(() => Promise…)`. A promise API of the app is wrapped at the edge with `Effect.tryPromise` and a tagged error.
- One shared test stand-in per mod (scripts/<mod>-host.ts), on the kit's test layers.
- No per-file or per-line lint disable; a rule that seems wrong for a case goes to <orchestrator>.
- Nothing under src/, vendor/, native/ changes: if you need the app's core, stop and ask <orchestrator>.
- No scratch app and no faked input (Developer's stop since 2026-11-18, in the rules below): draws are proven by draw tests, and what only eyes can check goes under "Not verified".
- Nocturne's look must not change: prove it as fx-git did (the element tree recorded before and after) or by draw tests.
- Context menus: every menu of your mods opens through @fireflies/menu-place (at the pointer on a right-click, beside the focused row when a key opens it on a selection, centered otherwise). Keep that true through the conversion, with a test.

## The others, working at the same time

| firefly | owns |
| --- | --- |
| effect-kit | defaults/lib/@fireflies/kit, scripts/mod-source.ts; then github's test files and its key-opened card menus |
| fx-panes | defaults/mods/file-tree, defaults/mods/browser |
| fx-editor | defaults/mods/finder, defaults/mods/markdown, defaults/mods/editor |
| fx-nocturne | defaults/mods/nocturne |
| fx-wave2 | defaults/mods/procs, scripts, pip, diff, equalize-panes, win98 |
| fx-k8s | the fireflies-k8s repository |

Each also owns its mods' tests and stand-ins under scripts/. Everything else belongs to someone else. If the kit or a library under defaults/lib lacks something or has a bug, do not patch it your way: send one line, `fireflies send <orchestrator> "kit: <what, where, the signature you want>"`, go on with other files, and wait to be told it is on integrate. A helper two mods would want goes the same way.

Files several of you append to, and how they merge: the justfile's `effect_sources` line and its `bun test` lines (keep every entry of both sides), tests/mods_over_limits.txt (only ever shrinks: take both sides' removals), the tables in docs/effect-mods.md and docs/plain-look.md (keep both sides' rows).

## Reporting, mod by mod

When a mod is finished: `git merge integrate`, resolve as above, run the whole bar again, commit, then send your line to <orchestrator> and carry on with the next mod while it is merged. Your bar, on top of the rules below: `cargo test --locked --test mods_typescript` (the Effect lint and the size limits as cargo runs them; export the zig PATH and MACOSX_DEPLOYMENT_TARGET first), because two files slipped past the bun-only bar last week; and `cargo test --locked --bin herdr-app render_tests` with `TMPDIR=/private/tmp/claude-501/t/` (after `mkdir -p`), because a converted mod that runs a program during its first draw meets "unexpected exec" in shipped_initial_descriptions (finder did, 2026-11-30). Prefer no program run in the first draw; if a probe must stay, its answer goes beside the others near src/mods/render_tests.rs:300 (test code only, flagged as a core change in your report).

## Done means, per mod

- Its folder in `effect_sources`; `just lint` (both passes), tsc, every `bun test` line of the justfile and `cargo test --locked --test mods_typescript` green.
- Its guard.ts gone (Schema), no async code left by the rules above, its tests on one stand-in.
- Its plain-look rows in docs/plain-look.md ticked, or listed as open with the reason.
- Its weaknesses table (what was fragile, how the new code closes it) in docs/effect-mods.md under "In waves".
- defaults/AGENTS.md and src/SKILL.md current where they describe it.
- The report file: "Where I am", commits, findings before and after, verified, not verified, left, core changes (none expected).
