# fx-k8s: the Kubernetes mod on Effect

own rules (this brief is for another repository: the fireflies rules block is not appended)

You convert fireflies-k8s, Developer's optional Kubernetes mod, to Effect on @fireflies/kit. It lives in its own repository; you work in the git worktree /Volumes/data/coding/fireflies-k8s-wt/fx-k8s (branch feat/fx-k8s, from main). Read that repository's AGENTS.md or README first.

## The work, in Developer's words

> The last item is an Effect v4 Refactor of all Typescript mods. But this needs developing common tools to e.g. run effects, common abstracted context services to make a clean codebase. Everything that needs decoding/parsing should run through Schema. Everything HTTP should use Effects client with sane retry rules etc. The goal is not only a mechanical refactor but improving the code, finding weaknesses and improving on them using a more typesafe solution that allows us to have common patterns too.

Asked whether the Kubernetes mod is part of it: "k8s too!". On the lint findings: "yes youre expected to fix all findings too". On this batch (2026-11-30): "Make sure to make the job resumeable in case anything runs out or crashes. In the end the worktrees should be combined and any conflicts resolved."

The orchestrator's reading: behavior, keys and commands stay as they are; not a mechanical rewrite and not a redesign. No usage budget: do it properly.

## This brief may reach you twice

A fresh agent may get this same brief in a worktree that already holds work. Before anything else: `git status`, `git log --oneline main..HEAD`, and "Where I am" at the top of /Volumes/data/coding/fireflies-k8s-wt/fx-k8s-report.md if it exists. Continue from there. Commit after every green step (a wip commit says what is red), never hold more than about an hour uncommitted, and update "Where I am" with every commit.

## Read first (in the fireflies repository, read-only: /Volumes/data/coding/fireflies-wt/integrate)

- docs/effect-mods.md: "Mods outside this repository" (your contract: how the app serves `effect` and the `@fireflies/*` libraries to an outside mod, the typings, the tsconfig paths, the lint), "The kit", "The lint", 'What "done" means for a converted mod'.
- The finished models there: defaults/mods/git, defaults/mods/databases, scripts/databases-host.ts (one shared test stand-in per mod).
- CLAUDE.md's "Ecosystem": a shipped mod finds yours by its command, you find theirs by theirs, never by import. `databases.connect` with `sslmode: "disable"` for forwards is an existing contract: keep it.
- Invoke the `effect` skill. Effect v4's sources: /Volumes/data/coding/fireflies-wt/refs/effect (read-only).

## Leads to check

- The typings come from `fireflies types types`. The installed app may be older than the kit on integrate. integrate's own binary writes today's: `/Volumes/data/coding/fireflies-wt/integrate/target/debug/herdr-app types <dir>` (it only writes files; it starts no window). Say in your report which kit you built against and anything the mod uses that only integrate has, because Developer's installed app has to be at least that new.
- The mod has its own copy of the menu placement. If `@fireflies/menu-place` is served to outside mods (the doc says which libraries are), use it and delete the copy; if not, keep the copy and say so.
- kubectl runs, port forwards and log follows are long-lived processes: they become fx runs that end with their view. Real clusters are never touched in tests.

## Rules

- Work only in this worktree and your report file beside it. The fireflies checkouts are read-only for you; Developer's running app, core and clusters belong to him.
- No async/await, no `new Promise`, no `.then(`, no setTimeout sleeps, no `Effect.promise(() => Promise…)` in the mod or its tests; a promise API of the app is wrapped at the edge with `Effect.tryPromise` and a tagged error. One shared test stand-in on the kit's test layers. No per-file or per-line lint disable.
- If the kit lacks something or has a bug, do not copy or patch it: `fireflies send <orchestrator> "kit: <what, where, the signature you want>"`, go on elsewhere, wait to be told it is on integrate.
- No scratch app, no fireflies, hc or herdr-app command against Developer's setup except `fireflies send <orchestrator>` (starting and killing an app from an agent's tab has killed his core; `herdr-app types` above only writes files). Draws are proven by draw tests; what only eyes can check goes under "Not verified".
- kubectl and other write actions on real services are tested against fakes; ask <orchestrator> before any real one.
- Everything committed calls the person you work for `Developer` and writes a path under his home as `~/…`. Commits: lowercase single-line conventional commits, no co-author or AI trailers. No pushing. Work alone: no subagents or other agents.

## Done means

- The repository's whole test and lint bar green, with the Effect lint on as the contract describes, every finding fixed.
- No guard-style hand decoding left (Schema), no async code by the rules above, tests on one stand-in.
- A weaknesses table (what was fragile, how the new code closes it) in the report.
- The repository's docs current.

When a coherent part is green, or when stuck: fireflies send <orchestrator> "<changed; verified; not verified; evidence paths; commits>". Long details go in /Volumes/data/coding/fireflies-k8s-wt/fx-k8s-report.md.
