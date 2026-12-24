# Security and privacy

## Mods have your access

A mod is trusted JavaScript running inside Fireflies. It can run programs with your environment, fetch URLs and read files.
The built-in file API limits writes to the app home, but a mod can run a program to write elsewhere. That is not a security boundary.
Mods can also run programs on connected machines.

There is no permission prompt for each program or network request. Read a mod before installing it, and treat it like a shell script you would run yourself.
Layouts can load mods. Check those references too.

## What stays on disk

The default app home is `~/.config/fireflies/app`, including on macOS and Windows (under your user home).
Herdr's `~/.config/herdr-app` is moved there on the first start and left as a link to it (Windows keeps the old folder: a link needs developer mode there).
`XDG_CONFIG_HOME` changes the config root. `HERDR_APP_HOME` selects an app home directly and takes precedence.

This folder holds your settings, keys, layouts, mods, generated agent guide and API types.
It also holds mod data, shared state, window positions, this screen's focus and zoom, update notes and cached media.
Mods may store sensitive data here. Fireflies does not encrypt this folder.
The [installed guide's file map](../defaults/AGENTS.md#the-files) explains the files.

Spaces, tabs and splits are stored in each machine's core document, not in the app home.
Terminals and their output belong to the core: fireflies-core (`ffc`) or [herdr-core](https://github.com/herdrdev/herdr-core) (`hc`).
Removing the app home does not stop the core or erase its data.

The app exposes a local control socket in its home so agents can inspect and drive the window.
Treat access to that home as access to the window and its commands.
Remote connections use SSH through the core.

## Updates and signing

Fireflies has no releases yet, and a build from source does not update itself.
The updater it keeps from Herdr serves Herdr's installed releases: it checks Herdr's release service, downloads an update, and checks its SHA-256 checksum against the release manifest before unpacking it.
The app switches to the downloaded version on quit.
Core updates are handled separately by the core's updater.

A checksum from the same service detects a damaged download; it is not an independent signature on the manifest.
The app does not verify a separate cryptographic signature on update manifests.

Herdr's release pipeline supports Apple Developer ID signing on macOS and Azure artifact signing on Windows when their credentials are configured.
Without them, packages can be unsigned or ad hoc signed.
On macOS the installer and updater verify certificate-signed bundles and preserve their signatures.
Apple notarization is tested separately; it is not required for publishing a release.
Do not assume every download is notarized or signed.

## Web panes: logins and popups

A web pane keeps its logins in the app's own store (WebKit's for the app, or Chromium's profile below), never Safari's or Chrome's.
A page's popup (`window.open`, a `target=_blank` link: "Sign in with Google", Microsoft, GitHub, Auth0) opens as a tab of the same pane and stays the page's popup, as in a browser: it shares the page's store, the page keeps its window reference and the popup its `window.opener`, so the login can hand its result back (`postMessage`, a redirect the page reads, BroadcastChannel) and close itself, which closes its tab.
A `rel=noopener` link opens a tab with no opener, and a page can't open a popup without a click.

## Chromium web panes and their sandbox

Chromium pages (web panes in the Chromium engine, macOS) run in Chromium's own processes, helpers beside its framework.
Those processes are meant to run in CEF's macOS sandbox: a page that breaks its renderer still can't read your files.
The sandbox only works where Chromium sits inside the app, `Fireflies.app/Contents/Frameworks/` (the framework and five `Fireflies Helper` apps), because the seatbelt profile Chromium gives its helpers lets them read the app bundle and little else.

- A build with Chromium inside the app runs it sandboxed: `scripts/install-fork-macos` puts it there when it builds with Chromium (`FIREFLIES_CHROMIUM_BUNDLE=0` leaves it out), and so does a nix build that bundles it. The app is then about 340 MB larger.
- Chromium downloaded from Settings → Web lives in the app home (`<app home>/chromium`), outside the app, and runs **without** the sandbox: its helpers couldn't load their framework inside it.
- Every start says which in the app's log and in `<app home>/chromium/profile/chromium.log` (`Chromium runs in its sandbox` or `Chromium runs WITHOUT its sandbox: <why>`). `native.debug` and `nativeViewCapabilities().chromium.sandbox` say it too (`{ on, why }`).
- `FIREFLIES_CHROMIUM_NO_SANDBOX=1` in the app's environment turns the sandbox off, for when it breaks pages.
- If a sandboxed start dies before Chromium has run 15 seconds (Chromium ends the app when its GPU process can't start), the file `<app home>/chromium/sandbox-trial` stays behind, and the next start runs without the sandbox and says so. Delete the file to try the sandbox again.

Chromium keeps its own profile (logins, cookies, cache) in `<app home>/chromium/profile`, never your Chrome profile, and stores cookies without the login keychain (`--use-mock-keychain`): they are protected by your account's file permissions, like the rest of the app home.

## Telemetry

Fireflies collects and sends no usage data: no reports, no install ID.
Earlier versions kept an install ID and unsent reports in a `telemetry` folder in the app home; Fireflies deletes it on start.
A `telemetry` key left in `settings.json` is ignored.

On its own, Fireflies only goes online for update checks (release info, notes and their media); mods and web panes make their own requests.
Feedback is not uploaded by Fireflies: Send feedback opens a prefilled GitHub issue on DwieDave/fireflies that you review and submit on GitHub.

[Back to Fireflies](../README.md)
