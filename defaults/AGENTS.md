# Fireflies app

<!-- Written by the Fireflies app on every start. Edits here are overwritten. -->

This folder is **the Fireflies app's whole interface, as files**. The Fireflies app
is a desktop app for terminals and coding agents, and it redraws itself from
these files while it runs: change a layout, a key or a panel here and the
window follows within a second. Shipped layouts and mods are Fireflies':
change settings for look, or clone before editing structure/code (see Layouts).
When someone asks for something ("a sidebar
of my PRs", "give ctrl+1 back to the shell", "make it warmer", "move the
agents list to the right"), you do it by editing these files or writing a
mod. Nothing in the default interface is special: the spaces sidebar, the
agents list, the tab bar, menus, dialogs and notifications are built
from the same parts you have.

This folder is `~/.config/fireflies/app` (`$HERDR_APP_HOME` when that is
set). Herdr kept it in `~/.config/herdr-app`: Fireflies moves it here on its
first start and leaves a link at the old name, so scripts, older tools and
the Herdr iOS app that name the old folder reach the same files. Write new
paths with the new name.

## Two programs, one command

- **The window**: spaces, tabs, layouts, panels.
- **The core**, which runs every terminal and agent: fireflies-core (`ffc`)
  when it is installed, else herdr-core (`hc`). They keep
  running when the window closes or updates. You can use it yourself:
  start a terminal, read its screen, send it text, wait for an agent.
  The Fireflies app is one client of it.

`fireflies` (or `ff`) drives both. The window's commands (`do`, `status`,
`commands`, `feedback`, `shot`, `check`, `types`, `--skill`, `--version`)
answer at the top; every other command goes to the core exactly as `ffc` or
`hc` would run it, in a terminal to the core that runs that terminal
(`fireflies run …`, `fireflies send …`, `fireflies ls` lists the core's
terminals). `fireflies app <command>` is the window's side alone
(`fireflies app ls` lists its spaces and tabs), `fireflies core <args>` the
core's (`fireflies core --skill`). `fireflies --help` lists both.
`herdr-app`, `hc` and `herdr-core` still work as before, kept for older
scripts and the Herdr iOS app, which runs `hc` over ssh; write `fireflies`.
The core names its variables and its messages after itself: a terminal's own
address is `$FF_TERMINAL_ID` or `$HC_TERMINAL_ID`, a message from another
terminal arrives as `<ffc from="t5">` or `<hc from="t5">`. Read both; label
keys (`herdr.pinned`, …) are the same under both.

`fireflies pair` and `fireflies iroh` are neither: they are this machine's
way in for the Fireflies phone app, over SSH on the LAN and over iroh from
any network. `fireflies pair` (and the palette's "Pair a phone…") checks that
sshd answers, starts the endpoint, shows a QR with both routes and a one-time
code, and waits until the phone scanned it; the phone's SSH key then goes
into `~/.ssh/authorized_keys` as one line ending in `fireflies-phone <id>`.
The endpoint (`fireflies iroh serve --while-paired`, started by Fireflies)
only pipes paired phones to this machine's sshd (SSH's key login still
applies) and runs while a phone is paired; `fireflies iroh list`, `unpair`
(its authorized_keys line goes too) and `status` show and change who may
connect (`fireflies iroh --help`). settings.json `iroh: false` turns it off.
The same endpoint sends the phone's notifications (an agent blocked, failed,
or done after 2 min of work) through Apple once the person put their APNs key
here (`fireflies phone apns`) and the phone registered; `fireflies phone
status` says what is missing. Pairing, unpairing and the key are the person's
decisions: never run `pair`, `serve`, `unpair` or `phone apns` unasked. A mod's `exec("fireflies", …)` runs this app's own CLI.

## What you can and can't do

You can: rearrange and restyle the whole window (layouts), rebind any key,
write panels (mods) that list, filter and act on spaces, tabs, agents
and terminals, open dialogs, popups and floating blocks, show a live
terminal inside a block, run any app command, run programs (`exec`) and
fetch URLs, keep state per mod or shared between mods, animate natively.

