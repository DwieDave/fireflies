# Fireflies as a submodule of an embedding app

The iOS app (a private repository) builds from this repository as a git
submodule: the mods, their libraries, the GPUI crates and the terminal
bindings come from here unchanged, and everything iOS-specific stays in the
app's own repository. This page is the contract between the two: which paths
an embedding app may rely on, what each needs from it, how to build for iOS
from a checkout, and what is deliberately not offered. Developer's words
(2026-11-30): "prepare them for the ios release so that the fireflies ios mods
reuse the code and we can use the fireflies repo as submodule in the ios repo."

No iOS platform code lives here. What this repository carries for an
embedder is neutral: `cfg` gates so the offered crates compile for
`aarch64-apple-ios` and `aarch64-apple-ios-sim`, `pub` items to build on, a
build-script switch (`GHOSTTY_VT_PREFIX`) and the `herdr` module's
declarations. The desktop build is unchanged by any of it.

## The checkout

```sh
git submodule add <fireflies remote> fireflies
git submodule update --init fireflies
# The terminal library's source, a submodule of this repository (shallow is enough):
git -C fireflies submodule update --init --depth 1 vendor/ghostty
```

`vendor/ghostty` is the only nested submodule; nothing else here needs one.
The embedder takes it whole and shallow (one commit, the one this
repository pins) rather than a trimmed copy: Zig opens every path dependency
of its `build.zig.zon`, and the first build fetches Ghostty's Zig packages
into Zig's global cache (`~/.cache/zig`, once per machine; offline builds
need that cache warm).

## What an embedder may rely on

| path | what | an embedder takes it as | needs from the embedder |
| --- | --- | --- | --- |
| `vendor/gpui-pre` | GPUI (`gpui-pre` 0.3.8 with Fireflies' `HERDR:` changes) | `gpui = { package = "gpui-pre", version = "=0.3.8", default-features = false }` and `[patch.crates-io] gpui-pre = { path = … }` | a `gpui::Platform` of its own, run with `Application::with_platform(..).run_embedded(..)` |
| `vendor/gpui-pre-apple` | the Metal renderer and the GCD dispatcher shared by Apple platforms | `gpui_apple = { package = "gpui-pre-apple", version = "=0.3.8", features = ["runtime_shaders"] }`, patched by path | builds its platform on the `pub` items: `metal_renderer::{Context, MetalRenderer}` (`MetalRenderer::from_layer` takes a `CAMetalLayer` on iOS, `update_drawable_size`, `draw`, `sprite_atlas`), `AppleDispatcher::new`; `runtime_shaders` compiles the Metal shaders at start (no offline `metal` tool for the iOS SDK in the build) |
| `vendor/taffy` | the layout engine with Fireflies' changes | `[patch.crates-io] taffy = { path = … }` | nothing |
| `vendor/gpui-kit/crates/shell` | the mods' runtime: QuickJS, TypeScript stripping, the element tree, `ScriptView` | `gpui-shell = { path = … }` (default feature `quickjs`) | registers the `herdr` module (`gpui_shell::export_module(HostModule::new("herdr").declarations(..))`), serves the libraries (`gpui_shell::library_modules::export_libraries`), then `ShellRuntime::new`, `load_application`, `mount_application`. `gpui_shell::host` (the command-line host) is not compiled for iOS; `on_long_press` is how a mod hears a hold ("Touch") |
| `vendor/gpui-kit/crates/shell/rquickjs-compat` | LLRT's `rquickjs` name routed to quickjs-jit | `[patch.crates-io] rquickjs = { path = … }` | nothing |
| `vendor/quickjs-jit-runtime` | quickjs-jit's runtime with longbridge/quickjs-jit#38 | `[patch."https://github.com/longbridge/quickjs-jit"] quickjs-jit-runtime = { path = … }` | `quickjs-jit-sys` with `features = ["bindgen"]` (no prebuilt bindings for the iOS targets), `LIBCLANG_PATH` to Xcode's libclang |
| `vendor/gpui-kit/crates/base`, `crates/fps` | what `gpui-shell` builds on | through `gpui-shell` | nothing |
| `crates/ghostty-sys` | bindings to libghostty-vt (`vendor/ghostty`) | `ghostty-sys = { path = … }` | either `ZIG` (Zig 0.16): the build script runs `zig build` for the target (`aarch64-ios`, `aarch64-ios-simulator`), or `GHOSTTY_VT_PREFIX`: a prefix holding `lib/libghostty-vt.a` and `include/ghostty/vt.h` built beforehand (cached per target, so a cargo build never waits for Zig); `IPHONEOS_DEPLOYMENT_TARGET` (default 17.0) for the bindings; Xcode for the SDK |
| `crates/syntax` | the desktop's syntax colors: tree-sitter with its grammars, queries and capture names (`fireflies-syntax`; the desktop's `src/syntax.rs` re-exports it) | `fireflies-syntax = { path = … }` | nothing: `highlight` and `lang` answer `herdr.highlight` and `languageOf`, `Highlighter` is the code editor's `InputHighlighter` (`gpui_shell::set_host_highlighters`); the grammars' C builds with Xcode's clang for the iOS targets |
| `crates/iroh-link` | reaching a machine's sshd over iroh: the ALPNs, the ticket, the close codes, the phone's dialer (`fireflies-iroh`, feature `phone`; the desktop's `fireflies iroh` and `fireflies phone`, with the notification sender to APNs, use feature `machine`), docs/iroh.md | `fireflies-iroh = { path = …, features = ["phone"] }` | the phone's secret key (its Keychain) and relay setting; link `Network`, `SystemConfiguration` and `libresolv`; iroh pinned `=1.7.0` without default features, ring as TLS backend (russh's) |
| `defaults/lib` | the mods' libraries: `effect`, `fireflies` (the `herdr` module by the app's name), `@fireflies/kit` and the other `@fireflies/*` | copied into the app bundle, served by name with `export_libraries` (`.ts` but not `.d.ts`, and `.js`, keyed by their path under `defaults/lib`) | nothing |
| `defaults/mods` | the shipped mods, each a folder with `main.ts` | copied into the bundle, loaded with `load_application(<mod folder>, "main.ts")` | the `herdr` functions each mod calls (the table below) |
| `defaults/herdr.d.ts` | the `herdr` module's declarations: every function a mod may call | `include_str!` into the embedder's `herdr` module | a function for each declared name (`export_module` refuses a module whose declarations and functions disagree): a phone answers the machine's calls over its connection and rejects what it cannot do with a `HostError` |
| `defaults/types` | the runtime's globals and Node-like modules (`gpui-kit.d.ts`, `runtime.d.ts`) | type checking only | nothing |
| `defaults/themes` | theme JSON (`moonfly`, …) | read and answered by `herdr.theme()` / `themes()` | nothing |
| `defaults/icons` | program icons (SVG) | bundled; `program.icon` names them | nothing |

These paths, the items named above and the `herdr` declarations are what a
change here keeps working for the embedder. A commit that breaks one says so
in its message; the next submodule update on the embedder's side picks it up.

## What the embedder brings

- **Its platform.** A crate of its own that implements `gpui::Platform` on
  UIKit with `gpui_apple`'s renderer and dispatcher (the iOS app's
  `gpui-ios`). Nothing here knows it exists.
