# Handoff: the Effect batch of 2026-11-30

Written by the orchestrator at launch and kept current at every merge. Read
CLAUDE.md first; this file is the state it does not hold. Delete it when the
"Left" list below is empty.

Developer's words for this batch: "no usage threshhold. you can go nuts. but
use opus 5.6 high still for the /orchestrate fireflies. Make sure to make the
job resumeable in case anything runs out or crashes. In the end the worktrees
should be combined and any conflicts resolved." (`claude-opus-5-6` is not a
model the CLI accepts, tried 2026-11-30: the fireflies run on
`claude-opus-5-5` at high effort, with code mode.)

## Stopped on the session usage limit, 2026-11-30 11:39

The 5-hour session limit ran out (97% used; it resets at 13:50, the week stood
at 46%). Claude Code's own notice in each tab says it continues automatically
at 13:50; a firefly that does not gets the "Continue" line of the resume steps.

- A test run was going on integrate at bfa34d45 (browser f3c953e5, effect-kit
  9ded164e, scripts 2523f511 merged on a green 6afda258): its result is in
  /Volumes/data/coding/fireflies-wt/integrate-test-1130-k.log. Read it first
  (`grep '^### FAILED' <log>`; none means green); if it was cut off, rerun
  `.claude/handoff/test.sh <tag>`.
- fx-wave2 (t2d9): procs in progress, its last commit is a wip that is RED on
  purpose; nothing of procs is merged. Its report's "Where I am" has the notes.
- fx-editor (t2d7): the editor in progress; it has been told the envrc and
  scratch changes are on integrate.
- effect-kit (t2d5): the rest of github's plain look; then the old promise
  EnvCache, projectEnv and Autosave go once the editor is off them.
- Nothing is shipped: main is at ddfacf69, integrate is ahead of it.
- Later, 11:45: run k had one red (ON_THE_KIT had lost "browser" where two merges met; fixed in e0a29b1f). Then effect-kit's 2ab21df3 (the rest of github's plain look: its list is done but for removing the old promise EnvCache, projectEnv and Autosave) was merged and a full run started: /Volumes/data/coding/fireflies-wt/integrate-test-1130-l.log. Read that first. All three live fireflies (t2d5, t2d7, t2d9) had stopped on the limit.

## The goal

Every mod on Effect (docs/effect-mods.md, 'What "done" means'), with its plain
look and placed context menus, all of it merged into `integrate`, green,
shipped to main, and the worktrees removed. Then tick "Effectify the mods" in
his scratchpad (~/.config/fireflies/app/scratchpad/fireflies-c6ebf457.md) and
bring its table up to date.

## The fireflies

Launched 2026-11-30 from the orchestrator's terminal t2d4, as tabs in the
space "fireflies". Each brief is `.claude/handoff/briefs/<name>.md` +
`briefs/_common.md` + the rules block of `.claude/agent-brief.md`.