You can't: use HTML, CSS, a web view, Node APIs or `setTimeout`
(`cx.timer`; `atob`, `btoa`, `URL`, `URLSearchParams`, `crypto`, `Buffer`,
`fetch`, `queueMicrotask` and UTF-8 `TextEncoder` / `TextDecoder` are there,
`structuredClone` isn't); draw
outside your block except through overlays; change how a terminal itself
draws text; read or change other mods' code at run time.

## What mods are written in

Mods use **gpui-kit** (its gpui-shell): JavaScript or TypeScript (below) that describes **GPUI**
elements, a native GPU UI (`div()`, flex, children,
`.on_click`). There's no DOM: the script describes, Rust draws. Background:
https://gpui-kit.com. The Fireflies app carries its own copy with additions
(`frames`, `loop`), so **the type files here are the truth**:
`gpui-kit.d.ts` for elements and `herdr.d.ts` for the app's data and
commands. They're rewritten on every start to match this version.

## Changing things safely

- Edits apply at once. If a file is invalid, the app keeps the last good
  version and writes why to `<name>.error` (`layout.error`, `keys.error`,
  `settings.error`, `programs.error`). Check after every edit.
- `fireflies check <mod folder>` loads a mod once and checks its initial
  description and eager native elements, including virtual lists and motion.
  It does not lay out the mod or run deferred rows, nested renders, or later
  async states. Never call a mod done without a passing check; also try it
  in the app.
- **Escape hatch:** `ctrl-alt-shift-escape` always works: it sets the shown
  layout and `keys.json` aside (`*.reset-<time>`) and goes back to the
  default `main` layout. Nothing can rebind it.

## Seeing the window

`fireflies shot [file.png]` saves the current window frame as a PNG
and prints its absolute path (default: `herdr-shot.png` in your current
folder). Use it when debugging mod UIs: inspect spacing, colors, terminal
images, overlays, popups and floats. It captures the app, not the desktop,
at the window’s physical pixel size, even when covered or minimized. No
screen-recording permission is needed. Fireflies must be running; before its
first frame or during GPU recovery it reports an error instead of a PNG.
`HERDR_APP_HOME` selects which running window to ask, as with `status`.

## The files

| File | What it decides | Applied |
|---|---|---|
| `layouts/<name>.json` | the window and its whole look: blocks, theme, fonts, backgrounds, pane frames; one file per layout (`main`, `terminals`, `win98`, any you add) | live |
| `keys.json` | what every key does | live |
| `settings.json` | the person: zoom, sounds, fonts for every layout, worktree directory | live |
| `mods/<name>/` | panels: small JavaScript programs | live (hot reload) |
| `programs.json` | how programs show (name, icon, tile), on top of the built-in table | live |
| `icons/` | the shipped program icons | written by Fireflies (put your own elsewhere) |
| `frame/` | the app's own screens (welcome, ...) | rewritten by Fireflies on every start: don't edit, it won't stick |
| `view.json` | this screen's selected space/tab/pane, zoom, settled tabs, recent spaces and seen attention | written by Fireflies |
| `shared.json`, `data/`, `seen.json`, `installed.json`, `window.json`, `windows.json` | mod state, bookkeeping, where the window was (size, maximized), mods' windows (spots, kept ones) | written by Fireflies |

Shared state is saved atomically in the background, with the latest change winning.
If `shared.json` is invalid, Fireflies logs a warning and keeps it as
`shared.json.corrupt-<time>` before starting empty.
`fireflies check` uses empty shared state in memory and leaves this file untouched.
Nocturne's GitHub window keeps what it last read of each repo (pull requests,
runs, jobs, project boards; the last 8 repos, under 768 KB, never tokens) in
`data/github/cache.json`: it shows that at once when opened (from the
keys, the palette, + new, another mod's `nocturne.github*` command, or back
from a pull request's review) and reads GitHub behind it, every time; the
bar says "updating…", then "updated 2m ago". Where it was left in each space
(its tab, each tab's selection and filter, for its folder) is kept in shared
`github.spaces` under the space's id, written as it changes: opened in that
space on the same folder (also after a restart), it comes back there; a space
with nothing kept opens on what the window kept last. While open it reads the shown
tab again every 3 s while a run, job or check moves and every minute when all
is still; closed, it reads nothing. A workflow run by hand, a re-run (`R`,
`A`, `e`) or a cancel (`X`) is read again after 1, 2, 3, 5 and 8 s, then
every 10 s, until GitHub shows it (2 minutes at most for a new run, 1 for a
re-run or cancel). Deleting the file only makes the next opening wait for GitHub.
The window picks the folder's repo from its git remotes, not gh's guess: gh's
default if set (`gh repo set-default`), else the remote the current branch
pushes to or tracks, else `origin`, else the others. In a fork, the header's
"fork of owner/name" (or `p`, `F` on every tab) switches to the parent and back.
`L` lists the links in the shown pull request or open card (j/k, enter opens
one); `tab` / `shift-tab` walk the panels; `?` lists every key.
On Actions, a finished job's log is split into its steps (`gh run view --job
<id> --log`, placed by the runner's markers and the steps' times) and each
`##[group]` is folded as on GitHub: a step's command shows as one title line
with its output under it. In the log, enter / space opens or folds the first
group from the top of the view, `z` every group of the step, and a click on
a title that one; line numbers count the folded lines, as GitHub's do.
On a phone the GitHub window is a sheet (`"forms": ["desktop", "phone"]`;
docs/touch-mods.md): the tabs as chips; pull requests, runs and a board's
cards as rows of 56; a tap goes one level in (a pull request's checks ·
files · review, a run's jobs, a job's steps, a step's log, a card), ‹ back
out, a hold opens the row's menu (the right-click menu's entries and the
row's keys), ⋯ the screen's own. A failing check unfolds to its failing
step's last lines (its run's jobs and log read on the window's tick);
"full log" opens that log on Actions, "re-run failed" asks first. A board's
columns are chips; a hold moves a card to another column (it lands on top).
Asks, menus, a comment, a draft or a value are sheets at the foot; a form
takes the whole sheet with review and send in the bar, its fields at a finger's
sizes (phone-forms.ts: 48 tall, text 14; toggles rows of 44; a list field's
list a sheet at the foot).
The window also lives in a normal pane, beside terminals: props `{slot,
folder, on?}` (`slot` unique: the pane finds itself and keeps its tab and
each tab's selection across restarts). In a pane it has no frame or ✕, esc
never closes it (q does), and narrower than 640 px only the shown tab says its
name. ctrl-t (or the header's ◧ / ⧉, `github.to-pane` / `github.to-window`)
moves the window into a pane beside the focused one, or a pane out to the
window, keeping its tab and selection; commands (`github.<name>`) go to the
window while one is open, else to the GitHub pane with the keyboard.
Its third tab, Projects (`3`, or `github.projects` in keys.json), is
a GitHub Projects board: the projects linked to the repo (and its parent, for
a fork) and its owner's, `p` to pick one, `v` its board views (their filter,
sort, column field and group-by swimlanes), `/` a filter in GitHub's syntax
(`assignee:@me label:bug status:Ready is:open repo:name -label:x no:assignee`,
field names like `priority:P1`, `sprint:@current`, `estimate:>2`, words).
`h j k l` move, space carries a card (`hjkl`, `enter` or space drops, `esc` puts
it back), `e` edits fields, `a` adds a draft, `i` makes a draft an issue,
`x` archives, `enter` docks the card's detail, `o` opens it on GitHub, `-`
folds a column, `z` a swimlane, `w` sets a column's limit; a right-click on a
card selects it and opens those actions as a menu at the pointer, `m` opens it
beside the selected card (under it, at its left edge; in the middle when the
card is scrolled out of sight). Edits show at once
and roll back if GitHub refuses them. GitHub's API keeps no column limits or
hidden columns, so limits and folds are Fireflies', per project, in shared state
`github.boards`. Reading needs gh's `read:project` scope and editing
`project` (`gh auth refresh -s project`); the tab says which is missing.
It also writes, always after a last step that shows the exact commands
(enter or `y` sends, esc goes back; nothing runs before it). `n` on Pull
requests (or its "+ new", a right-click on the list: the pressed pull
request's menu at the pointer, the palette's "GitHub:
new pull request…", `nocturne.github-pr` in keys.json) opens a new pull
request: base (the default branch) and head (the current branch) picked
from lists, title and body filled like `gh pr create --fill` (the body from
the repo's pull request template when it has one), draft, reviewers,
assignees, labels, milestone; beside it the commits and files it will hold.
A head that isn't on GitHub, or is ahead of it, gets a "push first" toggle
(`git push --set-upstream`). It runs `gh pr create` and selects the new
pull request. `O` on a branch in the git window's branches panel opens it on
that branch (the branch goes through shared `github.create`). `n`
on Actions (its "run workflow", a right-click: the pressed run's menu at the
pointer, "GitHub: run a workflow…",
`nocturne.github-run`) runs a workflow by hand: only workflows with a
`workflow_dispatch` trigger, a branch or tag, and the inputs that ref's file
declares (text, number, a list for `choice` and `environment`, a toggle for
`boolean`; defaults filled, required ones checked). It runs
`gh workflow run <file> --ref <ref> -f name=value…`, then waits for the run
(GitHub lists it a few seconds later) and selects it. Both forms take keys like every form (below): tab /
shift-tab walk the fields, then Review and Cancel; ← → change a choice
(base, head, a workflow, a ref, a choice input), space flips a toggle or
opens a list (typing filters it), enter reviews (cmd-enter from the body or
Cancel), esc cancels; in the last step Send has the keyboard, tab reaches
Back. With the window open, `github.new-pr` and
`github.run-workflow` do the same. On the Projects tab, `e`'s
field editor walks the item's fields with tab / shift-tab too.

Every form takes keys the same way: the GitHub window's, the git window's
commit message and confirms, Nocturne's prompt and confirm dialogs, the
sidebar's rename / delete space forms, the ask dialog, the
editor's find line, Add a machine and Send feedback. It opens on its first
field; tab / shift-tab go to the next / previous field or button, wrapping
at both ends (↑ ↓ too, outside a multi-line field), ctrl-tab /
ctrl-shift-tab the same from any text field, also out of a multi-line one
(whose tab indents) and, in the GitHub window's forms, from any stop (outside
a form they switch the window's tabs), and the focused one has
the accent ring; ← → step a choice and flip a toggle, typing on a list field
opens it filtered; enter submits from a one-line field, a choice or a toggle
and presses a focused button, cmd-enter (ctrl-enter off macOS) submits from
anywhere (enter is a new line in a multi-line field), esc cancels. Each
form's hint line names its keys.

**The Databases window** (`databases`: `nocturne.databases` (cmd-shift-b), the palette's
"Databases", the strip's git ▾; `mod.open {"name": "databases"}` in any
layout) speaks Postgres (psql), MySQL / MariaDB (mysql or mariadb), SQLite
(sqlite3) and libSQL (a local file through sqlite3, a remote one such as Turso
over its HTTP API), lazygit's way: [1] Connections (saved; sent by another
mod; found in the shown space's folder: a `DATABASE_URL`-like variable in its
`.env` files or its direnv environment, `*.db` / `*.sqlite*` files), [2]
Tables · Views · Schemas · Databases with row counts (estimates on Postgres and MySQL; MySQL has
Tables · Views · Databases, SQLite no Databases), [3] Structure · Indexes · Keys ·
Value (a key leads to its table; Value is the picked cell whole, JSON
pretty-printed), [0] the main view: Rows (a table's page of 200: `o` (or
`s`, or a click on its header) sorts by the column with an ORDER BY the
database runs, shown after the WHERE line as the statement has it; `/` a
WHERE line, `<` `>` pages) and a tab per query (an SQL
editor with tree-sitter colours over its result; ctrl-enter runs the
statement under the caret or the selection, ctrl-shift-enter all of them in
one session, esc cancels a run; the error is underlined where the client
places it), [4] Log. In nocturne its panels are lazygit's 1-bit frames; in a
plain layout (`main`, a person's own) they are cards on the canvas, with the
shared title bar in a window and none in a pane (the pane's header names it),
and its menus and dialogs are upstream's popovers. A table's cells are edited in the Rows grid and saved
only when the person says so: `c` (or a double click) turns the cursor's
cell into an input (enter keeps, esc drops, tab / shift-tab keep and edit the
next / previous cell, ctrl-n makes it NULL), `N` sets NULL, `u` undoes the
cell, `U` discards every change; a changed cell is yellow with its old value
on hover and in Value, its row has a pip in the gutter, the head counts the
changes, and they stay with their rows through pages, sorting and filtering.
`w` (cmd-s, ctrl-s) shows the statements a save runs (one transaction, one
UPDATE per row by its primary key, or SQLite's rowid, with the old values in
its WHERE and a check after each, so a row changed elsewhere stops the save
and nothing is written; Turso gets the values bound) and `y` runs them.
A view, a table without a key, a query's result and a read-only connection
aren't edited (the key says why). Leaving the table, reading it again or
closing with changes staged asks first (save, discard, stay). The gaps
between panels (and between a query's editor and its result) are dividers:
drag one, double-click it to put it back; `+` / `-` grow and shrink the
focused panel; the sizes are kept (one set for the window, one for panes).
Where a server connection is: the window asks the server with the tables
(`current_database()`, `current_user`): a Postgres connection that names no
database is in the server's default, `postgres`, and the head says so
("postgres (the server's default: none was named) as app"); a MySQL one
without a database lists every database's tables. [2]'s Databases tab (`b`
anywhere, or a click on the head's database) lists the server's databases
(Postgres: `pg_database` without templates and those that take no
connections; MySQL: its schemata without its own; `#` asks their sizes);
enter or a double click connects to one (a new client run with `-d`, the
password kept in memory, the tables read anew; staged cell edits ask first),
kept in a pinned connection's record (`database`; a cluster secret's
`databaseKey` is dropped so the pick stands) and for a sent one while the
window is open. An empty database says so in [2] instead of a bare 0: "postgres
has no tables · 3 other databases on this server: … · enter opens the list"
(one other: by name, enter connects to it), each one a click away; on MySQL
it adds that only the tables the user may use are listed. The head's first
mark after its title says whether it's connected, drawn by one function that
also draws the connection's pip in [1] and its pin's hover: a hollow dim pip
(not connected), the breathing pip (connecting, reading), green "connected ·
<database> as <user>" (the last client run answered: the window holds no
standing connection, so this is what connected means; its hover says since
when), red "not connected" with the reason in its hover (a run that couldn't
reach the server: psql's exit 2, MySQL's connect errors, a read past its
deadline), the lock when read only. The window checks again with one `select
1` when it gets the keyboard back after 30 s without an answer. A click on
the mark or `C` opens the connection's menu (read again, reconnect, the
server's databases, test, copy its address, disconnect). In a narrow pane
the words go and the mark stays.
`e` exports a table (whole, its page, its filtered rows)
or a result as CSV, JSON or SQL inserts to the clipboard or a file; ctrl-h is
the connection's history; `?` lists every key. Mouse and keyboard both reach
everything: a right click opens a menu at the pointer (flipped left or up
near the window's edges, never under the pointer) and `m` the same menu
under what the cursor is on (the grid's cell, a list's row, the main view's tabs for `T`; above it near the foot; in the middle in a narrow window) (a connection: connect / disconnect `x`, test, edit,
duplicate `D` (never its password), copy its address `y` (no secret), save,
remove; a table or view: rows, select, count, its name, copy, export, and
"Empty it…" / "Drop it…", which put the statement in a query tab and run it
through the ask; a schema, a structure row, a log line; a cell: change, NULL,
undo, its value, copy it or the selection, the row as TSV / JSON / CSV /
INSERT, filter by this value, sort; `O` (a right click on a header) a
column's: sort ↑ ↓ off, filter by it, hide `H`, show the hidden ones, wider
`}` / narrower `{` (or drag the header's right edge; a double click there
fits it), its name; a row number's; `T` (a right click on a tab) a tab's:
run, rename (a double click too), duplicate, close, close the others). Each
menu row shows the key that does the same. A query result sorts too (`o`,
a header's click): the rows that came back, sorted in the window and said
so. Columns hidden, moved (drag a header onto another) and resized are kept
per connection and table (shared `databases.columns`). A range: shift +
arrows, a drag across cells, the row numbers (click, shift-click, drag), `V`
the row, cmd-a all; `y` / cmd-c copy one cell's value or a range as TSV, esc
drops the range. A table's or column's name dragged onto a query's editor
goes in quoted at its caret; a table dropped on the Rows tab opens there;
query tabs and saved connections (`J` / `K` too) drag to another place; a
SQLite file dropped on the window opens as a connection (not saved), a
`.sql` file as a query tab (not run): nothing that writes starts from a
drop. `/` finds a table in [2] by its name: enter opens the cursor's match
and leaves the list filtered (↓ goes to the list without opening), enter there
opens the cursor's table, esc ends the find. A double click is enter everywhere
(a dialog closed by a click gives the keyboard back, a cell being edited is
kept when another panel takes it); a cut cell, a header, a
connection and a table say more on hover; the wheel scrolls (shift: a grid
sideways). Nothing runs on open. A statement that writes asks first (`y`);
DROP, TRUNCATE, ALTER … DROP and a DELETE or UPDATE without WHERE ask twice,
the second time by typing the object's name; a read-only connection (the
default for one found in a folder) refuses writes, and the client is told so
too. A missing client is named with what installs it (on nix psql comes with
`postgresql`: `libpq` alone has no psql) and a line to copy for this machine
(nix-darwin, brew or a nix profile), never installed; it is said before
anything is read for the connection (its row says "no psql", so does the new
connection form). The client is looked for in the shown space folder's direnv
environment first (only an `.envrc` direnv already allows: a project's flake
or devenv may bring its own psql; the window waits for it as a read, esc
skips it), then on the app's PATH, and runs with that PATH. Every read the
window runs (a secret, the folder's environment, the tables, a structure, a
page of rows, a test) shows in its panel what runs and for how long
("reading the tables… 4 s · esc stops it", a ■ stop chip); esc or the chip
stops it (the client is interrupted), a secret's read gives up after 20 s,
psql stops connecting after 10 s (`PGCONNECT_TIMEOUT` unless the environment
sets one; mysql `--connect-timeout=10`), and a port that takes the connection
but never answers (a port-forward whose pod is gone) is said so. The Log
names each client run: the program and its arguments (no secret is one),
where it came from, its exit. Postgres and MySQL list the server's row
estimate; an exact count is asked for (`#` on a table, its menu's "Count its
rows": it reads every row).
Passwords and tokens live in the system keychain (service
`fireflies.databases`, account the connection's id) or only in the window's
memory ("ask each time", found ones); they reach the client through its
environment or a 0600 file in the window's private temp folder, never a
command line, shared state, settings, the log or the history. It keeps
`data/databases/connections.json` (no secrets), `history/<id>.json` (a
password literal blanked) and `queries/<id>.json` (each tab's text). Where it
was left in each space (its connection, panel, open table and query tab; a
sent connection as its `databases.connect` request, never a secret) is kept in
shared `databases.spaces` under the space's id: a window opened in that space
(also after a restart) connects again and goes back there; a connection that
doesn't come up leaves the list shown with why. Commands
to the window: `databases.sql:<text>` (a query tab with that text),
`databases.run` / `databases.run-all`, `databases.table:<name>` (a table's
rows and structure, the cursor in [2] on its row), `databases.cancel`, `databases.stop` (what esc does to a
read going on), `databases.forward-start` / `databases.forward-anyway` /
`databases.forward-k8s` (the forward ask's enter, c and k), and any key's action by name
(`databases.export`, `databases.refresh`, `databases.save`…);
`databases.set:<text>` puts text in the edited cell's input, or with none
edited stages the cursor's cell as that text. Another mod hands it a connection,
never a secret: `nocturne.databases:{"kind": "postgres" | "mysql" | "sqlite"
| "libsql", "name"?, "host"?, "port"?, "database"?, "user"?, "path"?, "url"?,
"readonly"?, "from"?, "secret"?, "forward"?, "sslmode"?, "as"?: "pane" | "tab"}` (`from` is shown as where it
came from; the window asks for a password it needs), `databases.connect:{…}`
to an open window, or elsewhere `openOverlay({mod: "databases", kind:
"window", key: "databases", frame: "none", scrim: true, width: 0.88, height:
0.88, props: {connect}})`. `sslmode` is how a Postgres or MySQL connection
asks for TLS, in libpq's names: `"disable" | "allow" | "prefer" | "require" |
"verify-ca" | "verify-full"` (another value refuses the request:
`databases.connect: sslmode "…" isn't one of …`; a file's is left out).
Absent, the client's own default (psql's prefer). The Kubernetes mod's
port-forwards send `"disable"`: through a forward that closes the connection
on Postgres' TLS request, psql's prefer fails instead of going on in plain.
psql gets it in `-d`'s conninfo (`dbname='lantern' sslmode=disable`, shown in
the Log); MySQL's client `--ssl-mode=` (DISABLED, PREFERRED for allow and
prefer, REQUIRED, VERIFY_CA, VERIFY_IDENTITY); MariaDB's (its `mysql` too:
its `--version` tells them apart) `--skip-ssl` for disable, nothing for allow
and prefer, `--ssl --ssl-verify-server-cert` for the rest (its only flag that
insists on TLS, and it checks the certificate). The verify modes want a CA
the window doesn't set (`~/.postgresql/root.crt`, or a client's own option
file). The connection form's `ssl` toggle (Postgres, MySQL) is on by default
(no sslmode); off saves `disable`; a pasted URL's `?sslmode=require` (MySQL's
`ssl-mode=` / `sslMode=`), a found `DATABASE_URL`'s or direnv's `PGSSLMODE`
fill it, and another value than disable is kept through an edit and shown
beside the toggle (`sslmode=require`). It is listed under "sent here" in that window
until the person pins it. Pinned connections (saved: `P` or `s` on a sent or
found one, its menu's "Pin it", a click on the row's pin, or the new
connection form) are one list for the machine, `data/databases/connections.json`
(no secret in it): every Databases window and pane, in every space, after
every restart, lists them first under "pinned"; `P` (or the lit pin, the
menu's "Unpin it…") unpins one after asking. A change is made to the file as
it is then (another window may have changed it) and every open window reads it
again within a second (shared `databases.pinned` is the notice); `J` / `K` and
a drag order them.
A password in a Kubernetes secret: a Postgres or MySQL connection to a server
on this machine (`host` 127.0.0.1, localhost or ::1, as a port-forward is)
may name where a cluster keeps its password, never the password:
`"secret": {"from": "kubernetes", "context": "<kubeconfig context>",
"namespace": "<namespace>", "name": "<secret>", "key": "<the password's
key>", "userKey"?: "<the user name's key>", "databaseKey"?: "<the database's
key>", "kubectl"?: "kubectl" | "/abs/path/to/kubectl"}`. The window checks
the names (a namespace and a secret's name as Kubernetes allows them, keys of
`-._a-zA-Z0-9`, kubectl by that name only; a bad one refuses the request) and
at every connect runs the one read it builds itself, `kubectl
--context=<context> --namespace=<namespace> get secret <name>
--request-timeout=10s -o go-template=…` (each named key's base64 on a line),
decoded into its memory; a user or database read there fills `user` /
`database`. The password then goes the way every password goes (the client's
environment or a 0600 file), never an argument, shared state, props, the log,
the history or a file. The connection's row and head say where it came from
("password from secret lantern-db-auth · password (nightjar-dev/lantern),
read with kubectl"); a failed read (no access, the secret gone, kubectl
missing) or a password the server refuses says why and asks for it. Saved
(`s`), it keeps the secret's place and reads again at each connect; a
password typed in its form moves it to the keychain.
The port-forward it came from: a Postgres or MySQL connection to a server on
this machine may carry the forward's facts, nothing secret: `"forward":
{"context": "<kubeconfig context>", "namespace": "<namespace>", "target":
"pod/<name>" | "svc/<name>" | "deploy/<name>" | "sts/<name>", "remote":
<the target's port>, "local": <the connection's port>, "kubectl"?: "kubectl" |
"/abs/path/to/kubectl"}`. The window checks them as it checks a secret's names
(and `local` must be the connection's `port`; a bad one refuses the request).
Pinned (`P`), the connection keeps them with its secret's place. Connecting to
it looks at 127.0.0.1:<local> first; nothing there, the window asks, showing
the context, the namespace, the target and its port → localhost:<local> and the
command, and only when told starts the forward the way the Kubernetes mod
starts its own: `fireflies run --bg --no-parent --no-notify --json --label
k8s.forward=<{"context", "namespace", "target", "local", "remote", "db", "web":
null, "name"} as JSON, in that order> --label "nocturne.name=forward <name>
:<local>" -- <kubectl> --context <context> -n <namespace> port-forward
<target> <local>:<remote> --address 127.0.0.1` (`name` is the target without
its kind). It is a terminal of its own: the Kubernetes window lists it on its
shelf and stops it, and it stays up when the Databases window closes. The
window waits for the port (kubectl's own words when it fails), then connects;
a pod that's gone is said, with the Kubernetes window offered to pick it
again; a port another program holds is said, with another local port offered.
The keychain is macOS's; elsewhere a typed password is asked each time.
On a phone (the iOS app, `"forms": ["desktop", "phone"]`) the same window is a
sheet for a finger (phone.ts): the head names the shown table (or query, or
connection) over the connection, its state and its k8s forward; the chips
are the panels (connections, tables, rows, query, structure, log), a
panel's tabs chips under them (tables / views / schemas / databases,
columns / indexes / keys / value). The rows are cards, a column per line,
the filter (`where … ✕`), `+ filter` and `sort ▾` as chips over them, the
pager after them; a tap opens the row as a form, a tap on a value changes it
(a sheet: the value, NULL, keep), staged until save in the bar (the review
first, as on the desktop). The WHERE line and run (rows), or the query's
editor with run and run all (query), sit in the bar; + connection and the
find in theirs. A hold on a row or a value opens the desktop's own menu for
it at the foot (a pinned connection's adds move up and down); ⋯ the
window's (read again, the connection's menu, the server's databases,
history, new query tab, save, discard, the tab's menu). The ask, the
password, a rename, the review, the port-forward's ask and the connection
and export forms are sheets at the foot. Turned sideways, the rows are the
desktop's grid. Every key's place is phone-acts.ts.

**Window mods in panes.** Git, GitHub, the script runner, the processes deck and Databases open as
their floating window or as a normal pane that stays beside terminals and
editors: `nocturne.git:pane` (beside the focused pane), `:tab` (a tab of its
own), `:window`, or `nocturne.git:{"as": "pane", "folder"?: "/abs", "on"?:
"vps"}`; the same for `nocturne.github`, `nocturne.scripts`, `nocturne.procs` and `nocturne.databases` (bare, each
toggles its window as before). "+ new" has Git, GitHub, Scripts, Processes and Databases tiles
(beside or a tab, as its landing switch says), the palette "Git in a pane" and
the like. Anywhere, without Nocturne: `pane.split {direction: "auto", mod:
"git", props: {slot, folder, on?}}` (`slot` a unique word). ctrl-t in one (or
its header's ◧ / ⧉) moves it between the window and a pane with its state.
A mod of your own that opens as a window can do the same: a window has
`props().overlay`, a pane doesn't; in a pane no frame, no close ✕, esc never closes it, the size
is the pane's; a pane's props carry a unique `slot` to find itself in
`panes()` and key its `localStorage`.

Nocturne's git window (`mods/git`, cmd-g, `nocturne.git`; the old
`nocturne.lazygit` does the same) is lazygit in Nocturne's look and runs
the real git CLI, on the space's machine too: 1 Status, 2 Files / Review /
Worktrees, 3 Local branches / Remotes / Tags, 4 Commits (with the lane
graph) / Reflog, 5 Stash, the main view, the command log, the options bar.
In a layout without nocturne's dither (main, herdr-app's default) it draws
the plain look (docs/plain-look.md): its panels are cards on the canvas, the
window a popover with the shared title bar (none in a pane: the pane's header
names it), tabs as a segmented control, menus and dialogs as popovers. A read
git refuses (a corrupt repo, a ref that isn't one) says why on the options
bar, where it used to read as an empty list; an action git refuses opens the
error popup as before. It reads and acts on the mod's Effect runtime
(docs/effect-mods.md): closing the window stops every read, action, watch and
timer it started.
On a phone (the iOS app, `"forms": ["desktop", "phone"]`) the same window is a
sheet for a finger: the branch with ahead and behind, the tabs as chips
(changes, log, branches, stash, tags, remotes, worktrees, review, reflog,
status), Staged and Changes in rows of 56 px (swipe right: stage; left:
discard, which asks; on Staged, left unstages; tap: the file's diff with
stage / discard in the bar), the commit message and commit / amend (or push
what's ahead) at the foot. A hold on a row opens its menu (every key of that
row's list), ⋯ in the head the window's own (push, pull, undo, the diff's
options); menus, confirms and prompts are sheets at the foot.
It opens with the keyboard in Files (a move between window and pane, and a
pane's restart, bring back what that copy showed). In the Files tree a range
(`v`) over every file of a folder highlights the folder's row too.
Its keys are lazygit's defaults (`?` lists them in the window; `+` / `_`
widen the focused panel: half gives Commits a wide graph column, then full).
History comes in pages, as in lazygit: Commits (and a branch's commits)
read 300 at a time, the branch log in the main view 200; when the end of a
cut history comes into view the next page is read below it.
Review (`nocturne.diff`, the git button's ▾ > Diff) is what diff was:
uncommitted / the branch since its base / a PR's `gh pr diff`, reviewed marks
(space, `a`) and hidden tests / config / assets / docs (ctrl-b). Open it in a
pane or tab yourself with `pane.split` / `tab.new {mod: "git", props:
{folder, on?, review?, scope?: "work" | "branch", pr?, repo?, base?}}`
(`base`: the branch "branch" reviews against, in place of the repo's main;
the orchestra desk's `d` gives its integrate). A
`diff` pane or window (old saved tabs) hands over to it.
The whole window also lives in a normal pane, beside terminals: props
`{slot, folder, on?}` (`slot` unique, so the pane finds itself and keeps what
it shows across restarts; `folder` fixed when it opens). In a pane it has no
frame or ✕ (the pane's header closes it), esc never closes it (q does), and
narrower than 640 px its panels stack in one column. ctrl-t (or the header's
◧ / ⧉, `git.to-pane` / `git.to-window`) moves the window into a pane beside
the focused one, or a pane out to the window, keeping its panel, tabs, mode
and selection. Commands (`git.<action>`) go to the window while one is open,
else to the git pane with the keyboard.
In the window, ctrl-p (or the ⧉ in the main view's title, a right-click menu,
the palette's "Git: open the diff as a pane") opens what the main view shows
as a pane beside the focused pane, ctrl-shift-p in a new tab, and closes the
window. That pane is `git` with props `{folder, on?, paneId, show}`,
`show` one of `{kind: "file", path}` (the working diff), `{kind: "commit",
hash, path?}`, `{kind: "stash", ref, path?}`, `{kind: "range", a, b}`,
`{kind: "log", ref}` (a branch's, remote branch's or tag's log: what the main
view shows for the Branches panel, lazygit's `git log --graph` on the lane graph),
`{kind: "review", scope, pr?, repo?, path?, base?}`; it refreshes on changes and its
q / esc close it. keys.json can bind any of the window's actions as
`git.<action>` (`open-pane`, `screen-next`, `panel-commits`…).
Worktrees (the Files panel's third tab; `nocturne.worktrees`, the git
button's ▾ > Worktrees, "+ new" > New / Open worktree…) is what the
worktree dialog and the worktrees pane were: the repo's checkouts, the main
one first, with the spaces showing each and the agents working in it. `space`
goes to its space (or opens one), `enter` turns the window to it, `n` checks
out a branch (an existing one, or a new one from HEAD; `w` on a branch,
remote branch, tag or commit does it from there) in
`~/.herdr/worktrees/<repo>/<branch>` on the repo's machine and opens it as a
space, `d` removes it after a confirm that says what goes (uncommitted
files, submodules, commits pushed nowhere, the spaces it closes and agents
it ends; `b` takes the branch too), `o` opens it in a files pane, the
editor, a tab or the file manager, `R` renames its branch, `M` / `U` / `A`
pick the merged, unused or all ones for one `d`, `X` prunes ones whose
folder is gone. Open it yourself with props `{folder, on?, worktrees:
{action: "new" | "open" | "remove", space?, branch?, tab?, argv?}}`: "new"
with a `branch` makes it at once and opens its space with that first `tab` /
`argv`; "remove" asks to remove the space's worktree. The `worktree` mod and
a saved worktrees pane hand over to it.

## The model: spaces, tabs, terminals

Every layout shows the same world; a layout may show less, never a
different one. Each machine keeps its spaces, tabs and splits in its core's
`herdr-app` document. Connected screens share that layout and live terminals,
not their focus, zoom or attention. Use commands to change structure; there
is no `spaces.json`. On simultaneous edits the newest accepted document wins
(no merging); structural commands fail while that machine's layout is unavailable.
Mod pane props are stored as given, never machine-qualified. Space order is local
machine first, then machines by name; `space.move` stays inside its machine's block.
In the expanded Spaces sidebar, drag a space to reorder it within its machine;
the highlighted line shows where it will land.

- A **space** is a place to work, on one machine: this one, or another
  from `fireflies machine ls` (`spaces()[i].machine`). Fireflies leaves out machines
  added with `--temp` (an agent's short-lived sandbox): no spaces, not in
  `machines()`, and mods listing machines skip `temporary`. Names work as in Fireflies:
  a space nobody named is called after where its first terminal is now
  (its repo, else its folder, `~` at home) and follows it; once named
  (`space.rename`), the name stays; renaming to "" goes back.
  `spaces()[i].named` says which. Where a space is now is its terminals'
  live folders (`panes()[i].cwd`), not the folder it was made in: new
  tabs start where its focused pane is, and the default mods take a
  space's repo from its first terminal. A space made with a `folder`, or
  given one later (`space.folder`; right-click a space > Change folder…),
  is attached to it (`spaces()[i].attached`): the default mods and
  Nocturne's GitHub, git window, git button and worktrees take its repo from
  that folder instead (a space attached to home still goes by its terminals).
  In the sidebars, spaces stay top level; only a space on a linked git
  worktree is indented under its repo's main-checkout space. Right-click a
  space > New worktree… (or `w` on it in the sidebar) checks out a branch in
  its own folder as such a space, from the git window's Worktrees tab.
  If starting in an inherited folder fails, new spaces, tabs and splits retry in
  that machine's home. Explicit invalid folders still fail.
  Nocturne makes spaces folder first: the sidebar's "+ new" (or `n` in the
  sidebar, "+ new" > New space, the palette's New space, cmd-shift-n
  `nocturne.space-new`)
  opens a folder list hanging under it (centered from a global key; under the
  chip or row the sidebar's cursor is on from its keys): the focused
  pane's folder (its checkout's top), the spaces' folders, the git checkouts
  and worktrees beside them, then folders spaces were made in before (shared
  `nocturne.recent-folders`, newest first, 20). Typing filters it by name,
  then path; a field starting with `~` or `/` lists that folder's subfolders
  (git ones marked) and tab puts the row's path in the field, stepping inside;
  shift-tab goes one folder up. Enter makes the space there, unnamed so it's
  called after its folder; cmd-enter asks for a name first. "browse…" is the
  system's folder browser. The last row, "no folder" (↑ from the top), makes
  a space in ~ that belongs to no project (attached to home: its repo goes by
  its terminals). Change folder… (and `f` on a space) opens the same list to
  attach the space elsewhere; there "no folder" detaches it. The dock is
  never attached (asked anyway, the list doesn't open), and "no folder"
  makes an ordinary space, not the dock.
- A **tab** is a piece of work in a space: its terminals and how they're
  split right and down. One nobody named is called by its place (1, 2,
  ...), as in Fireflies; `tab.rename` names it ("fix login"). A space
  has one or more; closing the last one closes the space (it stays in
  `recent`).
- A tab can be **settled** (`tab.settle`): put away on this screen, still running;
  `settled` on each tab. The shipped layouts don't use it (they list every
  tab); a mod that does can hide or fold settled tabs. Showing one, or an
  agent in it needing the user, brings it back.
- A **pane** is a terminal on screen, or a **mod** beside them (a markdown
  viewer, a board, a git panel): `pane.split {direction, mod, props}`. A
  mod pane splits, zooms, closes and gets a header like any pane, keeps
  the keyboard when clicked, and is saved with its tab; its `props` tell
  it what to show (a file, a folder). `pane.split {direction, mod, props, park: true}`
  makes it a chip in the tab's parked row from the start, never laid out in the tab (the
  other panes don't move): its mod runs out of sight (native views load, hidden), and
  unparking the chip (a click, `pane.unpark`) sends the mod `unpark` from `nextCommand()`
  instead of placing it (picture in picture's chip opens its window again). Closing a terminal pane ends its
  terminal, and a program exiting closes its pane, even if Fireflies was closed.
  Terminal panes are kept by their machine's core (`keep: true`). A lost
  terminal (core crash, reboot, logout) gets a shell in its last folder,
  with the same address; its original command is never run again. Splits,
  mod panes and parked panes stay. An exited or killed terminal is closed, not restarted.
  Focus, zoom, recent spaces, settled tabs and seen attention stay on this screen.
- Every terminal is a core terminal. Fireflies labels the ones it starts with
  `herdr.space=<id>` and `herdr.tab=<id>`. **A terminal with those
  labels shows up there**, even one you start yourself:
  `fireflies run --keep --label herdr.space=<id> --label herdr.tab=<id> -- claude`.
  Labels use ids local to that machine; remote ids shown by the app have a
  `<machine>/` prefix (strip it when writing labels on that machine). Adoption
  also enables core keep; `terminal.park` removes the pane and disables keep.
  When a core change is needed, `terminal.keep` / `terminal.park` acknowledge
  with `pending: true`, then apply after the machine replies; failures show a toast.
  Normal quit waits for pending terminal changes and layout writes; remote waits are bounded.
  An id Fireflies doesn't know becomes a new space or tab (unnamed: Fireflies' names).
  Terminals without the labels (another app's) stay out of Fireflies'
  screens, and so do other machines' terminals, unless Fireflies started them
  for a space on that machine.
- **Agents** are terminals whose program reports a status (OSC 7501):
  `working`, `blocked`, `idle`, or `done` = finished while the user wasn't
  looking (it becomes `idle` once they look). A space's and a tab's
  status is the most urgent of its agents: blocked > done > working > idle.
- **Sub-agents** are terminals an agent started with `fireflies run`: the core
  records the starter as `parent` (see `terminals()`). Parent addresses use
  the app's machine names, or a bare ID for this computer, when they can be
  mapped; otherwise they stay as the core reported them. They belong to their
  parent's tab without a pane; the `agents` mod shows them,
  `terminal.peek` opens one, `terminal.keep` gives one a pane.
  When the shown space is on another machine, the peek's Keep button uses the
  nearest ancestor's space on the terminal's machine, or the first space there
  if no ancestor has a pane there. Keep is hidden if that machine has no space.
- **Agents graph** (the `agent-graph` mod, the tab strip's "agents" or "+ new"):
  what a Claude Code session spawned (subagents, workflow runs, their phases)
  as a graph from its files under ~/.claude; a click on a node shows its
  steps below, a right-click (or `m`) its menu, `?` every key (main.ts).
  On a phone (`phone()`, agent-graph/phone.ts; docs/touch-mods.md) it is a
  sheet: the session in the head (⋯: the session's own steps, the next
  working agent, every agent's share, the terminal, zoom in / out / fit), the
  sessions as chips, every agent's totals in a line (a tap: each agent's
  share), the graph fitted to the width (75% at the least, a finger drags
  it); a tap on a node opens its steps or its run's agents as a sheet (‹ back,
  follow / terminal / ask, a run's fold in the bar), a hold its menu at the
  foot. agent-graph/phone-acts.ts places every key of `?`;
  scripts/agent-graph-touch.test.ts walks them.
- **Scripts** (Nocturne's script runner, the `scripts` mod): the
  tab strip's ▶ (its deck hangs under it, like "+ new"'s menu; a second click
  closes either, and it stays closed; the button is lit while its view is open;
  cmd-shift-r, `nocturne.scripts`, opens the deck centered or closes it;
  `nocturne.scripts-again` runs the folder's last script again) lists what the space's folder
  (else the focused pane's) can run: package.json scripts (bun / pnpm / yarn /
  npm by lockfile), just recipes, make targets, cargo, deno tasks, pyproject
  scripts (uv / poetry / pdm), Taskfile, mise tasks, composer scripts, go, and
  executables in `scripts/` and `bin/`. The list has the keyboard: up/down or
  j/k, enter runs, shift-enter runs and floats it, `/` filters (esc clears, esc
  leaves the filter, esc closes), g / G the ends, pgup / pgdn a page, tab /
  shift-tab the next group; on a run `w` watches, `x` removes an ended one and stops a running one, `R` runs it again (ending a running one, `x` or `R`, asks: the same key again within 3 s does it);
  an ended run's output scrolls with j/k and g/G; `q` closes, `?` lists the keys.
  The deck also lives in a normal pane (props `{slot, folder, on?}`): there it
  stays open when a script runs, esc never closes it (q does), and its list
  takes the pane's height; ctrl-t (or the head's ◧ / ⧉, `scripts.to-pane` /
  `scripts.to-window`) moves it into a pane beside the focused one or back
  over the tab, with its filter and cursor. A flake gets `nix flake check` / `update`
  at once and its outputs from `nix flake show --json` (in the background,
  cached): packages (`nix build .#x`), apps (`nix run`), devShells (`nix develop`),
  checks, and build / switch for darwin (Mac), nixos (Linux) and home-manager
  configurations, this machine's (its LocalHostName / hostname) first. A switch
  that needs root shows a lock: it builds as you first (a flake evaluated as root
  fails git's ownership check), then activates the built system through `sudo` in
  the run's own terminal (in your desktop session, so macOS credits Herdr Core's
  permissions). When sudo asks, a small window shows its prompt over that
  terminal ("switch homelab · password"): type the password there; it closes once
  sudo takes it, stays for "Sorry, try again.", and its cancel (or ctrl-c) ends the
  run as "cancelled". A run you already float keeps its float (type there); with Touch ID
  for sudo, its own dialog asks, and a cached sudo doesn't ask. If nix-darwin still says "permission denied when trying to
  update apps", the core lacks App Management (it runs the terminals, not
  Fireflies): the toast and output say so, with a button that opens System Settings >
  Privacy & Security > App Management and shows
  `~/.local/share/herdr-core/active/Herdr Core.app` (or fireflies-core's binary) in Finder; if it's on already,
  remove it and add it again. A picked script runs in a pane-less
  terminal (`fireflies run --bg --no-parent`), one dithered cell per run beside ▶; the deck watches (floats it),
  restarts, stops and removes runs (the cursor's and the hovered row show them as framed chips with their keys: watch, again and, set apart, remove or stop; they take the runner's badge's place, the status and time keep their columns; a right-click on a run opens the same actions as a menu at the pointer, `m` under the cursor's run), and shows an ended run's output; a failure
  toasts. A run is any terminal labeled `nocturne.script=<id>` (with
  `nocturne.script.name`, `.runner`, `.cmd`, `.folder`), so a script you start
  that way shows there too: `fireflies run --bg --no-parent --cwd ~/app --label
  nocturne.script=dev --label nocturne.script.name=dev -- "bun run dev"`.
  On a phone (`phone()`, scripts/phone.ts; docs/touch-mods.md) the same deck
  is a sheet: the head names the folder; the runs first (a pip in their
  state's tone, runner and state, how long): a tap watches one (an ended
  one's output in the sheet, scrolled to its end, ‹ back, run it again in
  the bar), a hold opens its menu (watch, again, stop or remove); then the
  scripts by manifest: a tap picks one, a hold runs it or runs and watches
  it; the filter and run / run and watch the picked script in the bar.
  Stopping a running one, or running it again, asks in a sheet at the foot.
  scripts/phone-acts.ts places every key of `?`; scripts/scripts-touch.test.ts
  walks them. A switch's password bar stays the desktop's.
- **Processes and ports** (Nocturne's manager, the `procs` mod): the
  tab strip's tree mark beside ▶, with `:n` in teal when processes in this
  app's terminals listen on n TCP ports. A click hangs the deck under it (a
  second closes it); cmd-shift-o, `nocturne.procs`, opens it centered or
  closes it, `nocturne.ports` on its ports tab (no key by default). This
  machine only.
  Its top, always in view over the lists: CPU, memory (its line in the
  pressure's colour, WARN / CRIT beside its name), network (in as a line
  with a dithered fill, out dotted) and disk (MB/s) as small line graphs of
  the last 90 s with their numbers now, four across (two by two in a deck
  too narrow for four), read every second while the deck is open, never two
  at once and never while it's closed; the pointer on a graph puts its whole
  reading in the foot (the GPU's percent among the CPU's, how full the disk
  is among the disk's); a source the machine lacks says none.
  Two tabs (tab / shift-tab, 1 2):
  processes, a tree of space › tab › terminal › the terminal's process and all
  it started (terminals without a pane under "no pane"; `a` switches to every
  process of yours, rooted where the parent isn't yours), each row name,
  arguments, its listening ports, cpu, memory, uptime and pid, the selected
  one opening a block set apart by air, a ground and a dithered rule: its
  whole command line, pid / parent with show, copy, end and end tree
  buttons, and its own cpu / memory graphs; ports, the
  TCP ports your processes listen on (this app's first, with their tab and
  terminal), where enter / `o` opens `http://localhost:<port>` as a new tab in
  the focused tab's web pane (`browser.open`) or a web pane beside the
  focused one (`app.open_url`), `c` copies that address. Keys: j/k ↑↓, g/G, pgup/pgdn,
  h/l ←→ fold or step out / in, space folds, enter shows a process's terminal
  pane (a group folds), `x` ends the process (`X` with everything under it):
  it asks in the deck, sends TERM, and two seconds on names what still runs,
  where `K` sends KILL; `c` copies a process's command line, `/` finds, `r`
  reads again, `?` lists the keys, `q`/esc close. The app itself, the core,
  its holders, launchd and other users' processes carry a shield and can't be
  ended there. It reads `ps` and `lsof` every 2 s while open. Every key has
  its pointer twin: the wheel scrolls the processes and the ports (the cursor
  stays put; a key brings it back), and a long command in the detail block
  first; a click selects a row, a double click does what enter does, a fold
  arrow folds on a click, a long list's scrollbar drags, the tabs and the
  scope switch on a click, the foot's keys are buttons, and a port row shows
  open ↗ / copy / end while selected or hovered. A right-click on a row (or
  `m` on the selected one) opens its menu at the pointer (under the row by
  key, upward near the deck's foot), each entry with its key, which works
  without the menu too: a process: go to its terminal (enter), open its
  folder in a files pane (`f`, lsof's cwd, `files.open`), copy pid (`p`),
  copy command line (`c`), fold its children (space), end (`x`), force end
  (`K`, KILL) and end the tree under it (`X`); a terminal, tab or space: go
  to it (enter / `t`: `pane.focus`, `tab.select`, `space.select`), its
  folder, fold, end what runs in it (`x`: what the shell started, or the
  program a terminal runs directly, with what's under it); a port: open in
  a web pane (enter), open in Databases (`d`: a postgres / mysql / libsql
  port, only when the Databases mod is installed in `mods/databases`;
  `nocturne.databases:{kind, name, host, port, from}` in the nocturne layout,
  else the Databases window with `props.connect`), copy the port (`p`) and
  the address (`c`), go to its terminal (`t`), end its process (`x`). Every
  end asks under the row first, as `x` does; j/k, enter, an entry's key, esc
  / `m`, a click outside or a second right-click drive and close it.
  The column heads sort (a click; again: the other way; the sorting one lit
  with its arrow; `s` steps through the columns and back to the tree's own
  order, `S` turns it, the foot's `s` button shows what sorts): processes by
  name, cpu, mem, up and pid, the siblings at each level (a terminal, tab or
  space by what's under it: cpu and memory summed, the longest uptime, the
  lowest pid), with FLAT (`v`) beside the name while a number sorts: every
  process in one list, each with its terminal's badge; ports by port, process and where. The sort is kept
  across the deck's opens (shared `procs.sort`). In a pane (`nocturne.procs:pane`,
  "+ new"'s Processes, the palette "Processes in a pane", ctrl-t or the head's
  ◧ / ⧉ to move) it has no frame, its lists take the pane's height, a narrow
  pane drops the UP and then the PID column, esc never closes it and `q`
  closes its pane; going to a terminal or opening a port leaves it open. A
  pane keeps its tab, cursors, find and scope by its slot.
  On a phone (`phone()`, procs/phone.ts; docs/touch-mods.md) the same deck
  is a sheet: the head names whose processes (fireflies, or all of yours)
  with ⋯ for the deck's own (whose, sort by each column, tree or flat, read
  again), the readings as one line under it (a tap: every reading in full),
  the chips processes · ports, rows of 56 by depth (a tap folds a space or a
  tab, opens a port of the ports chip as enter does, else picks the row: a
  process shows its whole command, pid, parent and uptime under it), a hold
  opens the row's menu at the foot (the right-click one, without keys; a
  port's has "open over https" too), and the bar holds the find field and the
  picked row's acts (end… and its terminal; a port's copy, end… and open ↗).
  Ending asks in a sheet at the foot. procs/phone-acts.ts places every key
  of `?`; scripts/procs-touch.test.ts walks them.
- **Notifications** (Nocturne's, the `notifications` mod): one place
  for everything agents need from the person, from every agent, space and
  machine. The bell at the right of Nocturne's tab strip, before "+ new" (a 9 px pixel bell,
  muted like the strip's tools when nothing waits) counts what waits: the
  bell turns pink beside a pink chip for permissions and questions; agents
  that need a look turn it yellow, with a dim `+n` and sizes its own block (`layout.resize`) to fit (props `end`:
  the room after it, 8 px unless a block follows); a click on it opens the
  overview hanging under the bell like the scripts deck under ▶ (as wide as
  the window allows, up to 880; with a request as tall as the room below the
  strip, up to 900, with nothing waiting only as tall as its note); cmd-shift-a
  (`notifications.open`: a key, the palette, the strip's enter on the
  bell) opens it centered, as cmd-shift-r the deck (up to 85% of the window's
  height). Either closes it again; the bell is lit while it's open. A toast's
  click opens it centered on that agent's request. The overview lists Permissions, Questions and, when there are any, Needs a look (an
  error, or waiting for input that is neither), each with the agent, its
  space / tab and how long it has waited. Finished agents aren't listed: the
  sidebar and Fireflies' toast tell about them.
  A permission shows the exact tool call and the options its terminal lists;
  answer with one (↑↓ enter, or its number), or with "yes, but…" / "no, but…"
  (tab / shift-tab): a line sent with the answer as the agent's next
  instruction. A question block opens a dialog like Claude Code's
  AskUserQuestion (j/k or ↑↓, enter / space, typed "other" answers, tab /
  shift-tab between questions and the review's submit / back, wrapping,
  a review that submits all of them, cmd-enter from anywhere, esc or q
  closes it: q only while no typed answer has the keyboard). Answers go
  into the agent's terminal as keys, the way a person answers there, and the
  screen is read again before every key: a request that changed or went away
  is refused ("Not sent"), never answered blindly; each key waits for the
  dialog itself to change (not the rest of a busy screen), and when a step
  doesn't take (the note line didn't open, the note didn't arrive) it says
  so in place of the answer. Fireflies' "needs you" toast
  says what the agent asks and opens it here. p peeks, g goes to the agent;
  x puts an error away; a right-click on a request opens a menu of those
  actions at the pointer (its options, but…, peek, go to, put away), `m`
  the same menu under the selected request; ? lists the overview's keys (the key bar's last item). The overview and the question dialog also take
  `notifications.<key>` commands for keys.json: `next`, `prev`, `up`,
  `down`, `enter`, `space`, `tab`, `back`, `yes-but`, `no-but`, `peek`,
  `goto`, `put-away`, `menu`, `close`, `keys` (its ? overview), `1`…`9`. Claude Code's exact requests and its
  questions come from its PermissionRequest hook, which only records them and
  never answers (it prints nothing; outside a core's terminal it does
  nothing). Turn it on in `~/.claude/settings.json` (on each machine its
  agents run on; elsewhere, copy the script there):
  ```json
  { "hooks": { "PermissionRequest": [ { "hooks": [ { "type": "command",
    "command": "~/.config/fireflies/app/mods/notifications/bin/claude-hook", "timeout": 5 } ] } ] } }
  ```
  It writes `${XDG_STATE_HOME:-~/.local/state}/fireflies/notify/<terminal>.claude.json`
  (Herdr's copy of the hook wrote `.../herdr-app/notify/`; the app reads both).
  Without it, and for other agents (Codex, pi, opencode, ...), a request shows
  the core's words for it and the end of the agent's screen, with peek and
  go to; an agent family gets exact answers by an adapter in the mod's
  `model.ts` (`describe` the request from its screen, `step` the keys).
  On a phone (`phone()`, notifications/phone.ts; docs/touch-mods.md) the
  overview is a sheet: "waiting on you" over what waits, ⋯ reads again, the
  chips all · permissions · questions · needs a look, the requests as rows of
  56 by group; a tap opens one in full (‹ back to the list, ⋯ its menu) with
  its answers in the bar: a button per option, then yes, but… / no, but…
  (the line typed in the bar); a question block's answer… opens the
  question dialog, also a sheet (the questions and the review as chips, the
  options as rows, "other" typed in the bar, submit there, ‹ back to the
  request). A hold opens a request's menu at the foot, a swipe left puts an
  error away. No bell runs there, so the overview runs the engine while it is
  open. notifications/phone-acts.ts places every key and command;
  scripts/notifications-touch.test.ts walks them.
  Ctrl-click (Cmd-click on macOS) a live terminal address in terminal text to
  peek at it. Bare addresses refer to the machine of the terminal showing them;
  use `machine/address` for another machine. Names and non-live addresses aren't links.
- **The orchestra desk** (the `orchestra` mod): a window over the batch
  an orchestrator runs (an agent that briefs other agents, the fireflies,
  each in a git worktree, and merges and ships their work). Open it with
  `mod.open {"name": "orchestra"}` (again: it closes). Six panels:
  [1] needs you (a blocked firefly's prompt first, then what the log asks
  of Developer, each with its keys), [2] the fireflies by repository (state,
  branch, ahead / behind the integration branch, a track of stages brief →
  work → report → merge → bar → ship, what it waits for in the colour of
  whose move it is: yours, the orchestrator's (accent), a build slot's
  (yellow), a firefly's (purple)), [3] the batch log, newest first, [4] the
  selected firefly (its report, brief, diff against the integration
  branch, screen, its part of the log), [5] each integration branch's test
  bar (a cell per test), the merges in it or held by a red one, the ship
  gate, [6] the disks (free space, a tick at the floor) and the build
  slots. Keys: j k / ↓ ↑, g G, tab / shift-tab between [1] [2] [3], 1-9 the
  nth thing that needs you; enter (a firefly: its tab; a blocked prompt:
  the notifications overview on it; an ask's file: open it), r b d s l
  [4]'s tabs, o what [4] shows in its mod (the report in markdown, the brief
  in the editor, the diff in git's review against the integration branch,
  the screen in a peek), p peek, v its shots in preview, f a follow-up
  typed to it; y yes, n not now, c copy the command, x done; ] [ another
  orchestrator's batch, R read again, ? keys, q esc close.
  It never merges, pushes or ships. Its writes: y / n append
  `{"ev":"answer","id","by":"Developer","yes"}` to the batch log and send
  `Developer: yes to <id> (<title>)` (or `not now to`) to the
  orchestrator's terminal; x appends `done` and says `Developer: done with
  <id> (<title>)`; f sends the line to the firefly and appends a `send`;
  enter on a blocked prompt writes shared `notifications.open` `{terminal,
  at}` and runs `notifications.open`, as Fireflies' needs-you toast does
  (without the notifications mod: the firefly's tab).
  What it reads, three tiers, each useful without the next:
  - 0, the core and git alone: every agent whose folder is a linked
    worktree is a firefly, grouped by its repository (the common git dir's
    folder); its branch, ahead / behind `integrate` where that branch
    exists (else the default branch); `df -kP` for the disks.
  - 1, labels: `orchestra.by=<orchestrator's terminal>` and
    `orchestra.brief=<path>` on each firefly, `orchestra.log=<path>` on
    the orchestrator. A terminal named by an `orchestra.by` or carrying
    `orchestra.log` is an orchestrator; the desk shows the one given as
    props `{terminal}`, else the focused terminal when it is one, else the
    first.
  - 2, the batch log, one JSON object a line, appended and never
    rewritten, by `~/.config/fireflies/app/mods/orchestra/bin/orchestra`:
    `orchestra start [<log>]` (makes it, default `./batch-<date>.jsonl`,
    labels this terminal `orchestra.log`, remembers it for
    `$FF_TERMINAL_ID` or `$HC_TERMINAL_ID`), then `orchestra <event> key=value … key:=json …`
    a line each (`--log <file>`: another log; `spawn` with `terminal=`
    also labels that terminal `orchestra.by` and `orchestra.brief`). Every
    line gets `t` (`2026-12-17T09:23:41+0100`), `ev` and `from` (the
    terminal). The events and what each carries:
    `spawn {name, terminal, repo, worktree, branch, base, brief, item}`,
    `send {to, item, text}`, `report {name, item, line, file, shots, ok}`,
    `wait {name, for: "you" | "orchestrator" | "slot:<s>" | "firefly:<n>" | words, text?}`,
    `slot {slot, holder, queue: [names], why}`,
    `merge {name, item, repo, into, commit}`,
    `bar {repo, commit, state: "run" | "green" | "red", passed, failed: [tests], total?, log?}`
    (a running bar with `log` counts that file's `… ok` / `… FAILED` and
    bun's `(pass)` / `(fail)` lines), `ship {repo, what, commit}`,
    `ask {id, kind: "push" | "yours" | …, title, detail, cmd?, yes?: "the yes button's word", path?}`,
    `answer {id, by, yes?, choice?}`, `done {name}` (the batch is over for
    a firefly) or `done {id}` (an ask is settled). Paths may be written
    `~/…`. A line in another shape is counted in [3]'s foot and left out.
  For other mods: shared `orchestra.request` `{kind: "open" | "focus" |
  "answer", terminal?, name?, id?, yes?, at}` (`at`: ms now; acted on once,
  within 10 s), then `mod.open {"name": "orchestra"}` when no desk is open
  (shared `orchestra.window` `{id, beat, terminal}`, its `beat` older than
  10 s) or the command of the same name for an open one (`orchestra.open`:
  show that orchestrator's batch; `orchestra.focus`: select the firefly
  `name`; `orchestra.answer`: y or n on the ask `id`, `yes: false` for
  n); `orchestra.refresh` reads again. While open it keeps shared
  `orchestra.batch`: `{orchestrator: {address, name} | null, tier,
  fireflies: [{name, terminal, state, stage, mark, waits, text, repo,
  branch}], asks: [{id, kind, title, terminal, answered}], bars: [{repo,
  state, commit, passed, failed}], slots: [{slot, holder, queue}], ship:
  {state, text}, at}`. settings.json's `orchestra` section: `base` (the
  integration branch for all repositories), `stages` (the track's stages
  shown, e.g. `["brief","work","report","merge"]` for a team without a bar
  or a ship), `reports` (where a report is without the log: default
  `"{worktreeParent}/{name}-report.md"`), `disks` (`[{"mount": "/",
  "floor": 8, "name": "boot"}]`: floors in GB, a red gauge under twice
  the floor).
  On a phone (the iOS app, home's "orchestra") the same desk is one
  column in the order of whose move it is: needs you (a tap on a blocked
  prompt opens the notifications overview on it; on a log ask, its
  answers at the foot: yes, not now, copy, open, done, written and sent
  as above), the fireflies by repository (a tap opens one in full: its
  track and wait, the tabs as chips, a follow-up typed in the bar, its
  terminal; a hold its acts), each repository's bar and the ship gate,
  the disks and slots, the log's tail (a tap on a line opens its
  firefly); ⋯ reads again, steps batches, opens the log in the editor.
  It reads the log every 10 s while drawn, git and df every 30 s,
  settings once, and nothing while another screen covers it.
- **Links**: Ctrl-click (Cmd-click on macOS) a URL or OSC 8 hyperlink in a
  terminal, or click a link in a mod (`cx.open_url`, `Link` `href`, the update
  notes): an http(s) page opens in a new web pane (`browser`) split
  beside that terminal's pane (else the focused one; no pane: a tab of its own).
  Other schemes (mailto:, file:, ssh:, ...) and files go to the system; a file
  one of the app's viewers shows (below) opens in that viewer instead, and a
  folder in a new files pane beside (Files panes), also
  from a mod: `cx.open_url("file:///abs/shot.png")` or a `Link` `href` with a
  `file:` URL (a mod's `file:` links go nowhere else). Without
  the web pane (only macOS has one) or with `links: "system"` in settings.json,
  pages open in the system's browser. A web pane opens in settings.json `web_engine`'s engine
  (WebKit, or Chromium once enabled; see `web_engine`); each tab keeps its own, and a
  Chromium tab's bar has a `chromium` chip before the address that reopens the page in
  WebKit (`browser.other_engine` both ways). The web pane's bar, while it has the
  keyboard (whenever its pane is focused: a click on the bar, `pane.go`, a tab
  switch, agent.next, Cmd-Esc in the page): Enter / `i` into the page, `o` / `/` the address, `H` `L`
  back / forward, `r` reload, `+ - 0` zoom, `p` picture in picture, `d` the
  inspector, `O` the system's browser, `t` a new tab, `x` close the tab, `J` / `K`
  the tab left / right, `1`–`9` a tab (9 the last), Tab / Shift-Tab its buttons
  and tabs (Enter presses), the arrows / PgUp / PgDn / Home / End / Space /
  Shift-Space scroll the page (the native view's `browser.scroll {by: "line" |
  "page" | "end", dir: 1 | -1, axis?: "y" | "x"}`, either engine; in the page they
  are the page's own, a field in it keeps them), `?` the keys. Its keys.json section (`mod:browser`:
  Cmd-P / Cmd-L the address, Cmd-R reload, Cmd-[ / Cmd-] back / forward,
  Cmd-Alt-I the inspector) applies in the bar, the address field, the page
  (after a click into it, or Enter from the bar) and its inspector pane, over
  Nocturne's and the global keys (Cmd-P is not the picker there, Cmd-[ / Cmd-]
  not agents), and only in the focused web pane. Enter in the address goes
  and puts the keyboard into the page; Esc leaves the address the same way.
  Over the page, a mouse's side buttons (back, forward) and a trackpad's
  two-finger swipe go back / forward in the shown tab, as `H` / `L` do (neither
  while its video is out in the player). A page may go fullscreen (a video's
  fullscreen button, YouTube's `f`, any `requestFullscreen`): it fills the
  screen in a macOS fullscreen space of its own, as in Safari, and Esc (or the
  page's own button) brings it back into its pane. Picture in picture (`p`, ⧉)
  from a page in fullscreen brings it back first. In a plain layout (main,
  herdr-app's default) the bar and the strip draw upstream's look: no checker,
  1 px lines, rings and hovers rounded, the tab menu a popover, no moon on a
  blank page; nocturne's look is as it was.
  **Web tabs**: one web pane holds several pages, each alive (its video, scroll
  and forms survive a switch); from two on, a strip over the bar shows them
  (number, title, ×, and + for a blank one). A middle click or Cmd-click on a
  link, and the link menu's "Open Link in New Tab", open it in a tab behind
  (Shift: in front); `target=_blank` and `window.open` open one in front, after
  the page's earlier links. Such a tab is the page's popup, as in a browser: the
  page keeps its window (`popup.closed`, `popup.location`, `popup.close()`), the
  popup its `window.opener` (`postMessage`), so a "Sign in with Google" (or
  Microsoft, GitHub, Auth0) popup hands its login back; when the popup closes
  itself its tab goes and the page's tab shows again. A `rel=noopener` link's tab
  has no opener; a page can't open one without a click. A click shows a tab, × or a middle click closes it;
  closing the last leaves a blank tab (the pane stays). Drag a tab along the
  strip to move it (a marker shows where it lands; the numbers follow), or `<` /
  `>` in the bar (the ringed tab, else the shown one); the order is kept. A
  right-click on a tab opens its menu at the pointer (`m` in the bar under the
  ringed or shown tab; in the middle with one tab): pin it to the
  sidebar's shelf on its own (a small mark shows on it) or unpin it, move it,
  close it; a right-click on the bar opens the shown tab's (a pane with one
  tab has no strip: this is its tab's menu); ↑ ↓ / j k, Enter, Esc, the wheel. The bar, the address,
  zoom, picture in picture and the inspector act on the shown tab; the tabs come
  back after a restart (the others load when first shown). Commands
  `browser.tab_new`, `.tab_close`, `.tab_next`, `.tab_prev`,
  `.tab_move_left`, `.tab_move_right`, `.pin_tab`, `.tab_menu` (the palette's
  Web entries), `browser.show:{"slot": …, "tab": …}` (that pane shows
  that tab, as a pinned tab's tile does), and `browser.open:<value>` for a mod: value
  `{"url": …, "slot": …}` as JSON (or a bare URL): the web pane whose props'
  `slot` matches (none: the one other commands reach) opens the page in a new
  tab in front and its pane takes the keyboard. A `file://` URL (an HTML file) loads as
  that file, its folder readable (css, scripts, images beside it) and its scripts on;
  typed in the address it does the same. A mod finds a web pane and its
  slot in `panes()` (`mod: "browser"`, `props.slot`). Each web pane with a slot
  publishes its shown tab's title (else its host) in shared `browser.titles`
  (`{ [slot]: title }`, as the viewers' `…titles`), e.g. for a pinned pane's name,
  and every tab's in `browser.tab-titles` (`{ [slot]: { [tab id]: title } }`),
  and which tab it shows in `browser.shown-tabs` (`{ [slot]: tab id }`).
  Each tab on the strip shows its page's favicon before its title (the web
  pane's mark until one is known): the page's own `link[rel~=icon]`, else its
  origin's `/favicon.ico` (no icon service is asked), fetched once per origin
  into `cache/browser-icons/<host>` under the app's folder, where it stays
  (delete the folder to fetch them again). Published like the titles:
  `browser.icons` (`{ [slot]: path }`, the shown tab's) and `browser.tab-icons`
  (`{ [slot]: { [tab id]: path } }`), each path as `image()` takes it.
  Cmd-Esc in any native view (page, PDF, player) gives the keyboard back to
  its pane; in a PDF, the player and Quick Look plain Esc does too.
- **Markdown files**: a link to an existing `.md` / `.markdown` file in a
  terminal (a path, `path:42`, a `file://` URL or OSC 8 link, a path relative to
  the terminal's folder, or a bare `README.md` there) opens it as a tab of the
  editor, in the editor's view for Markdown (Editing files: the tab's editor, else a new one
  beside that pane); clicking it again shows that tab. Nocturne's files pane
  does the same on a double click or enter (alt-double-click or `e`: as text,
  the preview beside; `p` or the menu's "Open in its viewer pane": the viewer).
  The Markdown viewer (`markdown`) is a pane of its own for whoever
  opens it on purpose: `markdown.open {path, anchor?, in?, pane?, on?}` from a
  mod or an agent, the files pane's `p`, another machine's file.
  The viewer re-reads the file when it changes on disk, keeping its scroll
  (another machine's file, or one in a folder too big to watch, every 4 s);
  web links in it follow `links`, relative `.md` links open in the same viewer
  (‹ back), `#anchors` scroll, local images are drawn. Besides GitHub's
  Markdown (tables, task lists, strikethrough, autolinks) it draws, as every
  Markdown text in the app does (the editor's preview, the GitHub window): math,
  `$…$` inline and `$$…$$` or a ```` ```math ```` fence as a block, typeset with
  KaTeX's coverage in white (the theme's bright white, or its foreground on a
  light theme; RaTeX, in the app, no network; `$5 and $10` stays text);
  mermaid diagrams in a ```` ```mermaid ```` fence (flowchart, sequence, class,
  state, ER, gantt, pie, mindmap, timeline, git graph, …), in the theme's
  colors; code fences colored by tree-sitter (the editor's languages);
  callouts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`,
  Obsidian's others, `> [!note]- Title`, MkDocs' `!!! note "Title"`);
  footnotes (`[^1]` as numbered links, the notes gathered at the end, ↩ back);
  front matter as a YAML block. Ticking a task box writes `[x]` into the file
  (local files; written only over what was read: changed meanwhile, the file
  shows as it is now, the tick not made). A formula or diagram that can't be drawn shows its source and
  why. Its bar: raw / rendered,
  edit (the viewer closes and the editor opens in its place with the preview
  split on, or as a tab of the tab's editor; another machine's file: $EDITOR in
  a terminal), files.
  Keys: `j k` scroll, `d u` half pages, `gg G`, Tab / Shift-Tab the next /
  previous link or picture (its block marked, where it goes at the foot),
  Enter follows, `] [` headings, `h` back, `r` raw, `e` edit, `f` files, `y`
  copy the path, `?` the keys, Esc lets go. Commands for the shown viewers:
  `markdown.down`, `.up`, `.top`, `.bottom`, `.raw`, `.back`, `.reload`.
  On a phone (`phone()`, markdown/phone.ts; docs/touch-mods.md) the viewer is a
  sheet: the file over its folder in the head (‹ back after a followed .md
  link; ⋯ raw or rendered, edit, the folder in files, copy the path, read
  again), the text at 15 px scrolled by the finger; a tap follows a link or
  shows a picture, a tap on a task's box (a 44 px square) ticks it.
- **Previews**: the same goes for files you look at but don't edit: pictures
  (`.png`, `.jpg` / `.jpeg`, `.gif`, `.webp`, `.bmp`, `.tif` / `.tiff`, `.ico`,
  `.svg`, `.avif`, `.heic` / `.heif`), PDFs (`.pdf`), tables (`.csv`, `.tsv`),
  SQLite databases (`.sqlite`, `.sqlite3`, `.db`, `.db3`), patches (`.diff`,
  `.patch`) and, on macOS, fonts (`.ttf`, `.otf`, `.ttc`, `.woff`, `.woff2`),
  audio (`.mp3`, `.m4a`, `.aac`, `.wav`, `.aif` / `.aiff`, `.flac`, `.caf`) and
  video (`.mp4`, `.m4v`, `.mov`). Pictures, PDFs, databases, fonts, audio and
  video open in a **preview pane**: a link to one in a terminal (any of the
  forms above, a bare `shot.png` in the terminal's folder too; `path:42` is
  ignored), the file picker's pick, Nocturne's files pane (a double click,
  enter, the menu's Open), the Markdown viewer's links and drawn images, and
  `preview.open {path, in?, pane?, on?}` from a mod or an agent (`image.open`
  is the same). A preview pane already in the tab shows the next file instead
  of a new pane opening each time (the one showing it; else the one the
  request comes from, the one that last had the keyboard, shared
  `preview.last`, or the tab's first; `in: "pane"` opens a new one beside);
  a files pane's own preview pane first (Files panes). Tables and patches are
  text: their links, the picker and the files pane open them as a drawn tab of
  the editor (Editing files), Markdown in the editor's view for it; text
  opened after a picture goes to the editor and the preview pane stays a
  preview. Alt-double-click or `e` in the files pane: the system's app, a
  table's or patch's text. The preview pane (`preview`, called
  `nocturne-image` and `nocturne-preview` before: panes and keys saved with
  those names keep working) is also for whoever opens it on purpose: the
  files pane's `p`, a drawn tab's `p`, another machine's file. Web URLs stay
  web pages. JSON, YAML, TOML, source
  code and other text you edit open in the editor (Editing files). Per kind:
  - pictures fit the pane; `+` / `-` zoom, `0` fit, `1` 100%, `h j k l` /
    arrows / drag / a trackpad's two-finger scroll pan when zoomed in (fitted,
    ← → step through the folder); a mouse wheel, Cmd/Ctrl-scroll and a
    trackpad pinch zoom at the pointer (a wheel counts lines, a trackpad
    pixels: that tells them apart), `r` /
    `R` turn, `b` checker / dark background; the bar shows the zoom. Animated GIF and WebP play. HEIC
    and AVIF are converted to a PNG copy in `cache/preview` (macOS:
    sips, qlmanage; Linux: heif-convert, avifdec, ImageMagick or ffmpeg, else it
    says what to install).
  - PDFs: on macOS the system's PDF view (scroll, pinch, `+` / `-` zoom, `0`
    fit width, `1` 100%, ← → / PageUp PageDown pages, `g` / `G` first / last;
    the bar shows the page, page count and zoom); elsewhere one page at a time drawn by `pdftoppm`
    when it's installed, zoomed and panned as a picture.
  - tables: the header row and row numbers stay put, numbers align right;
    `j k` / arrows rows, `J K` / PageUp PageDown pages, `g` / `G` top / bottom,
    `h l` / ← → columns, scroll (Shift or sideways: across). The separator is
    found (`,` `;` tab `|`); the first 50 000 rows and 200 columns of the first
    4 MB are shown, and the bar says what's left out.
  - SQLite: its tables and views as chips (`t` / `T` next / previous), each
    one's first 1 000 rows as a table; read through `sqlite3 -readonly`, so it
    needs sqlite3.
  - patches (git's, `diff -u`'s, `git format-patch` mails): colored per file as
    the diff pane colors them; `}` / `{` next / previous file.
  - fonts: Quick Look's specimen. Audio and video: the system's player (it
    never plays by itself; while the preview has focus Space / `k` plays /
    pauses, ← → 5 s, with Shift 30 s, `0` the start, `m` sound). Esc in the
    PDF view, the player or Quick Look gives the keys back to the preview.
  The bar: kind, name, facts (size, pages, rows, length), the place among the
  folder's files of the same kind (`n` `]` / `p` `[` next / previous; ← → too
  for a fitted picture), the kind's controls, files (`f`), open (`o`, the
  system's app), copy (`y`, the path), `? keys` (the keys overview in the file's place); Tab /
  Shift-Tab ring the bar's controls (Enter presses one). What it can't show says why and offers
  the system's app. The original is only read (pictures, PDFs and fonts are
  drawn from a copy in its cache) and it shows the file again when it changes
  on disk. Commands for the shown previews: `preview.zoom_in`,
  `.zoom_out`, `.fit`, `.actual`, `.next`, `.prev`, `.page_next`, `.page_prev`,
  `.rotate`, `.background`, `.reload`. The files panes' preview split shows
  files with this same viewer (Files panes).
  On a phone (`phone()`, @fireflies/viewer's viewer-phone.ts; docs/touch-mods.md)
  the preview pane is a sheet: the file over its kind, facts and place in the
  folder in the head, ⋯ the rest of the bar and keys (open in its app, edit as
  text, files, copy, turn, the background, a PDF's first and last page, a
  patch's files, read again), a database's tables as chips, the file at the
  phone's width (pinch zooms, a drag pans, a double tap fits or shows 100%),
  and the bar at the foot: fit / 100%, a PDF's pages, the folder's files. A
  kind the Mac draws in its own view (a PDF there, fonts, audio, video) says
  it's shown on the desktop. A viewer embedded in another mod keeps its look.
- **Editing files**: source code and other text people edit (every language
  `languageOf` knows, plus Makefiles, Dockerfiles, `.env`, SQL, Ruby, ...)
  opens in the editor (`editor`): a link to one in a terminal (a
  `path:42:7` link puts the caret there), a file picked in the files panes
  (Nocturne's: double click or `e`; `E` and folders: $EDITOR in a terminal beside), the
  Markdown viewer's and the preview's edit (`e`: Markdown, tables, patches, SVG
  as text), the file picker, or `editor.open {path, line?, col?, in?, pane?, on?}`.
  **Every kind of file can be a tab**: a picture, PDF, table, patch, database,
  font or clip opens as a drawn tab of the editor (`editor.open {path, look:
  true}`, a link in its Markdown preview), shown by the preview's own
  viewer (`@fireflies/viewer`, the files pane's split's: fitted pictures, PDFs, tables,
  patches; its slim bar says kind, name and facts; clips never play by
  themselves). Its keys: H / L, gt / gT, ]b / [b tabs, ]B / [B move it, j k
  J K scroll, `e` its text (a table, patch or SVG: they switch between drawn
  and text, also by the bar's "drawn" chip and cmd-shift-v), `p` the preview
  pane, `o` the system's app, `y` the path, `d` close, `?` the keys; the hint
  line along the bottom is clickable. A file opened to be looked at (a
  terminal's link, the files pane's double click or enter, the picker's pick:
  `look`) starts drawn, a Markdown file in the pane's Markdown view (rendered, split, preview or text: the last one picked there); an edit (`e`, a grep
  hit, definitions) opens its text. Pictures, PDFs, databases, fonts and
  clips from a terminal's link, the picker and the files pane go to a preview
  pane instead (Previews); `editor.open --look true` still makes them a drawn
  tab.
  **File tabs**: an editor pane holds several files, each a tab on the strip
  along its top (an unsaved mark, the file's type mark (a pixel mark tinted
  by kind: Markdown, code, settings, a picture, a PDF, a table, video or
  audio, text, other; a scratchpad's own; dimmed on a tab not shown), the
  name, the folder that tells two of the
  same name apart, ×; the shown one lit; those that don't fit fold into ‹ n /
  n › at the ends; the wheel over it steps tabs, a middle click closes one).
  The strip shows from two files on: with one, the bar names the file with
  its unsaved mark and type mark. Drag a tab along the strip to move it (it lifts, a stake
  marks where it lands; dropped on the pane below the strip it pops out; off
  the pane it stays); the order is kept. A right-click on a tab opens its menu at
  the pointer (space b m, `editor.tab-menu`, under the shown tab; under the bar
  with one file): pop out into its own pane, pop
  out into a new tab, move into the editor beside, move left / right, copy its
  path (y; on another machine `machine:path`), close,
  close the others (those with unsaved changes stay); j k / ↑ ↓, enter, the
  entries' letters, esc. **Popping a tab out** (the menu, the drag, space b o,
  `:popout`, `editor.pop-out` beside or `.pop-out-tab` in a new tab
  of the window) opens an editor pane of its own with what the tab had: its
  unsaved text, caret, scroll, Markdown view, wrap, drawn or text (shared
  `editor.handover` `{ slot, path, text?, saved?, caret, top, view,
  wrap, look, at }` for the editor of that slot; undo stays behind, it lives
  in the editor it was typed in). The tab leaves the strip without asking;
  the last one popping out closes its pane. The popped pane (props `popped`)
  keeps its file while it lives (`editor.open`, the files pane and the picker
  show it there) and takes no other files; space b i, `:popin`,
  `editor.pop-in` move its shown tab into the editor beside, as a
  tab, the same way. Each tab keeps its text, undo, caret, scroll, folds,
  unsaved changes and Markdown view. Where a file goes: go to definition and
  references into another file, a card link to a file, `:e <file>` and a
  Markdown preview's link open it as a tab of the same editor; the files pane
  (its edit) sends it to the editor it sent files to before, else the shown
  tab's editor; the file picker to the focused editor, else the shown tab's
  (else, for both, the one that last had the keyboard, the tab's first); with
  no editor in the shown tab, a new one opens beside the pane as before. A
  file already open shows its tab (at the line asked for), from any of these
  and from `editor.open` (a terminal's link), which also hands a file no
  editor holds to the shown tab's editor (the one that last had the keyboard,
  else the first; never a scratchpad's) as a new tab. Mods send a file to an editor
  through shared `editor.open` `{ slot, path, line?, col?, view?, look?, n }`
  (n counting up; `view` a Markdown file's split / preview / text, or
  `preview` / `text` for a table, patch or SVG; `look` opened to be looked at:
  a new tab starts drawn) and focus
  its pane; each editor notes its files by slot in shared
  `editor.paths` (`editor.open` reads it to find the editor holding a
  file in any tab) and the last one with the keyboard in `editor.last`
  (see the `@fireflies/editor-route` library). Closing a tab with
  unsaved changes asks on a line under the bar (s save and close, d discard,
  esc keep; tab / ← → and enter too); closing the last tab closes the pane;
  closing the pane asks once, naming every edited tab. Tabs come back after a
  restart (in their order, each read when first shown). Tab keys: vim's
  gt / gT (a count: that tab), H / L in normal mode while there are several
  (with one, the screen's top / bottom line as in Vim; M the middle), ]b / [b,
  `:bn` `:bp` `:bd` (`:bd!` drops its changes) `:b <n>` `:ls` (also `:tabn`
  `:tabp` `:tabc`), space b n / b p / b d / b l; moving the shown tab: ]B / [B
  (a count: that many places), `:tabm N` / `+N` / `-N` (`:tabm` alone: the
  end), space b > / b <; the commands `editor.next-tab`, `.prev-tab`,
  `.close-tab`, `.move-tab-right`, `.move-tab-left` (cmd-k ] / cmd-k [ /
  cmd-k w / cmd-k shift-l / cmd-k shift-h; cmd-k o pops the shown tab out,
  cmd-k shift-o in, cmd-k t opens its menu). `:q` closes the pane
  with all its tabs and refuses while any has unsaved changes. A language
  server serves every tab of its project (one per project as before; each
  tab's document opened and closed with it). The text is the code editor of
  gpui-kit (undo / redo cmd-z / cmd-shift-z, selection, multiple carets, copy /
  paste, folding) colored by tree-sitter in moonfly's roles (a curated set of
  grammars: Rust, TypeScript / TSX / JavaScript, Python, Go, Nix, Lua, Bash,
  JSON, YAML, TOML, Markdown, CSS, HTML, C, Zig, SQL, Blood; other text plain). Its bar
  (under the tabs): the file's folder, the problems'
  counts (the shown tab's name and unsaved `●` in the pane header) (click: the problems drawer), the language server, language and
  indent, line:col. Saving writes only over what was read: a file changed
  outside while edited says so (reload theirs / keep mine), a refused write
  says why in the bar, a clean one reloads by itself (another machine's file,
  or one in a folder too big to watch, read again every 4 s), keeping its place: the line at the top (of the text,
  the preview and the rendered view), the caret and the selection stay on the
  text they were on, moved by lines added or removed above (cmd-r and
  "reload theirs" too). Closing an edited editor's pane or tab
  asks first (`setUnsaved`). In a layout without nocturne's dither (main,
  herdr-app's default) it draws the plain look (docs/plain-look.md): flat
  fills and 1 px lines in the border tone, the shown tab and a menu's row in
  the theme's selected tone, rounded marks and chips, its menus and popups as
  popovers, no moon on an empty page. It reads, watches, saves and talks to
  its language servers on the mod's Effect runtime (docs/effect-mods.md):
  closing the pane stops all of it (a scratchpad's waiting write is written
  first). Keys while it has focus (keys.json
  `mod:editor`, macOS; no function keys): cmd-s save, cmd-f find
  (enter / shift-enter, Aa, esc), cmd-alt-f replace (cmd-enter: all), cmd-l go
  to line (`42`, `42:7`), cmd-k n / cmd-k p next / previous problem, cmd-k m
  the problems drawer, cmd-k d definition (another file opens as a tab;
  cmd-click on a symbol does the same, and on a web address, a Markdown link
  or a path (`./a.md`, `src/a.rs:12:5`) opens it as the hover card's links do,
  in the rendered view's block too; typing there keeps the caret in view),
  cmd-i the hover card at the caret (again: closes it), ctrl-= / ctrl-- the type a level
  deeper / shallower, cmd-r reload, cmd-k v vim on / off, cmd-k z word wrap
  on / off (vim: space u w, `:set wrap` / `nowrap` / `wrap!`; the bar's `wrap`
  chip, lit while on; the shown tab only, settings.json's `soft_wrap` is where it
  starts), cmd-shift-v the Markdown preview (below). The app's keys win over the code editor's own
  keymap: a chord keys.json binds in `global` or `layout:nocturne` and not in
  `mod:editor` runs the app's command with an editor focused (in
  every vim mode, card open or not) and the editor does nothing with it:
  cmd-alt-arrows move between panes, cmd-] / cmd-[ go to the next / previous
  agent, cmd-shift-f greps (indent with tab / shift-tab or vim's > / <).
  `editor.keys` (space ? in vim; the hint
  bar's last entry, `? keys`, clickable) the keys overview in the file's place; ? or esc hides it. **Vim** is on by
  default (settings.json `editor.vim`, Settings → Editor). The bar's `vim`
  chip, cmd-k v and `:novim` switch it for that pane only; the pane keeps its
  choice, panes never switched follow the default. The bar shows the mode (NORMAL,
  INSERT, VISUAL, V-LINE, V-BLOCK, REPLACE), the keys typed so far and
  `rec @a` while recording; the caret is a block in normal and visual mode, a
  bar in insert, an underline in replace. It has normal, insert, replace and
  visual (char, line, block) modes; counts; operators d c y > < g~ gu gU ~ with
  motions (h j k l w W b B e E ge gE 0 ^ $ gg G { } % f F t T ; , H-less
  scrolling ctrl-d ctrl-u ctrl-f ctrl-b) and text objects (iw aw iW aW i" a"
  i' a' i` a` i( a( ib i[ i{ iB i< it at ip ap); x X s S r R J gJ o O i a I A
  D C Y p P ctrl-a ctrl-x; registers "a-"z ("A appends), "0, "-, "1-"9, "_
  and "+ (yanks and deletes also go to the system clipboard; p takes another
  app's copy); `.`; macros q / @ / @@; marks m / ` / '; search / ? n N * #;
  undo u and redo ctrl-r; the ex line drawn under the bar: `:w` `:q` `:q!`
  `:wq` `:x` `:e` `:e!` `:e <file>` `:<line>` `:s/a/b/g` `:%s/(\w+)/[\1]/g`
  (JS regex; `&`, `\1`), `:'<,'>d`, `:d` `:y` `:j`, `:noh`, `:novim`, `:set wrap` / `nowrap`. Typing in
  insert mode stays the editor's (IME, auto-pairs, indentation): vim reads what
  was typed back from the text for `.` and macros. gd definition, gr
  references, K hover, ]d / [d next / previous problem. The **leader** (space;
  settings.json `editor.leader`) opens a which-key popup of the keys after it:
  `ff` files, `fg` grep, `e` the files pane, `w` save, `q` close, `d` problems,
  `h` hover, `cf` format, `uw` word wrap, `?` the keys, `gd` definition, `gr` references (`ca` code action and
  `rn` rename are listed, not done yet), `mp` the Markdown view's next
  one, `mr` / `ms` / `mv` / `mt` rendered / split / preview only / text only,
  `.` and a letter the Markdown commands (as cmd-. below). cmd combinations
  stay the app's in every mode.
  **Markdown files** get a live preview beside the text (under it in a pane
  narrower than 760 px), redrawn as you type with the Markdown viewer's
  renderer (math, mermaid, colored code, tables, callouts, footnotes, local
  images: see Markdown files). It follows the text's scrolling and the text
  follows it; ticking a task box puts `[x]` into the text (undoable); links go
  where they point: a heading in it (the text too), another `.md` as a tab,
  pictures and the like in the preview, web pages per `links`.
  The bar's chip (rendered / split / preview / text), cmd-shift-v and space `m p` go
  rendered → split → preview only → text only; the tab keeps its choice and new Markdown
  tabs start with the last one picked.
  **Rendered** is the document drawn as in the preview and typed into: the
  block the caret is in (a heading, a paragraph, one list item or task, a
  quote, a code block, a table) shows as its own Markdown, in place, on a
  dithered ground with the accent rail and its kind at the corner; every
  other block stays drawn. The caret crosses blocks as it crosses lines:
  up / down past a block's first or last drawn row step into the next block
  (blank lines between are passed over), onto its nearest row and the same
  place in the text (marks such as a heading's # or a task's box taken off);
  left at a block's start goes to the end of the one before, right at its end
  to the next one's text; a click on a drawn block puts the caret about where
  it was pressed; enter on a list item, task or quote starts the next one (on
  an empty one at the list's end the list ends and a new block starts under
  it); enter at a block's very start opens an empty block above it; enter on
  the last line of any other block, or anywhere in a paragraph, starts a new
  paragraph under it (the text after the caret goes with it; shift-enter is a
  line break inside the block; inside a code block enter is a new line, at
  its closing line's end a new block; on an empty new block it stays as it
  is); backspace at the start of a block's text takes its mark off (a
  heading, item, task or quote becomes text), before the mark it joins the
  block's text onto the block before (not onto a code block, table or
  picture: the caret goes there), in an empty block it removes the block;
  delete at a block's end joins the next block's text on. An empty block
  made by enter or a "+" that the caret leaves without a key typed in it
  goes again with the lines it added, so no blank lines pile up; with vim in
  normal mode, enter makes the new block under the lit one and types into it
  (insert mode; with a count or an operator pending it's vim's own); a task
  box ticks with a click. Adding a block with the pointer: the "+" left of
  the block under the pointer (it stays while the pointer is on the block's
  row, its gutter and the "+" included), and the "add a block" line under the
  last block, put an empty paragraph there. An empty block made so offers the
  kinds (heading, list, task, quote, code, rule, image): a click on one, or cmd-.
  and its letter. The block being typed into stays one stable thing (its
  height kept, edited in place, never shorter than its text's rows), and a
  key costs the same in a long file.
  The file's own editor holds the whole text, so saving, undo (cmd-z,
  vim's u), the unsaved mark and the language server are the text view's, and
  lines that aren't edited stay byte for byte. Vim works over the whole text
  as on plain text (motions, counts, operators, . and u / ctrl-r cross
  blocks): the lit block follows its caret, and a visual selection lights
  every block it touches, drawn in the block. What it can't do: a block
  being typed into is code-font source (a heading isn't heading-size then), a
  click's place is an estimate from the drawn block's width (the source shows
  marks the drawing hides); find and replace work in the text view.
  **Pictures**: a line holding only images (`![alt](path)`, `<img src>`) is an
  image block in the rendered view: each picture fits the column and keeps
  its shape; one on the web is drawn as the preview draws it; a path that
  doesn't lead to a picture is a block saying "picture not found". Pasting a
  picture into a Markdown file (rendered or text view: cmd-v of a screenshot
  or of a copied image file, vim's p in normal mode when the clipboard holds
  no text, cmd-. v, palette "Markdown: paste an image") saves it beside the
  file as `assets/<file name>-<YYYYMMDD-HHMMSS>.png` (a scratchpad note's in
  `<note>-assets/` beside the note) and puts `![](assets/…)` in as a block of
  its own after the caret's block; undo takes the line back and leaves the
  file. cmd-. p (the empty block's "image" chip, palette "Markdown: image from
  a file") picks a picture with the system's picker and writes a relative
  path to it. Text pastes as before. The clipboard's picture is read with
  the system's own tool: macOS osascript, Linux wl-paste or xclip, Windows
  PowerShell.
  **The Markdown commands** (any Markdown view but preview only): cmd-. (vim:
  space .) opens their list under the caret (the lit block in the rendered view;
  above it near the foot), the bar's "markdown" chip (a scratchpad's "format")
  under the chip, lit
  for what's on there; a letter or a click runs one: b bold, i italic, \` inline code, k link, h / H heading level
  up / down, 0-6 text or that heading level, l bullet list, n numbered list,
  t task box, x tick, q quote, c code block, r rule, p image from a file, v
  paste an image. Running one where it's
  on takes it off again; with a caret in the rendered view, list, task,
  tick, quote and code block take the caret's whole block. The palette lists
  each ("Markdown: bold" ...). The Markdown viewer's edit (its chip,
  `e`) closes the viewer and opens the file in the editor with the preview
  split on, in the viewer's place (as a tab when the tab has an editor); the
  files pane's edit of a Markdown file opens it with the preview on too. In preview
  only: j / k / d / u / gg / G scroll, `e` or esc back to the text.
  Resting the pointer on a word shows the hover card:
  the server's signature and docs, and every problem there with its whole
  message (multi-line type errors included), code and source. TypeScript and
  JavaScript (typescript-language-server 5.3+ with TypeScript 5.9+) expand the
  type a level at a time (the card's − / +, ctrl-- / ctrl-=). **The card** opens
  under its word (cmd-i / vim's K: the caret's; the pointer: the word it rests
  on) when a full-size card (half the pane) fits there, else above it,
  standing on the line by its bottom edge: its first frame is its place, and
  filling in or growing never moves it (a long one scrolls). Slid in to stay
  inside the pane, at most half the pane tall, never over the word; it stays at its word as the
  text scrolls (hidden while the word is off screen). Its keys: esc closes it
  and does nothing else (in every vim mode and without vim), cmd-i again
  closes it, ctrl-d / ctrl-u and page down / up scroll a long one, gd (cmd-k d)
  goes to the definition; its footer lists them. **Links** in it (the docs'
  web pages: rust-analyzer's doc.rust-lang.org / docs.rs; TypeScript's
  `file://…#L12%2C5`; relative paths and `path:12:5`) open on a click, and are
  listed under its text (↗ a web page with its host, → a file with its name
  and line): in a card asked for with the keyboard, tab / shift-tab ring them
  and enter follows the ringed one. A web page opens in the shown tab's
  browser pane (`browser.open:{"url","slot"}`: a new tab there, in
  front), else in a new browser pane beside the editor; a file as a tab of
  this editor at its line (a picture or PDF in the preview beside). Moving the caret, typing, a
  click outside it and the editor losing the keyboard close it. Asked before
  the server can answer (loading the `.envrc`, starting, loading or indexing
  the workspace), it opens at once saying what it waits for ("rust-analyzer:
  indexing 120/340") and fills in by itself; the bar shows the server's own
  progress words meanwhile. An answer is kept per place until the text
  changes. Edits go to the server as ranged changes 40 ms after typing (the
  whole text when another editor has the file open), and before every
  question; a hover the pointer left is cancelled at the server. A clean file
  reloaded because it changed on disk counts as saved for the server
  (rust-analyzer's `cargo check` runs, so an agent's edit shows its errors). Language servers run per language
  and workspace (the outermost `Cargo.toml` in the repository, the nearest
  `tsconfig.json` / `package.json`, `pyproject.toml`, `go.mod`, `flake.nix`,
  ..., else the repository) from settings.json's `editor` (see The person):
  the built-in ones only when found (rust-analyzer, typescript-language-server
  or vtsls, basedpyright / pyright / pylsp, gopls, nixd or nil,
  lua-language-server, bash-language-server, vscode-json-language-server
  (validates JSON), yaml-language-server, taplo, marksman, vscode-css / html
  language servers, clangd, zls), shared by every editor of that workspace and
  started as the first editor of that language and workspace opens. **A
  server's lifetime**: it runs while an editor uses it, and 15 minutes after
  the last one closes (coming back is instant); of the servers no editor uses,
  Fireflies keeps at most 2, stopping the least recently used first. Nothing starts
  for a project no editor has opened. rust-analyzer builds in its own target
  folder (`target/rust-analyzer`: `cargo.targetDir`), so it never waits on a
  `cargo build`'s lock nor rebuilds what that built; `server_settings`
  overrides it. A file renamed, moved or deleted from
  the files pane (its record `shared("nocturne.files.changes")`: newest last,
  at most 50 entries `{ id, from, to, on, at }`, `to` null for a delete, a
  folder one entry matched by prefix; only entries newer than the editor's
  start, only its own machine's) is followed: a rename or move keeps the
  buffer, unsaved edits, caret, scroll and undo, and the name, folder,
  language, unsaved mark, tab name and the server's document follow (a pane
  restarted later opens it where it went); a delete keeps the editor and its
  text, the bar says `deleted · cmd-s writes it again`, and a save writes it
  again. The Markdown viewer follows a rename or move the same way. Changes
  made elsewhere (a terminal's `mv`, git) aren't followed: the editor keeps
  the old path, and a save there is refused ("the file changed outside
  Fireflies"), the draft kept. Found means: in the workspace's own
  environment when the file's folder or one above it (up to the repository)
  has an `.envrc` that direnv allows (looked up and started inside what
  `direnv export` gives, loaded once per folder, a flake's first load
  meanwhile shown as "loading .envrc…"), else on the app's PATH. The loaded
  environment is kept on disk (`cache/editor/env-*.json`, keyed by
  checksums of `.envrc`, `.env`, `flake.nix`, `flake.lock`, `shell.nix`,
  `default.nix` and devenv's files): the next app start has it at once
  without running nix, refreshes it behind the scenes, and loads anew when
  one of those files changed (or its server is gone from the store). An `.envrc`
  direnv hasn't allowed is never loaded: the bar says `direnv allow`, as it
  says `no direnv` without direnv. cmd-i with no answer says why (no server
  for the language, not on PATH or in the environment, still starting or
  loading, the `.envrc` not allowed, nothing for that place) and what to do;
  the pointer's hover stays quiet then. Files up to 1 MiB; files on another
  machine open without a language server. Commands for the shown editors:
  `editor.save`, `.find`, `.replace`, `.line`, `.next-problem`,
  `.prev-problem`, `.problems`, `.definition`, `.hover`, `.hover-more`,
  `.hover-less`, `.reload`, `.keep-mine` / `.reload-theirs` (a file changed on disk
  while edited: write mine over it, or read theirs), `.vim`, `.wrap` (word wrap on / off), `.preview` (split → preview → text),
  `.preview-split`, `.preview-only`, `.preview-text`, `.preview-rendered`, `.md-menu` (the
  Markdown commands' list), `.md-<command>` (`md-bold`, `md-italic`, `md-code`, `md-link`,
  `md-heading-up`, `md-heading-down`, `md-heading-0` … `md-heading-6`, `md-bullets`,
  `md-numbers`, `md-task`, `md-tick`, `md-quote`, `md-fence`, `md-rule`, `md-image`, `md-image-paste`), `.more` and
  `.copy-path` (a scratchpad's more menu; the shown file's path to the clipboard), `.next-tab`, `.prev-tab`,
  `.close-tab`, and `editor.open:{"path","line"?,"col"?,"view"?}` (a file as a
  tab of the focused editor; a relative path is its file's folder's).
  On a phone (`phone()`, editor/phone.ts; docs/touch-mods.md; `"forms":
  ["desktop", "phone"]`) the same pane is a sheet for reading and small edits:
  the head names the file (unsaved, its folder, the language and line:col, the
  problems' counts; ‹ closes find; ⋯ the commands: the problems, the tab's
  menu, the Markdown views, find and replace, a line, what's under the caret,
  definition, references, format, redo, wrap, vim, read again (asks over
  edits), the system's app for a drawn tab, copy the path), two or more tabs
  are chips (a tap on the shown one opens its menu at the foot, without the
  panes' entries), the code is 12.5 px, and the bar holds find, format (a
  Markdown file's commands as a menu), undo and save (solid while unsaved;
  none for a scratchpad), find's field and buttons while it's open, go to a
  line's, a drawn tab's as text and close, a conflict's two answers. The
  problems are a held menu (a tap goes there and opens the card), the hover
  card and the close question sheets at the foot. Vim and every key stay for
  a hardware keyboard. editor/phone-acts.ts places every command a key
  reaches (`PLACES`); scripts/editor-touch.test.ts walks them.
- **Paths for every mod** (Nocturne's, nocturne/files.ts; they work
  whichever mod runs them, the files pane's menu among them):
  `nocturne.copy-path:{"path"}` puts the path on the clipboard as given (a
  toast says what); `nocturne.reveal:{"path"}` shows it in the system's file
  manager, selected (macOS `open -R`, Windows `explorer /select,`, Linux
  `xdg-open` on its folder; the path is one argument, no shell). The value may
  be the bare path (`nocturne.reveal:/abs/x`, a key's `"name:value"`), `~/`
  is the home; a relative path is refused with a toast. This computer's paths
  only: offer reveal for another machine's files nowhere, and copy those as
  `machine:/path` yourself. From a mod: ``run(`nocturne.reveal:${JSON.stringify({ path })}`)``
  while `shared("layout") === "nocturne"`.
- **The scratchpad** (`nocturne.scratchpad`: cmd-shift-;, the palette's
  "Scratchpad", the "+ new" menu's Scratchpad tile, letter s;
  `nocturne.scratchpad-tab`: in a tab of its own, the palette's "Scratchpad in
  a new tab" or the tile with the menu set to new tab;
  `nocturne.scratchpad-copy-path`: its path to the clipboard, to hand the note
  to an agent, the palette's "Scratchpad: copy its path", a toast saying what
  was copied): a Markdown note that
  belongs to the shown space's repository but isn't in it, opened rendered in
  an editor pane of its own beside the focused pane. When it can't be found
  or opened a toast says why (git not answering opens the folder's own note
  and says so). One note per repository, found by git's common dir
  (`git rev-parse --git-common-dir`), so every worktree of a repository opens
  the same note; a folder outside git gets its own. It lives at
  `~/.config/fireflies/app/scratchpad/<repo>-<hash>.md` (the app's folder;
  `scratchpad/index.json` maps each file to its repository: `{ name, dir,
  repo, machine? }`). It saves itself: 600 ms after the last key, and at once
  when its pane or tab closes; it never shows unsaved or asks on close, and
  the bar says saving… / saved (not saved, red, when a write failed). Its bar
  is one quiet line: vim's mode, the kind of block the caret is in, the save,
  "format" (the Markdown commands, cmd-. / space .) and "more" (a click or
  `editor.more`: copy its path y, rendered r, text e, split with the preview
  s, word wrap w, vim v; a letter or a click runs one); no language, indent,
  server or line:col, and the header names the note. A right-click anywhere
  on it (the bar, a drawn block, the margins) opens the more menu at the
  pointer; in the block being typed into a right-click is its editor's own
  (cut, copy, paste). Its path to the clipboard: more's y, the right-click
  menu's y, the tab menu's "Copy its path" (space b m), `editor.copy-path`,
  or the palette's "Scratchpad: copy its path" (`nocturne.scratchpad-copy-path`,
  the note needn't be open). Only the focused pane
  takes the keyboard: an editor that starts out of sight (a pane pinned to
  the shelf, loaded parked) or another editor on the same note (reloading
  what this one saved) leaves it where it is, and the save keeps insert mode
  and the caret where they were. The
  pane's tab reads "scratchpad" and its repository; other files (a picker's,
  a link's) open in an editor beside it, never as its tabs. Agents may read
  and write the note like any file (`writeTextFile` semantics: an open pane
  reloads it).
- **Files panes** (Nocturne's `file-tree`): the tab strip's files
  button toggles the panel down the tab's right edge at the focused pane's
  folder ("+ new" > Files opens a files pane of its own instead, beside the
  focused pane or in a new tab, at the folder a terminal would open in); cmd-e (`nocturne.files`) is the keyboard's way: it opens the
  panel with the keyboard in it, moves the keyboard into an open one, and
  closes it when pressed inside, the keyboard back in the pane it came from
  (esc in the panel goes back there and leaves it open; `q` closes it). A
  files pane that opens as the focused pane takes the keyboard; `pane.go`
  reaches every files pane; `file-tree.take-panel` hands an open panel
  the keyboard (cmd-e sends it after `pane.focus`). A link to a folder (Ctrl/Cmd-click a path, a `file://` URL or a
  bare `ls` name in a terminal, a mod's `file:` link) opens a files pane of its
  own rooted there, split beside that pane (clicking it again shows the one
  already there); so do `files.open {path, in?, pane?, on?}` (`in: "tab"`: a tab
  of its own; `"system"`: the system's file manager) and the palette's "Files
  pane of this folder". It works as the panel (files open beside it) and closes
  with `q` / `esc`. Its props may name a file to select once its row shows,
  `select` (absolute, under its folder; its folders unfold): the iOS app's
  "show in files" on a path held in a terminal opens it so. Opened with no folder (`mod.open {name: "file-tree"}`,
  `pane.split {mod: "file-tree"}`) it lists the shown space's folder and machine
  by the kit's one rule (`hereOf`: the space's own folder, else the focused
  terminal's, else a terminal's in the shown tab, else the space's), else home.
  In a plain layout (main, herdr-app's default) it draws upstream's look: no
  checker, the keyboard's row in the theme's selected tone, no FILES of its own
  (main's pane header names it), the branch a tag, the hint line's keys as
  chips, its menu a popover; nocturne's look is as it was. A file's row (the tree, the filter's hits, a folder's look)
  and the preview split's bar show its type mark, as the editor's tabs do;
  folders keep the folder mark. In every files pane a click on a file selects it (the
  keyboard goes there, the preview split follows) and opens nothing; a double
  click (or enter, the menu's Open) opens it, the same panes each time. Each
  files pane has its own editor and preview pane in the shown tab (shared
  `file-tree.opened` by its slot: `{ editor, preview }`, each `{ slot }`, or
  `{ path }` till the app's new pane is seen):
  - a picture, PDF, font, clip or database: its preview pane, which shows it
    (one file at a time; shared `preview.show` `{ slot, path, n, at }` asks
    the preview pane with that slot to show another file); else
    `preview.open` beside: a preview pane already in the tab shows it, else a
    new one opens (Previews); never a tab of the editor;
  - any other file: a tab of the editor (the files pane's, else the shown
    tab's: Markdown in the editor's view for it, a table drawn), beside; the
    preview pane stays a preview.
  An editor or preview pane closed (or in another tab) is no longer the files
  pane's: the rules start over. A tab popped out of the editor keeps its file
  (opening that file again shows it) and takes no others.
  alt-double-click: the other way, as `e`; `p`: its viewer pane (a preview
  file in the files pane's own). A click on a folder
  folds it; a double click opens the folder in $EDITOR (its first click's fold
  undone). Every files pane: `j k h l` / arrows, `gg` / `G`, enter,
  `e` / `E` edit, `p` its viewer (preview, Markdown), `-` / `.` reroot, `[` / `]`
  (alt-← / alt-→, ctrl-o / ctrl-i, backspace; the toolbar's ‹ ›) back and
  forward through the folders rooted at (back with none goes up), `r` refresh; `/` filters as you type (fff's fuzzy
  `findFiles` over the root, git-ignored files left out; hits under their
  folders, ↑↓ pick, enter opens, a folder shows in the tree; esc clears; home,
  `/` and other machines search the folders listed so far; in a narrow pane,
  the docked panel, the filter has a row of its own at full width, a click
  anywhere on it starts it, and the switches and chips sit on the row under
  it); `H` / `I` (the eye
  switches under the toolbar; tab / shift-tab ring them, `+ file`, `+ folder`
  and `? keys` in turn, enter or space presses, esc leaves) hide or show dotfiles and git-ignored files
  (`git ls-files --ignored`; both hidden by default), each pane keeping its
  choice (shared `file-tree.filters` by slot, written only once you
  switch one; new panes take settings.json `files`).
  Right-click a row or press `m` for its menu: open, Open in a web pane (an
  `.html` / `.htm` file, also `w`: its `file://` URL as a new front tab in the
  shown tab's web pane, else a new web pane beside; not for another machine's
  files; enter still opens it as before), Open in Databases (a `.db` /
  `.db3` / `.sqlite` / `.sqlite3` file, also `b`, while the Databases mod is
  installed: the window on that file, read only; the preview's table strip of
  a database has the same "open in Databases"), edit, $EDITOR, Open in
  Neovim (`v`: `nvim` from PATH in a terminal beside, on a file in its folder,
  on a folder `nvim .` there), a folder in a new files pane (`o`), copy the path
  (`y`: absolute; another machine's as `machine:/path`), Copy relative path
  (`Y`: relative to the shown space's folder when the row is in it, a space at
  home aside, else to the tree's root; the root itself in the space's folder is
  `.`), the row in the system's file manager, selected (`f`: "Reveal in Finder"
  on macOS, "Reveal in Explorer" on Windows, "Show in the file manager"
  elsewhere, which opens its folder; it runs `nocturne.reveal`, and under
  another layout `files.open {in: "system"}` opens the file's folder or the
  folder itself; never for another machine's files), the file operations
  below, close; on the empty space below the rows: new file / folder, paste,
  copy paths and reveal for the root. File operations, one row at a time:
  `a` new file, `A` new folder (also the filter line's `+ file` / `+ folder`
  chips, `+ folder` only where it fits, and an empty folder's `+ new file`: a
  name row in the selected folder or beside the selected file, the root with
  nothing selected; slashes make the folders on the way, a trailing `/` makes a
  folder, a new file opens to be written: its text in the editor), `R` rename (the stem selected; a
  path in the name, `../x` or `docs/`, moves it), `x` cut and `P` paste into the
  selected folder (shared `file-tree.cut`: any files pane on that machine),
  `d` delete after asking (y / enter; anything else keeps it): to the machine's
  trash (macOS's `/usr/bin/trash`, else `gio trash` or `trash-put`), without
  one permanently, and the question says so. Enter confirms a name, esc
  cancels; while a name or the question is open the pane's keys go to it. An
  existing target is refused (nothing is overwritten), so are the root and a
  folder into itself; a failed command shows its error in the hint line. The
  tree then shows the result, unfolded and selected. Editors with a renamed,
  moved or deleted file open keep the old path. Several rows: cmd-click marks or
  unmarks a row, shift-click marks every row from the last clicked one, `t`
  marks / unmarks and steps down, `V` marks a range while moving (`V` again ends
  it), shift-↑↓ mark while moving, esc clears the marks before anything else;
  the hint line counts them. With marks, `d` (one question: the count and the
  first names), `x` / `P`, `y` / `Y` (every path, one a line) and the menu on a marked
  row ("Delete 3 items…") act on all of them; a marked folder covers what's in
  it; rename, open, edit and the viewers act on the keyboard's row. Each row is
  tried; what failed is listed afterwards with its reason. Drag a row, or the
  marked rows when the press starts on one, onto a folder row or below the rows
  (the root): the target lights while a drop is allowed (not into itself, its
  own folder or where it already is), a folder unfolds after a short rest, the
  list scrolls near its edges, esc or a release elsewhere cancels. Every rename,
  move and delete that worked is appended to shared `nocturne.files.changes`
  (`[{ id, from, to, on, at }]`, newest last, 50 at most, `to` null for a
  delete, a folder one entry with its own paths: match by prefix) for editors to
  follow. `?` (or the `? keys` that ends the
  filter line) shows the keys overview in the list's place; `?` or esc hides it.
  The preview split: `space` (the toolbar's split icon, the menu's "Show the
  preview") shows the selected file in a part of the files pane's own area, at
  the bottom of a pane taller than wide and at the right of one wider than tall
  (near square it stays where it was); `space` again hides it. Moving through
  the tree updates it once the selection rests (stepping fast loads only the
  last file), and the keyboard stays in the tree: `J` / `K` scroll the preview
  (half a view; a PDF a page), `<` / `>` make it smaller / bigger, or drag the
  divider; both parts keep a usable least. It is the preview pane's own viewer
  (the `@fireflies/viewer` library both import), so every kind the preview shows looks the same here, and it
  adds text: code in the editor's colors, Markdown rendered, other text plain,
  the first 256 KB. A binary without a viewer or a file it can't read says why
  in one line; a folder shows what it holds. On another machine only text is
  read (a capped `head`); pictures, PDFs, fonts and clips there say `p` opens
  them. Clips never play by themselves. A native view (PDF, font, clip) steps
  aside while the menu is open. `file-tree.look` toggles it in the focused
  files pane (the palette's "Show or hide the preview"). Enter, `e`, `E`, `p`, `v` and a double click open as
  before: the split is only a look. Each pane keeps it (on, size) in shared
  `file-tree.look` by slot.
- **Finding files** (Nocturne's `finder`): cmd-p (`nocturne.picker`)
  finds a file in the space's repository (its attached folder, else the focused
  pane's, else the editor's or files pane's, else one of the space's terminals',
  else where the space was made; the first that's still there, up to its git
  top; when none is, it names the missing folder and says to change the space's
  folder) by fuzzy, typo-tolerant name; cmd-shift-f
  (`nocturne.grep`) searches every file's text as you type, lines grouped by
  file. Both are fff's (`findFiles`, `grep`): git-ignored files stay out, the
  folder's index stays warm while it's used. It covers most of the window: the
  list beside a preview of the picked file around the line, about two thirds
  wide and as tall as the picker (narrow windows drop the preview). tab or
  shift-tab switches mode keeping the query, and so does the other mode's key
  while it's open (cmd-shift-f in files, cmd-p in grep; each chip at the top
  right names its key); the same key again closes it. ↑↓ or ctrl-p / ctrl-n
  pick, pgup / pgdn page, enter opens in the editor (grep: at the line),
  ctrl-r regex, ctrl-t fuzzy lines, esc closes. The hint bar lists every key.
  On a phone (`phone()`, finder/phone.ts; docs/touch-mods.md) it's a sheet:
  the mode over the folder and the count in the head (‹ closes; ⋯ in grep:
  regex, fuzzy lines), the modes as chips, the results as rows (a file's git
  mark and name over its folder; grep's files over their numbered lines), a
  tap opens one as enter does, the query in the bar at the foot. No preview.
  A `query` prop starts the box with text. Opened without a folder
  (`mod.open {"name": "finder"}`, in any layout) it searches the shown space's
  folder by the same rule as the script runner. A file it can't preview says
  why (gone, or the app's reason). Tab is the base's focus key: a mod
  that wants it binds it to an action in its own `key_context` (`cx.bind_keys`),
  as the picker does; an `on_key_down` alone never hears it. Bind once: a mod's
  bindings stay bound when keys.json is edited and reloaded.
- **The command palette** (`app.palette`, cmd-shift-p) lists every command a
  person can run without pointing at something, each row with the key that
  runs it now (a key a layout or the focused pane takes for something else
  isn't shown on the row it shadows). Commands for what's focused or waiting
  show only then: terminal ones on a terminal; pin, right-clicks to the
  program, Send back to the parent for the focused agent or sub-agent; Move
  this pane to a new tab beside another pane; Restart into / Update
  the core once an update waits. Commands that need an id, index, path or
  URL (`tab.select`, `pane.focus`, `editor.open`, ...) stay out: the
  palette's `OUT` list names each with its reason, and a test fails when a
  command, a shipped key's action or a Nocturne mod command is neither in it
  nor in the palette. Nocturne's palette (its `palette_mod`) adds its own:
  Find a file… and Grep the project… (`nocturne.picker`, `nocturne.grep`),
  New… (the + new menu), the panels, Start <agent> (beside or in a tab), New
  worktree…, Notifications, the keyboard to the sidebar / tab strip / pane
  header, the toast's action, and while it's focused the focused pane's own
  commands (an editor's save, find, go to line, problems, vim...; a web
  pane's address, reload, back, inspect...; the Markdown viewer's, the
  preview's, the agents graph's, usage's), and the git and GitHub windows'
  while they're open. A mod opening Nocturne's palette itself
  (`openOverlay({ mod: "nocturne", props: { dialog: "palette", query } })`)
  may hand it a search to start from.
- **Agent navigation order** belongs to the mods. A mod displaying agents calls
  `setAgentOrder(list.map(a => a.address))` on render so `agent.next` /
  `agent.prev` follow its list.

## Layouts: `layouts/<name>.json`

Each file is one whole window. `layout.switch` (`ctrl-shift-l`) cycles
through them, `layout.switch {name}` picks one; `shared("layout")` is the
shown one's name. Fireflies ships `main` ("Fireflies": spaces by machine and the
agents list on the left, `workspace-chrome`; tabs as pills with a + menu
that starts a terminal or any installed agent, `new-menu`; panes as cards
with a header; Files and Changes panels on the right, `files` and
`changes`, opened from the tab bar and remembered per space (which ones:
shared `"workspace.panels"`, set by the welcome); a status bar,
`workspace-status`), and as examples `terminals` ("Terminals": tabs in
the title bar, panes as cards, a space picker) and `win98`
("Fireflies 98": a whole desktop in one mod, `win98`). Add a layout by
writing a new file. The Files panel supports Windows folder paths with spaces,
parentheses and apostrophes, and preserves Unicode file and folder names
(including Chinese). Directory links expand as folders; their contents load
only when expanded.

**Fireflies' own layouts and mods are read-only.** They are replaced whole
on every start. Use settings.json for look (fonts, sizes, theme, colors,
sounds), where the layout leaves them unset. Fireflies (main) has no look of
its own, so your settings decide it; Fireflies 98 and Terminals bring their own
look. The theme picker overrides any layout. To change a shipped layout's
look beyond that, or its structure/code, clone it and edit the clone:

```sh
fireflies do layout.clone '{"name":"main","as":"my-layout"}'
fireflies do mod.clone '{"name":"files","as":"my-files"}'
```

The default clone name is `<name>-copy`; an existing name is refused.
`layout.clone` switches to the clone. In the palette: Duplicate layout
or Duplicate mod. Clones are yours and never updated. They record
`cloned_from: {name, version}` and copy the layout and its clicks as-is,
including its look. A cloned layout keeps its mod references:
clone a mod too and point your layout's `content.mod` to it to change code.
Mod clones rewrite their own `mods/<name>/` asset paths and self-opening
overlay names to the new name.

If you edit a shipped file anyway, the next start moves it to
`<name>-edited` (a mod folder or layout JSON; a number is added if taken),
copies its layout clicks, restores Fireflies' version and shows a toast.
No-longer-shipped things go if
untouched, otherwise they stay.

Clicks (sizes, shown/hidden, stack child, floating spots, theme picks,
background, text size, pane header height and border/focus look) live
in `layouts/.state/` and survive restarts. Don't edit those files.
A deliberate layout-file edit beats a click on that field.
`layout.reset {name}` resets a shipped layout and its clicks, keeping its
previous file aside as `<name>.json.old-<time>`.

A layout is a tree of nodes. Four types:

- `block`: shows content. `"content"` is `{ "mod": "<folder>", "props": {...} }`,
  `{ "terminal": "t7" }`, `{ "tab": "active" }` (the shown tab's
  terminals as it arranges them), or `{ "agent": "focused" }` (one agent's
  terminal, full size: the one chosen with `agent.focus` / `agent.next`, else
  the focused pane's agent, else the first agent).
- `row` / `column`: children side by side / stacked.
- `stack`: shows one child (`"active": "<child id>"`), with an optional
  `"header"` (a mod that draws tabs, or `"tabs"` for a plain built-in strip).

Properties any node can have:
- `id` (unique; commands use it), `size`: `{ "px": 240 }` or `{ "weight": 2 }`
  (shares of what fixed siblings leave), `min` / `max` (px), `hidden`.
- Paint: `background` (a color; `{ "gradient": ["#2a6cbd", "#0b2a57"], "angle": 165 }`;
  or `{ "image": "backgrounds/sky.jpg", "fit": "cover" | "contain" }`, a path in
  the home folder), `border` (`{ "width": 1, "color": "border" }`), `radius`,
  `shadow` (`"sm" | "md" | "lg"`), `focus` (`{ "border": {...} }` when the
  focused pane is inside).
- `padding`: space inside the node's edge, px: `16` or `[vertical, horizontal]`.
- row/column: `gap` (px between children), `divider` (`{ "width": 1, "color": "border" }`),
  `resizable` (default true: drag the boundary). This applies to that row/column only.
- `movable` (default true): panes can be dragged by the app's top-center grip within a split tab.
  Unlike `resizable`, it inherits: the nearest explicit ancestor wins, through the
  tab tree and then the layout's tab block and its ancestors. Root `"movable": false`
  opts the layout out. Composition terminal blocks aren't tab panes and never drag.
  Center drop swaps panes; an edge drop places beside it. Escape or dropping outside
  another pane cancels. Zoomed tabs and one-pane tabs don't drag. The grip appears
  on top-edge hover, regardless of the header's position or presence. Only the grip
  starts dragging; header mods don't need drag handlers. `panes()` exposes `movable`.
- `floating`: blocks over this node (below).
- `window_drag: true`: dragging the node moves the window, a double-click
  maximizes it. A mod's own control inside opts out by stopping the press:
  `.on_mouse_down("left", (_e, cx) => cx.stop_propagation())`.
- Root only: `"titlebar": "none"` hides the system title bar so the layout
  draws its own (a bar mod in a `window_drag` block). macOS keeps its window
  buttons over the layout at `"traffic_lights": [x, y]` (px); leave them
  room. Where the system draws no buttons (`window().buttons`, Linux and
  Windows), the bar draws them with `window.minimize`, `window.maximize`, `window.close`.
  Windows' shipped tab bar and system strip use vector window icons, with a
  restore icon when maximized, rather than font glyphs.
- Root only: `"window_blur": true` blurs what's behind the window where the
  system can (macOS, Windows, some Wayland compositors). Colors with alpha
  then show the desktop through frosted glass: make `background` and
  `canvas` transparent and give the sidebar a translucent `chrome`
  (`"#0b102466"`). Nodes with solid colors stay solid.
- Root only: `"preview": "layouts/<name>.svg"` (or png): the picture the
  settings screen shows for this layout. Draw one when you make a layout;
  without it the person sees a plain frame. New layouts and `themes/*.json`
  show up in settings by themselves.
- Root only: `"terminal_menu": "my-menu"` chooses the mod for terminal
  right-clicks (including Shift+right-click). Omit it for the shipped `menu`;
  an unknown mod logs a warning and falls back to `menu`. Clone a shipped
  layout before changing this field. Other menus are unchanged.
- Root only: `"link_handlers": ["my-browser", "my-viewer"]` chooses which mods
  handle Ctrl-clicks (Cmd-clicks on macOS) in terminals, in order. Clone a
  shipped layout before adding link handlers.
- Root only: `"toast": "my-toast"` chooses the mod that shows notifications
  (Fireflies' own and every `notify()`), in place of the shipped `toast`; an
  unknown mod logs a warning and falls back to `toast`. It gets the same
  `props()`: `{title, body, level, icon, action, timeout, overlay}` (`timeout`
  is optional). The shipped `toast` and Nocturne's also get `fitHeight: true`
  when the notification sets no `height`: the window sizes the card to its
  text (340 wide, at least 72 high, up to most of the window, scrolling
  past that), so they wrap rather than cut lines off. A mod that hands them to the system instead
  (`exec("notify-send", ...)`) closes itself at once
  with `closeOverlay(props().overlay)`. The older name `"toast_mod"` (this fork) still works.
- Root only: `"prompt_mod"`, `"confirm_mod"`, `"palette_mod"` (this fork) choose
  the mods for the name prompt (rename tab/space), the confirm dialog (close a
  space, ...) and the command palette, in place of the shipped `prompt`,
  `confirm` and the frame's palette. Each gets the shipped one's props (prompt:
  `title`, `value`, `hint`, `command`; confirm: `title`, `detail`, `command`,
  and `yes` when a mod opens it: the yes button's words on a phone, what it
  does, else the title names it; palette: none) plus `dialog` (`"prompt"`, `"confirm"`, `"palette"`) and
  `overlay`, keeps its size and spot, and opens with `frame: "none"`: the mod
  draws its own border and background. Run `command.name` with `command.args`
  (a prompt adds `name`) and close with `closeOverlay(props().overlay)`. An
  unknown mod logs a warning and keeps the shipped one.
- On a phone (`phone()`, docs/touch-mods.md) the shipped dialogs draw the same
  answers for a finger, each from its `phone.ts` (`"forms": ["desktop",
  "phone"]`): `menu` a hold's menu at the foot across the overlay, its first
  line naming what it is for (`pane · claude`, `tab · code`), no keys, the
  veil closes it; `confirm` and `prompt` sheets at the foot over the veil
  (cancel, and confirm in the blocked tone or save solid; the veil cancels;
  the prompt's field focused, its return saves); `toast` a line 56 tall in the
  look's menu frame (a tap runs its action, a login's whole command and copy);
  `help` a sheet: ‹ closes, the groups' rows with their keys at the end, the
  filter in the bar, not focused at open. Each draws over the whole box the
  app gives it (the phone's screen; a toast's line where the app puts it); each
  one's `PLACES` says where a finger finds every key, and
  scripts/<mod>-touch.test.ts walks the desktop's key handler against it.
- Root only: `"peek_mod"` (this fork) draws the 34 px bar over a peeked or
  floating terminal in place of the shipped `peek`, with its props
  (`terminal`, `float`, `views`, `overlay`) plus `dialog: "peek"`. Fireflies still frames
  the overlay; read `defaults/mods/peek` for the keep / dock / end / close controls
  and the switch between a float's views (`views`: their names, or null; run
  `float.view {index}`; `terminals()`' `floating_view` says which one shows).
- Root only: `"dialog_mods"` (this fork) maps Fireflies' other screens to the mods
  that draw them instead: `welcome`, `whats_new`, `help` (the keys), `worktree`,
  `machine_add`, `update` (the update note, bottom right), and `prompt`,
  `confirm`, `palette` (as the fields above, which win). Each gets the shipped
  one's props plus `dialog` (that key) and opens with `frame: "none"`, wherever it
  is opened from (the app, a key, or a mod's `openOverlay({mod: "worktree"})`;
  the shipped `worktree` is now a stub that opens the git window's Worktrees).
  A welcome records `setShared("frame.welcomed", "finished" | "skipped")`; a
  what's new calls `presentUpdateNotes(versions)`. The update note gets
  `{label, restart, success, dismissal}` (restart: run `app.update`) in a 460×34 px
  slot it hides itself from. Settings and feedback stay the app's (they follow the
  theme). Nocturne: `defaults/mods/nocturne/screens.ts`. Nocturne's dialogs,
  menus and screens take the keyboard when they open and give it back when they
  close: tab / ← → between a dialog's field and buttons (the focused one lit),
  ↑↓ / j k (ctrl-n / ctrl-p in a list with a search field) move, enter / space
  press, esc closes; a confirm also takes y / n. q closes too wherever no field
  types it (a confirm, a rename's buttons, What's New, the welcome, menus,
  "+ new", windows): it closes what's in front (a menu, an ask, the keys
  overview) and otherwise the whole window, where esc steps back one level
  first. Where a field or filter has the keyboard q is a letter: esc leaves it,
  then q closes. Keep that when drawing your own.
  `{"dialog_mods": {"welcome": "my-screens", "help": "my-screens"}}`
- Root only: `"corners": "square"` (this fork) paints every corner in the window
  square: dialogs, menus, toasts, buttons, inputs, scrollbars, images, mods' own
  `rounded*` included. Default `"round"`: as each asks.
- Root only: `"scrim"` (this fork): what dims the window behind a dialog (and the command palette,
  and windows / popups opened with `scrim: true`),
  `{"color": "#000000", "opacity": 1, "dither": true, "fill": 0.45, "cell": 1}` (color: a
  theme name or hex; dither: a 1-bit checkerboard of it, `cell` px; `fill`: the same
  color at that opacity under the checker, so a dithered scrim can dim past half).
  Default: black at 35%.
- Colors are theme names (`border`, `accent`, `surface`, ...) or `#rrggbb[aa]`.

A personal terminal menu replaces the whole menu; it doesn't merge items.
Create `mods/my-menu/main.js` and `mod.json` (e.g.
`{"place":"none","overlay":{"width":280,"height":100}}`), then set the layout root's
`"terminal_menu": "my-menu"`. It opens as a pointer popup, default 220×260 px;
its `mod.json` overlay width/height override those defaults. It gets
`props()` = `{tab: "pane", target: {pane, terminal}, overlay}`. Always use
`target.terminal` or `target.pane` in actions, not the focused terminal:
right-clicking a different terminal must act on the one clicked. A terminal
shown outside a tab (a layout terminal block, a window) has no pane:
`target.pane` is its block's id, not in `panes()`, so leave out pane items
there, as the shipped menu does. For example:

```js
import { View, div } from "gpui-kit";
import { props, run, closeOverlay } from "herdr";
export default class MyMenu extends View {
  render() {
    return div().id("split-target").child("Split this pane").on_click(() => {
      const {target, overlay} = props();
      closeOverlay(overlay);
      run("pane.split", {pane: target.pane, direction: "right"});
    });
  }
}
```

### The look: on the layout, cascading

A layout's own look wins; settings.json fills what it leaves unset.
The theme picker overrides both. These go
on any node, and the nearest node up the tree wins, so the root sets the
layout's look and a block can differ:

```json
{ "id": "root", "type": "row", "theme": "graphite", "colors": { "accent": "#a7b4c6" },
  "font": "Geist Mono", "font_size": 15, "ui_font": "Geist",
  "terminal_padding": [10, 6], "terminal_opacity": 1, ... }
```

- `theme`: `moonfly` (Nocturne's), `graphite` (Herdr's default look),
  `paper` (light), or the name of a file in `themes/`; `ink`, `moss` and
  `atom-one-dark` still load when named but the pickers (Settings, the
  palette, the menu) no longer offer them; or one for each appearance:
  `"theme": { "light": "paper", "dark": "graphite" }` follows the system's
  light or dark mode (or the person's `appearance`). `app.theme {name}`
  sets the half of the name's lightness. A layout without a theme shows
  settings.json's theme, else graphite or paper. `colors` overrides any theme color by name (see
  `theme()` below), for terminals and panels alike: overrides apply in
  both appearances, so name theme colors (`chrome`, `canvas`) rather than
  writing hex when a layout should work light and dark.
- `themes/<name>.json`: `{ "background", "foreground", "selection",
  "cursor"?, "ansi": [16 colors], "colors"?: {...} }`, all `#rrggbb`; panel
  colors are derived from these, `colors` overrides them. Fireflies ships
  `moonfly` (and `atom-one-dark`, no longer offered). The original unedited Atom One Dark and Win98 theme files
  are upgraded to readable terminal colors; edited theme files are kept.
  A theme named like a layout (`themes/win98.json`) is
  that layout's own: Settings offers it only there.
- Your own theme reaches the mods (this fork): Nocturne and its mods
  (editor, git, github, databases, …) draw only with `theme()` colors, so a
  `themes/<name>.json` picked in the theme menu (or set as a layout's or
  settings.json's `theme`) recolors them too, the nocturne layout's panes,
  borders and focus ring included. What they use: `background`, `foreground`,
  `muted` (dim text, horizons), `dim`, `accent`, `working` / `blocked` /
  `done`, the hues `ansi1`–`ansi6`, `ansi9`–`ansi14` (status, syntax, graph
  lanes, the fireflies' glow), `ansi7` (the moon, the stars) and the edge:
  lines, plates, dithers, the lit row and faint text, drawn in your `input`
  laid opaque over your `background` (moonfly: `#323437`). So for the look,
  set `colors.input` (and `muted`, `accent`) in your theme; a light
  background works (the edge comes out a light grey). `ansi0` and `ansi8`
  color only terminals (and a CI log's ANSI codes). Writing a mod: use these
  names, never hex; for the edge import `edge(t)`, `tone(t, k)` from
  `@fireflies/tones` (a library every mod may import by name).
- The look beyond colors follows the layout too (this fork): where the
  layout's `scrim` is dithered (`"scrim": {"dither": true}`, as nocturne's)
  the mods draw Nocturne's 1-bit checker fills; anywhere else (`main`,
  Herdr's default look, or your own layout) the same fills are flat.
  `"corners": "square"` squares every corner. Writing a mod: import
  `@fireflies/layout-look` (`flat(color, cell)` first in a dither
  function, `dithered()`, `radius(n)`). The windows open in any layout with
  `mod.open {name}` (the palette's Window rows: Git, GitHub, Databases,
  Processes, Scripts, Notifications; a second run closes): each mod's `mod.json` `overlay`
  says how; Nocturne's own commands (`nocturne.git`, …) exist only there.
- `terminal_line_height`: row height multiplier (default 1, clamped to 0.8..2).
  Text stays centred; joining characters, cursors and images follow the rows.
- `terminal_cell_width`: column width multiplier (default 1, clamped to 0.8..2),
  like Ghostty's `adjust-cell-width` as a percentage (`-5%` is 0.95). Glyphs
  are placed in their cells as Ghostty places them.
- `terminal_scroll_speed`: wheel and trackpad multiplier (default 1, clamped
  to 0.1..5), including mouse reports to programs. Small moves accumulate.
- `font` / `font_size`: the terminals', the Files preview's and the Changes
  diff's (px at zoom 1); `ui_font`: the mods' (their text sizes are their own,
  in px, and follow zoom). Optional: without them a layout uses settings.json's,
  else Fireflies' (JetBrains Mono 14, Geist).
  Fireflies (main) leaves these unset; Terminals sets text size 15, and Fireflies 98
  brings its own fonts.
  JetBrains Mono, Geist Mono and Geist ship with Fireflies; any installed font
  works (a terminal font the machine lacks falls back to JetBrains Mono).
  A layout brings its own fonts: `.ttf`/`.otf` files in a mod's `fonts/`
  folder (or the home's `fonts/`) load at start and on the next look change,
  so a layout and its mod folder travel together (Fireflies 98's do: its pixel
  fonts are in `mods/win98/fonts/`).
- `font_weight` (100..900): the terminals' text weight. Default 500
  (Medium); 400 is Regular, 300 Light, using the family's nearest face.
  Bold text stays at 700.
- `pane_scrollbars` in settings.json (default `true`): show terminal scrollback
  with a slim thumb and track. Drag the thumb or click the track to jump there.
  With little or no terminal padding, the hit lane overlays the last 8px;
  terminal columns do not change. Hidden in alternate-screen programs.
- `terminal_opacity` (0..1): below 1, the background behind a terminal
  (a pane frame's, the layout's gradient) shows through its text.
- Switching layouts switches the look. The theme menu changes the shown
  layout's root `theme`.
- Today only the root's look applies; a block's own look is coming.

### Pane frames

The tab block says how each pane of the shown tab is wrapped:

```json
{ "tab": "active",
  "pane": { "gap": 6, "radius": 6, "background": "surface",
            "border": { "width": 1, "color": "border" }, "focus": { "width": 1, "color": "accent" },
            "header": { "content": { "mod": "pane" }, "height": 30, "position": "top", "reveal": "always" },
            "lone": false } }
```

- The look applies to every pane; `focus` replaces the border while the
  pane has the keyboard; `gap` is the space between panes.
- `header`: a mod drawn on each pane, one copy per pane, with
  `props().pane` and `props().terminal`. It reads its live facts from
  `panes()` (title, name, folder, branch, agent status, focused, zoomed, font_zoom, parked, scroll;
  a mod pane's `props`) and its buttons run pane commands with that pane (`pane.split`, `pane.zoom`,
  `pane.close`). `scroll` is `{ total, offset, len, from_bottom }` for a
  terminal pane's history viewport (`from_bottom` is 0 at the end; `scroll`
  is null on the alternate screen). Reads get current numbers. Mods refresh
  only on transitions between the end, history, and the alternate screen;
  scrolling and output within one of those states do not refresh them just
  because the numbers changed. `position`: `top` or `bottom`; `reveal: "hover"` shows it
  only while the pointer is on the pane, drawn over the terminal so the
  terminal never resizes. The shipped `pane` mod keeps its divider on the
  terminal-facing edge and reads the frame position from `layout()`.
- `lone: true` frames a tab's only pane too (default: only when split).
- `parked`: the chips of parked panes (`pane.park`) in the row under the tab.
  Each chip is a small pane frame (this frame's background, border, radius;
  `focus` while hovered), `gap` below the panes and apart, starting at their
  left edge. `{ "content": { "mod": "…", "props": {} }, "width": 200, "height": 24 }`:
  `content` draws in each chip, one copy per parked pane with
  `props().pane` / `props().terminal` (default: the app writes the pane's
  name and status), `width` (default: as wide as the name; a mod chip 180),
  `height` (default: the header's, else 24). The app handles the pointer on
  chips (click, drag); a chip mod only draws. Nocturne's is `role: "parked"`.
- Each layout has its own, so one can stay bare while another makes
  every pane a card.

### Floating blocks

```json
"floating": [ { "id": "board", "content": { "mod": "board" }, "edge": "left", "align": "center", "peek": 52 } ]
```

A floating block sits over its node, `edge` (`top`, `right`, `bottom`,
`left`) and `align` along it (`start`, `center`, `end`), 12 px in. It sizes
to its content (render nothing to hide it). People drag it anywhere; on
release it springs to the nearest edge and third, and Fireflies saves the new
spot. Clicks and hovers on it never reach what's underneath.

`peek` (side edges only) makes it a drawer: only that many px next to the
edge show until it's hovered, then the rest slides out; it slides back a
moment after the pointer leaves. The mod draws one full layout and never
changes it on hover (that's what keeps it smooth): put what should peek
(status, icons) on the edge side of each row.

Fireflies draws the frame around a floating mod (theme background, border,
rounded corners, shadow; accent border while dragged), like a dialog's,
with 5 px above and below. The mod draws only its content, no panel: on a
side, rows can run edge to edge. It reads `placement()`:
`{ edge, align, vertical, hovered, dragging }`. Lay out vertically when
`vertical` (left/right edges), horizontally otherwise; on the right edge,
mirror rows so their edge side is on the right.

The default window:

```json
{ "id": "root", "type": "row", "divider": { "width": 1, "color": "border" },
  "children": [
    { "id": "sidebar", "type": "column", "size": { "px": 240 }, "min": 40, "max": 480,
      "divider": { "width": 1, "color": "border" },
      "children": [
        { "id": "spaces", "type": "block", "content": { "mod": "spaces" } },
        { "id": "agents", "type": "block", "content": { "mod": "agents" } } ] },
    { "id": "work", "type": "column",
      "children": [
        { "id": "tabs", "type": "block", "size": { "px": 30 }, "content": { "mod": "tabs" } },
        { "id": "main", "type": "block", "content": { "tab": "active",
          "pane": { "gap": 6, "radius": 6, "border": { "width": 1, "color": "border" },
                    "focus": { "width": 1, "color": "accent" } } } } ] } ] }
```

Sidebar on the right: swap the two children of `root`. No sidebar: set
`"hidden": true` on `sidebar` (the user can toggle it: `ctrl-shift-b`).
Narrower than 160px, the sidebar mods draw a compact rail; folding resizes
`sidebar` to 44 (76 on macOS, room for the traffic lights). On macOS,
the tabs also leave room for the window buttons when the sidebar is narrower.
Nocturne's sky folds the same way (cmd-b, `nocturne.fold`) to a rail as wide as
the window buttons need at the person's zoom; it and the open sky list agents
needs you, working, running a command, done, resting; the done and resting ones
sit on the ground above the hills (the rail pairs them up when crowded). A row
takes a press anywhere on it (its full width and half the gap to its
neighbours; on the rail the cell and its padding): click focuses the agent,
right-click its menu, double-click renames it. With more than one machine
(`machines()`), a row of chips under the fireflies' heading filters them by
machine: "all", "this mac" (or "this machine") and one per machine; a chosen
one shows only that machine's fireflies, in the sky, the jar and on the rail
(and `agent.next` walks only those), kept in shared `nocturne.machine`
(`{ "machine": name | null }`; null this one; unset all; a machine that's
gone shows all and keeps the choice). In "all" each firefly's name wears a
small square tag: `~` for this machine, else the shortest start of its name
no other machine shares. With one machine the row isn't drawn. The chips are
in the sidebar's keyboard walk (enter chooses). Pinned agents
(`terminal.pin`, the `herdr.pinned` label) sit above them all in a glass jar
at the top (in the open sidebar a mason jar: a threaded lid, round shoulders,
a sheen down its glass, never shorter than a jar with room under one firefly,
what it holds centered in the glass when it's that short;
on the rail a small one), in the order pinned (the label `nocturne.pinned-at`, ms; a pin
made elsewhere gets one when the sky sees it), keeping their status. Any other
pane can be pinned too (a web page, an editor, a files pane, a plain shell): it
sits as a 28 px tile on a dithered shelf at the jar's foot (clear of the
last firefly's halo, the tiles in from the glass as far as the fireflies'
squares; on the rail 18 px tiles two abreast), in the order pinned, its own
order apart from the fireflies'. A tile wears the pane's icon: a web page its
favicon, an editor, Markdown or preview pane its shown file's type mark in its
tint (as the editor's tabs wear it), a files pane the folder, a terminal its
program's logo (an agent's in its status colour), another mod its mark. A tile is moonlit while its pane is on screen, the
focused one wears the corner ticks; the shelf has no caption line: a tile's
tooltip names it (its name, then its kind, its space when it's another one,
"parked"). A click
or enter goes to it in whatever tab and space (a parked pane comes back);
right-click opens its pane's menu. A shell's pin is its terminal's
(`terminal.pin`, ends with it); a mod pane's is kept in shared
`nocturne.pinned-panes` (`[{pane, mod, props, at, tab?}]`), found again by its mod
and props if a restart gives the pane a new id, and gone once the pane has
been closed for 15 s; a parked pane stays pinned. A web pane's tile goes by
its page's title when browser notes it in shared
`browser.titles` (by slot), else the host it opened on. One tab of a
web pane can be pinned on its own, shown or not, the pane's only tab too (the
tab's right-click menu, a right-click on the bar or `m` in it for the shown
tab, "Pin this tab to the shelf"; the palette's "Pin the tab to the shelf";
the pane's menu, "Pin this web tab to the shelf", for the tab it shows):
a record with `tab` (the web tab's id, kept across restarts), its own tile named
by that tab's title (`browser.tab-titles`, `{ [slot]: { [tab]: title } }`)
and wearing its favicon (`browser.tab-icons`; a whole web pane's tile its
shown tab's, `browser.icons`), keyed `pane:<id>#<tab>` in the jar. Several tabs of a pane, and the pane as a
whole, can each have a tile. A tab's tile is lit (and wears the focus ticks)
only while its pane is on screen and shows that tab (`browser.shown-tabs`);
the pane's other tabs' tiles stay unlit, and the whole pane's tile goes by the
pane. Going to it focuses the pane, then
`browser.show:{"slot": …, "tab": …}` shows the tab (a pane not on
screen yet takes the same wish from shared `browser.show` when it
shows). Closing the tab drops its pin. A whole tab of a space (all its panes,
as the tab strip shows it) can be pinned as one tile too: the tab's right-click
menu ("Pin tab to the jar" / "Unpin from the jar"), `p` on a tab in the strip,
the shelf's "+" menu ("Pin the shown tab here"), the palette or
`nocturne.pin-tab` (the shown tab). Its tile stands under a tab's ear (set in
from its corner, on the tile's top edge, filled with the strip's blue checker
while the tab is shown) and wears the tab's lead pane's mark (its agent's, else
its first pane's); its tooltip names the tab, then "tab", its space and its
panes ("settled" when put away). It is lit, with the corner ticks, while it is
the shown tab. A click or enter shows the tab (`tab.select`: its space too, a
settled tab back, the keyboard to the pane focused in it last); right-click
(or `m` on it in the sidebar) opens its own menu: Show tab, Unpin, Move left /
right, Move to space…, Close tab (the app asks first for what runs there).
The tab stays in its space (there is no "move to the dock" for a tab: it
belongs to its repo). Its record is kept in shared `nocturne.pinned-tabs`
(`[{tab, space, at}]`, keyed `tab:<id>` in the jar), follows the tab into
another space and goes once the tab has been closed for 15 s. A pane of a
pinned tab can have its own tile as well. Pin or unpin
from a firefly's or any pane's right-click menu (open sky and rail), the
palette or cmd-alt-p (`nocturne.pin`: the focused pane, whatever it shows);
`nocturne.pin-up` / `nocturne.pin-down` (cmd-alt-shift-[ / ] on macOS) move a
firefly up or down in the jar, a tile left or right on the shelf.
`nocturne.agent-next` / `nocturne.agent-prev` (the layout's cmd-] / cmd-[, in
place of the core's `agent.next` / `agent.prev`) walk the sidebar top to
bottom as it's drawn, open or folded: the pinned agents in the jar, every tile
on the jar's shelf in its order (web pages, editors, files, shells, whole tabs;
each pinned web tab its own stop), then the other agents under the jar (awake ones, then
those done or idle), then back to the first, and the other way round; a tile is gone to as a click on it goes. The
sidebar's own j / k walk its controls in the same order. The dock
(dock.ts) is a space tied to no folder for panes that belong to no project:
made on first use as `space.new {name: "dock", folder: ~}` (its id in shared
`nocturne.dock-space`), never a repo for the git and GitHub windows, with no
folder, worktree or delete in its menu or keys (`space.close` still closes it;
the next use makes a new one). Any local pane docks: a terminal (an agent's
too: it then flies in the jar), an editor, a files pane, a Markdown or preview
pane, a web page. "Move to the dock" (any pane's menu, the palette,
`nocturne.dock`) moves the pane into a tab of its own there with its state (a
terminal runs on in the core, a mod pane keeps its props) and pins it; its tile
goes back to it, its menu's Close closes it (the app asks first for a running
terminal or unsaved work). A pane on another machine doesn't dock: the dock is
this computer's space. The shelf's last "+" tile opens the dock's menu (a click or a
right click at the pointer; enter or m from the keyboard under the tile): the focused pane, a new web pane
(`nocturne.dock-web`), a new shell in ~ (`nocturne.dock-shell`, pinned once its
terminal is there: shared `nocturne.dock-shell` holds the ask) or a new files
pane at ~ (`nocturne.dock-files`), each pinned; the palette has the same rows. Toasts by key:
`nocturne.toast` does what the newest toast on screen says (as a click would),
`nocturne.toast-close` (or `nocturne.toast-dismiss`) dismisses it, or with no
toast on show Nocturne's update note ("Updated to …", bottom right), which
`nocturne.update-close` closes too. The note keeps a press on it to itself (a
terminal under it doesn't start a selection) and its × closes it on the press. Scripts:
`fireflies do terminal.pin '{"terminal":"t7","pinned":true}'`.
While the pointer is over the sky (open or folded) it carries a firefly's
light: a small dithered diamond in the theme's ansi11 around a pixel + that
trails it and lights the stars, haze and grass near it. Every 2.8 s it
signals as a firefly does, two quick blinks: the + turns into a bright x and
a square ring opens out from it, then rest. It fades when the pointer leaves;
it holds still when the window isn't in front or the system asks for less
motion (nocturne's `glow.ts`, a nested view, so it never redraws the sky).

Nocturne's chrome by keyboard: its sidebar and tab strip are focusable blocks
(`sidebar`, `tabs`), so cmd-alt-left from the leftmost pane enters the sidebar
and cmd-alt-up from a top pane the tab strip; `nocturne.sidebar`,
`nocturne.tabstrip` and `nocturne.header` (the focused pane's header controls)
go straight there and, pressed again, back (macOS: cmd-alt-s, cmd-alt-t,
cmd-alt-.). cmd-alt-n does what the newest toast offers (`nocturne.toast`),
cmd-alt-shift-n dismisses it, or with none the update note (`nocturne.toast-close`). Floating windows:
ctrl-` / ctrl-shift-` pass the keyboard to the next / previous one
(`overlay.focus`). To move or resize it by key, bind `overlay.move` in keys.json, e.g.
`"ctrl-alt-left": {"command": "overlay.move", "args": {"dx": -40}}` (`dw`/`dh` resize). A blue ring or edge marks the
cursor; j/k (↑↓) and h/l (←→) move, tab/shift-tab jump, enter acts, m opens
the control's menu (under the control, above it near the foot; what enter
opens, a deck or "+ new", hangs there too), r renames, esc/q go back to the pane, ? lists every key
of the row the cursor is on (the strip's, the header's, the parked chips') in
a dialog (the chrome has no body to draw it over).

Every Nocturne pane, panel and window has the same key help: its bar ends
with `? keys` (the key in the accent, bright while open; a click toggles it),
and `?` shows the keys overview: KEYS, what it's for and `? esc close` on
top, then each section's keys in an aligned column (sections side by side as
the width allows, one under the other in a narrow panel; long words wrap).
It takes the body's place and the bars stay; `?`, esc or q close it. Where
`?` types (the editor, a filter) its chord opens it (`space ?`, `cmd-k ?`),
and the bar's entry says so. Over a native view (a web page, a PDF, a video)
the view hides while the keys show and comes back as it was; picture in
picture opens them as a popup centred on the player (`at: { over }`). Git's rows run their action
(j k, enter or the row's own key), as lazygit's menu does. Every overview
also opens by command: `<mod>.keys` (agent-graph, browser, editor,
file-tree, git, github, markdown, notifications, pip, preview, scripts,
usage). The drawing is the `@fireflies/keyhelp` library, which every mod
imports by name (`keysHint`, `keysView`, `keysKey`, `hintBar`): a mod of
yours draws the same overview with it.
The sidebar walks the fold key, spaces (n new: the folder list, t new tab, f folder: the same list, w worktree,
d delete: y/n), fireflies (p pin, J/K in the jar) and usage. The tab strip's
rows are the tabs (x close, H/L move, p pin the tab whole to the jar, s move it
to another space, 1-9), its buttons, the bell and "+ new"; the
focused pane's header (name, text size, float, splits, even out, gridify,
park, zoom, ⋯, then close, always the rightmost); the shown tab's parked chips (enter unparks).

Keys, everywhere: cmd-/ (`app.help`) opens Nocturne's keys dialog
(`nocturne/screens.ts` Keys, `nocturne/keymap.ts`): every binding in plain
words, grouped as a map (keyboard focus, spaces, tabs, panes, agents, windows
and panels, in a terminal, in the editor, in the web pane, app), Nocturne's
own keys in place of the global ones they rebind, the core's own (esc closes
the window in front, stops a pane drag, closes a terminal's search). The
keys that give a block the keyboard (sidebar, tab strip, a pane's header,
toasts) open into what works there (enter or a click), as do the parked
chips, menus and panes. Typing filters: every word must match a key, its
words or its group ("focus sidebar"). A binding you add gets its command's
own words. Every pane and window takes ? for its own keys (all of them) and
ends its key bar with that entry; where ? would type (the editor, the script
runner's filter) cmd-k ? does it instead, shown as the bar's last entry.
`<mod>.keys` shows or hides a pane's list by command (the palette's "… keys":
file-tree, -markdown, -preview, -browser, -agents, -usage, -pip,
-github, -scripts, and the editor's `editor.keys`). To show someone
a key: `fireflies do app.help`, then `fireflies do nocturne.keys-filter.focus-sidebar`
(the filter, `-` for spaces) or `nocturne.keys-open.sidebar` (unfolds that block:
sidebar, tabstrip, header, parked, toasts, menus, panes).

Nocturne's usage (the sidebar's USAGE section and the usage pane)
reads Claude's or Codex's limits with this machine's login: one reading per
machine, whatever number of panes, windows or apps show it. The answer, its
time and any back-off are kept in `~/.cache/fireflies/usage-<provider>.json`
(`$XDG_CACHE_HOME`, or `HERDR_USAGE_DIR`), and one app at a time asks. Only
the picked provider is asked: every 3 min while a usage pane is shown in the
active window, every 10 min while an agent works or the window is active,
every 30 min otherwise; opening a pane asks when the last try is over a
minute old, refresh (`r`, `usage.refresh`) at most every 10 s. After
a failed request (a 429 among them) it waits Retry-After when given, else 5,
10, 20 … min up to 2 h, refresh included, and keeps showing the last numbers
with their age. A scratch app (`HERDR_APP_HOME` set to another home than the
default) asks nothing and says "usage is off in a scratch app";
`HERDR_APP_USAGE=1` in its environment turns it on. In nocturne the pane is
the night sky (a candle for the short window, the moon for the week, a sheep);
in a plain layout (`main`, a person's own) it draws two cards on the canvas:
what is left, when it comes back, and a bar with a dot where the clock is.
On a phone (`phone()`, usage/phone.ts; docs/touch-mods.md) the pane is a
sheet: the sky as its head (nocturne's stars, haze and hills behind it; a
plain look none), the provider's name over its plan and the last read, ⋯
read again; the providers as chips, one at a time; the candle's card over
the moon's at the phone's width, each as tall as its scale needs, scrolling;
the sheep at the foot. Nothing else to act on.

An agent's tab on Nocturne's strip and its pane's header wear one mark: the
one its firefly wears in the sidebar, its program's logo with the little
wings (`winged.ts`, one helper for the sidebar, the tabs and the headers; a
12 px mark there), in the colour the sidebar gives its status (working, needs
you, done; idle muted). While it works its wings beat a little and slowly
(only while the window is in front and more motion is fine); it blinks while
it needs you; done and resting hold still, and done wears the sidebar's check
on the mark's corner, as its firefly does. A tab with several agents wears the
mark of the one its status comes from (the most urgent). A plain terminal's
tab and header keep its plain mark, without wings.
Nocturne's pane header by mouse: a click focuses the pane, a right-click opens
its menu, a middle click on the bar (its mark, name, folder or band; not its
buttons) closes the pane as its close button does (`pane.close` without
`confirmed`, so the app still asks about a working agent, a program in front
of the shell or unsaved work). It closes on the release, and only when the
press was on the bar too: a slip can be dragged off first. A parked pane's chip
opens its pane's menu on a right click, and closes the same way, and a tab on the strip on a middle press (`tab.close`,
also asking).
Nocturne's tab strip by mouse: drag a tab along it to move it. The dragged tab
lifts where it is and a blue stake stands in the gap it will drop into: the
half of the tab under the pointer picks before or after it, the strip past the
last tab is the end. Letting go drops it there (`tab.move`); leaving the strip
drops nothing. More tabs than fit scroll sideways: the wheel or the trackpad
over them scrolls the strip while it overflows (while every tab fits, or over
the toolbar, the wheel steps tabs: `tab.prev` / `tab.next`). The shown tab is
always brought into view, clear of the fades: after a switch (key, click,
wheel, command), a new tab, a closed or moved one, and when the strip changes
width; scrolling by hand stays put. A cut-off end fades the tabs into the
night (the left one only while the strip is scrolled) and counts those
beyond it, `‹ n` / `n ›`; a click on a count brings in the next tab that
way. A dragged tab held on a cut-off end scrolls the strip a tab at a time,
its stake by each tab brought in. A tab's right-click menu (or `m` on it in the strip): Rename,
New tab, Pin tab to the jar (pinned: Unpin from the jar, Move left / right on
the shelf), Move to space… and Close. "Move to space…" lists the other spaces
on the tab's machine in the sidebar's order, a worktree's space indented under
its repo's (the sidebar publishes its rows in shared `nocturne.space-rows`,
`[{id, depth}]`), 1-9 keyed; a pick moves the whole tab there
(`tab.move {id, space}`: every pane, the arrangement and sizes, parked panes,
the focus; terminals run on, mod panes keep their props) and shows it there.
For a space's last tab the list says first that its space closes.
`s` on a tab in the strip, the palette's "Move tab to space…" and
`nocturne.tab-to-space` (the shown tab) open that list on its own. Two blue corner ticks mark what's shown: the shown space (its plate in
the open sidebar, its initials on the folded rail), the focused agent in the sky (around its firefly's dotted square,
in the jar too; its name stands in the moonlit path) and on the rail.

Nocturne's toolbar, right of the tabs past a seam (the tabs dissolve into the
night over 48 px in dithered steps, so overflowing ones slip under it; a
dithered band the strip's height), on a dithered plate of its own with a lit
foot that runs under every tool, the bell and "+ new" to the strip's right edge
(each block draws its stretch, `toolGround` in toolground.ts, one file in nocturne and notifications; a tool under the pointer
lights a step above the plate, `toolHover`): ▶ and its runs (the script runner),
the tree mark and its listening ports (processes and ports), files, the git button and its ▾ (Git, Diff, Worktrees, GitHub), the bell,
then "+ new", the last control at the window's right edge (a block of its
own after the bell's, `{ mod: "nocturne", props: { role: "newbutton" } }`; a
layout without it gets "+ new" in the strip before the bell). A drop-down
(▶'s runs, the tree mark's, the ▾'s menu, the bell's, "+ new"'s) closes on a
second press of what opened it (the ▾'s also on a second right-click on the git
button). The strip's keyboard walk goes in that order. "+ new" (cmd-n, `nocturne.new`) drops a menu under it, its right edge on
the button's, inside the window (cmd-n opens it centered; enter on it in the
strip's walk hangs it under the button): where new
things land (a pane beside the focused one, or a new tab; tab flips it), a
grid of panels, three to a row (Terminal t, Web w, Files f: a files pane of its own, not
the docked panel the strip's files button and cmd-e toggle, Agents a, Usage
u, Scratchpad s: the repository's note; Git l, GitHub h, Scripts r, Processes p and Databases b
as normal panes (or tabs); their windows, the diff and worktrees open from the git
button, its ▾, their keys and the palette), every
installed agent (1-9; the ones that aren't installed hide behind a dim
"2 not installed · show" row: enter or a click shows them, again hides them,
remembered in shared `nocturne.newShowMissing`; the numbers never move), then
New space (the folder list, centered), New worktree… and Open worktree….

### Layouts and mods other people made

People share layouts at herdr.dev/layouts and mods at herdr.dev/mods. Each
is a folder laid out like this home: a layout has `layouts/<name>.json` and
the `mods/<name>/` it needs; a mod is a piece for the person's own window,
so it has only `mods/<name>/` and maybe a `keys.json` with the keys it
expects. Both have a `RECIPE.md` (the brief to build it from scratch) and a
`preview.png`. The files are one build of the recipe. Asked to add one
(`herdr.dev/layouts/<owner>/<name>`, `herdr.dev/mods/<owner>/<name>`, or a
folder on GitHub):

1. Read the recipe and every file before writing anything. Before adding,
   tell the person if a mod reaches the network, runs programs (`exec`,
   `hc`) or reads files outside its own folder.
2. Copy the layout file to `layouts/` and each mod folder to `mods/`. Leave
   the recipe and preview out. Never overwrite: if a name is taken (yours
   or Fireflies'), rename the new one: its file or folder, the `mod` names in
   the layout, and the mod's own `mods/<name>/` paths.
3. Fit it to this setup only where its assumptions don't hold (a missing
   program, a name clash) or the person asks. If the files don't work on
   this version, or the person wants it different, build it from the
   recipe instead.
4. A mod's `keys.json`: merge it into the person's. Add its sections and
   keys, and ask before replacing a key they already use.
5. `fireflies check` each mod; for a layout, then `layout.switch {name}`.
   The person's own layout stays as it was; `ctrl-shift-l` switches back,
   and deleting the files removes it.

To share one: put that folder in a public GitHub repo (one folder each if
there are several), write its `RECIPE.md`, save a screenshot of it as
`preview.png` and add the repo topic `herdr-layout` for a layout or
`herdr-mod` for a mod. It shows up at herdr.dev/layouts or herdr.dev/mods
within the hour.

A `RECIPE.md` is a brief: another agent with an empty folder builds the
layout or mod from it. Write it from the real files, in this order:

1. `# Name`, one paragraph of what the person sees, `![Name](preview.png)`.
2. **What you see:** the regions top to bottom or left to right, their
   sizes, colors and type; what each one shows.
3. **How it behaves:** every agent status (working, blocked, done, idle)
   and how it looks; what clicks, keys and hovers do; what moves.
4. **Built from:** the layout's node tree and blocks, each mod and its
   `props` roles, the shipped mods it uses, the `herdr` functions and
   commands it calls, any programs it runs, its art.
5. **Watch out:** what tripped the build up and what a fresh build would
   get wrong; limits (sizes, counts); controls that do nothing yet; what
   it assumes about the setup.
6. **Done when:** checks that prove a build works, each one something the
   build really does.

The person and what they see come first; code only in Built from and
Watch out. Exact over vague (`#ab7748`, 29px, `agent.focus`), and nothing
the build doesn't do.

## Keys: `keys.json`

On upgrade, an untouched keys file from an earlier release gets the current
shortcuts. Any edit, even whitespace, keeps the entire file as yours; new default
shortcuts must then be added by hand.

```json
{
  "global":   { "ctrl-shift-t": "tab.new", "ctrl-shift-o": "pane.split:right", "alt-1": "space.select:1" },
  "terminal": { "ctrl-shift-c": "terminal.copy", "ctrl-left": "send:\u001bb", "ctrl-1": "terminal" },
  "layout:terminals": { "ctrl-shift-pagedown": "space.next", "ctrl-shift-pageup": "space.prev" },
  "mod:editor": { "ctrl-s": "editor.save" }
}
```

- Sections: `global`, `layout:<name>` (while `layouts/<name>.json` shows),
  `terminal` (a terminal has focus), `mod:<name>`. The more specific section
  wins: `layout:terminals` over `global`, `terminal` over both.
- An action is a command (`name`, or `name:value`: the value fills the
  command's first argument), `send:<text>` (types into the terminal),
  `<mod>.<command>` (delivered to that mod's `nextCommand()`), or `terminal`
  (the program gets the key).
- Named, typed command arguments use an object instead of a string:
  `"ctrl-shift-r": {"command": "layout.resize", "args": {"id": "sidebar", "px": 240}}`.
  `command` names an app command; `args` is an object (optional, defaults to `{}`).
  It can pass several arguments, numbers, booleans, arrays or nested objects.
  String actions keep their literal first-argument shorthand, including numeric
  indexes: `space.new:{work}` names a space `{work}`, and `space.new:{}` names it `{}`.
  Invalid binding objects or rejected arguments show an error toast when pressed;
  the key does not go to the terminal program.
- Plain ctrl+letters go to the program unless bound. Programs rely on
  ctrl+c, ctrl+d, ctrl+l, ctrl+r, ctrl+w, ctrl+a, ctrl+e, ctrl+u, ctrl+k,
  ctrl+z and ctrl+[ (Escape); ctrl+alt is AltGr on Windows; option+digits
  and letters type characters on many Mac keyboards (`[`, `@`). Don't pick
  these on your own. If the person asks for one, bind it and tell them what
  it takes from typing.
- Windows AltGr and dead-key compositions type text in terminals. macOS
  dead keys compose accents through native text input; Option keeps its
  keyboard-layout characters rather than acting as Alt.
- On macOS, shifted punctuation shortcuts accept both spellings from the
  current layout: `cmd-shift-]` and `cmd-}` match the same US-layout keypress.
  Existing `keys.json` files don't need to change.
- The macOS menu bar runs the same commands and shows the key that keys.json
  binds to each (string actions only). Rebinding updates the menus live.
- Terminal keys honor the program's negotiated Kitty mode, including on Windows.
- Windows terminal Escape stays separate from the following key.
- Search: `ctrl-shift-f` (Cmd-F on macOS) opens a find bar inside the focused terminal;
  Enter/Shift-Enter moves through matches and Escape closes it while the find field
  has focus. Clicking the terminal puts typing, including Escape, back in the program;
  the bar and its matches stay.
  Each terminal keeps its own query, and reopening selects it so typing replaces it. Search covers the screen and scrollback without replacing text selection.

## Commands

The one way to change anything; keys, mods (`run(name, args)`), menus and
you use the same list. `fireflies commands` prints every one with its arguments
(which are required) and what it does. Unknown argument names are errors and list
valid names; they never fall back to the current target. For example, closing a
space uses `fireflies do space.close --id <id> --confirmed true`, not `--space`.
Target IDs (`id`, `pane`, `space`, `terminal`) must be strings. Other non-null
types are rejected before a current-target default applies; null means omitted.
The main ones:

- Spaces: `space.new {name?, folder?, tab?, argv?, task?, machine?, focus?}`
  (machine: another machine from `fireflies machine ls`; omitted: the focused space's
  machine for keys and clicks, this computer for scripts; `""`: this computer.
  The space lives there, its tabs and splits stay there, and `spaces()` gives
  each space's `machine`, null here. Without folder, its terminals start in
  the focused terminal's folder when that terminal is on the same machine,
  else in that machine's home),
  `space.close {id?, confirmed?}`, `space.rename {id?, name}` ("": Fireflies' name again),
  `space.folder {folder, id?}` (attach a space to a folder; its open terminals stay where they are),
  `space.move {id, index}`, `space.select {index | id}`, `space.next`, `space.prev`.
  With no `argv`, the target core chooses that machine's default shell (PowerShell 7 when available on Windows).
- Tabs: `tab.new {name?, space?, folder?, argv?, task?, focus?}` (argv: an
  agent to run, task: its first message). Agents run in your interactive
  shell (including fish), which stays open after the agent exits. A terminal
  that exits with a nonzero code within two seconds of launch shows an error
  toast with its exit code and last output lines. Or `tab.new {name?, space?, mod,
  props?, focus?}` for a tab whose only pane is a mod (a file, a board; split a shell
  in beside it like any tab), `tab.close {id?, confirmed?}` (closing the last tab
  closes its space and asks first unless confirmed; a tab holding an agent, whatever
  its status (idle too, or one a terminal there started), a program other than the
  shell in front or unsaved work asks the person first however it is closed (keys,
  menus, middle-click, a mod's `run`), naming the agents and counting them, and from a
  script fails unless confirmed; a tab of shells at their prompts just closes),
  `tab.rename {id?, name}` ("": its number again), `tab.move {id?, index | by, space?}`
  (id: default the active tab; index: its place in its space, 1 = first; by: places left (-)
  or right (+), skipping settled tabs as `tab.next` does, wrapping; with `space`, another space on
  its machine: the whole tab goes there, every pane with its arrangement, sizes,
  parked panes and focus, terminals running on, at `index` (default: last), and
  is shown there; the space it leaves closes when that was its last tab),
  `tab.select {index | id}`, `tab.next`, `tab.prev`,
  `tab.settle {id?}`, `tab.unsettle {id?}` (index, next and prev
  skip settled tabs).
- New spaces and tabs are shown at once. `focus: false` on `space.new` or
  `tab.new` keeps the shown space and the target space's selected tab (with no
  space shown, the new space is shown), for work the person looks at later;
  such tabs go last in their space, in the order made. `focus` is a boolean.
- Panes: `pane.split {direction: "right" | "down" | "left" | "up" | "auto", pane?, argv? | mod?, props?}` (a new
  terminal, or a mod pane; left/up put it before the pane, left of or above it; "auto"
  alternates: below a pane whose parent split is side by side, right of one whose parent is
  stacked, right of a lone pane; keys too: `"pane.split:auto"`),
  (`argv` starts in your interactive shell, for its PATH, and the pane ends with it, keeping its
  exit code; that needs sh, bash, zsh, dash, ksh or fish: with other shells (nushell) and on
  Windows `argv` runs directly),
  `pane.split {edge: "right" | "left" | "top" | "bottom", px?, tab?, argv? | mod?, props?, folder?}`
  (instead of `direction`: the new pane along that side of a whole tab, default the shown
  one, spanning its full height or width; `px` fixes its width or height and the rest stays
  flexible; later splits of the other panes stay in the rest of the tab), `pane.close {pane?, confirmed?}`
  (a pane holding an agent, whatever its status, or a mod pane holding unsaved work, an
  editor's, asks the person first, parked ones too; a script passes `confirmed`; a shell
  or another program closes without a word, so tool panes toggle quietly),
  `pane.zoom {pane?}`, `pane.focus {pane | terminal}`, `pane.go {direction}`, `pane.swap {pane?, direction | target}`, `pane.move {pane?, tab? | target?, edge?, space?, name?}`, `pane.equalize {scope?, pane?}`, `pane.resize {direction, step?, px?, pane?}` (step: a share of the tab, default 0.05; or px), `pane.rename {pane?, name}` ("": unnamed again; `panes()[i].name`, kept with its tab; Nocturne's pane header and tab strip show it, after a name given to the pane's terminal),
  `pane.font_bigger {pane?}`, `pane.font_smaller {pane?}`, `pane.font_reset {pane?}` (that pane's
  terminal text only, in the app zoom's tenths on top of it, 0.5–3; the grid refits; kept with this
  screen's view like zoom; `panes()` `font_zoom`, 1 = the app's size),
  `pane.float {pane?}` (its terminal floats over the tab: the pane goes as with `terminal.park`, the
  terminal keeps running).
  `pane.park {pane?, index?}` parks a pane (default: the focused one) in its tab's bottom row:
  the pane leaves the arrangement and shows as a small chip (title and status dot) in a row
  under the tab; its terminal keeps running and it stays the tab's (status, alerts, `ls`
  under `parked`, `panes()` with `parked: true`, closing the tab ends it). A tab keeps one
  pane in place. A parked mod pane keeps running too (a web page plays on). `index` (1 = first) puts the chip at that spot; on a parked pane it only
  moves the chip. `pane.unpark {pane?, target?, edge?}` puts it back and focuses it (default:
  the shown tab's last parked one): beside the pane it was parked from, or beside `target`
  on `edge` ("right" | "left" | "top" | "bottom"); `target` without `edge` takes target's
  place and parks target instead. Click a chip to unpark it; drag a chip along the row to
  reorder, or onto a pane (edge or center, as pane dragging) to put it back there; drag a
  pane's grip onto the bottom of the tab to park it. Focusing a parked pane
  (`pane.focus`, `agent.focus`) unparks it. Closing the last pane in place brings the first
  parked one back. Parked panes live in the machine's layout document, so they stay across
  restarts and every screen shows them. Keys: `pane.park` cmd-shift-m (macOS) / ctrl-shift-m,
  `pane.unpark` cmd-alt-shift-m / ctrl-alt-shift-m; the pane menu has "Park pane", and Nocturne's pane header a park
  button before zoom (hidden on the tab's last pane in place).
  `terminal.park` is different: it takes a terminal out of every tab (no chip).
  `pane.zoom` also makes the pane its tab's focused one (the tab isn't
  selected); on the zoomed pane it unzooms and focus stays.
  `pane.go` prefers the most recently focused pane along the nearest edge in that
  direction; unvisited panes fall back to overlap, then top/left layout order.
  `pane.go` also reaches visible mods whose `mod.json` says `"focusable": true`, and
  starts from that mod while it holds the keyboard.
  `pane.equalize {scope?, pane?}` gives panes even shares of their tab (default: the focused
  pane's): `scope` `"all"` (default) evens every row and column at every level, `"row"` the
  panes side by side with `pane` (its nearest row), `"column"` the panes stacked with it (its
  nearest column; none: an error). Siblings keep their total weight; fixed `px` sizes stay.
  Replies `{ok, changed}`; saved like any layout change. Keys: `"pane.equalize:row"`.
  Nocturne's pane header ▦ button and pane menu open the `equalize-panes` popup
  (all / row / column / as a grid, by letter; esc or q closes it); its palette has Equalize panes / this row / this column,
  and cmd-alt-e (macOS) evens all.
  `pane.resize {direction, step?, pane?}` moves a pane's divider one step (default: the
  focused pane, a mod pane too): `"left"` / `"right"` move the nearest side-by-side split
  around it, `"up"` / `"down"` the nearest stacked one, also in nested splits. With a
  neighbor on that side the pane grows that way; at the tab's edge its other divider moves
  that way instead, so it shrinks (as tmux and vim do). `step` is a share of the tab's width
  or height (default 0.05: ten steps cross half the tab). Stored like a divider drag (weights,
  or the px of a px side; kept across restarts, zoom and parking), with the drag's minimum
  (24 px a side, a pane's own `min` / `max`). A zoomed tab, one pane, or no split that way:
  `{ok, changed: false}`. Keys: cmd-ctrl-left / right / up / down on macOS (`"pane.resize:left"`, ...). Palette: Resize pane left / right / up / down.
  Nocturne's `nocturne.gridify` (palette "Gridify panes", cmd-alt-g on macOS, the pane
  header's grid button with three or more panes, the popup's "As a grid") rearranges every
  placed pane of the shown tab into an even grid: ceil(sqrt(n)) columns, rows filled left to
  right in the tab's pane order, a short last row stretched, then equalized. Terminals and
  mods keep running, parked panes stay parked, focus stays. It moves the panes through a
  holding tab with `pane.move` (which can't move a pane inside its own tab), so the tab
  strip shows a "⧉ gridify" tab for a moment.
  `pane.swap {direction}` uses geometry only. Focus history lasts until the window closes.
  `pane.swap {target}` trades the places of `pane` (default: the focused one) and
  `target`, another pane of the same tab; give `direction` or `target`, not both.
  A swap moves panes, not focus: the focused pane stays focused in its new place.
  `pane.move {tab}` takes a pane (placed or parked, a terminal or a mod; the only one
  of its tab too) to another tab in any space on its machine, beside `target` on `edge`
  or beside that tab's focused pane; no tab or target: a new tab of its own (`name`, in
  `space`). Its terminal keeps running; the tab it leaves closes when emptied. The pane
  menus (shipped and Nocturne's, and a firefly's) list "Move to …" for every tab.
  In Nocturne's (pane and firefly), up to three places stay flat rows; past that one
  "Move to…" row opens a level in place: this space's tabs (a tab's number moves
  there at once), "a new tab", then a row per other space (a space with one tab
  moves at once, one with more opens a level of its tabs). → / l / enter open a
  level, ← / h / esc go back one (a click on its "‹" head too), esc at the top
  closes; a click on a row opens or moves. Any popup item can carry such a level
  (popup.ts `sub`).
  `pane.focus {terminal}` prefers the first visible layout terminal block showing that
  address, then its model pane. Clicking a terminal block focuses it too.
  While a layout terminal block is focused, implicit split/close/zoom/go/swap and
  `terminal.show` fail, as do `terminal.open`/`terminal.keep` with place right/down/left/up/auto
  and no `pane`.
  They never act on the terminal's source pane. An explicit `pane` still targets that
  model pane; composition edits belong to the mod (edit its layout instead).
- Terminals: `terminal.open {argv?, folder?, place?, name?, pane?}` (place: "tab" (default),
  "right" | "down" | "left" | "up" | "auto" of `pane` (default: the focused one; directions as
  `pane.split`), or "float"; `folder` sets the starting directory for tabs and splits, with or
  without `argv`; `argv` starts in your interactive shell wherever it goes: a tab's shell stays
  after it, a split ends with it; only with sh, bash, zsh, dash, ksh or fish: other shells
  (nushell) and Windows don't give `argv` that shell's PATH, and a split there runs `argv` directly),
  `terminal.kill {terminal}`,
  `terminal.keep {terminal, place?, pane?}` (the same places, but no "float"), `terminal.park {terminal}`,
  `terminal.peek {terminal, float?}` (peek over the tab, with keep-as-tab, dock and close;
  `float: true` shows it as a floating terminal),
  `terminal.open {place: "float"}` starts a terminal without a pane and floats it over the
  shown tab (85% of it, room for lazygit). A float has one overlay, `terminal-peek` (one peek or
  float at a time), with the `peek` bar: ↗ keep (a tab), ⇥ dock (`terminal.keep {terminal,
  place: "right"}`: a split right of the focused pane), ⏻ end (`terminal.kill`) and ✕ (closes
  the float; the terminal keeps running without a pane, so `terminal.peek {terminal, float: true}`
  shows it again). Neither leaves a pane behind. `terminals()` marks the one floating now
  `floating: true` (all others false), so a mod toggles with
  `const f = terminals().find((t) => t.floating); f ? run("overlay.close", { id: "terminal-peek" }) : run("terminal.open", { argv: ["lazygit"], place: "float" })`.
  A float that ends closes by itself.
  Float views: `terminal.open {place: "float", view?: {mod, props?, name?}, show?: 0 | 1}` and
  `terminal.peek {terminal, float: true, view?, show?}` give the float's body two children, the
  terminal (0) and a block of mod `view.mod` with `view.props` (1), one shown at a time (a stack),
  starting with `show` (default 0). `float.view {index: 0 | 1}` switches the open float and gives
  the shown one the keyboard (the terminal, or the mod if its `mod.json` says `"focusable": true`;
  it gets `"focus"` from `nextCommand()`). Both stay alive while hidden. `terminal.peek` with the
  same view on the terminal floating now only switches to `show` (no reopen). `terminals()` gives
  the floating one `floating_view` (the shown index; 0 for a float without a view) and
  `float_views` (`[its program's name, view.name ?? view.mod]`; null without a view); every other
  terminal has null for both. The bar's props get `views` (the same names, or null), and the
  shipped bar shows a switch between them.
  `terminal.show {terminal?, pane?}`, `terminal.search` (screen and scrollback;
  find bar state stays with that terminal), `terminal.select_all {terminal?}` (selects the whole
  screen and scrollback for copying; only the alternate screen in vim and similar apps;
  Cmd+A on macOS, no default on Linux/Windows), `terminal.copy`, `terminal.paste` (copied
  files, such as Finder's or a clipboard manager's image, as if dropped; an image
  alone as `terminal.paste_image` pastes it), `terminal.paste_image` (Ctrl+V: an
  image, into a terminal on another machine: copied there, its path pasted; on
  Windows, clipboard text is pasted; otherwise Ctrl+V goes to the program, which
  reads the clipboard itself). TIFF and BMP clipboard
  images are converted to PNG before sending,
  `terminal.right_click {to: "program" | "menu", terminal?}` (where right-clicks go
  when the program takes the mouse; kept as its label `herdr.right-click=program`;
  Shift+right-click is always Fireflies' menu),
  `terminal.scroll {lines | pages | to: "top" | "bottom", terminal?}` (moves Fireflies' view of the
  history, not the program: negative lines or pages go up, toward history; pages may be
  fractional, one page is the terminal's rows; on the alternate screen, such as vim or less,
  there is no history, so nothing moves),
  `terminal.select {terminal?, at?: {row, col} | "cursor", mode?: "cell" | "word" | "line"}`
  (replaces the selection, at the program's cursor by default; word/line act like double/triple click),
  `terminal.adjust_selection {terminal?, direction}` (left, right, up, down, page_up, page_down,
  home, end, line_start, line_end; moves the selection's end and follows it in the view;
  fails with no selection), `terminal.clear_selection {terminal?}`.
  These default to the focused terminal, like scroll, and add no default keys or copy mode.
  `terminal.copy` copies the focused terminal's selection. `terminals()` and `focused()` expose
  `selection: {start: {row, col}, end: {row, col}} | null` when the selection changes.
  Start at the cursor with `terminal.select`; use `selection.end` as a copy-mode cursor.
  Cells are zero-based; rows count from the oldest retained history through the active screen,
  so output doesn't move an existing position unless history is pruned or reflowed.
  Selection endpoints are inclusive: start is the anchor, end is the moving end, even when reversed.
  Selection is null when absent or when no terminal view is attached.
  `terminal.pin {terminal, pinned}` (pins an agent to the top of the agent lists;
  kept on the terminal as `herdr.pinned`, so every client of the core shows it, and
  gone when the terminal ends; read it as `agents()` `pinned`). Copy, paste, paste-image and implicit
  right-click targeting follow keyboard focus, including peek and floating terminals;
  with no terminal holding keyboard focus, they use the focused pane or block.
  Dragging a text selection past the terminal's top or bottom scrolls while held;
  releasing stops it. Programs that track the mouse still get their mouse events
  (hold Shift to select text instead). A drag stays with the terminal where it
  started, including its release outside the pane; other panes don't receive it.
  Terminals display Kitty graphics, including Unicode placeholder images used by
  programs such as yazi; partial images and scrolling follow the placeholder cells.
- Agents: `agent.next`, `agent.prev`, `agent.focus {terminal}`.
- Layout: `layout.switch {name?}`, `layout.toggle {id}`, `layout.show {id}`, `layout.hide {id}`,
  `layout.resize {id, px | weight}`, `layout.focus {id}` (the keyboard to a shown block whose
  mod is focusable, as `pane.go` gives it), `layout.select {stack, child}`, `layout.set {layout}`
  (personal tree edits; on shipped layouts only click/look fields change),
  `layout.reset {name?}` (reset a shipped layout and its clicks),
  `layout.clone {name, as?}` (duplicate, then switch; default `<name>-copy`).
- Chromium for web panes (macOS, this fork): inside the app when it was built or installed with it
  (`Fireflies.app/Contents/Frameworks`: `nativeViewCapabilities().chromium.bundled`, installed,
  nothing to download), else not part of the app until the person enables it in
  Settings → Web, which runs `chromium.install`: it downloads the pinned CEF build (about 135 MB)
  into `<app home>/chromium`, checks it against the hash the app pins, and unpacks the framework
  (about 330 MB on disk); a cut or cancelled download (`chromium.cancel`) resumes on the next
  install. `chromium.remove {data?}` deletes it again (`data: true` also its logins and cache,
  `<app home>/chromium/profile`); while Chromium runs, the removal finishes at the next start.
  `nativeViewCapabilities().chromium` says how far it is (`installed`, `phase`: idle,
  downloading, verifying, unpacking or failed, `done` / `total` bytes, `error` in words,
  `engineBytes`, `dataBytes`); once installed, `kinds` lists `chromium` and a mod can make
  `herdr.nativeView.new(id, { kind: "chromium", url })`: a Chromium page (Alloy style: no
  `chrome://` pages, no extensions; VP9, AV1 and Opus play, H.264, AAC and DRM don't) with
  the web view's events (`web.location`, `load.*`, `web.newTab`, `web.icon`, `web.video`) and
  actions (`browser.*`, `web.inspect`), and one of its own: `web.mediaUnsupported { reason,
  codec, sure }` when its page wants media this Chromium can't play (`reason`: `error`, a
  media element's own; `nosource`, a source with nothing playable in it; `drm`, a refused
  DRM request: all `sure`; `probe`, it asked for H.264 or AAC, heard no, then a play
  started and nothing played for 8 s: likely). The browser follows `chromium_video`.
  Chromium starts with the run's first Chromium view, on a later turn than the frame that asked
  for it (so the mod's children under the view show first): that view gets `chromium.starting`,
  then `chromium.started { ok, error }` and is made when its mod draws again. With
  `web_engine` `"chromium"`, at launch a throwaway `fireflies-cef-helper --fireflies-preload`
  loads the framework once (the first load of a new framework file takes macOS seconds, later
  ones ms) and Chromium starts by itself a few seconds after the app; with WebKit, nothing of
  Chromium's runs until a Chromium view is made. A new Chromium page stays
  see-through until it has painted (the mod's children show under it), then fades in.
  Its pages run in CEF's sandbox only when Chromium is inside the app; the downloaded one runs
  without it (docs/security.md). `nativeViewCapabilities().chromium.sandbox` says which once it
  runs (`{ on, why }`, null before), as does the app's log; `FIREFLIES_CHROMIUM_NO_SANDBOX=1`
  turns it off. Building with Chromium: the app's `chromium` cargo feature (off by default; it
  needs the pinned CEF archive's headers as `CEF_PATH`, cmake and ninja), and the
  `fireflies-cef-helper` executable beside the app's own; `fireflies-cef-helper
  --fireflies-bundle <App.app> <Chromium Embedded Framework.framework> [bundle id]` puts the
  framework and helper apps into an app (what `scripts/install-fork-macos` runs).
- Native views (this fork, interface native-view/0): `native.debug` (every native view's frame,
  visibility, focus, content state and recent events), `native.call {key, action, args?}`
  (one whitelisted action, key `<copy>:<id>`). A web view takes a `zoom` prop
  (`herdr.nativeView.new(id, { kind: "web", url, zoom: 1.25 })`, WKWebView page zoom,
  default 1, clamped to 0.25–5): applied on create, and a change to only `zoom` zooms the
  page in place without reloading it.
  Overlays (menus, dialogs, windows, toasts) drawn above a native view cut a hole in it
  instead of hiding it, and a dialog's backdrop dims it; only a pane drag hides it.
  That holds for a native view inside an overlay too (the picture-in-picture player's
  window): every overlay painted after its own one cuts it and dims it (windows first, in
  the order raised, then dialogs, popups and toasts, each in the order opened), never its
  own overlay nor those under it; floating blocks cut the panes below them. `native.debug`'s
  `layers` shows, per mod copy, its layer (`z`, `float`), its holes and its dim.
  A web view is inspectable (right-click "Inspect Element"); its `web.inspect` action returns
  `{ of }`, and a native view `{ kind: "inspector", of }` (in any pane, e.g. a split beside it)
  shows Safari's Web Inspector for that page in its place. For a Chromium view the same
  inspector shows Chrome's DevTools: a Chromium view on the frontend CEF ships, talking to
  the page through a WebSocket bridge inside the app (127.0.0.1, a random token per
  inspector, only the frontend's origin; no remote-debugging port).
  A web view's page may go fullscreen (`WKPreferences.elementFullscreenEnabled`, so
  `document.fullscreenEnabled` is true): WebKit moves the view into a fullscreen window of
  its own and back into its place on Esc; `native.debug` shows it per web view as
  `fullscreen { enabled, state }` (`state`: `none`, `entering`, `in`, `exiting`). A
  mouse's side buttons over a web view don't reach the page: on their release its mod
  gets `web.backButton` / `web.forwardButton` (no data; not while its video is out in a
  `pip` view), to go back or forward as it sees fit (Nocturne's browser: `browser.back` /
  `browser.forward` on the shown tab). A trackpad's two-finger swipe goes back and
  forward in the view itself (`allowsBackForwardNavigationGestures`; off while its video
  is out).
  A web view sends `web.location` (its state: `href`, `title`, `canGoBack`, …) whenever its
  address, history or title changes, also within a page (links in single-page apps, pushState,
  #fragments), so an address bar can follow it; `load.*` alone misses those.
  `load.error` carries `message`, `domain`, `code` and `failingUrl` (the address that failed;
  the view may still show the page before it). Not every one is a failure: NSURLErrorDomain
  -999 is a load cut short by the next one (a redirect, a click while loading), WebKitErrorDomain
  102 a download or a cancelled policy; Nocturne's browser shows neither and words the rest
  ("You're offline.", "a.example doesn't answer."), with retry (`r`) going to `failingUrl`.
  A web view created with `tabs: true` is for a mod that keeps tabs: what would open a window
  (`target=_blank`, `window.open`, the link menu's "… in New Window" items, which then read
  "… in New Tab"), a middle click and a Cmd click on a link are not loaded but sent as
  `web.newTab { url, background, from, popup? }` (`from`: `"window"` in front, `"click"` behind unless
  Shift is held, `"menu"` behind), for the mod to open. Without it a new window loads in place.
  A `"window"` one (`window.open`, `target=_blank`; only from a click) carries `popup`, a token:
  its view was made then, in the page's browsing context group, and waits for the tab. The tab's
  view passes it back (`nativeView.new(id, { kind, url, popup, … })`) and takes that view
  instead of a new one (its address is not loaded again; `url` may be `about:blank` for a
  `window.open("")` whose page sets the address later), so the page keeps its window reference
  and the popup its `window.opener`: a login popup's hand-back. A view no tab takes within
  30 s goes (the page sees it closed); a token nothing waits for any more loads `url` as without
  it. `web.close` (WebKit and Chromium): the page closed itself (`window.close()`, or its
  opener's `popup.close()`); the mod closes its tab (the browser mod shows the opener's tab again).
  Picture in picture (no macOS Picture in Picture): a web view
  created with `pip: true` can hand its page's video to a player. Its `web.pip` action marks the
  biggest (playing) `<video>` (main frame, else the frame that last played one), returns `{ of }`
  and sends `pip.enter { of }` (`pip.start { result | error }`: `"none"` when there is no video);
  again: back. Such a page also sends `web.video { present }` when it gains its first or loses its
  last `<video>` (any frame; `state` has `video`), e.g. to show a PiP button only then,
  and `web.icon { href }` once a page's main document is parsed: its `link[rel~=icon]`
  (an http(s) URL; 32 px or 16 px when it says, else an SVG, else the first), null for none.
  A native view `{ kind: "pip", of }` then takes the page's whole web view and
  lifts the video into the page's top layer to fill it, with the rest of the page hidden, in
  any of the site's layouts (a site moving its player, as YouTube does when the width
  changes, is followed; an embedded player's iframe too); the pane is left empty meanwhile
  (draw a placeholder; the page gets `pip.leave` when it's back). A left press on a `pip`
  view (and its drag and release) goes to the mod's element under it, not the video: in a
  `kind: "window"` overlay it drags the window like any press the mod doesn't stop (past
  4 px; less is a click), so a player window moves by its video too. Right-clicks and the
  wheel stay the page's; `native.debug` shows it per view (`pressAtCenter`). Actions: `pip.toggle`
  (play/pause), `pip.seek { by }` (seconds, back when negative), `pip.mute { muted? }`
  (sound off/on; without `muted`, the other way round), `pip.sync` (nothing): each answers
  with event `pip.state { result: "playing" | "paused", muted, width, height }` (the video's
  own size, for its real shape). While lifted, the video's own controls are hidden. `pip.back` (the page goes
  home playing on, and its pane takes focus, across tabs and spaces, out of a chip too),
  `pip.close` (home, paused), `pip.popOut { colors: { background, foreground, dim, muted,
  border, hover, accent, seam }, snap? }` (a square, resizable window above every app and
  space, with the Nocturne player's bar in its order and sections, ↩ « ❚❚ » sound ◧ ⤓ ⇲
  magnet ? ✕, keeping the video's shape when resized; ⇲, ◧ and ⤓ send the page `pip.popIn
  { of, then }` (`then`: null, `"pane"` or `"park"`, for the player to go on with); the view
  may go). It moves by its bar or anywhere on its video, as the Fireflies player's window: a
  left press on the video that moves 4 pt drags it, less is a click (right-clicks and the wheel
  stay the page's). With `snap` (default true) it snaps to its screen's usable area (menu bar
  and Dock left out, 10 pt in): dragged within 64 pt of a corner or an edge's middle it
  lands exactly there and stays on it as its size or the screens change; it opens on the place
  it sat on last (first: bottom right). Without, it opens in the screen's bottom right corner.
  Its magnet switches that and sends the page `pip.snapped { on }`; its ? shows its keys over
  the video. Clicked, it takes the keyboard: the Fireflies player's keys (`o` back into
  Fireflies), `s` snapping, shift with the arrows or `H L K J` to the next place, `?` / esc. The newest `pip` view of a page holds its video: when another takes it (a pane, out
  of Fireflies), the old one and the page get `pip.moved` (the page's with `{ popped }`). Event
  `pip.ended`: the page went home (also on a new page, a crash, a closed pane, or the video
  leaving the page). One video at a time.
  Nocturne's browser does this with its ⧉ button (command `browser.pip`) and the
  `pip` player, a `kind: "window"` overlay with key `pip` that resizes in
  its video's real shape (`overlay.resizable` once `pip.state` gives the size). While it
  is being resized the video's page keeps its layout, drawn scaled to the new size, and
  is laid out once the size has held 150 ms (the page doesn't relayout on every step). While
  the video is out, the browser pane is parked and comes back when the video goes home or
  into a pane. When it is its tab's only pane, the whole tab is settled instead, after
  showing the tab shown before it (else its neighbor; the only tab of its space: the space
  shown before); ↩ and ✕ show the tab again, into a pane puts it back in the tab bar. The
  only tab of the only space stays shown. The player's bar: ↩ « ❚❚ »
  sound ◧ (into a pane beside the focused one) ⤓ (park: the player becomes a chip in the
  shown tab's parked row, playing on; unparking it brings the window back) ⇱ (out of Fireflies)
  a magnet ? ✕, in four sections with a short dithered seam between them, a step darker than
  the icons (↩ where it came from · « ❚❚ » sound, playback · ◧ ⤓ ⇱ where it goes · magnet ? ✕
  the player's own); the magnet switches snapping (on unless shared `pip.snap` is false; in
  the accent while on): the window snaps to the shown tab's pane grid's corners and edge
  middles (OverlaySpec `snap`), out of Fireflies to those of its screen's usable area; what doesn't fit a
  narrow bar goes into a ⋯ menu before ✕ (play/pause and close stay; a section left empty
  takes its seam along), which lists them in the same sections, a dithered rule between. The
  window moves by its bar or anywhere on its video (a press that moves 4 px; a click on the
  video gives the player the keyboard), out of Fireflies too, and resizes by its edges and corners. The
  control under the pointer shows its name in the bar's title (tooltips would be drawn under
  the video, a native view). Commands
  `pip.toggle`, `.rewind`, `.forward`, `.mute`, `.pane`, `.park`, `.out`, `.back`,
  `.close`, `.keys`, `.snap` (snapping on / off; `pip.snap:on`, `pip.snap:off` set it) and
  `pip.to:<place>` (the window onto a place of the pane grid: `top-left` … `left`, or the next
  one `left`, `right`, `up`, `down`); Nocturne's palette lists them while the player window is
  open. Keys while the player has the keyboard (`overlay.focus`, or a click on it; its bar's
  edge turns blue): Space / `k`, ← → (`h l`), `m`, `b`, `p` pane, `P` park, `o` out, `s`
  snapping, shift with the arrows or `H L K J` to the next corner or edge middle that way,
  `x` / `q` close, `?` these keys; esc gives the keyboard back to the pane.
- App: `mod.clone {name, as?}` (duplicate; default `<name>-copy`), `mod.open {name}` (again: closes it), `overlay.close {id?}`, `overlay.resizable {id, resizable}` (a window's `resizable`, see Windows), `overlay.focus {dir?, id?}` (`overlay.focus:prev` in keys.json), `overlay.move {id?, dx?, dy?, dw?, dh?}` (a window by keyboard, see Windows) and `overlay.snap {id?, on?, to?}` (a window's snapping to the pane grid's corners and edge middles, see Windows), `app.help` (again: closes it), `app.palette` (again: closes it), `app.settings {section?}`
  (sections: `look`, `editor`, `machines`, `alerts`, `updates`; Machines lists, updates, renames and removes ssh machines; settings edit the same files you do).
  `app.check_updates` (only a successful check reports Up to date; a failed check clears the checked time and can be retried), `app.update_core` (a newer herdr-core of this generation, terminals kept;
  never one a package manager owns, nor a fireflies-core), `app.welcome`, `app.whats_new`,
  `app.open_url {url, in?}` (an http(s) page: `in: "app"` a web pane beside the focused one,
  `"system"` the system's browser; default: the `links` setting; the reply says `opened`),
  `editor.open {path, line?, col?, look?, in?, pane?, on?}` (a file in the editor beside `pane`,
  default the focused one, or the editor there already holding it in one of its tabs (that tab
  shows), else as a new tab of an editor in `pane`'s tab (`in: "pane"`: a new editor beside), going to `line` / `col`, one-based;
  `look`: to be looked at, a picture or table drawn;
  `in: "system"` the system's app; see Editing files),
  `markdown.open {path, anchor?, in?, pane?, on?}` (a Markdown file rendered in the viewer beside
  `pane`, default the focused one, or the viewer there already showing it; `anchor` scrolls to a
  heading; `in: "system"` the system's app; a relative path is the pane's folder's; `on` the
  machine the file is on; the reply says `opened` and the absolute `path`),
  `preview.open {path, in?, pane?, on?}` (the same for a picture, PDF, table, SQLite database,
  patch, font or clip, in the preview; a preview pane already in `pane`'s tab shows it instead of
  a new one (the reply says `as: "shown"`; `in: "pane"`: a new one beside); `image.open` is the
  same command),
  `files.open {path, in?, pane?, on?}` (a folder in a new files pane beside `pane`, or the one
  there already rooted at it; `in: "tab"` a tab of its own, `"system"` the system's file manager;
  see Files panes),
  `app.feedback {message?, from?}` (from `"person"` or `"agent"`; opens a review window that drafts a GitHub issue with the message and the app, core and OS versions; Open on GitHub opens the prefilled new-issue page like `app.open_url`, where the person adds screenshots and submits; Fireflies sends nothing itself), `app.reset`,
  `app.theme {name}`, `app.zoom_in`, `app.zoom_out`, `app.zoom_reset`,
  `app.update` (restart into a downloaded update).
  Add machine lists all named ssh-config hosts in a scrollable list. Machines
  that need a password, a new host key or the core installed offer Run in a
  tab (the add in a terminal tab on this computer, where you answer it; the
  dialog closes) and the command to copy; the picker updates once it is added.
  Other machines are added quietly. The command names the core the app runs by its
  full path (`command -v` its command through `exec`, whose PATH has the core's folder
  first), since a shell's PATH may have none; Settings > Machines' login line
  If a Linux server reports that programs stop at logout, its
  added card warns that agents stop when you disconnect and offers the administrator's
  `sudo loginctl enable-linger -- <user>` command with Copy. A warning mark in
  Settings > Machines and the sidebar opens that card; it clears automatically
  after the administrator enables lingering. Older cores show no warning.
  does the same. A machine that needs a login shows
  `fireflies machine login <name>` with Copy in Settings > Machines, its sidebar group,
  the welcome screen and the failed New space toast. If a remote machine was rebuilt
  or replaced and a different core answers there, its sidebar offers Connect:
  explicitly forget the old identity and pair again with the same name and target.
  Other unreachable machines don't offer this.
- Window: `window.minimize`, `window.maximize` (or back), `window.close`.
- macOS: `app.quit`, `app.hide`, `app.hide_others`, `app.show_all`.

When the user runs a command without a required name (a key, a click), Fireflies
asks them. **You never get a dialog**: pass every required argument, or the
command says what's missing.

From a shell:

```sh
fireflies do tab.new --name "fix login" --argv '["claude"]' --task "look at the login bug"
fireflies do pane.split:right
fireflies app ls      # spaces, their tabs (each with its focused pane) and terminals (sub-agents under their parent)
fireflies status      # what's on screen: layout, focus, overlays, zoom, errors from files and mods
fireflies commands    # every command and its arguments
```

`fireflies do` prints what the command made (`{ "space", "tab",
"terminal" }`, `{ "pane", "terminal" }`) or `{ "error": "..." }` and exits 1.

## The person: `settings.json`

What's about the user, never a look:

```json
{ "zoom": 1, "sounds": { "enabled": true } }
```

The Settings window (`app.settings`) works by keyboard too: its section rail
is one stop (↑↓ / j k, or 1-6 from anywhere), tab / shift-tab and ↑↓ / j k
walk the page's controls (a ring marks the one with the keyboard), enter /
space press it, ← → / h l step a stepper or a choice, esc closes an open font
list or a machine's rename first.

- `zoom` scales the whole app: terminals, mods, the layout's px sizes
  (0.5 to 3; the zoom keys change it). Write sizes as designed at zoom 1.
- `sounds`: `{ "enabled": true, "done": "<file>", "blocked": "<file>" }`.
  When an agent needs the person, or finishes while they aren't looking at
  it, Fireflies plays a sound and (unless they're looking) posts a toast that
  goes there when clicked. `done` / `blocked` replace the bundled MP3s
  (path absolute or relative to `~/.config/fireflies/app`). Changes apply live,
  including the Play buttons in Settings > Alerts.
- `core`: the core's binary to use, a fireflies-core or a herdr-core, by its
  path (`"~/.local/bin/hc"`; the bare word `hc` doesn't work). Left out,
  Fireflies looks on PATH, the login shell's PATH, `~/.local/bin`, Homebrew,
  mise, Nix and cargo, and takes a fireflies-core (`ffc`) before a herdr-core
  (`hc`). Naming your hc is the way back to it once ffc is installed: each core
  has its own terminals, machines and window layout, and those of the other
  keep running. A path that is gone counts as left out. Read at start:
  restart Fireflies after a change.
- `iroh`: the phone's way in (`fireflies pair`). Absent or `true`: on, and
  the endpoint starts with Fireflies while a phone is paired (never on a
  fresh install); `false`: off (a running endpoint stops, pairing is
  refused). An object sets it up: `{ "relay": "n0" | "off" | "<iroh-relay
  URL>", "ssh": "127.0.0.1:22" (where sshd listens), "bind":
  "<address[:port]>" (the endpoint's UDP socket), "lan": "auto" | "off" |
  "<host:port>" (the LAN route the QR carries) }`. Changes apply live.
- `worktrees`: `{ "directory": "~/Developer/worktrees" }` sets where the git
  window's Worktrees tab (New worktree) creates checkouts: `<directory>/<repo>/<branch>` (branch
  slashes become dashes). Default: `~/.herdr/worktrees`. Use an absolute path or
  `~` / `~/...`; Windows paths work too. The setting lives in this app's
  settings.json; the path and `~` refer to the space's machine, including remote
  spaces. Read when New worktree opens; existing checkouts are not moved, and
  Open / Remove worktree still use Git's checkout list. No mod clones needed.
  The app does not read the TUI's config.toml; set its `[worktrees] directory`
  to the same place if both should create checkouts together.
- `terminal_line_height` (default 1, 0.8..2), `terminal_cell_width`
  (default 1, 0.8..2) and `terminal_scroll_speed` (default 1, 0.1..5):
  terminal row height, column width and wheel/trackpad speed, used where the
  layout leaves them unset.
- `font`, `font_size`, `font_weight`, `ui_font`: used where the layout doesn't set its
  own. Fireflies (main) leaves these unset. Bigger panels: `zoom`.
- `font_ligatures`: programming ligatures are off by default; set `true` to
  enable them in terminal fonts such as JetBrains Mono and Fira Code. The cursor
  and background changes (including selections) break ligatures so individual cells stay clear.
- `theme`: a theme name or `{light, dark}`; used where the layout sets none.
  The theme picker overrides any layout and stays on that layout.
- `colors`: theme color overrides (`{"accent":"#ff8800"}`), with the same
  precedence as fonts.
- `appearance`: `"light"` or `"dark"` always; absent, the system's. A layout
  with a light and a dark theme shows the matching one.
- Updates: an installed app downloads them by itself and offers Restart and
  What changed. If the app crashes or is killed with a verified newer update
  waiting, the next launch installs it before opening a window. The first
  start after an app update also updates a herdr-core
  to the latest release of the same generation, keeping terminals running.
  Package-managed cores stay with their package manager; Settings shows available releases.
  Fireflies never updates a fireflies-core.
  A core update error can be dismissed with its × or `overlay.close {id:"core-update-error"}`
  until the error changes or the update recovers.
  Settings → Updates keeps app and core actions together;
  its What's new button opens the waiting update's release range, or this
  version's notes, in the What's new window. Reading never clears the waiting-update dot.
  Rare spotlight releases open What’s new after restart, once; otherwise a
  quiet Updated pill lasts for that launch. A build from source never updates.
  Curated notes come from the bundled root `CHANGELOG.md`; remote notes and
  media are optional. `update-notes.json` records the last successful app
  version and presented spotlights; `update-notes-cache.md` caches remote
  notes; `update-notes-media/` caches HTTPS images (including animated WebP clips),
  referenced below its item in the changelog as `![label](https://...)`.
  Each version uses `### New` with `- **Headline.** detail` highlights and
  `### Fixed` with short bullet items. Unsectioned bullets are plain items.
  Notes expose `items` with `headline`, `detail`, `fixed`, and cached `media`
  objects (`path`, pixel `width`, pixel `height`). Highlights use matching cards:
  edge-to-edge media at its original aspect ratio, then headline and detail.
  For local release-media previews only, launch with
  `HERDR_NOTES_MEDIA_DIR=/var/tmp/herdr-notes-media`: URLs under
  `https://media.herdr.dev/<version>/<scene>.webp` use that directory's
  `<version>/<scene>.webp` instead of downloading. Without the variable,
  media uses the normal HTTPS cache.
  Mods use `updates().notes` and `presentUpdateNotes([version])` only
  for spotlight entries actually shown expanded, not collapsed headlines.
  macOS releases require Apple Silicon; Intel Macs must build from source.
  Keep signed macOS bundles unchanged: don't edit their Info.plist or
  re-sign them. On launch, an installed macOS bundle creates or repairs its
  own `~/.local/bin/fireflies`, `ff` and `herdr-app` symlinks, leaving personal files and other
  apps' links alone. Disk-image and translocated launches don't create it.
  Finder launches load the login shell's PATH, with the usual install
  folders as a fallback.
- `links`: `"app"` (default) opens web links in a web pane in Fireflies (macOS,
  the `browser` mod), `"system"` in the system's default browser
  (see Links above). Other schemes always go to the system. Applies at once.
- `web_engine`: `"webkit"` (default) or `"chromium"`: the engine a new web pane opens in
  (cmd-click on a link, "+ new" > Web, `browser.open` without `engine`). Chromium counts
  only while it is enabled (Settings → Web, `chromium.install`); else WebKit. The other
  engine opens from the palette ("New web pane in Chromium" / "… in WebKit", "Reopen the
  page in the other engine") or with `engine` in the browser's props or `browser.open`.
- `chromium_video`: what a Chromium tab does when its page asks for a video Chromium can't
  play (H.264, AAC, DRM): `"fallback"` (default) reopens the page in WebKit at the same
  address and says so in a toast, `"ask"` asks in a toast first, `"error"` leaves the page's
  own error. Settings → Web.
- `option_as_alt`: macOS only, `"auto"` (default), `"on"`, `"off"`, `"left"`, or `"right"`.
  Available in Settings → Keyboard.
  `"auto"` sends Option as Alt on US, US International, ABC and ABC-India;
  other layouts keep native Option text and dead keys. `"on"` enables terminal
  Alt shortcuts (including Option+E without composition); `"off"` keeps native
  Option input on every layout. `"left"` / `"right"` makes only that Option
  key act as Alt; the other types characters. Changes apply immediately, including layout
  switches. Linux and Windows are unchanged.
- `minimum_contrast`: terminal text contrast ratio, `1` (default) leaves
  program colors unchanged. Set it to `1.6` to enable the previous readability
  adjustment, or another number from `1` to `21`. Text below that ratio is
  replaced with near-white or near-black, whichever contrasts more with its
  background; this is a threshold, not a guaranteed resulting ratio.
  Box/block, Powerline and sprite glyph colors are never adjusted.
  Changes apply immediately, including text already on screen.
- `clipboard_write`: `false` blocks terminal programs from writing the local
  clipboard (default `true`, including remote terminals attached in this window).
  OSC 52 accepts base64 UTF-8 text up to 1 MiB: `c` writes the system clipboard,
  `p` writes Linux primary selection. `s` is ignored; cut buffers `0`–`7`
  are treated as the system clipboard.
  Clipboard reads (`?`) are never allowed.
- `editor`: the code editor (Nocturne's `editor`, see Editing files).
  Top-level values apply to every language; `languages` overrides them per
  language id (`languageOf(path)`: `rust`, `typescript`, `tsx`, `javascript`,
  `python`, `go`, `nix`, `lua`, `bash`, `json`, `yaml`, `toml`, `markdown`,
  `css`, `html`, `c`, `zig`, `sql`, `blood`, `csv`, `text`). Each takes `tab_size` (1–16),
  `insert_spaces`, `soft_wrap` (where an editor's wrap starts: off, on for
  `markdown` and `text`; cmd-k z switches it in one editor tab), `format` (an argv that reads the file on stdin
  and prints it formatted), `format_on_save` (off unless set), `server` (the
  language server's argv, or `false` for none) and `server_settings` (what the
  server gets as `workspace/configuration` and `initializationOptions`).
  At the top only, `vim`: whether editors start in vim mode (default `true`;
  Settings → Editor; a pane's own switch overrides it for that pane), and
  `leader`: vim's leader key
  (`"space"`, default; `"comma"`; or a character).
  Without `server`, a language uses the first built-in server found (in the
  workspace's `.envrc` environment, else on PATH, see Editing files);
  none is ever installed. Changes apply to editors opened afterwards.
  ```json
  { "editor": { "tab_size": 4, "format_on_save": true, "vim": true, "leader": "space",
      "languages": { "rust": { "format": ["rustfmt", "--edition", "2024"] },
                     "python": { "server": ["pyright-langserver", "--stdio"] },
                     "go": { "server": false }, "markdown": { "soft_wrap": true } } } }
  ```
- `files`: what a new files pane lists (Nocturne's `file-tree`, see Files
  panes): `{ "hidden": true }` lists dotfiles, `{ "ignored": true }` files
  git ignores; both are left out when unset (the eye switches count what is
  left out). A pane's `H` / `I` switch overrides it for that pane.
- `copy_on_select`: copy a mouse selection to the clipboard on release (default
  `true`). Set `false` to leave the clipboard untouched while keeping the selection
  visible; `terminal.copy` (Cmd+C/Ctrl+Shift+C) still copies it. On Linux, terminal
  selections always set PRIMARY, independently of this setting. Middle-click
  pastes PRIMARY on Linux, does nothing on macOS, and pastes the clipboard on
  Windows. Programs that capture the mouse still receive middle-clicks.
  Hold Shift while dragging in programs that capture the mouse.
- `pane_scrollbars`: `false` hides the scroll position thumb at a terminal
  pane's right edge (default `true`). It shows only when the pane has
  scrollback — never on the alternate screen (editors, pagers) — and
  drags to move through it.
- `system_notifications`: `false` keeps toasts inside the window (default
  `true`). While Fireflies isn't the app in front, every toast (its own
  "needs you" / "finished" notes and every `notify()`) also goes to the
  system's notification center once, with the toast's title and body and no
  sound (the app's own sound plays). A click brings Fireflies forward and
  does the toast's `action` (an agent's note goes to its pane). macOS asks
  for permission with the first one; a build run outside the app bundle
  posts none. Settings > Alerts switches it.

## Programs: `programs.json`

Every pane, agent and terminal carries `program`: its name, icon and tile,
from one table, so every mod shows the same, and the app's own toasts
("Kiro finished") use the same names. An agent's own report wins;
else the program the terminal runs (an interpreter shows what it runs:
`node .../vite` is Vite, `npx vitest` is Vitest); shells are `shell`,
anything unlisted is `program` with a color of its own. The built-in table
has 124 programs (agents, editors, runtimes, tools, databases, infra);
`programs.json` here adds to it or changes entries field by field:

```json
{ "programs": {
    "lazygit": { "name": "Git", "tile": "#f05032" },
    "mytool": { "name": "My Tool", "icon": "my-icons/mytool.svg", "tint": true,
                "tile": "#334155", "color": "#ffffff", "match": ["mytool-dev"] } },
  "shells": ["xonsh"], "interpreters": ["pipx"] }
```

- `icon`: a path in the home folder. `tint: true` for a one-color glyph
  (drawn in `color` on a tile, or the text color), false for a picture.
- `match`: other process names (or agents' `app` names) for the entry.
- `run`: how to start it (`["agent"]` for Cursor), for agents people start
  from a menu: `knownAgents()` lists the entries with one, and whether this
  machine (or another) has them installed. For example, override
  `"claude": { "run": ["my-claude"] }` or add
  `"claude-alt": { "name": "Claude (alt)", "icon": "icons/claude.svg", "run": ["my-claude-alt"] }`
  inside `programs`. Use programs or shell functions, not aliases (the launcher
  does not expand them). On macOS both checks and the menu launcher load login profiles before
  running the agent and leaves an interactive login shell when it ends.
  Codex starts as `codex --no-daemon`: a shared Codex daemon would make later
  sessions use the first terminal's identity and stop with it.
  An explicit key still wins over another entry's `match`, so a personal
  `"python3": { "name": "…" }` keeps its name; only the generic `agent`
  fallback yields to a `match` (Cursor's process is `agent`).
  On remote Unix machines, both the installed-agent check and launcher load
  that user's login/interactive shell for sh, bash, zsh, dash, ksh and fish, so
  its PATH includes shell-configured tools. Other shells keep the sh launcher.
  Local Linux launches keep interactive non-login shells. Local and remote checks
  include functions in bash and zsh; fish checks find executables only. Installation
  checks are cached for up to a minute; changing the commands checks again.
  Invalid JSON is reported in `programs.error` (a valid file has no error).
- It follows what runs in the terminal now (lazygit, nvim), else what it
  started with.

## Mods: `mods/<name>/`

```
~/.config/fireflies/app/mods/<name>/
  main.js       the mod's view, if it has one (or main.ts, TypeScript: see below; main.js wins if both)
  link.js       the terminal link handler, if it has one
  mod.json      where it first appears: { "place": "right" | "left" | "top" | "bottom" | "none", "size": 320 }
  *.js, *.ts, *.svg   more modules ("./ui.js", "./kit.ts"), its own icons
  bin/          programs its terminals run (a shipped mod's are installed executable;
                start one as `${appHome()}/mods/<name>/bin/<program>`)
```

- Renamed shipped mods: the mods that grew out of Nocturne were
  `nocturne-<name>` and lost the prefix: `nocturne-files` is `file-tree`,
  `nocturne-picker` `finder`, `nocturne-agents` `agent-graph` (the plain
  names are stock mods'), every other `nocturne-<name>` is `<name>`. An old
  name still reaches the mod in a saved pane or layout, a keys.json section
  (`mod:nocturne-editor`) or binding (`nocturne-editor.save`) and a command
  (`nocturne-browser.open:…`); its shared keys, localStorage and cache moved
  to the new name on the first start. Write the new names.
- A form (fields and buttons): import `@fireflies/form-keys` (a library
  every mod may import by name). `formKey(stops, at, key,
  modifiers, char)` says what a key does on the focused stop (`{ act: "move",
  to }`, `"submit"`, `"cancel"`, `"press"`, `"step"`, `"flip"`, `"open"`,
  `"type"`: let the input have it: return from your `on_key_down` without
  `cx.stop_propagation()` and without running your own keys, or GPUI counts
  the key as handled and never hands its character to the focused input; a
  `null` (an app chord, ⌥ letters such as ⌥l for @) is let through the same
  way), `formHints()` is the hint line, `ring()`
  the focus ring; stops are `{ id, kind: "text" | "area" | "choice" |
  "multi" | "toggle" | "button", submit? }` in tab order. Tab never reaches
  an `on_key_down` (key bindings run first and the root binds tab to move the
  focus): call `bindTab(cx)` in `init` and wrap the root that tracks your
  focus handle, above the inputs, in `tabActions(el, (e, cx) => this.key(e,
  cx))`; tab and shift-tab then reach your handler as key events, and so do
  ctrl-tab / ctrl-shift-tab from a text field under that root (a text area
  takes plain tab as an indent). A pane that shows a form only at times
  passes a third argument, true while the form has the keyboard: ctrl-tab
  then moves from any stop, and otherwise switches the window's tabs. A
  multi-line field types cmd-enter as a new line and fires `submit` with
  `secondary`: listen for that to submit from it.
- `"launcher"` in `mod.json` puts a mod Nocturne doesn't ship (one installed from
  its own repository) into "+ new" and the palette, nothing in Nocturne naming it
  (a launcher in another shape is left out, and a toast says so once, with where it differs):
  `"launcher": { "title": "Kubernetes", "icon": "icon.svg", "words": "k8s pods",
  "window": true, "pane": true, "key": "k" }`. `key`: its tile's letter in
  "+ new" (one letter or digit; Nocturne's own tiles' letters, q and 1-9 stay
  theirs, and of two launchers asking the same the first by folder name gets
  it). `window`: it opens as its `mod.json` overlay
  (`mod.open`, the tile's and the palette's plain pick); `pane`: as a normal pane
  (`pane.split {mod, props: {slot}}`) or a tab of its own ("+ new" by its landing
  switch, the palette's "… in a pane" / "… in a new tab"). `icon` is an svg in the
  mod's folder, tinted like the other tiles (draw it in `currentColor`, to read at
  11 px). `title` and `icon` also name and mark the mod's own panes: the pane's
  header, its parked chip, its tab and its tile on the shelf (as Databases' and
  every shipped mod's). Nocturne reads every `mods/*/mod.json`
  at its start and whenever "+ new" or the palette opens.
- `"forms": ["desktop", "phone", "tablet"]` in `mod.json`: which forms the mod is drawn for
  (the iOS app bundles only those; left out, the desktop only). See "On a phone or tablet" below.
- `"focusable": true` in `mod.json` lets `pane.go` give a shown copy the keyboard.
  It gets `"focus"` from `nextCommand()`: focus your own handle then
  (`this.handle.focus()`) and handle keys with `on_key_down`. The copy gets `"focus"`
  again after a popup over it closes, and whenever the window focuses its pane
  any other way (a tab or space switch, `agent.next`, a pane closing, the start),
  as a terminal pane gets the keyboard (not while a dialog holds it). It gets it on
  every click into its native view too (a web page): the view keeps the keys it
  types, while the chords it leaves come back to the mod's keys.json section
  (`mod:<name>`). `layout.focus {id}` gives a layout block the
  keyboard the same way, and `pane.focus {pane}` a mod pane; `focused().block` names the layout block that has it (else null).
  Leave with `run("pane.go", {direction})` or `run("pane.focus", {pane})`.
  Without this opt-in, navigation and clicks stay unchanged.

- The first time Fireflies sees a folder, it docks one copy per `mod.json` into
  the shown layout (`"none"`: only where a layout or another mod puts it).
  After that, the layouts decide. Saving any file reloads every copy in place
  (not files the app writes: `jsconfig.json`, `tsconfig.json`, `.d.ts`, hidden ones,
  `node_modules`). The old build's tasks and timers stop: a loop ends at its
  next `cx` use. A broken save keeps the old version running and shows in
  `fireflies status`; its top-level code has already run, so keep side effects
  on `globalThis` out of the module's top level.
- A copy starts the first time it shows, then stays alive while its block is in
  the layout, shown or not (a hidden column, the other child of a stack, a pane
  in another tab or behind a zoom): switching back finds it as it was. Its
  timers keep running while hidden, so poll gently. Another layout starts its
  mods fresh (pane mods belong to their tab and stay); a block removed or given
  another mod or props starts over. `<mod>.<command>` reaches shown copies only.
- Images and SVGs are referenced from `~/.config/fireflies/app`:
  `image("mods/<name>/logo.svg")` (full color), `svg("mods/<name>/icon.svg")`
  (tinted with the text color). Saving an asset under `mods/` updates every
  mod showing it, including images that were missing or invalid on first load.
- The defaults are mods too, read them as examples: `spaces`, `agents`,
  `tabs` (the tab bar), `menu`, `prompt`, `confirm`, `help`, `toast`,
  Terminals' `picker`, `peek`, and `pane` (an
  example pane header, not used by the default layouts). Git worktrees as
  spaces live in the git window's Worktrees tab (above): the space menu's and
  the + menu's New worktree, Open worktree and Remove worktree open it; the
  `worktree` mod is left as a stub that turns `openOverlay({mod: "worktree",
  props: {space, folder?, action, branch?, tab?, argv?}})` into the git
  window with the same request; checkouts go to `<worktrees.directory>/<repo>/<branch>`
  on the space's machine (default `~/.herdr/worktrees`; see settings.json above). The `spaces` sidebar nests worktree spaces
  under their repo's and shows each space's repo, branch, ahead/behind and
  uncommitted changes. Shipped mods are Fireflies'; duplicate with `mod.clone`
  before editing.

### Terminal link handlers

In `mod.json`, declare what the mod can open:

```json
{"place":"none","link_handlers":[{"kind":"file","pattern":"(?i)\\.png$"}]}
```

Herdr offers the same URLs and paths it detects for native clicks, including
recognized paths that are missing or remote. Rules use Rust regex search.
File rules match decoded `file:` paths, and URL rules match the full URI.
Each mod gets the link kind from its first matching rule. Plain paths use the
native diagnostic suffix fallback. Bare filenames and backslash paths are skipped.
The first time a mod has link rules on a personal layout, Herdr adds it to
that layout. Edit `link_handlers` to reorder or remove it.

Export `handleLink(click)` from `link.js` (it can be async). It receives
`{link, source}` and can import the usual functions from `"herdr"`. The source
names the clicked terminal and its machine, cwd, pane, tab and space.
`link.raw` keeps the original text or the OSC 8 destination. `link.path` is
null for remote, unresolved or non-UTF-8 paths. For a file URI, Herdr can verify
a local path when the host is empty or `localhost`. A link handler starts without opening
a view and shares `localStorage` with views of the same mod with null props.
Return `"handled"` when done or `"pass"` to try the next matching mod.
If all pass, a local terminal uses the usual opener target. A matched file
from a remote terminal has no opener target. A load or handler error stops
the click, shows a toast and appears in `fireflies status`.

### Check before you finish

```sh
fireflies check ~/.config/fireflies/app/mods/<name>
```

Loads and renders the mod's view if it has one. It checks link rules and
verifies that `link.js` exports `handleLink` without running the module or
its imports. It exits nonzero with the exact error. Run it after every change.

`init()` runs for real during a check. Import `checking` from `"herdr"` and
use `if (checking()) return;` before starting helpers or writing files.
`checking()` is true throughout a check and false in a live window.
`exec`, `hc` and `writeTextFile` still run during checks and warn when called.

### A mod

```js
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, spaces, theme, run } from "herdr";

export default class Branches extends View {
  init(_props, cx) {
    this.branch = {};
    cx.timer.every(3000, (cx) => this.refresh(cx));
    this.refresh(cx);
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      for (const p of spaces()) {
        // on: a space on another machine runs git there.
        const r = await exec("git", ["branch", "--show-current"], { cwd: p.folder, on: p.machine });
        this.branch[p.id] = r.stdout.trim();
      }
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    return v_flex().size_full().bg(t.surface).p(10).gap(4).text_size(13).children(
      spaces().map((p) =>
        h_flex().id(`b-${p.id}`).gap(8).hover((s) => s.bg(t.raised))
          .on_click(() => run("space.select", { id: p.id }))
          .child(div().text_color(p.active ? t.foreground : t.muted).child(p.name))
          .child(div().text_color(t.dim).child(this.branch[p.id] ?? ""))));
  }
}
```

Rules:
- `main.js` default-exports a class extending `View`. `init(props, cx)` runs
  once; `render(cx)` describes the UI and runs again after `cx.notify()` and
  whenever Fireflies' live data changes (spaces, agents, terminals, focus,
  theme, shared state). Don't poll those.
- Module code runs once per source version and is shared by copies, even after all
  copies close. Keep instance state and host calls in constructor/init, not module
  scope. Each copy gets its own instance and tasks. Views with the same mod
  and props share live `localStorage` values.
- **Never keep a `cx` and use it later.** Every callback gets its own:
  `on_click((event, cx) => …)`, `cx.spawn(async (cx) => …)`,
  `cx.timer.every(ms, (cx) => …)`.
- No `setTimeout`/`setInterval` (use `cx.timer`), no top-level `await` (use
  `cx.spawn` in `init`). Anything slow goes through `exec` or `fetch`.

### TypeScript

A mod's files may be TypeScript (`.ts`, `.mts`): `main.ts` as the entry, any
module beside it, mixed with `.js` files freely. Fireflies doesn't compile
them: it blanks the types out and runs the rest, so lines and columns in errors
and stack traces are the `.ts` file's. A `.js` file is read as it is. Stock
Herdr runs only `.js`: a mod that should run there too stays JavaScript.

- Only syntax that erases works: types, interfaces, generics, `as`,
  `satisfies`, `!`, `import type`, `declare` fields, overloads. Not `enum`
  (a `const` object), `namespace` (a module), constructor parameter
  properties (declare the field, assign it) or `<T>x` (`x as T`): the mod
  fails to load naming the file, line and construct, and the last good
  version keeps running.
- Imports name the file as it is: `import { dither } from "./kit.ts"`; a
  `.js` file imports a `.ts` one the same way. Import types with
  `import type` (or `import { type X }`): a plain import of a type stays in
  the code and fails at load.
- Nothing checks types at run time. Check them: `fireflies types <mod folder>`
  writes `gpui-kit.d.ts` there (every module, `herdr` included) and the app
  writes a strict `tsconfig.json` into a `main.ts` mod's folder (never over
  yours); then `tsc -p <mod folder>` (TypeScript 5.8 or later). A mod folder
  the app can't write into (one linked from the nix store) gets neither: the
  `tsconfig.json` next to this file, rewritten on every start, covers those
  mods against `gpui-kit.d.ts` and `herdr.d.ts` here, so an editor's
  language server finds their modules too (yours in its place is kept). A
  mod in a repository of its own does the same: run `fireflies types .` in
  it after each Fireflies update and keep both files out of git.
- `props()`, `shared()`, `nativeViewCall()`, `terminals()` and anything
  parsed from `exec` or a file are `unknown`: another mod or an older version
  may have written them, so prove what they are before using them (a type
  guard: `isPane(x)`), never with `as`. On Effect, decode them with Schema
  (`@fireflies/kit`, below): typed `shared()` keys, lists and records other
  mods write to read entry by entry.
- Size: put `.id("root").on_size_change((size, cx) => { this.size = size; cx.notify(); })`
  on the root `div()`, `h_flex()` or `v_flex()`. It reports `{width, height}`
  in logical pixels after the first layout and whenever the size changes,
  even with the pointer elsewhere. It does not change `props()`.
- Cleanup: an optional `async close(cx)` on the exported `View` gets one final
  call when its pane, tab, layout-owned slot or overlay goes, and on app quit.
  It is not called for a hidden copy or an inactive tab. Start cleanup inside
  `close()`; don't await work started earlier. Await cleanup directly,
  for example `async close(cx) { await exec("hc", ["kill", this.browser]); }`.
  Closing stays responsive: cleanup has at most 250 ms (shared across copies
  on quit), then unfinished tasks are cancelled. On quit, use `exec(...)` and
  `run("terminal.kill", { terminal: address })`: those go out before the event
  loop stops; other commands may not run. An `exec` already started keeps
  running; don't start new long-lived work in `close`. This is best-effort,
  not a guarantee after a crash or forced termination. The pane is already
  gone when `close` runs (`panes()` may still list it): don't name the
  mod's own "close this pane" action `close`, or it closes the pane twice
  and the person sees "pane.close failed".
- Use `theme()` colors so the mod follows the user's theme.
- **Animate natively, never with a timer.** Every redraw of a mod redraws
  the whole window, so `cx.timer.every(90, () => cx.notify())` for a
  spinner costs real battery. Use `.frames(["⠋", "⠙", …], 90)` (shows
  each string in turn as the element's text), `svg(arc).spin(900)` (turns
  an icon once every 900 ms: a ring spinner, e.g.
  `mods/workspace-chrome/spinner.svg`), or `.loop("opacity", { from:
  0.4, to: 1, period: 1200 })` (also width, height, left, top), and
  `.transition(...)` for changes: they run without your script and stop
  when not shown. Timers are for data (a clock, a fetch), and only as often
  as what they show changes.
- **Something that follows the pointer** (a highlight, a glow): make it a
  nested view, `this.glow = cx.new(GlowClass, props)` in `init`, mounted with
  `.child(this.glow)`, and feed it from `.on_mouse_move((e, cx) => …)` with
  `this.glow.set_props({ x, y })`: only that view is rebuilt, not yours. Skip
  moves that change nothing, and draw nothing once it's out of sight (a loop
  at opacity 0 still runs). Nocturne's sidebar glow (`glow.ts`) does this.
- **Acting on something `render()` reads** (a request another copy left in
  `shared()`, say "rename this"): render can't change state that needs a new
  frame, `cx.notify()` there throws ("not allowed during the `render`
  phase") and the view shows "could not be re-rendered". Note it in render and
  act from a task: `cx.timer.after(0, (cx) => { …; cx.notify(); })`, once per
  request. Nocturne's sidebar and pane header answer their menus' asks so.

### Effect: `effect`, `effect/http`, `@fireflies/kit`

Every mod may import [Effect](https://effect.website) (v4, the version the app
ships) by name: `import { Effect, Schema } from "effect"`, `import {
HttpClient } from "effect/http"`. The app serves them, and its kit for mods,
`@fireflies/kit`, to every mod from one copy (a copy per mod would cost each
some 12 MB). Fireflies' own mods are moving onto it (docs/effect-mods.md in
the source); a mod of yours may use it or not.

- `@fireflies/kit`: `modRuntime(Live)` once per mod (`Live` from
  `@fireflies/kit/live`), then in `init` `fx = runtime.attach(cx, report)`:
  `fx.run(effect)` from any callback (failures go to `report`, the copy
  redraws when it ends, `{ key }` makes runs replace each other), and
  `fx.close()` in `close()` interrupts everything it started.
  `runtime.now(effect)` reads in a render. `Effect.sleep` and schedules run
  on `cx.timer` (there is no `setTimeout`).
- Its services stand for the app: `Exec` (`execOk`, `execJson(schema)`),
  `Hc` for the core in use (`hcOk`, `hcJson(schema)`; `hcName` names a run in a
  message: `ffc send`), `Files` (`read`, `write`,
  `list` a folder), `Shared` with `sharedKey(name, schema)`, `Commands`,
  `Workspace` (`focused`, `agents`, …), `Notify`; tests provide
  `@fireflies/kit/testing`'s layers instead. A list or map other mods write
  to: `sharedKey(name, listOf(item))` / `mapOf(entry)`, read entry by entry.
  `here` / `hereOf` give the folder for a pane opened without one;
  `localStamp(ms)` prints a local "2026-11-16 14:05" (the engine has no `Intl`).
- Decode what comes from outside with Schema: `decodeJson(schema, what)`,
  `decode(schema, what)`; a value of another shape is a `DecodeError` naming
  `what`.
- HTTP: Effect's `HttpClient` over the engine's `fetch` (`Live`), or
  `curlClient(exec.run, { headersFrom })` for a request whose secret a shell
  reads (it reaches curl on stdin, never a command line). Wrap it in
  `policy({ timeout, retries })`: a timeout per attempt, retries of
  idempotent requests only, Retry-After honored.
- `fireflies` is the `herdr` module by the app's own name, every function of
  it: `import * as fireflies from "fireflies"`. `fireflies.core()` says which
  core the window runs on: `{ command, name, env, path }`, for
  fireflies-core `"ffc"`, `"fireflies-core"`, `"FF_"` and the binary, for
  herdr-core `"hc"`, `"herdr-core"`, `"HC_"`. Use it for what a person reads
  and for its folders; to run the core, `hc(args)` is always the one in use.
  A script in a terminal needs none of it: its own address is
  `${FF_TERMINAL_ID:-${HC_TERMINAL_ID:-}}`, and `fireflies <command>` reaches the
  core that terminal belongs to. (An older Fireflies has no such library.)
- The shipped mods' shared parts are libraries too, served the same way and
  open to your mods: `@fireflies/tones` (`edge`, `tone`, `over`),
  `@fireflies/layout-look` (`flat`, `dithered`, `square`, `radius`),
  `@fireflies/keyhelp` (the `?` overview and the bars' `? keys`),
  `@fireflies/form-keys` (a form's keys: `formKey`, `formHints`,
  `tabActions`), `@fireflies/menu-place` (`placeMenu`, `overlayOf`: where a
  menu opens), `@fireflies/dividers` (panels resized by dragging),
  `@fireflies/editor-route` (`openInEditor`: a file to the editor as a tab),
  `@fireflies/envrc` (a folder's direnv environment), `@fireflies/scratch`
  (the scratchpad's note), `@fireflies/toolground`, `@fireflies/usage-limits`.
- A mod in a repository of its own: `fireflies types <dir>` also writes the
  `@fireflies/*` libraries and `fireflies` into `<dir>/node_modules/` (types and
  test code); install `effect` from npm at the version the kit's
  package.json names as its peer. Keep the entry (`main.ts`) free of these
  imports and bring the rest in with `import("./app.ts")` in `init`, so a
  Fireflies too old to serve them shows your sentence instead of nothing.
- Not in the engine: `Intl` (Effect's `DateTime` can't name the local zone:
  `localTime(ms)` from the kit), `AbortController` (don't take the `signal`
  argument of `Effect.tryPromise`).

### On a phone or tablet: the device, the density, `forms`

The Fireflies iOS app runs the same mods (the same `main.ts`, the same
engine) over ssh: a mod asks what it runs on and draws a phone layout from
the same state, reads and actions; no second copy of a mod.

- The device: `device()` of `herdr` answers `{ form: "desktop" | "phone" |
  "tablet", pointer: "fine" | "coarse", insets: { top, right, bottom, left } }`
  (the desktop: `"desktop"`, `"fine"`, all 0). Read it through the kit, never
  by name (an older app has no `device`, and is a desktop): `Device` /
  `device` in an effect (`DeviceLive` is in `Live`; `deviceTest()` from
  `@fireflies/kit/testing` says the phone, `PHONE` at `PHONE_SIZE` 393x852),
  `deviceNow()` in a render (`@fireflies/look`, read once a turn).
- The density (`@fireflies/look`): `density()` gives the sizes for the device
  (`row`, `text`, `small`, `title`, `hit`, `gutter`, `chip`, `button`,
  `head`, `insets`): the desktop's (rows 28, text 12) or a finger's (rows 56,
  text 14, every target 44 or more, the bar's buttons 48). `touch()`,
  `phone()`, `keysShown()` (false by finger: draw no key hints), `dense(a, b)`.
  The touch parts draw in both looks at either density: `sheetHead`,
  `chipRow`, `groupHead`, `touchRow`, `slideUnder`, `actionBar`,
  `barButton`, `field`, `hintLine`, `heldMenu`, `footSheet`, and `pressable` /
  `pressRoot` for a row's tap, hold and sideways swipe. Keep your desktop draw
  as it is and branch on `phone()` to the phone's. In a scrolling column,
  give a line of your own `flex_none()`: a `truncate`d line has no minimum
  height and shrinks to a sliver once the column overflows. Words a person
  must read whole (a question, a gate) wrap (`whitespace_normal()`,
  `touchRow`'s `wrap`) instead of ending in an ellipsis.
- What a finger sends: `pressable` reads both kinds of host. GPUI's gesture
  arena (docs/ios-submodule.md, Touch): a tap as a down and an up at once, a
  swipe from the `on_scroll_wheel` touch phases (a vertical one is left to the
  list), a hold from `on_long_press` (its "started"). Mouse events: left-button
  `on_mouse_down` / `on_mouse_move` / `on_mouse_up`, the hold on a 450 ms
  `cx.timer`. Whichever hold comes first opens the menu, never two.
- Nothing may need a hover, a right-click or a key on a phone: every action a
  key reaches gets a drawn control there, in one of three places: the action
  bar at the foot (the screen's main acts), the row's hold menu (what the
  desktop's right-click menu lists, and the rest of that row's keys), or the
  head's ⋯ menu (what belongs to no row). The action bar keeps clear of
  `insets.bottom` and the sides of `insets.left`/`right`; the top inset is the
  app's sheet's.
- `"forms": ["desktop", "phone"]` in `mod.json` says which forms the mod is
  drawn for: the iOS app bundles only those. Left out: the desktop only (pip,
  win98 and the native web views stay on the desktop). `formsOf(text)` in the
  kit reads it.

### UI

Chained builders with GPUI's snake_case names: `div()`, `h_flex()`,
`v_flex()`; `.size_full()`, `.flex_1()`, `.gap(n)`, `.p(n)`, `.px(n)`,
`.w(n)`, `.h(n)`, `.items_center()`, `.justify_between()`,
`.overflow_y_scrollbar()`; `.child("text")`, `.text_size(n)`, `.font_semibold()`,
`.truncate()`, `.text_color(c)`; `.bg(c)`, `.border(1)`, `.border_color(c)`,
`.rounded(n)`; `.id("unique")` then `.on_click(...)`, `.on_mouse_down("right", ...)`,
`.hover((s) => s.bg(c))`, `.on_scroll_wheel(...)`, `.on_pinch(...)` (a trackpad pinch: `delta` 0.1 is ten percent larger, `local_position`),
`.on_long_press((e, cx) => …)` (touch only: a finger resting on the element; `e.touch_phase` `"started"` is the hold, `e.position`, `e.start_position`; it claims the touch, so its release is no click; a swipe comes as `.on_scroll_wheel` with `touch_phase`); keyboard: `this.h = cx.focus_handle()`
in init, `.track_focus(this.h).on_key_down((e, cx) => …)`, `this.h.focus()`.
`ScrollHandle` from `gpui-base` scrolls a plain `overflow_*_scroll()` or
`overflow_*_scrollbar()` area from code. Create `this.scroll = ScrollHandle.new()`
in `init`, attach `.track_scroll(this.scroll)`, then call
`this.scroll.scroll_to_item(index)` to reveal a zero-based direct child with
only the movement needed. Requests run once after layout; visible children stay put.
Lazy lists: `list` and `uniform_list` come from `gpui-kit`, where `div` is;
`v_virtual_list` and `h_virtual_list` come from `gpui-base`. They need a
definite height from their container: a `flex_1()` chain with no explicit
`h(n)` anywhere lays out at zero and draws nothing. `track_scroll` works on a
plain scroll area and the virtual-list pair; `list` and `uniform_list` keep
their own position, so pair a `Scrollbar` of the same id instead.
`.on_drop((event, cx) => …)` on a plain layout element receives external files as
`event.paths` (absolute paths).
`.id("file-row").drag_paths([absolutePath], { on: machine })` makes a plain layout
element a file/folder drag source for terminals. Omit `on` (or use null)
for local paths; remote paths retain their source machine. Ordinary clicks
still work; dropping outside a terminal cancels without pasting.
A terminal on the source machine receives quoted paths without Enter.
Local files dropped onto a remote terminal are copied there like an OS file
drop; local folders and remote paths dropped onto another machine are refused.
Paths containing control characters are rejected, including clipboard files.
`.on_hover((hovered, cx) => …)` reports pointer entry and exit on buttons
and other interactive controls too.
`.when(cond, (el) => …)`, `.children([...])`. Controls from `gpui-base`
(`Button`, `Checkbox`, `Switch`, `InputState` + `Input`) are unstyled: style
them. Text: `TextView.markdown(id, text)` renders markdown; `EditorState.new({
language, value, readonly, font_family: settings().font_family, syntax: {
keyword: theme().ansi5, ... } })` + `Editor.new(state)` is a code view (readonly)
or editor with syntax highlighting, line numbers and folding. A viewer opens
beside the shell as a pane: `pane.split {direction, mod, props: { file }}`.
The full surface is in `gpui-kit.d.ts` next to this file.

### The `herdr` module

All of it is in `herdr.d.ts`. In short:

- Live data: `spaces()` (each with its tabs, status, name, named, folder,
  machine, branch), `machines()` (name, null for this computer; layout:
  `loading`, `ready`, or `unavailable` on this connection; loading ends on
  the first read even if it fails, and offline machines are unavailable),
  `agents()` (status, app, space, tab, pinned, focused, command: working but
  waiting on a shell command it started; "done" turns "idle"
  once someone looks at it on any client of the core), `terminals()`
  (every core terminal), `focused()`, `layout()`, `theme()` (every color by
  name: background (the terminals', cards), canvas (behind cards), chrome
  (sidebars, bars), surface, popover, raised, hover, selected, border,
  input (a stronger border), foreground, muted, dim, accent,
  accent_foreground, solid and solid_foreground (a primary button),
  selection, working, blocked, done, idle, unknown, ansi0..15; light and
  dark themes name the same ones), `settings()` (with `dark`: the
  appearance now), `keys()`, `commands()` (every app
  command, its arguments and what it does), `layouts()` (the layout names).
  `focused().agent` is the agent an agent block shows.
  `focused().space`/`tab` describe the current window context. With a layout terminal
  block focused, `pane` and `shown` are null; `terminal` and `cwd` describe that block,
  not its source pane. A terminal in a window (`openOverlay` with a `layout`) that has
  the keyboard is reported the same way; pane commands without a `pane` still act on
  the focused pane under the window. Check `focused()?.pane` before offering pane controls.
  `panes()` still lists only model panes; none is focused while a terminal block is.
  For composition navigation: `run("pane.focus", {terminal: nextAddress})`.
  Terminal copy/paste and implicit right-click routing follow the focused block.
- Floating: `placement()` (null unless this copy floats).
- Act: `run(command, args)`.
- Links: `cx.open_url(url)` and a `Link`'s `href` open like a clicked
  terminal link (a web pane, or the system's browser per `links`). For the
  system's browser always: `run("app.open_url", { url, in: "system" })`.
- Overlays: `openOverlay({ mod, props, kind: "dialog" | "popup" | "window", width, height, at, frame })`
  returns an id; the mod gets `props().overlay` and closes itself with
  `closeOverlay(id)`; Esc closes the top dialog or popup. `frame: "none"`
  drops Fireflies' border, corners and shadow so the mod draws its own.
  A popup opens at `at`: the pointer (default: just past the last press, flipped left or up
  near the window's edges so it never covers the press), `{ x, y }` (its top left),
  `{ x, y, w, h, over? }` (hung from a rectangle: under it at its left edge, above it near the
  foot; with `over` measured in that pane's, block's or overlay's own px from its top left), or
  `{ over: id }`, centred on that window (an overlay's id) or pane where it is drawn now, kept
  inside the app window, so it opens over what it belongs to however that got there.
  Menus follow one rule (`@fireflies/menu-place`, which every mod imports): a right click or a click opens
  one at the pointer; a key on a selected row or element (`m`) opens it beside that element;
  a key with nothing selected opens it in the middle. By finger (`touch()`) there is no right
  click and no hover: a hold on the row opens its menu (`pressable`, `heldMenu`), at the foot of
  the view across its width (`placeHeld`), its first line naming the row.
  `notify({ title, body, level, icon, timeout })` posts a notification, drawn
  by the layout-chosen mod (default: `toast`).
- Windows (`kind: "window"`): stay open until closed, over the layout and
  under dialogs; a press the mod doesn't stop drags it (stop it on your
  controls, like a title bar's buttons), it stays where dropped, and the one
  pressed last is on top. Sized by content unless `width`/`height`; at `at`
  or centered. `key: "name"` remembers its spot (opening that key again
  replaces it); `keep: true` with a key reopens it on the next start. A
  layout switch closes windows; kept ones come back with their layout.
  `scrim: true` (this fork) draws the layout's dialog dim (its `"scrim"`) behind the
  window; a click on it closes the window, like a dialog's (the mod's `close()` runs).
  Such a window is modal while it shows, like a dialog: it takes the keyboard when it
  opens and no key reaches a pane or the layout behind it, whatever happens there (a
  tab switch, an agent finishing, a pane closing, a mod or web page behind focusing
  itself); cmd-w / cmd-shift-w close it, not the tab or pane behind. When the
  element holding the keyboard inside it goes away (a row or input no longer drawn),
  or a dialog or popup over it closes, the keyboard goes back to the window and its
  mod gets `focus`. A window without a scrim (the PiP player) only takes the keyboard
  when asked and may give it back to the pane.
  A popup may ask for it too, when it's modal rather than hanging from a button
  (the command palette does in a layout with a `"scrim"`). Dialogs always have
  it: the floating terminal, centered menus, the scripts deck opened by key, the
  picker and the notifications question dialog sit on it.
  `resizable: true` or `{ min: [w, h], aspect, chrome: [w, h] }` lets people resize it by
  its edges and corners (grips just outside it): never below `min` (default 120×80) nor
  bigger than the app window, keeping `aspect` (width / height) once `chrome` (a bar, a
  border) is taken off; a keyed one remembers its size (refit to its aspect when it opens).
  `overlay.resizable {id, resizable}` changes that while it is open; a new aspect refits its
  height at its width now (a player learning its video's real shape).
  By keyboard: `overlay.focus` gives the next window the keyboard and brings it to the
  front (`dir: "prev"` the one before, in the order they opened; past the last, or
  `dir: "none"`, the keyboard goes back to the pane; `id` a given one). While a window
  with a scrim shows there is no pane to go back to: the cycle goes round the windows
  and `dir: "none"` is refused. A dialog or popup opened over a window gives the
  keyboard back to that window when it closes. A mod gets
  `focus` from `nextCommand()`: take the keyboard then (`handle.focus()`), and show it.
  `overlay.move {dx, dy}` moves the window holding the keyboard (else the top one) and
  `{dw, dh}` resizes a resizable one by its right and bottom edges, kept like a drag (and off
  its snapping place). A video player:
  `{ width: 384, height: 238, resizable: { min: [240, 158], aspect: 16 / 9, chrome: [2, 24] } }`.
  `snap: true` makes a window magnetic to the shown tab's pane grid (the outer border of its
  panes together, not the sidebar, tab strip or parked row): dragged within 64 px (on both
  axes) of one of its eight places, the four corners and four edge middles, it lands exactly
  there, its outer edge on the panes' outer edge on whole device pixels; further off it moves
  freely. Dropped on a place it is anchored there and stays on it when the grid changes (the
  app window resized, the sidebar folded, another tab) or the window is resized, until dragged
  off; a keyed one opens on its last place (the first time: bottom right). `overlay.snap
  {id?, on?, to?}`: `on` switches it (off, the window stays where it is, as without `snap`);
  `to` puts it on a place (`"top-left"`, `"top"`, `"top-right"`, `"right"`, `"bottom-right"`,
  `"bottom"`, `"bottom-left"`, `"left"`) or the next place `"left" | "right" | "up" | "down"`
  from the one it is on (else the nearest); default: the window holding the keyboard, else
  the top one.
  A window can hold a layout, terminals too: a terminal keeps its presses
  (selecting text), so give it a mod block to drag by, a title bar:
  `openOverlay({ kind: "window", key: "t7", width: 600, height: 400, layout: { type: "column", children: [{ type: "block", size: { px: 28 }, content: { mod: "my-titlebar" } }, { type: "block", content: { terminal: "t7" } }] } })`.
  An overlay's terminal that nothing else shows gets the size it had before back when the
  overlay closes, so a small window (a password prompt) doesn't leave it small.
- Machine: `exec(cmd, args, { cwd, on, timeout })` (the user's real environment; use this,
  not `process.run`; `on: space.machine` runs there, omitted means local).
  `timeout` is milliseconds, defaults to 30,000 and is capped at 600,000 (10 minutes),
  locally and remotely. It rejects on timeout, if the program cannot start or the machine cannot be reached.
  `hc(args)` (the core in use, `ffc` too: `hc(["read", t])` gives a terminal's text),
  `home()`, `appHome()`, `playSound("done" | "blocked" | file)`.
  `device()`: `{ form, pointer, insets }`, the desktop's `{ form: "desktop", pointer: "fine" }`
  with 0 insets; a phone host answers `"phone"`, `"coarse"` and its safe-area insets.
  `knownAgents({ on })`: the agents people can start (programs.json's
  `run`), most picked first, each `installed` or not there (asked of the
  shell agents start in; a remote Unix machine's login/interactive shell when supported);
  rejects if the check fails (failed checks are not cached); start one with `argv: agent.run`.
  `pickFolder({ prompt })`: the system's folder picker (here only),
  resolves with the folder or null.
- Files: `readTextFile(path, { on })` (here, or on that machine),
  `writeTextFile(path, text, expected)` (here only), and
  `watchFolder(dir)` (here only; poll a remote space's folder): resolves with the changed paths the next time anything
  under `dir` changes. On Linux, Git-ignored directories and Git objects are skipped,
  and trees above 4096 non-ignored directories reject the watch; use a timer fallback.
  macOS and Windows watch recursively, including ignored directories.
  A returned root path means refresh everything (the pending paths are bounded).
  At most 64 folders can have pending watches at once; further folders reject.
  Idle watches can be reclaimed to make room, so reload when starting a watch.
  The returned promise also has `cancel()`: keep it and cancel when you stop
  showing the folder. Cancellation resolves with `[]` and releases this call
  without stopping other callers: `const watch = watchFolder(dir); watch.cancel();`.
  Closing a mod copy cancels its pending calls.
  Files also refreshes on its 10-second timer:
  `cx.spawn(async (cx) => { for (;;) { await watchFolder(dir); this.reload(); cx.notify(); } })`.
- Code (this machine): `highlight(text, language)` (tree-sitter spans `[start, end, name]`
  to color code you draw yourself; `languageOf(path)` names the language), `findFiles(root,
  query)` and `grep(root, query, { mode })` (fff: fuzzy file names and live grep, git-ignored
  files left out), and language servers: `lspStart({ argv, root, settings, idle })` (shared per
  argv and root, initialized for you; `idle`: seconds it runs on once no copy uses it, default
  90, of such servers at most 2 stay, least recently used stopped first), `lspRequest(id,
  method, params, { key })` (a newer request with the same key cancels this one), `lspNotify`,
  `lspNextMessage` (diagnostics, `$/progress` (work under way is replayed to a copy that joins)
  and other notifications), `lspRelease`; documents and their sync are yours. A code editor's
  `EditorState` moves its caret, finds, edits, underlines problems (`set_diagnostics`), writes
  notes after lines (`set_line_notes`), reports the word under the pointer (`on("hover")`),
  says where a place is drawn (`bounds({ line, col })`: its word and the editor's box, window
  coordinates) and whether it has the keyboard (`focused()`),
  gets every keystroke first and may take it (`on("key")`, a modal scheme's), shapes its caret
  (`set_cursor_shape`) and sets several selections (`set_selections`).
  `setUnsaved(note)`: closing this copy's pane or tab asks the person first.
- Window title: `setWindowTitle(title)` sets the OS window's title, which window switchers,
  taskbars and time trackers read. The last call wins; `null` restores `Fireflies`. Call it when the
  title changes, not on every render.
- App icon badge: `setBadge(text)` puts `text` on the app's Dock icon (macOS; other platforms
  ignore it), e.g. `setBadge(blocked ? String(blocked) : null)`. The last call wins; `null` or `""`
  clears it.
- `notify({ ..., action: { name, args } })`: the toast runs the command when clicked.
- This copy: `props()`, `shared(key)` / `setShared(key, value)` (every mod
  sees it; setting re-renders all), `nextCommand()` (key commands for this
  mod: `cx.spawn(async (cx) => { for (;;) { const c = await nextCommand(); …; cx.notify(); } })`).

Mods are trusted code: commands and network access (including `fetch`) are unrestricted.
Other built-ins: `localStorage` (per mod and props, shared by its copies with the same props: a copy
opened again with the same props, in any key order, after a restart too, finds what it kept), `console.log`, `fetch`,
`import * as fs from "fs/promises"` (read in home, write under `~/.config/fireflies/app`).

## The core (`fireflies`, also `ffc` or `hc`)

`fireflies --skill` prints the manual for driving this window;
`fireflies core --skill` prints the manual for running and coordinating programs and agents,
including a small skill you can install with the user's permission.
`fireflies commands` lists app commands and arguments without needing an open window.

- `fireflies ls --json`, `fireflies read t3 --lines 50`, `fireflies run --json --cwd <dir> --label k=v -- <cmd>`,
  `fireflies label t3 k=v`, `fireflies send t3 "text"`, `fireflies wait t3`. `fireflies --help` for all.
- Other machines: `fireflies machine ls`; `fireflies run --on <machine> ...` starts a
  terminal there (`vps/t7`), `fireflies exec --on <machine> git status` runs one
  command there and prints exactly its output. `fireflies` is this machine's
  command: on the other machine the core is `ffc` or `hc`, the same one as here.

## Keep in mind

- A task's `cx` belongs to the copy that started it: `cx.notify()` redraws
  that copy, even when another copy woke it (a shared promise).
- One mod per idea. Don't edit `AGENTS.md` or the generated `.d.ts` files (the app
  rewrites them). Don't touch other mods unless the request
  needs it.