- **The `herdr` module.** Every function `defaults/herdr.d.ts` declares.
  `device()` answers the phone (below); the machine's calls (`exec`, files,
  the watch, search) go over the app's connection; the window model comes
  from the machine's window. The host-surface table below is the work list.
- **The Cargo patches**, all to paths in the submodule:

```toml
[patch.crates-io]
gpui-pre = { path = "fireflies/vendor/gpui-pre" }
gpui-pre-apple = { path = "fireflies/vendor/gpui-pre-apple" }
taffy = { path = "fireflies/vendor/taffy" }
rquickjs = { path = "fireflies/vendor/gpui-kit/crates/shell/rquickjs-compat" }

[patch."https://github.com/longbridge/quickjs-jit"]
quickjs-jit-runtime = { path = "fireflies/vendor/quickjs-jit-runtime" }
```

  No `gpui-pre-platform` patch: `gpui-shell` takes the desktop platform
  crate only off iOS, so nothing an iOS build compiles asks for
  `current_platform`.

## Building for iOS from a checkout

A Rust toolchain with the `aarch64-apple-ios-sim` and `aarch64-apple-ios`
standard libraries (the iOS app pins one in nix), Xcode, and Zig 0.16:

```sh
export LIBCLANG_PATH=/Applications/Xcode.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/lib
export ZIG=<zig 0.16>/bin/zig                 # or GHOSTTY_VT_PREFIX=<prebuilt prefix>
cargo build --target aarch64-apple-ios-sim     # the simulator; aarch64-apple-ios for a phone
```

Run from the embedder's crate (the one with the patches above). Proven
2026-11-30 by the iOS app's `prototypes/ios-mvp/build.sh` building the
simulator app from this repository as its submodule, with its platform as a
crate of its own and nothing of this repository copied. A target
directory off an external volume avoids macOS asking for permission each time
a binary written there runs.

## Not offered