| firefly | terminal | worktree (under /Volumes/data/coding/) | its list, in order | merged into integrate |
| --- | --- | --- | --- | --- |
| effect-kit | t2d5 | fireflies-wt/effect-kit | kit: Files on another machine, `Files.watch`; then github's test files, key-opened card menus, plain look; kit requests first, always | kit: remote Files, Files.watch, viewer export (6c8c431a); github tests (cfab883c); github's key-opened card menu on "." (4edc75b7; Developer picked m on 2026-11-30, the switch is queued); layout-look read once a render, github's plain look part 1 (a943dd3b). envrc's KeptEnvs and scratch's AutosaveFx (for fx-editor), m on the board (9ded164e). Left: the rest of github's look; then remove the old promise EnvCache/projectEnv/Autosave once the editor is off them |
| fx-panes | t2d6 | fireflies-wt/fx-panes | file-tree (the async half), browser | done: file-tree (eeff5ad3, fixes e34a604b, 0efffeb0), browser (f3c953e5); the firefly has stopped |
| fx-editor | t2d7 | fireflies-wt/fx-editor | finder (land), markdown, editor | finder, markdown (da8d5588) |
| fx-nocturne | t2d8 | fireflies-wt/fx-nocturne | nocturne's conversion, then its plain look | done: the conversion (1bb96c03), the plain look (b9bc2baa); the firefly has stopped |
| fx-wave2 | t2d9 | fireflies-wt/fx-wave2 | diff, equalize-panes, win98, pip, scripts, procs | diff, equalize-panes, pip, scripts (2523f511); left: procs; win98 left as it is (stock JavaScript mod, decided 2026-11-30) |
| fx-k8s | t2db | fireflies-k8s-wt/fx-k8s (repository /Volumes/data/coding/fireflies-k8s, branch feat/fx-k8s) | the Kubernetes mod | done: 71113b1, fast-forwarded into its local main on 2026-11-30, not pushed (built against integrate 75230270's kit) |

Choices the orchestrator made for Developer, which he may overrule: browser
is converted now instead of waiting for the Chromium panes; nocturne runs in
parallel with the rest but is merged on its own, after a look at its draw
tests; fx-k8s builds against the kit as integrate's binary writes it.

## Resuming after a crash or a usage stop

Nothing lives only in an agent's head: every firefly commits after each green
step and keeps "Where I am" at the top of its report
(`/Volumes/data/coding/fireflies-wt/<name>-report.md`; fx-k8s:
`/Volumes/data/coding/fireflies-k8s-wt/fx-k8s-report.md`), and every brief
tells its reader to check `git status`, its commits and that section first.

1. Which are alive: `for t in t2d5 t2d6 t2d7 t2d8 t2d9 t2db; do fireflies get $t | jq -r '[.id, .state, (.status.state // "-")] | @tsv'; done`.
2. Live and stopped (out of usage, an error, idle): `fireflies send <t> "Continue: read Where I am in your report and go on from there."`
3. Gone: `.claude/handoff/launch.sh <name>` relaunches it in its worktree from
   its brief and prints the new terminal id (fx-k8s:
   `.claude/handoff/launch.sh fx-k8s /Volumes/data/coding/fireflies-k8s-wt/fx-k8s`).
   Put the new id in the table above. A reply address in the old agents'
   briefs is the old orchestrator's: tell each live one your `$HC_TERMINAL_ID`.
4. A watcher per working firefly, as a background command:
   `.claude/handoff/watch.sh <name> <t>`.
5. What is merged is in the table's last column and in
   `git -C /Volumes/data/coding/fireflies-wt/integrate log --merges --since=2026-11-30`;
   what a branch still holds: `git log --oneline integrate..feat/<name>`.

## The merge loop for this batch

As CLAUDE.md, with these additions:

- A firefly reports mod by mod and has merged `integrate` before each report,
  so its merge into `integrate` should be clean. The files several append to
  (the justfile's `effect_sources` and `bun test` lines,
  tests/mods_over_limits.txt, the tables in docs/effect-mods.md and
  docs/plain-look.md) merge as a union.
- A "kit: …" line from a converter goes to effect-kit, quoted. When its fix
  is merged and green, tell every converter that asked.
- When effect-kit's `Files.watch` and remote Files are merged: tell fx-editor.
- Never merge into `integrate` while a test run is going there. Merge the commit a report names, never the branch head: a firefly's head may already hold wip.
- The test bar: `/Volumes/data/coding/fireflies-wt/briefs/test.sh <tag>` (a copy: `.claude/handoff/test.sh`). It sets a short TMPDIR: without one, from an agent's shell, two cargo tests fail on the temp folder (terminal other_drops_are_left_alone: not writable; control a_second_launch: socket path too long).
- Two one-line lists conflict at nearly every merge: the justfile's `effect_sources` (`/Volumes/data/coding/fireflies-wt/briefs/union-sources.py justfile` resolves it; a copy: `.claude/handoff/union-sources.py`) and `ON_THE_KIT` in scripts/mods-typescript.test.ts (by hand: the union).
- Flaky under load, green alone (seen 2026-11-30 with five fireflies testing): files::tests::renamed_/replaced_directory_and_descendants_keep_reporting_changes, and once nocturne-machines' draw count. Rerun alone before sending anything back.
- Update the table's last column and commit this file with each merge.

## Left when the last firefly has reported

- Ship (CLAUDE.md, steps 4 and 5) and the push to Developer's phone.
- fireflies-k8s: merge feat/fx-k8s into its main, in its own repository;
  pushing it is Developer's yes.
- Remove the worktrees whose branches are on main (CLAUDE.md, Cleanup), look
  at untracked files first.
- Nothing shipped on 2026-11-23 or in this batch was looked at on screen (no
  scratch apps since 2026-11-18): the list of what only Developer's eyes can
  check comes from the reports' "Not verified".

## Carried over from the batch of 2026-11-16

## Questions he has not answered

- Picture links inside the editor's own Markdown preview still open a drawn
  editor tab: should they open in the preview pane too? (preview-open asked.)
- Paper theme: nocturne's dark veil behind open windows reads heavy on a
  light theme. The plain look uses a 35% flat veil; nocturne's stays.
- A fresh agent on CEF's sandbox: yes or no.

## Core changes waiting for his review

Each report answers the three AGENTS.md questions. In short:

- `crates/ghostty-sys/build.rs`, `vendor/gpui-pre-apple/build.rs`: watch
  paths printed relative (worktree seeding); THIRD-PARTY-NOTICES' hash line
  for the first was updated by hand (`cargo-about` is not installed:
  `just notices` regenerates it properly).
- `src/window.rs`: popups flip at the pointer, the `at:{x,y,w,h,over}` anchor
  (menus); link routing and the reused preview pane (preview-open).
  `src/links.rs`, `src/commands.rs` (preview-open, chromium.install/cancel/remove).
- `vendor/gpui-kit`: `ScrollHandle.offset()`, `on_bounds_change` (menus);
  `on_pinch` (preview-open); library modules, `TextEncoder`/`TextDecoder`
  (effect-kit).
- `native/fireflies-native-view`: fullscreen and side buttons
  (fullscreen-nav); `PipVideo` and the drag (pip-drop); `pdf.actualSize`
  (preview-open); `chromium.rs`, `cef_install.rs`, `devtools.rs`, the
  overlay-hole union and dim fix (chrome-panes). The DevTools bridge listens
  on 127.0.0.1 with a per-inspector token and an origin check.
- `src/mods.rs`: the home `tsconfig.json` (mod-types); `export_libraries`,
  `herdr-app types` writing the libraries (effect-kit). `build.rs` embeds
  `defaults/lib` and skips `node_modules`. `src/settings.rs`: `web_engine`,
  `chromium_video`. `Cargo.toml`: the `chromium` feature.
- `src/keys.rs`, `defaults/keys.macos.json`: `layout:main` window keys.
- `build.rs`: a `defaults/` folder that isn't there embeds nothing (the nix
  dependency step builds from a stub without `defaults/lib`; the first nix
  build of this batch failed there).
