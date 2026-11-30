# Handoff: the batch of 2026-11-30 (Chromium sandbox, themeable, iOS)

Read CLAUDE.md first; this file is the state it does not hold.

## Running now

Developer, 2026-11-30: "Now tackle the chrome panes point from the scratchpad
using the fireflies /orchestrate. Also make the mods themeable and prepare
them for the ios release so that the fireflies ios mods reuse the code and we
can use the fireflies repo as submodule in the ios repo."

Five fireflies, each from a committed brief (`.claude/handoff/briefs/<name>.md`
+ `_common.md` + the rules block), each resumable: relaunch with
`.claude/handoff/launch.sh <name>` (look-k8s: second argument
/Volumes/data/coding/fireflies-k8s-wt/look-k8s) and it reads "Where I am" in
its report file. Watch with `.claude/handoff/watch.sh <name> <t>`.

| firefly | does | bar |
| --- | --- | --- |
| chrome-sandbox | CEF's macOS sandbox on; the first Chromium tab opens smoothly | Rust: `cargo test --locked` + bun |
| look-rest | plain look of usage, then databases; a sweep over all mods | mods |
| ios-seam | docs/ios-submodule.md, neutral cfg/pub changes, `herdr.device`, the host-surface table, a proof branch `feat/fireflies-submodule` in /Volumes/data/coding/fireflies-ios-wt/submodule | Rust |
| ios-touch | kit `Device`, look density, hold menus, mod.json forms; git and file-tree on the phone; docs/touch-mods.md | mods |
| look-k8s | plain look of fireflies-k8s (own repository, branch feat/look-k8s) | its own |

Decided by the orchestrator, Developer's to overrule: no iOS platform code
comes into this repository (only neutral seams); the phone design is concept A
as picked on 2026-11-22; ios-touch does the foundation and two model mods, and
a second wave (one firefly per group of mods, from docs/touch-mods.md) does the
rest once that is merged; the iOS proof is a branch nobody merges for him.

Open question to Developer: chrome-sandbox cannot prove the sandbox without a
Chromium window. It will propose a harness launched outside the tab's launchd
coalition and wait for his yes.

Merge loop as in CLAUDE.md, with `.claude/handoff/test.sh <tag>` for the bar.
Merge the commit a report names, never a branch head. Ship once, when the last
is merged. fireflies-k8s: merge feat/look-k8s into its local main; the push is
still Developer's yes.

## The Effect batch of 2026-11-30 (done, shipped at 93e9823a)

The batch is
done: every mod is on Effect (docs/effect-mods.md), with its plain look and
placed context menus, merged into `integrate` at 4e4b1cd0, green on the whole
bar (134 justfile test lines, log
/Volumes/data/coding/fireflies-wt/integrate-test-1130-r.log) and shipped to
main. No mod has a guard.ts, no mod or shared library has async code or a
promise export left (the kit's edges and test helpers aside), and nothing
under src/, native/, vendor/ or crates/ changed in the batch.

Decided by Developer during the batch: on GitHub's Projects board `m` opens
the selected card's menu and space alone carries a card (a shipped key
changed). Decided by the orchestrator, his to overrule: win98 stays as it is
(a stock JavaScript mod; converting it is a separate job of about 470
findings); browser was converted without waiting for the Chromium panes;
nocturne's plain look covers what a plain layout loads (dialogs, menus,
toasts, palette, keys dialog), not the parts only its own layout draws.

### Left

- fireflies-k8s is converted in its own repository
  (/Volumes/data/coding/fireflies-k8s, local main at 71113b1, 10 commits ahead
  of origin, not pushed): the push is Developer's yes, then its pin in
  nix-darwin. It needs a Fireflies at least as new as this batch.
- Nothing shipped on 2026-11-23 or 2026-11-30 was looked at on screen (no
  scratch apps since 2026-11-18). What only Developer's eyes can check is in
  each report's "Not verified"
  (/Volumes/data/coding/fireflies-wt/<name>-report.md for effect-kit, fx-panes,
  fx-editor, fx-nocturne, fx-wave2; fireflies-k8s-wt/fx-k8s-report.md). First:
  the nocturne sidebar with a dozen agents (the 2026-11-16 regression was a
  draw past the 50 ms budget; a test now bounds the app calls of one draw, the
  real engine's timing is unmeasured), then browser with real pages (a codemod
  misread two conditions there; fixed and audited by its author).
- The tools of the batch stay in `.claude/handoff/` for the next one:
  `launch.sh` (a firefly from a committed brief), `watch.sh`, `test.sh` (the
  whole bar with a short TMPDIR), `union-sources.py` (the justfile's
  `effect_sources` conflict). Lessons: merge the commit a report names, never
  a branch head; a converter's bar includes `cargo test --test mods_typescript`
  and `--bin herdr-app render_tests`; two files::tests about renamed and
  replaced directories are flaky under load.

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