| what | why |
| --- | --- |
| `src/` (the `herdr-app` crate), `native/`, `build.rs` | the desktop app: its window, its own `herdr` module, native views. An embedder reimplements the `herdr` module rather than linking the desktop's |
| `vendor/gpui-pre-macos`, `-linux`, `-windows`, `-wgpu`, `gpui_shell::host` | the desktop platforms and the command-line host |
| `defaults/layouts`, `defaults/keys*.json`, `defaults/frame`, `defaults/AGENTS.md` | the desktop window's layouts, keys, frame and its users' guide; phone layouts are the embedder's design work |
| an iOS platform, iOS build scripts, Xcode projects | the iOS app's source is private; this repository is not |
| a stable Rust API beyond the items listed above | everything else in the crates is free to change |

## `herdr.device()`

```ts
device(): {
  form: "desktop" | "phone" | "tablet";
  pointer: "fine" | "coarse";
  insets: { top: number; right: number; bottom: number; left: number };
}
```

The desktop answers `{ form: "desktop", pointer: "fine", insets: 0 on every
side }` (src/mods.rs `desktop_device`). The iOS host answers `"phone"` or
`"tablet"`, `"coarse"` and the safe-area insets in the mod's pixels. The kit's
`Device` service reads it when the host has it, so mods ask the kit, not
`herdr`.

## Touch: what a finger is to a mod

A phone host feeds GPUI's gesture arena (vendor/gpui-pre `src/gestures.rs`,
dispatched by `Window::dispatch_touch_event` in `src/window.rs`) by
dispatching `PlatformInput::Touch`; it fakes no mouse events. What a mod
hears of a finger:

| the finger | what the arena dispatches | what a mod hears |
| --- | --- | --- |
| lands | nothing yet (a pending touch; a long-press timer starts) | nothing |
| lifts within the slop | a left `MouseDownEvent` and `MouseUpEvent` together at the lift point, `click_count` counting multi-taps | a tap: `on_click`, `on_mouse_down`/`on_mouse_up` at once |
| moves past the slop | `ScrollWheelEvent`s locked to the dominant axis, `touch_phase` started, moved, ended, then momentum ticks | `on_scroll_wheel` with `delta` and `touch_phase`: a sideways swipe is a horizontal run of these; scroll containers scroll |
| rests past the long-press time | a `LongPressEvent`, then its moves and its lift when an element claims it | `on_long_press` (below) |

`.on_long_press((e, cx) => …)` (vendor/gpui-kit's shell over GPUI's
`InteractiveElement::on_long_press`, both `HERDR:`, typed in
`defaults/types/gpui-kit.d.ts` as `LongPressEvent`):
`{ touch_phase: "started" | "moved" | "ended" | "cancelled", position, start_position, local_position, bounds }`,
positions in window px. It fires on the element the finger came down on;
`"started"` is the hold, and it claims the touch, so the lift is no click
and moving on is no scroll; that element then hears `"moved"`, `"ended"` or
`"cancelled"`. The desktop never makes one (a mouse held down stays a
press), so a mod wires it unconditionally.

GPUI's `TouchDragEvent` (a drag an element claims when the finger lands)
stays out of the shell: claiming it before the finger moves would take every
touch on a row away from the list's scrolling, and a swipe already reaches a
mod through `on_scroll_wheel`. So `@fireflies/menu-place`'s `pressable()`
can build a tap on `on_click`, a hold on `on_long_press` and a swipe on
`on_scroll_wheel`'s horizontal `touch_phase` run, the same on the
simulator and the phone, with no mouse events faked by the host.

## Which mods a form ships

A mod's `mod.json` may say which forms it is made for:
`"forms": ["desktop", "phone", "tablet"]` (any subset). Absent means
`["desktop"]`. The kit's `formsOf(text)` decodes it (ios-touch's
`@fireflies/kit`). An embedding app bundles only the mods of `defaults/mods`
whose forms include its own.

## The host surface

Per mod and library: the `herdr` functions it calls directly, and the kit
services it uses. Per function: whether it is the window's own state
(`window`), a call that goes to the machine (`machine`: processes, files, the
watch, search) or desktop-only (`desktop`: native views, LSP, pickers,
updates). Written by `scripts/host-surface.ts` (`bun scripts/host-surface.ts`);
its test fails when this table is stale.

- `window`: the window's model, look and state, and pure helpers
  (`highlight`, `device`). On the desktop the app's memory; on a phone the
  host's own answer, or the machine's window through a cache the connection
  keeps current.
- `machine`: processes, files, the folder watch, search and the machine's
  paths. On a phone each is a request over the connection.
- `desktop`: language servers, native views (web, PDF, video), the system's
  pickers, the app's updates and feedback. A phone host rejects them or
  offers its own.

"Reaches" follows the kit's services to their Live layers
(`@fireflies/kit/live`) and the libraries a mod imports, whole: a library's
functions count for every mod that imports it. One read bypasses `herdr`:
`Files.list` names a folder's entries through the engine's `fs/promises`
(live.ts), which on a phone is the phone's own disk, so a phone host gives
the kit a `Files` layer of its own.

