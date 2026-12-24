# Fireflies

Fireflies is a fork of [Herdr](https://github.com/herdrdev/herdr-app) (the
desktop app). Under the name it is still Herdr: same core, same mod API, and
Herdr's config folder (`~/.config/herdr-app`) still reaches its files (see
Folders). On top of Herdr it adds:

- **Native views for mods**: a mod can host a native view in its pane (a
  WKWebView browser, Safari's Web Inspector). `nativeView`, `nativeViewCall`,
  `nextNativeViewEvent` in `defaults/herdr.d.ts`; `native/fireflies-native-view`.
- **Layout roles** for the dialogs the app draws: `prompt_mod`, `confirm_mod`,
  `palette_mod`, `peek_mod` (and upstream's `toast`, which also reads the fork's
  older `toast_mod`), `dialog_mods` for the welcome, what's new, keys, worktree,
  add-machine and update note, plus `corners: "square"` and a `scrim`. See
  `defaults/AGENTS.md`.
- **Panes**: `pane.split` left/up/auto and along a tab's edge, per-pane font
  zoom, floating terminals with a second view (`terminal.open {place: "float"}`).
- **Nocturne**, the layout a first start shows: a 1-bit night meadow in the
  moonfly palette. Its parts ship as ordinary mods in `defaults/mods`,
  installed and updated like Herdr's own:

  | mod | what it is |
  | --- | --- |
  | `nocturne` | the sky sidebar, tab strip, pane headers, menus, dialogs, toasts, palette |
  | `editor` | the code editor (tabs, vim, LSP, Markdown preview) |
  | `file-tree` | a folder's tree in a pane or the tab's panel |
  | `finder` | find a file or a line (cmd-p, cmd-shift-f) |
  | `markdown` | a Markdown file, rendered |
  | `preview` | pictures, PDFs, tables, databases, patches, fonts, audio, video |
  | `browser` | a web page in a pane (native view) |
  | `pip` | a video from a web pane, picture in picture |
  | `git` | lazygit in Nocturne's look, with the review |
  | `diff` | the old diff pane, handing over to the git window |
  | `github` | pull requests, Actions and Projects boards |
  | `scripts` | the script runner |
  | `procs` | processes and ports |
  | `databases` | Postgres, MySQL / MariaDB, SQLite and libSQL: connections, tables, structure, rows, SQL with tree-sitter colours, export |
  | `notifications` | what agents need from you, in one place |
  | `agent-graph` | Claude Code's agents as a graph |
  | `usage` | Claude's or Codex's usage limits |
  | `equalize-panes` | evens out a tab's panes |

  They were named `nocturne-<name>` until they lost the prefix to stand on
  their own (`nocturne-files`, `-picker` and `-agents` took names of their
  own: Herdr's `files`, `picker` and `agents` are stock mods); old names in
  saved panes, keys.json and shared state keep working (`RENAMED_MODS`,
  src/layout.rs).

  With them: `defaults/layouts/nocturne.json` (+ `.svg` preview),
  `defaults/themes/moonfly.json`, and its keys in `defaults/keys.macos.json`
  (`layout:nocturne`, `mod:browser`). The git pane needs `lazygit`
  on PATH; the files pane uses `$EDITOR` (nvim gets one instance per tab).
  Herdr's `main` and its other layouts are still there (cmd-shift-l).
- **Branding**: the name Fireflies in the window and the app's text, and its own
  icon (`assets/icons/fireflies`, the README's `assets/icons/Fireflies.svg`).
  The bundle is Fireflies.app (`just install`, `scripts/install-fork-macos`
  and the Nix build); its bundle id stays `dev.herdr.app`. The command is `fireflies`; `herdr-app` is the same
  program and stays for good. The other identifiers stay Herdr's (the app
  home, `HERDR_APP_*`, the mods' `herdr` module, labels): they are shared with
  upstream and with installed setups.
- **Mods beside the binary**: besides the built-in default mods, the app installs
  whole mod folders from `Fireflies.app/Contents/Resources/mods/` (replacing a
  built-in one of the same name). A packager can ship the mods there and change
  them without recompiling the app.

## Folders

| what | where | Herdr's name, kept as a link |
| --- | --- | --- |
| the app's home (settings, keys, layouts, mods, scratchpad, socket) | `~/.config/fireflies/app` | `~/.config/herdr-app` |
| the machine's cache (usage-limits records) | `~/.cache/fireflies` | `~/.cache/herdr-app` |
| the notifications hook's records | `~/.local/state/fireflies/notify` | none: the app reads `~/.local/state/herdr-app/notify` too |
| herdr-core's install and state | `~/.local/share/herdr-core`, `~/.local/state/herdr-core` | they stay |
| fireflies-core's state | `~/.local/state/fireflies-core` | none: a core of its own, it shares nothing with herdr-core's |

The first window start moves the two Herdr folders (`src/paths.rs`, a rename,
never a copy) and leaves a link at each old name, so the Herdr iOS app over
ssh, older binaries and scripts that name them reach the same files. It moves
nothing while a window runs on the old home, nor when `HERDR_APP_HOME` is set,
nor on Windows (a link needs developer mode there). When both folders are
real, nothing moves and the old one stays in use (the log says so).

herdr-core's folders are the core's own, and they don't move:

- That core is upstream's binary (a pinned release, not built here). Its
  manual names no folder setting of its own (`HC_INSTALL_DIR` moves only the
  links); tests move it with the XDG variables, which every program it starts
  would inherit.
- `~/.local/share/herdr-core/active/Herdr Core.app` is a fixed path on
  purpose: macOS privacy grants belong to that bundle, and the core's
  updater, its `current` link and the `hc` / `herdr-core` links in
  `~/.local/bin` point there.
- `~/.local/state/herdr-core/<session>` holds the running core's and every
  terminal holder's sockets and records. Moving it under live terminals would
  cut them off, and a core started over ssh (the iOS app) has to find the
  same folder as the desktop's.

## Branches

`main` is Herdr's `master` with the fork merged in. To follow Herdr, merge its
master (don't rebase: `main` is published):

```sh
git remote add upstream https://github.com/herdrdev/herdr-app.git  # once
git fetch upstream
git merge upstream/master
```

Keep fork changes additive (new files, new fields, new commands) so these
merges stay small.

## Build

Homebrew installs a release (`brew install --cask dwiedave/tap/fireflies`, see
Release below). `scripts/install-fork-macos` builds and installs it as `/Applications/Fireflies.app`
(Rust 1.95, Zig 0.16); `just install` puts it in `~/Applications/Fireflies.app`.
With Nix, build it from source with crane, as `modules/herdr-app.nix` in
[dwiedave/config](https://github.com/dwiedave/config) does.

## Release

The fork's releases are for Homebrew only: the cask `fireflies` in
[DwieDave/homebrew-tap](https://github.com/DwieDave/homebrew-tap)
(`brew install --cask dwiedave/tap/fireflies`). A tag `fireflies-v<version>-<n>`
(Cargo.toml's version, which is Herdr's, and the fork's release number on it,
e.g. `fireflies-v0.1.16-1`) runs `.github/workflows/fireflies-release.yml`:

- `scripts/package-fireflies <version>-<n>` builds `Fireflies.app` the way the
  Nix build does, with Chromium inside (its framework and helper apps in
  `Contents/Frameworks`, where its pages run in CEF's sandbox;
  `FIREFLIES_CHROMIUM_BUNDLE=0` leaves it out), the default mods compiled in
  and no core, and packs
  `dist/Fireflies-<version>-<n>-macos-aarch64.tar.gz` with its `.sha256`.
  It signs with a Developer ID and notarizes when the `APPLE_*` secrets are
  there (`scripts/fireflies-entitlements.plist`), otherwise ad hoc.
- The GitHub release of the tag gets the tarball and the checksum.
- `scripts/render-cask` fills `distribution/homebrew/fireflies.rb.tmpl`; the
  workflow lints it in a scratch tap and pushes it to the tap as
  `Casks/fireflies.rb` with `HOMEBREW_TAP_DEPLOY_KEY`, a write deploy key on
  the tap.

The `v*` tags stay Herdr's: they run Herdr's `release.yml`, which publishes to
Herdr's bucket. The packed app is built without `HERDR_APP_RELEASE`, so it
never checks Herdr's bucket for app updates; `brew upgrade --cask fireflies`
is its updater. The core isn't in the cask: the app's setup window installs
herdr-core's own release (`releases.herdr.dev/core/install.sh`), as for Herdr,
when it finds no core. A fireflies-core (`ffc`) is used first when it is
installed; `core` in settings.json names another.

## Development shell

`flake.nix` is a shell with the language servers for this repository:
rust-analyzer (with cargo, rustc and the standard library's sources), the
TypeScript language server for the mods and scripts, nixd and taplo, and Zig
0.16 (the same store path as the build's), which ghostty-sys's build script
needs when rust-analyzer runs build scripts and `cargo check` (without it they
fail there, and the app crate gets no `cargo check` errors). It holds language
tooling only; the build's toolchain stays as it is. The editor's
rust-analyzer builds in `target/rust-analyzer`, apart from `cargo build`'s
folder: the shell's environment differs from a terminal's, and sharing one
folder would rebuild each other's work and wait on each other's lock. nix-darwin takes
this repository with `flake = false`, so the file doesn't change that build.
`.envrc` loads it with direnv: run `direnv allow` once in the checkout. Then
terminals with direnv's hook, and Fireflies' editor (it looks a language
server up through the workspace's `.envrc`), get the servers:
`nix develop -c rust-analyzer --version` shows they're there.