- Test code: `src/mods/render_tests.rs` registers the libraries and answers
  scripts' probe of the shown space.

## What the orchestrator learned today (now in CLAUDE.md or the brief)

- Seeding: `.claude/seed-worktree.sh`; a seeded `target/` is fresh only with
  file and folder times copied, relative `rerun-if-changed` paths, and
  `MACOSX_DEPLOYMENT_TARGET=14.0` in the agent's cargo environment. Confirmed
  on wave 0 and wave 1 (seeding in under a minute).
- Mod-only branches skip cargo, and twice that hid a cargo-side check (the
  size limit, a render test). Run `cargo test --locked` on a mod-only branch
  yourself before merging it, not after.
- Never merge into `integrate` while a test run is going there, and read the
  whole result before committing on top or fast-forwarding main.
- `cargo test` stops at the first failing test binary: run it with
  `--no-fail-fast` (not on lines that already pass `--`).
- After a merge that changes dependencies: `bun install --frozen-lockfile`
  on `integrate` before the tests.
- Timing tests (git-view's 5 s, editor-mdlive's frame budget, macos_check's
  launchctl deadline) fail at load averages above about 150 and pass alone.
- A scratch app's window shows on Developer's screen; he stopped runs that
  took minutes. One command that starts, shoots and stops; ask him first when
  a run is longer than about a minute.
- Developer's own checkout needs `bun install` once for the editor's types in
  scripts/.