<!-- host-surface:start -->
| function | kind | mods that reach it |
| --- | --- | --- |
| `exec` | machine | 23: agent-graph, browser, changes, databases, editor, file-tree, files, finder, git, github, machine-add, markdown, menu, nocturne, notifications, orchestra, phone-pair, preview, procs, scripts, spaces, usage, win98 |
| `hc` | machine | 13: agent-graph, browser, databases, file-tree, machine-add, nocturne, notifications, orchestra, picker, scripts, spaces, usage, win98 |
| `home` | machine | 18: databases, editor, file-tree, finder, git, machine-add, markdown, menu, nocturne, orchestra, pane, preview, procs, scripts, terminals-bar, terminals-pane, win98, worktree |
| `appHome` | machine | 12: browser, databases, editor, file-tree, git, github, markdown, nocturne, orchestra, phone-pair, preview, procs |
| `core` | machine | 12: agent-graph, browser, databases, file-tree, machine-add, nocturne, notifications, orchestra, scripts, spaces, usage, win98 |
| `checking` | window | 1: phone-pair |
| `device` | window | 25: agent-graph, browser, confirm, databases, diff, editor, equalize-panes, file-tree, finder, git, github, help, markdown, menu, nocturne, notifications, orchestra, phone-pair, pip, preview, procs, prompt, scripts, toast, usage |
| `readTextFile` | machine | 18: agent-graph, browser, changes, databases, editor, file-tree, files, finder, git, github, machine-add, markdown, nocturne, notifications, orchestra, phone-pair, preview, usage |
| `writeTextFile` | machine | 14: agent-graph, browser, databases, editor, file-tree, finder, git, github, markdown, nocturne, notifications, orchestra, preview, usage |
| `highlight` | window | 7: databases, editor, file-tree, finder, git, nocturne, preview |
| `languageOf` | window | 6: databases, editor, file-tree, finder, nocturne, preview |
| `lspStart` | desktop | 1: editor |
| `lspRequest` | desktop | 1: editor |
| `lspNotify` | desktop | 1: editor |
| `lspNextMessage` | desktop | 1: editor |
| `lspRelease` | desktop | 1: editor |
| `lspSessions` | desktop | — |
| `findFiles` | machine | 2: file-tree, finder |
| `grep` | machine | 1: finder |
| `setUnsaved` | window | 1: editor |
| `knownAgents` | machine | 2: new-menu, nocturne |
| `pickFolder` | desktop | 3: databases, menu, nocturne |
| `pickFile` | desktop | 2: databases, editor |
| `playSound` | window | 1: win98 |
| `run` | window | 37: agent-graph, agents, browser, confirm, databases, diff, editor, equalize-panes, file-tree, files, finder, git, github, machine-add, markdown, menu, new-menu, nocturne, notifications, orchestra, pane, peek, picker, pip, preview, procs, prompt, scripts, spaces, tabs, terminals-bar, terminals-pane, toast, usage, win98, workspace-chrome, workspace-status |
| `machines` | window | 2: nocturne, spaces |
| `spaces` | window | 31: agent-graph, agents, browser, changes, databases, diff, equalize-panes, file-tree, files, finder, git, github, machine-add, markdown, menu, new-menu, nocturne, notifications, orchestra, peek, picker, pip, procs, scripts, spaces, tabs, terminals-bar, usage, win98, workspace-status, worktree |
| `agents` | window | 20: agent-graph, agents, browser, databases, diff, equalize-panes, file-tree, finder, git, nocturne, notifications, orchestra, peek, picker, pip, procs, scripts, usage, win98, workspace-status |
| `panes` | window | 32: agent-graph, agents, browser, changes, databases, diff, editor, equalize-panes, file-tree, files, finder, git, github, markdown, menu, new-menu, nocturne, notifications, orchestra, pane, peek, pip, preview, procs, scripts, spaces, tabs, terminals-bar, terminals-pane, usage, win98, worktree |
| `setAgentOrder` | window | 2: agents, nocturne |
| `terminals` | window | 20: agent-graph, agents, browser, databases, diff, equalize-panes, file-tree, finder, git, menu, nocturne, notifications, orchestra, peek, picker, pip, procs, scripts, usage, win98 |
| `focused` | window | 21: agent-graph, agents, browser, changes, databases, diff, editor, equalize-panes, file-tree, files, finder, git, github, markdown, nocturne, notifications, orchestra, pip, procs, scripts, usage |
| `layout` | window | 31: agent-graph, agents, browser, confirm, databases, diff, editor, equalize-panes, file-tree, finder, git, github, help, markdown, menu, nocturne, notifications, orchestra, pane, phone-pair, pip, preview, procs, prompt, scripts, spaces, tabs, toast, usage, win98, workspace-chrome |
| `layouts` | window | 2: nocturne, win98 |
| `commands` | window | 2: help, nocturne |
| `window` | window | 35: agent-graph, agents, browser, confirm, databases, diff, editor, equalize-panes, file-tree, files, finder, git, github, help, machine-add, markdown, menu, new-menu, nocturne, notifications, orchestra, phone-pair, pip, preview, procs, prompt, scripts, spaces, tabs, terminals-bar, toast, usage, win98, workspace-chrome, workspace-status |
| `setWindowTitle` | window | — |
| `setBadge` | window | — |
| `placement` | window | 1: win98 |
| `theme` | window | 39: agent-graph, agents, browser, changes, confirm, databases, diff, editor, equalize-panes, file-tree, files, finder, git, github, help, machine-add, markdown, menu, new-menu, nocturne, notifications, orchestra, pane, peek, phone-pair, picker, pip, preview, procs, prompt, scripts, spaces, tabs, terminals-bar, toast, usage, workspace-chrome, workspace-status, worktree |
| `themes` | window | — |
| `fonts` | window | — |
| `updates` | desktop | 3: nocturne, win98, workspace-chrome |
| `presentUpdateNotes` | desktop | 1: nocturne |
| `feedbackIssue` | desktop | — |
| `settings` | window | 30: agent-graph, browser, changes, confirm, databases, diff, editor, equalize-panes, file-tree, files, finder, git, github, help, markdown, menu, nocturne, notifications, orchestra, phone-pair, picker, pip, preview, procs, prompt, scripts, tabs, toast, usage, win98 |
| `keys` | window | 9: editor, equalize-panes, finder, help, menu, new-menu, nocturne, notifications, workspace-status |
| `openOverlay` | window | 23: agents, browser, databases, diff, editor, file-tree, git, github, menu, new-menu, nocturne, notifications, orchestra, picker, pip, preview, procs, scripts, spaces, tabs, terminals-bar, win98, worktree |
| `closeOverlay` | window | 26: agents, browser, confirm, databases, diff, equalize-panes, finder, git, github, help, machine-add, menu, new-menu, nocturne, notifications, orchestra, peek, phone-pair, picker, pip, procs, prompt, scripts, toast, win98, worktree |
| `notify` | window | 13: agent-graph, browser, diff, editor, file-tree, github, markdown, nocturne, notifications, orchestra, procs, scripts, usage |
| `props` | window | 34: agent-graph, agents, browser, confirm, databases, diff, editor, equalize-panes, file-tree, finder, git, github, help, machine-add, markdown, menu, new-menu, nocturne, notifications, orchestra, pane, peek, phone-pair, picker, pip, preview, procs, prompt, scripts, terminals-pane, toast, win98, workspace-chrome, worktree |
| `shared` | window | 32: agent-graph, agents, browser, confirm, databases, diff, editor, equalize-panes, file-tree, finder, git, github, help, markdown, menu, new-menu, nocturne, notifications, orchestra, phone-pair, picker, pip, preview, procs, prompt, scripts, spaces, tabs, toast, usage, win98, workspace-chrome |
| `setShared` | window | 24: agent-graph, agents, browser, databases, diff, editor, file-tree, finder, git, github, markdown, new-menu, nocturne, notifications, orchestra, picker, pip, preview, procs, scripts, spaces, usage, win98, workspace-chrome |
| `nextCommand` | window | 20: agent-graph, browser, databases, diff, editor, equalize-panes, file-tree, finder, git, github, markdown, nocturne, notifications, orchestra, pip, preview, procs, scripts, usage, win98 |
| `watchFolder` | machine | 17: agent-graph, browser, changes, databases, editor, file-tree, files, finder, git, github, markdown, nocturne, notifications, orchestra, preview, spaces, usage |
| `nativeView` | desktop | 7: browser, databases, editor, file-tree, nocturne, pip, preview |
| `nativeViewCapabilities` | desktop | 6: browser, databases, editor, file-tree, nocturne, preview |
| `nativeViewCall` | desktop | 7: browser, databases, editor, file-tree, nocturne, pip, preview |
| `nextNativeViewEvent` | desktop | 7: browser, databases, editor, file-tree, nocturne, pip, preview |

