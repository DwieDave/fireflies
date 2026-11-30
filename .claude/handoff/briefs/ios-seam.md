# ios-seam: the fireflies repository as a submodule of the iOS app

## The work, in Developer's words

2026-11-30:

> prepare them for the ios release so that the fireflies ios mods reuse the code and we can use the fireflies repo as submodule in the ios repo.

("them" are the mods.) The orchestrator's reading: today the iOS app (private repository fireflies-ios, read-only for you at ~/Documents/personal/coding/fireflies-ios) builds from `vendor/`, a plain copy of this repository's crates and `defaults/lib` taken at f72a69c, with changes made in the copy. After your work the iOS repository can replace that copy with this repository as a git submodule and build the same app from it, taking the mods (`defaults/mods`), their libraries (`defaults/lib`) and the Rust crates from the submodule's paths, with nothing iOS-specific copied or patched by hand. A parallel firefly, ios-touch, makes the mods themselves fit a phone; you make the repository consumable.

## Constraints

- No iOS platform code comes into this repository. It was taken out on purpose after f72a69c (the iOS app's source is private; this repository is not). What comes in is neutral: cfg gates so a crate compiles for `aarch64-apple-ios` and the simulator target, items made `pub` so an outside crate can build on them, an environment switch in a build script, a documented extension point.
- The desktop build must not change: same binary behaviour, `Cargo.lock` gains nothing the Mac build compiles.
- Every change under src/, vendor/, crates/ is a core change: answer the three AGENTS.md questions for each in your report.

## Leads to check

- ~/Documents/personal/coding/fireflies-ios/vendor/VENDOR.md lists what the app takes and how each copy differs: `gpui-pre`, `taffy`, `quickjs-jit-runtime` unchanged; `gpui-pre-apple` with `src/ios/` and iOS-only dependencies added; `gpui-pre-platform` from crates.io with an iOS branch in `current_platform`; `gpui-kit` trimmed to base, fps, shell, shell/rquickjs-compat; `ghostty-sys` with a rewritten build.rs (links a prebuilt libghostty-vt archive from `GHOSTTY_VT_PREFIX`, bindgen for the iOS SDK); `defaults/lib`. Diff each copy against this repository at f72a69c and at today's head: that diff is your work list.
- For each difference decide where it lives: upstreamed here in a neutral form, or kept in the iOS repository as its own crate or a cargo `[patch]` that builds on this repository's sources (for example an iOS platform crate that uses `gpui-pre-apple`'s Metal renderer through `pub` items, instead of a `src/ios` folder inside it). Prefer what leaves no copy in the iOS repository.
- This repository has a submodule itself (`vendor/ghostty`); the iOS copy is trimmed to what libghostty-vt needs. Say how the nested submodule is handled (shallow, or the iOS build pointing at it).
- docs/status-and-gaps.md and docs/ios-mods-over-ssh.md there: the seam between the mods and the phone is the `herdr` host module (src/mods.rs, around `HostModule::new("herdr")`; typed in defaults/herdr.d.ts). The iOS app implements it over an SSH channel. It needs to know, per mod, which host functions that mod calls.

## Your parts

1. **docs/ios-submodule.md**: the contract. Which paths of this repository an embedding app consumes and may rely on (crates with their features, `defaults/lib`, `defaults/mods`, `defaults/herdr.d.ts`, `defaults/types`, themes, icons), what each needs from the embedder, how to build for iOS from a checkout of this repository, what is deliberately not offered.
2. **The Rust side**: the neutral changes from your work list, each proven by `cargo check` for the iOS targets where the toolchain allows it (the iOS repository's prototypes/ios-mvp/toolchain.nix and build.sh show the toolchain; its builds go to /var/tmp, see target.sh) and by the Mac bar staying green.
3. **The device contract** (shared with ios-touch, same text in its brief): a new function of the `herdr` module,
   `device(): { form: "desktop" | "phone" | "tablet"; pointer: "fine" | "coarse"; insets: { top: number; right: number; bottom: number; left: number } }`.
   The desktop answers `{ form: "desktop", pointer: "fine", insets: all 0 }`; the iOS host will answer for the phone. You add it to src/mods.rs, defaults/herdr.d.ts, defaults/types and the render tests' host; ios-touch builds the kit's `Device` service on it, reading `herdr.device` only if the host has it, so its work does not wait for yours. Tell <orchestrator> when it is committed.
4. **The host surface**: `scripts/host-surface.ts` (with a test in the justfile's bun list) that reads every shipped mod and library and writes a table into docs/ios-submodule.md: per mod, the `herdr` functions it calls directly and the kit services it uses, and per function whether it is the window's own state, a call that goes to the machine (exec, files, watch, search), or desktop-only (native views, LSP, pickers). The test fails when the table is stale. This is the iOS host's work list.
5. **The proof**, in the iOS repository's worktree /Volumes/data/coding/fireflies-ios-wt/submodule (make it: `git -C ~/Documents/personal/coding/fireflies-ios worktree add -b feat/fireflies-submodule /Volumes/data/coding/fireflies-ios-wt/submodule main`): this repository added as a submodule (for the proof from your worktree's local path and commit; write down that the URL becomes the GitHub remote once your branch is on main), `vendor/`'s copies of fireflies paths removed or reduced to what must stay, `prototypes/ios-mvp/build.sh` building the simulator app from the submodule, and that repository's Mac-side unit tests passing. Commit there on that branch only, by the rules of that repository's AGENTS.md or README; do not merge, push or touch its main checkout or its `integrate` worktree (another agent may be working there). Simulator runs (`*-proof.sh`) start programs with windows: ask <orchestrator> first.

Report after parts 1 to 3, then after 4, then after 5.

## Done means

- docs/ios-submodule.md with the contract and the generated host-surface table.
- `herdr.device` on the desktop with its test; the Mac bar green (`cargo test --locked`, the bun lines).
- The proof branch: the simulator app builds from the submodule; the list of what is left in the iOS repository's `vendor/` and why.
- What you could not prove (device builds, a run on the simulator) under "Not verified".
