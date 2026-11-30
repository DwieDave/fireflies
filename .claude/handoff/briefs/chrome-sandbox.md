# chrome-sandbox: Chromium panes in CEF's sandbox, and a first tab that opens smoothly

## The work, in Developer's words

His scratchpad item (2026-11-30):

> In Progress: Chrome panes: Allow to choose between native web panes and chrome panes, they should also support the devtools popping into a pane as it does with the native views | STILL OPEN: moving the chrome panes to sandboxed mode (currently brokn), also opening the first chromium tab takes a while and isnt animated/loaded soothly

The orchestrator's reading: two items, one commit series each.

1. **Sandbox.** Chromium's helper processes (renderer, GPU, utility) run inside CEF's macOS sandbox, in the installed app and in a build from `scripts/install-fork-macos`. Today `no_sandbox: 1` (native/fireflies-native-view/src/chromium.rs:278) and the helper never starts the sandbox (src/bin/fireflies_cef_helper.rs).
2. **First tab.** Opening the first Chromium tab of a session takes noticeably long and the page pops in. It should feel as the WebKit tabs do: the pane shows a drawn loading state at once, and the page appears without a flash or a jump. Find where the time goes (framework load, `initialize`, helper spawn, first browser creation, first paint) and cut or hide it: warming Chromium ahead of the first tab when the setting or a pinned tab says one will come, a loading state the browser mod draws under the hole until the first frame, a fade.

## What is known (leads to check, not facts)

- /Volumes/data/coding/fireflies-wt/chrome-panes-report.md, "Open": with the sandbox on, every helper died in a CHECK inside `execute_process`, whether the sandbox started before or after the framework loaded, and Chromium ended the app ("GPU process isn't usable"). The author's guess: the helpers sit outside the app bundle (they are copied into the app's data folder beside the downloaded framework, see crate::chromium and cef_install.rs), and CEF builds its seatbelt profile from the bundle's paths. /Volumes/data/coding/fireflies-wt/chrome-report.md is the earlier research.
- CEF's own macOS layout: `Contents/Frameworks/Chromium Embedded Framework.framework` and `Contents/Frameworks/<App> Helper{, (GPU), (Renderer), (Plugin), (Alerts)}.app`, the helper calling `cef_sandbox_initialize`/`CefScopedSandboxContext` (libcef_sandbox) before loading the framework, signed. Read the sandbox code and docs of the pinned CEF (/Volumes/data/coding/fireflies-wt/cef/156.0.30, and the `cef` crate in ~/.cargo/registry) before guessing: which paths the profile allows, what the CHECK was.
- The framework is an optional download (`chromium.install`), so it cannot sit inside a signed, read-only nix store bundle. Options to weigh: helpers and framework in a real bundle layout under the data folder with the main executable path CEF expects (`framework_dir_path`, `main_bundle_path`, `browser_subprocess_path`); a relaunch shim; entitlements and ad-hoc signing of the copied helpers. The nix side is /Volumes/data/coding/fireflies-wt/chrome-panes-nix.patch (Developer applies nix-darwin changes himself: hand over a patch file, do not edit /private/etc/nix-darwin).
- Slow first tab: `ensure_started` (chromium.rs:229) loads and initializes on the first view; nothing warms it.

## Proving it

The sandbox cannot be proven by unit tests alone, and scratch apps are stopped (the rules below say why: an app started from your tab shares your tab's launchd coalition, and killing it took Developer's core down). So:

- First everything that needs no window: the analysis, the layout and signing code, unit tests for path building and the install steps, a headless check that the helper binary starts and reaches the sandbox call (a helper run with `--type=…` and no browser shows no window; check that it cannot before you run it).
- For the run that shows a Chromium page, write a smallest-possible harness (a CEF test binary of this crate, not Fireflies, no core) and a launch that is provably outside your tab's coalition (a launchd job with `launchctl submit` or `open -n` on a bundle; /Volumes/data/coding/fireflies-wt/core-repro/repro.log has the reproduction and how the coalition was read from the system log). Then stop and send <orchestrator> the exact commands and how long a window would show. Developer decides; do not run it before his yes arrives.
- The first-tab work: timings from logs of that same harness if it is allowed; the mod's loading state by draw tests.

## Done means

- Sandbox on by default where the layout allows it, with the reason and a fallback that says so in the log where it does not; no silent `no_sandbox`.
- The first-tab path: where the time went (measured or reasoned, say which), what changed, draw tests for the loading state.
- `cargo test --locked` and the whole bun bar green; docs current (defaults/AGENTS.md's browser section, src/SKILL.md, docs/security.md for the sandbox).
- The nix and install-script changes as a patch file beside your report.
- Every core change (native/, src/) with the three AGENTS.md questions answered.
- "Not verified": what Developer has to see himself, as steps he can follow.