| mod | `herdr` directly | kit services | libraries | machine and desktop calls it reaches |
| --- | --- | --- | --- | --- |
| agent-graph | `focused`, `panes`, `props`, `settings`, `shared`, `spaces`, `terminals`, `theme` | `Commands`, `Device`, `Exec`, `Files`, `Hc`, `Notify`, `Redraw`, `Shared`, `Workspace` | `keyhelp`, `look`, `menu-place`, `tones` | `core`, `exec`, `hc`, `readTextFile`, `watchFolder`, `writeTextFile` |
| agents | `agents`, `closeOverlay`, `focused`, `layout`, `openOverlay`, `panes`, `props`, `run`, `setAgentOrder`, `setShared`, `shared`, `spaces`, `terminals`, `theme`, `window` | — | — | — |
| browser | `appHome`, `closeOverlay`, `focused`, `nativeView`, `nativeViewCall`, `nativeViewCapabilities`, `nextNativeViewEvent`, `notify`, `openOverlay`, `panes`, `props`, `run`, `setShared`, `settings`, `shared`, `spaces`, `theme` | `Commands`, `Device`, `Exec`, `Files`, `Hc`, `Notify`, `Redraw`, `Shared`, `Workspace` | `keyhelp`, `look`, `menu-place` | `appHome`, `core`, `exec`, `hc`, `nativeView`, `nativeViewCall`, `nativeViewCapabilities`, `nextNativeViewEvent`, `readTextFile`, `watchFolder`, `writeTextFile` |
| changes | `exec`, `focused`, `panes`, `readTextFile`, `settings`, `spaces`, `theme`, `watchFolder` | — | — | `exec`, `readTextFile`, `watchFolder` |
| confirm | `closeOverlay`, `props`, `run`, `theme` | — | `look` | — |
| databases | `appHome`, `closeOverlay`, `focused`, `home`, `openOverlay`, `panes`, `pickFile`, `pickFolder`, `props`, `run`, `setShared`, `settings`, `shared`, `spaces`, `theme`, `window` | `Commands`, `Exec`, `Files`, `Hc`, `Shared`, `Workspace` | `dividers`, `envrc`, `form-keys`, `keyhelp`, `look`, `menu-place`, `tones`, `viewer` | `appHome`, `core`, `exec`, `hc`, `home`, `nativeView`, `nativeViewCall`, `nativeViewCapabilities`, `nextNativeViewEvent`, `pickFile`, `pickFolder`, `readTextFile`, `watchFolder`, `writeTextFile` |
| diff | `closeOverlay`, `openOverlay`, `props`, `run`, `theme` | `Commands`, `Notify`, `Shared`, `Workspace` | `look` | — |
| editor | `appHome`, `focused`, `highlight`, `home`, `keys`, `languageOf`, `lspNextMessage`, `lspNotify`, `lspRelease`, `lspRequest`, `lspStart`, `notify`, `openOverlay`, `panes`, `pickFile`, `props`, `run`, `setShared`, `setUnsaved`, `settings`, `shared`, `theme`, `window` | `Commands`, `Exec`, `Files` | `editor-route`, `envrc`, `form-keys`, `keyhelp`, `look`, `markdown`, `menu-place`, `scratch`, `tones`, `viewer` | `appHome`, `exec`, `home`, `lspNextMessage`, `lspNotify`, `lspRelease`, `lspRequest`, `lspStart`, `nativeView`, `nativeViewCall`, `nativeViewCapabilities`, `nextNativeViewEvent`, `pickFile`, `readTextFile`, `watchFolder`, `writeTextFile` |
| equalize-panes | `closeOverlay`, `keys`, `props`, `theme` | `Commands`, `Workspace` | `look` | — |
| file-tree | `appHome`, `findFiles`, `focused`, `home`, `nativeViewCall`, `panes`, `props`, `run`, `setShared`, `settings`, `shared`, `spaces`, `terminals`, `theme`, `window` | `Commands`, `Device`, `Exec`, `Files`, `Hc`, `Notify`, `Redraw`, `Shared`, `Workspace` | `editor-route`, `keyhelp`, `look`, `menu-place`, `viewer` | `appHome`, `core`, `exec`, `findFiles`, `hc`, `home`, `nativeView`, `nativeViewCall`, `nativeViewCapabilities`, `nextNativeViewEvent`, `readTextFile`, `watchFolder`, `writeTextFile` |
| files | `exec`, `focused`, `panes`, `readTextFile`, `run`, `settings`, `spaces`, `theme`, `watchFolder`, `window` | — | — | `exec`, `readTextFile`, `watchFolder` |
| finder | `closeOverlay`, `findFiles`, `focused`, `grep`, `highlight`, `home`, `keys`, `languageOf`, `panes`, `props`, `run`, `setShared`, `settings`, `shared`, `spaces`, `theme` | `Commands`, `Exec`, `Files`, `Workspace` | `editor-route`, `look` | `exec`, `findFiles`, `grep`, `home`, `readTextFile`, `watchFolder`, `writeTextFile` |
| git | `agents`, `appHome`, `closeOverlay`, `focused`, `highlight`, `home`, `openOverlay`, `panes`, `props`, `run`, `setShared`, `settings`, `shared`, `spaces`, `theme`, `watchFolder`, `window` | `Commands`, `Exec`, `Files`, `Workspace` | `editor-route`, `form-keys`, `keyhelp`, `layout-look`, `look`, `menu-place`, `tones` | `appHome`, `exec`, `home`, `readTextFile`, `watchFolder`, `writeTextFile` |
| github | `appHome`, `closeOverlay`, `focused`, `openOverlay`, `panes`, `props`, `run`, `setShared`, `settings`, `shared`, `spaces`, `theme`, `window` | `Commands`, `Exec`, `Files`, `Notify`, `Shared` | `form-keys`, `keyhelp`, `look`, `markdown`, `menu-place`, `tones` | `appHome`, `exec`, `readTextFile`, `watchFolder`, `writeTextFile` |
| help | `closeOverlay`, `commands`, `keys`, `props`, `theme` | — | `look` | — |
| machine-add | `closeOverlay`, `core`, `exec`, `hc`, `home`, `props`, `readTextFile`, `run`, `spaces`, `theme`, `window` | — | `form-keys` | `core`, `exec`, `hc`, `home`, `readTextFile` |
| markdown | `focused`, `home`, `panes`, `props`, `run`, `setShared`, `settings`, `shared`, `spaces`, `theme`, `window` | `Commands`, `Exec`, `Files`, `Notify` | `editor-route`, `keyhelp`, `look`, `markdown` | `appHome`, `exec`, `home`, `readTextFile`, `watchFolder`, `writeTextFile` |
| menu | `closeOverlay`, `exec`, `home`, `keys`, `openOverlay`, `panes`, `pickFolder`, `props`, `run`, `spaces`, `terminals`, `theme` | — | `look`, `menu-place` | `exec`, `home`, `pickFolder` |
| new-menu | `closeOverlay`, `keys`, `knownAgents`, `openOverlay`, `panes`, `props`, `run`, `setShared`, `shared`, `spaces`, `theme`, `window` | — | — | `knownAgents` |
| nocturne | `agents`, `appHome`, `closeOverlay`, `commands`, `core`, `focused`, `home`, `keys`, `knownAgents`, `layout`, `layouts`, `machines`, `nativeView`, `nativeViewCapabilities`, `notify`, `openOverlay`, `panes`, `pickFolder`, `presentUpdateNotes`, `props`, `run`, `setAgentOrder`, `setShared`, `settings`, `shared`, `spaces`, `terminals`, `theme`, `updates`, `window` | `Commands`, `Device`, `Exec`, `Files`, `Hc`, `Notify`, `Redraw`, `Shared`, `Workspace` | `form-keys`, `keyhelp`, `look`, `menu-place`, `scratch`, `tones`, `toolground`, `usage-limits`, `viewer` | `appHome`, `core`, `exec`, `hc`, `home`, `knownAgents`, `nativeView`, `nativeViewCall`, `nativeViewCapabilities`, `nextNativeViewEvent`, `pickFolder`, `presentUpdateNotes`, `readTextFile`, `updates`, `watchFolder`, `writeTextFile` |
| notifications | `closeOverlay`, `keys`, `layout`, `openOverlay`, `props`, `run`, `setShared`, `settings`, `shared`, `theme`, `window` | `Commands`, `Device`, `Exec`, `Files`, `Hc`, `Notify`, `Redraw`, `Shared`, `Workspace` | `form-keys`, `keyhelp`, `look`, `menu-place`, `toolground` | `core`, `exec`, `hc`, `readTextFile`, `watchFolder`, `writeTextFile` |
| orchestra | `appHome`, `closeOverlay`, `focused`, `home`, `openOverlay`, `props`, `run`, `setShared`, `shared`, `theme` | `Commands`, `Exec`, `Files`, `Hc`, `Notify`, `Shared`, `Workspace` | `keyhelp`, `look`, `menu-place` | `appHome`, `core`, `exec`, `hc`, `home`, `readTextFile`, `watchFolder`, `writeTextFile` |
| pane | `home`, `layout`, `panes`, `props`, `run`, `theme` | — | — | `home` |
| peek | `agents`, `closeOverlay`, `panes`, `props`, `run`, `spaces`, `terminals`, `theme` | — | — | — |
| phone-pair | `appHome`, `checking`, `closeOverlay`, `exec`, `props`, `readTextFile`, `settings`, `theme` | — | `look` | `appHome`, `exec`, `readTextFile` |
| picker | `agents`, `closeOverlay`, `hc`, `openOverlay`, `props`, `run`, `setShared`, `settings`, `shared`, `spaces`, `terminals`, `theme` | — | — | `hc` |
| pip | `closeOverlay`, `nativeView`, `nativeViewCall`, `nextNativeViewEvent`, `openOverlay`, `props`, `run`, `setShared`, `shared`, `theme` | `Commands`, `Shared`, `Workspace` | `keyhelp`, `look`, `tones` | `nativeView`, `nativeViewCall`, `nextNativeViewEvent` |
| preview | `setShared`, `shared` | — | `viewer` | `appHome`, `exec`, `home`, `nativeView`, `nativeViewCall`, `nativeViewCapabilities`, `nextNativeViewEvent`, `readTextFile`, `watchFolder`, `writeTextFile` |
| procs | `appHome`, `closeOverlay`, `focused`, `home`, `openOverlay`, `panes`, `props`, `run`, `setShared`, `settings`, `shared`, `spaces`, `terminals`, `theme`, `window` | `Commands`, `Exec`, `Notify`, `Shared`, `Workspace` | `keyhelp`, `look`, `menu-place`, `tones` | `appHome`, `exec`, `home` |
| prompt | `closeOverlay`, `props`, `run`, `theme` | — | `look` | — |
| scripts | `closeOverlay`, `core`, `home`, `openOverlay`, `props`, `run`, `setShared`, `settings`, `shared`, `terminals`, `theme`, `window` | `Commands`, `Exec`, `Hc`, `Notify`, `Shared`, `Workspace` | `keyhelp`, `look`, `menu-place`, `tones` | `core`, `exec`, `hc`, `home` |
| spaces | `core`, `exec`, `hc`, `layout`, `machines`, `openOverlay`, `panes`, `run`, `setShared`, `shared`, `spaces`, `theme`, `watchFolder`, `window` | — | — | `core`, `exec`, `hc`, `watchFolder` |
| tabs | `layout`, `openOverlay`, `panes`, `run`, `settings`, `shared`, `spaces`, `theme`, `window` | — | — | — |
| terminals-bar | `home`, `openOverlay`, `panes`, `run`, `spaces`, `theme`, `window` | — | — | `home` |
| terminals-pane | `home`, `panes`, `props`, `run` | — | — | `home` |
| toast | `closeOverlay`, `props`, `run`, `theme` | — | `look` | — |
| usage | `theme` | `Commands`, `Device`, `Exec`, `Files`, `Hc`, `Notify`, `Redraw`, `Shared`, `Workspace` | `keyhelp`, `look`, `tones`, `usage-limits` | `core`, `exec`, `hc`, `readTextFile`, `watchFolder`, `writeTextFile` |
| win98 | `agents`, `closeOverlay`, `core`, `exec`, `hc`, `home`, `layout`, `layouts`, `nextCommand`, `openOverlay`, `panes`, `placement`, `playSound`, `props`, `run`, `setShared`, `settings`, `shared`, `spaces`, `terminals`, `updates`, `window` | — | — | `core`, `exec`, `hc`, `home`, `updates` |
| workspace-chrome | `layout`, `props`, `run`, `setShared`, `shared`, `theme`, `updates`, `window` | — | — | `updates` |
| workspace-status | `agents`, `keys`, `run`, `spaces`, `theme`, `window` | — | — | — |
| worktree | `closeOverlay`, `home`, `openOverlay`, `panes`, `props`, `spaces`, `theme` | — | — | `home` |

