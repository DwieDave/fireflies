# look-rest: the plain look for databases and usage

## The work, in Developer's words

His scratchpad item:

> In Progress: Make it themeable: nocturne looks awesome but the mods and fireflies addons should be themeable similiar to herdr-app itself (part of the Effect all mods refactor) | STILL OPEN: the plain look of databases and usage

And today (2026-11-30): "Also make the mods themeable".

The orchestrator's reading: every other shipped mod has its plain look (concept A, docs/plain-look.md); databases (46 functions in the checklist) and usage (9) are the two left. Finish them the way git, github and scripts were done: under a plain layout the mod draws with the theme's colours through @fireflies/look, with no checker dither and no pixel art; under nocturne nothing changes. Then close the item: a last sweep over all shipped mods for anything that still paints a fixed colour, dither or art under a plain layout (list what you find outside your two mods in your report; fix only your own).

## Read first

- docs/plain-look.md: the look library, the how-to, "The checklist, per mod" with the rows of databases (line 421 on) and usage (line 847 on).
- The done references: defaults/mods/git, defaults/mods/github, defaults/mods/scripts and their look tests (scripts/*-look.test.ts).
- /Volumes/data/coding/fireflies-wt/fx-git-report.md for how nocturne was proven unchanged.

## Done means

- Every checklist row of databases and usage ticked in docs/plain-look.md, or listed as open with the reason.
- A look test per mod: plain draws no checker and no art; nocturne's element tree is as before.
- usage first (small), reported and merged, then databases in parts (the window, a table open, the connection form, menus, as a pane).
- The sweep's findings in your report.
- The whole bar green.
