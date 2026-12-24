# Fireflies

Fireflies, Developer's fork of the Herdr 2 desktop app (command `fireflies`,
short `ff`): a native GPUI client of its core, fireflies-core (`ffc`) when it
is installed, else [herdr-core](https://github.com/herdrdev/herdr-core)
(`hc`). `fireflies` drives the
window and hands every other command to the core (`fireflies run`, `send`,
`ls`; `fireflies app ls` is the window's list). Write `fireflies` and
`~/.config/fireflies/app`; Herdr's names (`herdr-app`, `hc`, `herdr-core`,
`~/.config/herdr-app`) keep working for older setups and the Herdr iOS app,
which runs `hc` over ssh. Developer maintains it;
FIREFLIES.md says what it adds to Herdr.

If AGENTS.local.md exists, read it too: Developer's local rules.

## Compatibility

Preserve compatibility with released versions and installed user data.
Discuss breaking changes and removal of compatibility code with Developer
before changing documented behavior.

## Before you grow the app's core: ask Developer

The app's core (the model, machine layout documents, commands, and shared mod APIs)
stays small; everything else is mods. Before adding anything to it, answer
these three, then discuss with Developer and wait for his go:

1. Does the app itself act on it (it changes what the app does, not only
   how something looks)?
2. Can only the app see it (e.g. a change that happens while no mod is
   watching)?
3. Can mods not do it correctly, even with care?

If all three are no, it belongs in mods (their shared storage, their own
code), even at the price of some repetition. Same for herdr-core: what the
app asks of it is upstream's decision, so it goes to herdr-core's maintainers.

`fireflies --skill` prints the window manual in `src/SKILL.md`.
Keep it current when changing agent-facing behavior.

## The guide users' agents read

`defaults/AGENTS.md` is written into every user's `~/.config/fireflies/app` on
every start: it's how their agents learn what the app can do. A change to
what users or agents can do (a command, a setting, a layout or mod
feature, a file) updates it in the same commit. `cargo test` checks that it
names every command and settings.json key; the rest is on you. Keep it a
map with rules and short examples: the `.d.ts` files are generated and are
the full API.

## What ships in the box

`defaults/` is built into the app: mods, `layouts/*.json`, `keys.json`
(Linux, Windows) and `keys.macos.json` (Mac). Shipped layouts and mods are
replaced on start; edited versions are moved to personal copies. Layout
clicks are kept separately. `keys.json` is installed when missing; files matching
an earlier shipped original byte-for-byte are upgraded to the current defaults.
Edited keys files are never replaced. Keep release originals in
`src/keys/shipped/` when changing defaults.

## Platform differences

Gate per OS only where the OS really behaves differently. A one-line
`cfg!(windows)` next to the quirk is fine, with a comment saying why; anything
bigger goes behind one small module per concern rather than `#[cfg]` spread
through shared code. Give the quirk a test on its platform and keep the other
platforms' behavior unchanged (and tested). Windows and macOS changes are
checked on those systems, not only by cross-compiling.

## Building and testing

`just build`, `just test` (what CI runs, on Linux), `just check` (the tests).
`just install` builds and installs the desktop app using the platform installer.
On Windows it updates `%LOCALAPPDATA%\Programs\herdr-app` and the Start menu;
quit and reopen Fireflies to use the new build. Windows recipes use PowerShell by default;
`just --shell pwsh --shell-arg -Command <recipe>` uses pwsh.

Never run a bare `target/*/herdr-app` (no arguments) on a machine where you
also use the app without `HERDR_APP_HOME` pointing at a scratch home: it
opens a second window on your real setup. Subcommands and `--help` only
talk.

On Linux, test UI changes in the sandbox: `scripts/sandbox up`, then `do
<command> [json]`, `status`, `shot` (screenshot), `move|click|drag`
(pointer input, window px), `type`, `key <keysym> [Control_L ...]`, `core
...`, `restart`, `down`. It has its own core, home and a headless display
(Weston + Xwayland) under `/var/tmp/herdr-app-sandbox`, so nothing pops up
on your screen. Never fake input on a real display. Run `scripts/sandbox
down` when done.

## Contributing

Work on a branch; Developer merges it into `integrate` and ships `main`
once every `bun test` and `cargo test` line of the justfile passes.
Commit messages: lowercase conventional commits, single line, no AI co-author
lines. This fork publishes only Homebrew releases (`fireflies-v*` tags, FIREFLIES.md's Release); Herdr's `v*` tags and its bucket are not ours. A fix that Herdr needs too goes
upstream as a pull request to Herdr's `master`, where Herdr's maintainer
reviews it and releases (a `v*` tag).

CHANGELOG.md: every release gets a `## [x.y.z] - YYYY-MM-DD` section
(`### New` / `### Fixed`), written at release time from the commits since the
last tag; the app shows it as the update notes. One line per change, in user
words (what a person notices, not code), with the issue or PR number and
`thanks @name` for contributors. Leave out internal changes and fixes for bugs
that never shipped.

Add `<!-- spotlight -->` below a version heading to open What's New once
when users update to it (including skipped versions). Use `<!-- spotlight macos -->`
or a space-separated list such as `<!-- spotlight macos linux -->` to open it
only on those platforms: `macos`, `linux`, `windows`. Other platforms keep the
normal corner update note and can still read the full notes manually. Without
platforms, a spotlight applies everywhere. Keep the marker in CHANGELOG.md:
the release uploads the file unchanged to `releases.herdr.dev/app/<v>/changelog.md`,
and `scripts/notes-media.ts check <v>` checks images without rewriting notes.

Never stop, signal, or restart someone else's app or core. Use an isolated
app home and core session for testing.
