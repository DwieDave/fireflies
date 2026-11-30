# look-k8s: the plain look for the Kubernetes mod

own rules (this brief is for another repository: the fireflies rules block is not appended)

You give fireflies-k8s, Developer's optional Kubernetes mod, its plain look. It lives in its own repository; you work in the git worktree /Volumes/data/coding/fireflies-k8s-wt/look-k8s (branch feat/look-k8s, from main). Read that repository's AGENTS.md or README first.

## The work, in Developer's words

His scratchpad item:

> In Progress: Make it themeable: nocturne looks awesome but the mods and fireflies addons should be themeable similiar to herdr-app itself

And on 2026-11-30: "Also make the mods themeable". In his mod table the k8s mod's plain look is "not checked".

The orchestrator's reading: under a plain layout the mod draws with the theme's colours through @fireflies/look, with no checker dither and no pixel art; under nocturne nothing changes. The shipped mods are done this way; yours is the last.

## This brief may reach you twice

A fresh agent may get this same brief in a worktree that already holds work. Before anything else: `git status`, `git log --oneline main..HEAD`, and "Where I am" at the top of /Volumes/data/coding/fireflies-k8s-wt/look-k8s-report.md if it exists. Continue from there. Commit after every green step (a wip commit says what is red), never hold more than about an hour uncommitted, and update "Where I am" with every commit.

## Read first (in the fireflies repository, read-only: /Volumes/data/coding/fireflies-wt/integrate)

- docs/plain-look.md: the look library, the how-to, the checklist's shape.
- The done references: defaults/mods/git, defaults/mods/github, defaults/mods/scripts and scripts/*-look.test.ts.
- docs/effect-mods.md, "Mods outside this repository": how the app serves `@fireflies/*` to an outside mod. Check that `@fireflies/look` is served; the typings come from `/Volumes/data/coding/fireflies-wt/integrate/target/debug/herdr-app types <dir>` (it only writes files, it starts no window). If the look library is not served to outside mods, stop and tell <orchestrator>: do not copy it.

## Rules

- Work only in this worktree and your report file beside it. The fireflies checkouts are read-only for you; Developer's running app, core and clusters belong to him.
- The mod is on Effect: no async/await, no `new Promise`, no `.then(`, no setTimeout sleeps; one shared test stand-in; no per-file or per-line lint disable. Invoke the `effect` skill before writing Effect code.
- No scratch app, no fireflies, hc or herdr-app command against Developer's setup except `fireflies send <orchestrator>` (starting and killing an app from an agent's tab has killed his core). Draws are proven by draw tests; what only eyes can check goes under "Not verified".
- kubectl and other actions on real services are tested against fakes.
- Everything committed calls the person you work for `Developer` and writes a path under his home as `~/…`. Commits: lowercase single-line conventional commits, no co-author or AI trailers. No pushing. Work alone: no subagents or other agents.

## Done means

- A checklist of the mod's drawing functions in its docs (counted as docs/plain-look.md counts), every row ticked or open with the reason.
- A look test: plain draws no checker and no art; nocturne's element tree is as before.
- The repository's whole test and lint bar green.
- In your report: which app libraries you built against, so Developer's installed app is known to be new enough.

When done or stuck: fireflies send <orchestrator> "<changed; verified; not verified; evidence paths; commits>". Long details go in /Volumes/data/coding/fireflies-k8s-wt/look-k8s-report.md.