| library | `herdr` directly | kit services | libraries | machine and desktop calls it reaches |
| --- | --- | --- | --- | --- |
| dividers | `settings` | — | — | — |
| editor-route | — | — | — | — |
| envrc | — | `Exec`, `Files` | — | `exec`, `readTextFile`, `watchFolder`, `writeTextFile` |
| form-keys | — | — | — | — |
| keyhelp | — | — | `look`, `tones` | — |
| kit | — | `Commands`, `Device`, `Exec`, `Files`, `Hc`, `Notify`, `Redraw`, `Shared`, `Workspace` | — | `core`, `exec`, `hc`, `readTextFile`, `watchFolder`, `writeTextFile` |
| layout-look | `layout`, `shared` | — | — | — |
| look | `device`, `settings`, `window` | — | `layout-look`, `menu-place`, `tones` | — |
| markdown | `appHome` | `Exec` | — | `appHome`, `exec` |
| menu-place | — | — | — | — |
| scratch | — | `Exec`, `Files` | — | `exec`, `readTextFile`, `watchFolder`, `writeTextFile` |
| tones | — | — | — | — |
| toolground | — | — | `look`, `tones` | — |
| usage-limits | — | `Exec`, `Shared`, `Workspace` | — | `exec` |
| viewer | `appHome`, `highlight`, `home`, `languageOf`, `nativeView`, `nativeViewCall`, `nativeViewCapabilities`, `nextNativeViewEvent`, `openOverlay`, `panes`, `props`, `run`, `setShared`, `settings`, `shared`, `theme`, `watchFolder`, `window` | `Commands`, `Exec`, `Files` | `keyhelp`, `look`, `tones` | `appHome`, `exec`, `home`, `nativeView`, `nativeViewCall`, `nativeViewCapabilities`, `nextNativeViewEvent`, `readTextFile`, `watchFolder`, `writeTextFile` |
<!-- host-surface:end -->
