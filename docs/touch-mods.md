# The mods on a phone: one code base, two forms

Developer, 2026-11-30:

> Also make the mods themeable and prepare them for the ios release so that
> the fireflies ios mods reuse the code and we can use the fireflies repo as
> submodule in the ios repo.

And from his plan for the iOS app (rows d and e):

> d) supports the bundled mods via touch-optimized versions of them (should
> extend the current mods code to let them support a touch optimized ui/ux
> inside the mods)
> e) the mods should be bundled into the ios app too to share code.

So: one code base per mod. The iOS app (GPUI, the same QuickJS engine, its
own `herdr` module over ssh) runs `defaults/mods/<mod>/main.ts` as it is; the
mod asks what it runs on and draws a phone layout from the same state, reads
and actions. No fork of a mod, no `ios/` copy. The design is concept A
(picked 2026-11-22), in
~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept: README.md,
concept-a.html (git), a-panes.html (browser, GitHub, databases, k8s),
a-states.html (the reach and safe-area map), their PNGs in `shots/`.

git and file-tree are the two model mods. This page is how the others follow,
and the checklist each firefly works from: one firefly per group in the table
below, this page and the two model mods enough on their own.

## How a mod goes on a phone

### 1. Pin the desktop first

The desktop must not change in look or behaviour. Before touching the mod,
record its desktop element trees, every state its draw tests know, in both
looks (nocturne, main), and commit their hashes: the test compares them ever
after. The models: `scripts/git-touch.test.ts` (`GT_RECORD=<file>` records)
and `scripts/file-tree-touch.test.ts` (`FTT_RECORD=<file>`). Record twice
and `cmp` the two: a tree that differs from run to run (a temp path, an age)
is normalised before hashing, or the pin is worthless.

### 2. Branch at the top of the render

```ts
import { phone } from "@fireflies/look";
import { phoneWindow } from "./phone.ts";

override render() {
  return drawing(() => (phone() ? phoneWindow(this) : this.drawWindow()));
}
```

`phone()` is false on the desktop (the app's `herdr.device()` says
`"desktop"`, and an app without `device()` is a desktop), so the desktop
runs the same code as before. The phone's draw goes in files of its own
(`phone.ts`, `phone-rows.ts`, `phone-popups.ts`, `phone-acts.ts`): the
big mods' `main.ts` are near the size limit (tests/mods_over_limits.txt
never grows). What the phone keeps beside the view's state (a press, the
held menu, a field) is one small object (git's `Touch`) or a `WeakMap` by
view (file-tree's presses), not a dozen new fields.

### 3. Draw the sheet from the look's touch parts

`@fireflies/look` (density.ts, touch.ts) draws each part in both looks at
the device's density: `density()` gives the sizes (rows 56, text 14, targets
44, the bar's buttons 48 by finger; the desktop's 28, 12, 22, 28).

| part | what it is (concept A) |
| --- | --- |
| `sheetHead(t, d, {id, title, sub, art, plain, back, more})` | the title over its second line; ‹ back one level inside the mod, ⋯ the actions that belong to no row |
| `chipRow(t, d, id, tabs)` | the tabs as chips, scrolling sideways; each chip's target is 44 tall |
| `groupHead(t, d, label, act)` | a group's caps name and its one action ("stage all") |
| `touchRow(t, d, row)` | a row: mark, title, second line, value; `lit`, `indent`, `slide` + `under`; `wrap`: the title wraps instead of an ellipsis (a question a person reads) |
| `slideUnder(t, d, slide, right, left, ready)` | what a swiped row uncovers (stage ✓ in the done tone, discard in the blocked one) |
| `actionBar(t, d, id, rows)`, `barButton`, `field` | the bar at the foot: a field, a line of buttons, the main one solid |
| `hintLine(t, d, text)` | the dim line that says what a finger can do there |
| `heldMenu(t, d, menu, room)` | a hold's menu: at the foot across the view, its first line naming the row |
| `footSheet(t, d, id, kids, close)` | a question or a small form at the foot over the veil |

Read git's `phone.ts` for the whole: `phoneWindow` is the head, the chips,
a scrolling list (`overflow_y_scroll`) and the bar, a popup or a held menu
over it.

### 4. Gestures: tap, hold, swipe

`pressable(el, presses, id, { tap, hold, swipe })` on a row and
`pressRoot(root, presses)` on the sheet's root (its moves and release end a
press); `presses` is a `Presses<Context>` from `@fireflies/menu-place`.
A tap is the row's first act (git: open the diff; file-tree: fold or open);
a hold opens its menu (`heldMenu`); a sideways swipe, only where the
concept gives one (git's stage and discard), runs the common act. A
destructive act asks first, as on the desktop.

What a finger sends (docs/ios-submodule.md, Touch): the phone host feeds
GPUI's gesture arena, which sends a tap as a down and an up at once, a swipe
as `on_scroll_wheel` touch phases (`Presses.wheel`; a vertical one is left
to the list) and a hold as `on_long_press` ("started", GPUI's 500 ms;
`Presses.longPress`). `pressable` also reads mouse events for a host that
sends them (down, moves with the left button held, up; the hold on its own
450 ms timer). Whichever hold comes first opens the menu; the other opens no
second one.

### 5. Every action gets a place

Nothing may need a hover, a right-click or a key: every action a key
reaches today gets a drawn control on the phone, in one of four places:

- the **action bar** at the foot: the screen's main acts (commit, run,
  re-run failed, + file);
- the row's **hold menu**: what the desktop's right-click menu lists, and the
  rest of that row's keys;
- the head's **⋯ menu**: what belongs to no row (push, pull, filters,
  refresh);
- a **finger's own** way, no control: scroll for j/k and paging, the chips
  for panels and tabs, ‹ for esc and back, a tap for enter.

Declare it as data beside the key table and test it. git's
`phone-acts.ts` is the model: `BY_FINGER` (action → the words saying how a
finger does it), `holdActions(ctx)`, `moreActions()`, `BAR_ACTS`, and
`scripts/git-touch.test.ts` walks keys.ts so no action is left without a
place. A mod with no key table (file-tree) lists its keys from its header's
key list in the checklist below and draws each.

What the desktop draws only on hover (a row's chips, a tooltip, a hover
card) is drawn on the phone where a finger reaches it: in the row itself,
the hold menu, or the head.

### 6. Popups are sheets

A mod's own popups keep their state and answers (git's `Popups`): the
phone draws a menu as `heldMenu` (no keys shown) and a confirm, a prompt or
a form as `footSheet` with its buttons (cancel, and the yes: solid, or red
when it destroys). An app overlay a mod opens with `openOverlay` is the
app's to place; `@fireflies/menu-place`'s rule by finger: a hold opens it,
at the foot (`placeHeld`).

### 7. Insets, keys, the look

- The bar keeps clear of `insets.bottom` (the home indicator) and the sides
  of `insets.left` / `right` (landscape); the top inset belongs to the iOS
  app's sheet (its grabber and swipe-down), which the mod doesn't draw.
- No key hints by finger (`keysShown()` is false): no options bar, no `?`,
  no keys in menus. A hardware keyboard still reaches `on_key_down`.
- Both looks on both densities: nocturne square and dithered (1 CSS px
  dither on a phone is the app's scale), plain rounded and flat. The parts
  do it; a mod's own drawing uses `dithered()` as on the desktop.

### 8. The manifest

`"forms": ["desktop", "phone"]` in `mod.json`: the iOS app bundles only
the mods whose forms include its own. Left out: the desktop only. Add
`"tablet"` only once someone drew it (today the touch sizes apply to a
finger-driven tablet, the one-column layout to a phone).

### 9. Tests: the bar

- `scripts/<mod>-touch.test.ts`, its own justfile line (it stands in for
  herdr: process-wide mocks): the desktop's pinned trees; the phone sheet at
  `PHONE_SIZE` (393x852) with `deviceTest()` from `@fireflies/kit/testing`
  (its `device` in the herdr stand-in, its `layer` for effects), in both
  looks; rows 56, targets 44, the bar's `pb` 12 + 34; each gesture driven
  through the recorded handlers (`on_mouse_down` on the row, `on_mouse_up` on
  the root; a hold by the host clock's `advance(450)`); the action-place walk.
- Under "Not verified" in the report: anything only a finger can tell (scroll
  against swipe, the keyboard pushing the bar up, long lists' speed).

## Decisions where the concept is silent (made in its spirit)

1. Density follows the pointer: a coarse pointer gets the touch sizes;
   the one-column layout follows `form === "phone"`.
2. Key hints hide by finger; the device contract has no keyboard field, so a
   tablet with a keyboard attached hides them too.
3. A hold's menu docks at the foot of the view across its width (the k8s
   shot), its first line naming the held row, not at the press.
4. Only the bar pads for `insets.bottom`, the sides for left/right; the top
   inset is the app's sheet's.
5. A mod.json without `forms` is desktop-only.
6. Under the arena a hold is GPUI's long press (500 ms); on the mouse path
   450 ms; drift 10 px, a swipe acts past 72 px and slides at most 112.
7. git's chips: the concept's four, then the window's other tabs.
8. git: on a Staged row a swipe left unstages.
9. git: no +/− line counts (the window reads no numstat).
10. git's bar: "commit N" (a message typed, something staged), "push ↑N"
    when nothing is staged and the branch is ahead; no one-press commit and
    push.
11. git: a tap on a changed file opens the staging view (its lines) with
    discard / hunk-line / stage in the bar; pinch to fit isn't built. Its
    sheet (phone-staging.ts): the head names the file and the side, chips
    switch sides when the file has both (a Staged row opens the staged
    side), the lines without the desktop's frame, a line saying what is
    picked; the bar's words say what each does on that side (discard, by
    line / by hunk, stage; by line / by hunk, unstage), not the key table's
    two-sided labels. A phone picks by hunk first: a line is 18 high.
12. file-tree (no screen in the concept): rows by depth, tap folds or opens,
    hold its menu plus Mark, ⋯ the root's menu with the filters, ‹ back,
    the filter and + file / + folder in the bar, a new name typed there, the
    delete question a sheet; no swipes; no preview split on a phone;
    opened with `select` (the iOS app's "show in files" on a path held in a
    terminal), that file selected.
13. procs: a tap folds a space or a tab, opens a port of the ports chip (as
    enter: a web pane on `http://localhost:<port>`, the deck closes; on
    Developer's phone the iOS app opens it through the machine) and picks
    any other row (going to a terminal is the bar's or the hold's); a port's
    hold menu has "open over https" too (the phone's only). The picked
    process's whole command, pid, parent and uptime show under it. No swipes.
14. procs: the readings are one line under the head (cpu, mem, net, disk
    now); a tap opens every reading in full (the desktop's line under the
    pointer). No graphs on a phone, a process's own neither.
15. procs: the bar holds the find field and the picked row's acts: a process
    end… (asks) and its terminal; a terminal end what runs… and go to it; a
    port copy address, end… and open ↗. Ending asks in a sheet at the foot
    (the desktop's band's words; keep it / end it, then leave it / kill -9).
16. procs: ⋯ holds whose processes, a sort by each column (again: the other
    way, as a column head's click), tree or flat while a number sorts, read
    again. The head drops the deck's move (◧ / ⧉: panes are the desktop's).
17. scripts: a tap on a run watches it, as the desktop's click (a running
    one floats its terminal, an ended one shows its output in the sheet,
    scrolled to its end); a tap on a script only picks it: the bar runs it
    (the desktop's click runs at once; a finger's slip shouldn't). A hold on
    a script runs it, or runs it and watches it.
18. scripts: stopping a running one, or running it again, asks in a sheet at
    the foot (the desktop's chip asks by a second press within 3 s, which a
    finger can't see coming). No ⋯: the deck has no acts beyond its rows.
19. scripts: a switch's password bar (its own small window) stays the
    desktop's drawing.
20. usage: read again is ⋯'s one entry (the desktop's ↻ and `r`); the head
    names the provider with its plan and the read's age; the two cards stack
    at the phone's width, each at the largest scale its width allows (1x on
    a 393 px phone), as tall as that needs, and the body scrolls.
21. databases' chips: the concept's tables · rows · query, with connections
    first and structure and log after (every panel is a chip); a panel's
    own tabs are a second row of chips.
22. databases: a card lists its first 6 columns (+N more); a tap opens the
    row as a form (every column a row), a tap on a value there edits it in a
    sheet, staged until save as on the desktop; the head's ‹ closes the form,
    the bar steps to the row before and after.
23. databases' bar on the rows: the WHERE line (a tap opens it, the filter
    as it stands shown in it) and run (applies it; nothing typed: read
    again); on a query: the editor, run all and run (cancel while it runs).
    Save and discard join any bar while changes are staged.
24. databases: no swipes (no common act on a row the concept names); a hold
    opens the desktop's own menu for what's held (a card: its row's, a
    value: its cell's, which reaches its column's), a pinned connection's
    with move up / down added (the desktop drags it).
25. databases: sort ▾ lists the columns as a held menu, a pick goes ↑, ↓,
    off as the desktop's s does; the filter chip's ✕ clears it.
26. databases: turned sideways (wider than tall) the rows and results are
    the desktop's grid (concept A: "rotate: the grid"); its cell selection
    by drag is the desktop's, not a finger's.
27. databases: the connection and export forms are sheets with their fields
    in a scrolling column, the kind and choices as chips, the toggles as
    rows 44 tall; the keys overview (a hardware keyboard's ?) keeps the
    desktop's drawing.
28. databases: a table tapped in the list shows its rows at once (the rows
    chip); a schema or a database tapped stays in tables, as enter does.
29. github: the top chips are the window's tabs (PRs N · actions · projects);
    one level into a pull request they become the concept's PRs · checks ·
    files · review, where files hands over to git's review (the desktop's
    `d`) and review is the description and conversation. A tap on a pull
    request opens its checks.
30. github: a failing check (one with a job) is unfolded by default to its
    failing step's last 6 lines; a tap folds it; a tap on any other check
    opens its run on Actions (the desktop's enter). The run's jobs and the
    job's log are read on the window's tick while the sheet shows them.
31. github: "full log" is the job's log on the Actions tab (in the mod, not
    a pane: a phone has one pane); "re-run failed" takes the first failing
    check's run; both are in the checks' bar, re-run solid and asking.
32. github: Actions goes one level at a time (runs → a run's jobs, in the
    graph's column order → a job's steps → a step's log), each ‹ one back,
    as the desktop's panels go left to right; no graph on a phone.
33. github: no swipes (nothing in the concept); every act is a tap, a hold
    or a button.
34. github: a board's columns are a second chip row under the tabs; "move to
    <column>" in a card's hold menu lands it on top of that column; folding
    a column, a swimlane and a column's limit stay in ⋯ and change the
    desktop's board (the phone shows every column).
35. github: a form (a new pull request, a workflow run) takes the whole sheet
    (a dozen fields don't fit a foot sheet), drawn for a finger
    (phone-forms.ts, as databases' connection form): each field under its
    name in the look's field() (48 tall, text 14), a toggle a row of 44, a
    list field opens its list as a sheet at the foot (the filter on top, rows
    of 44; a multi stays open until done); the review's commands at text 13;
    cancel / review and back / send in the bar.
36. github: an ask whose act destroys (cancel a run, archive a card) has its
    yes in red ("yes, do it"); the rest a solid "yes".
37. github: a pull request row's trail is its size (+a −d); its square is the
    rollup's tone, hollow while queued.
38. editor: the tabs are chips only with two or more (one file: the head
    names it); a tap on the shown chip opens its menu at the foot (the look's
    chips take taps, not holds), without pop out and pop in.
39. editor: the bar is find · format (a Markdown file outside its preview) ·
    undo · save (solid while unsaved, live when clean; a scratchpad has none:
    it saves itself); redo is in ⋯ (undo is the frequent one).
40. editor: the problems' counts sit in the head's second line with the
    language and line:col; the list is ⋯'s first entry, a held menu whose tap
    goes there and opens the problem's card. No drawer on a phone; next and
    previous problem are that list.
41. editor: the hover card is a sheet at the foot, opened from ⋯ ("what's
    under the caret") or a problem: the desktop's content scrolling inside
    (55% of the height at most), − less / + more for TypeScript's depth,
    definition, close. No pointer card (nothing hovers).
42. editor: read again over unsaved changes asks in a sheet (the desktop's
    cmd-r drops them unasked; a finger's slip shouldn't).
43. editor: a Markdown file keeps its four views in ⋯; split puts the preview
    under the text (the desktop's narrow rule); the rendered view is the
    desktop's drawing at the phone's width.
44. editor: pop out, pop in, the drop zone, tab drags, the preview pane, the
    files pane, the picker and grep are panes and the desktop's: left out.
45. editor: vim, the leader's keys and the ex line stay for a hardware
    keyboard (drawn when a keyboard opens them); the keys overview opens only
    by a keyboard's chord.
46. editor: a drawn tab (a picture, a PDF, a table) is the viewer's drawing;
    as text and close in its bar, the system's app and the path in ⋯.
47. editor: a conflict's answers (reload theirs in red, keep mine) head the
    bar while it lasts, not a sheet: the desktop's line doesn't stop the
    typing either.
48. notifications: the overview's sheet is titled "waiting on you" (the
    desktop's words; the concept calls it alerts), what waits in words under
    it; the chips are all and the three groups with their counts (the
    concept's done and ci aren't this mod's: a finished agent and CI are
    the sidebar's and github's).
49. notifications: a tap opens a request in full, not its pane (the
    concept's alerts land in the pane; go to is in the bar and the menu);
    ‹ goes back to the list; a hold opens the request's menu at the foot
    (the desktop's m, without keys); ⋯ on the list reads again, on a
    request opens its menu.
50. notifications: a permission's answers are the bar's buttons, one per
    option in its terminal's order, the label cut to the width (a yes
    solid, a no in the blocked tone), then yes, but… / no, but…; the line
    is typed in the bar, cancel / send.
51. notifications: a swipe left puts an error away (the concept's "swipe
    left: dismiss"); it is all the mod can put away, so no other row slides.
52. notifications: on a phone no bell runs the engine (the iOS app draws its
    own bell in the sky), so the overview reads the agents itself while it
    is open, at the bell's pace.
53. notifications: the question dialog is a sheet: its questions and the
    review as chips (the desktop's tab / shift-tab), the options as rows (a
    tap picks as a click does; a single choice goes on), "other" typed in
    the bar (drop / keep), submit in the bar; ‹ goes back to the request in
    the overview (the desktop's esc only closes).
54. notifications: the bell (its tooltip, the strip's cursor on it) stays
    the desktop's.
55. agent-graph (no screen in the concept): the graph is fitted to the
    phone's width, but no smaller than 75% (below it a node's second line
    goes); a wider graph is dragged by a finger. ⋯ zooms in, out and fits
    it again; no pinch (not known to reach a mod).
56. agent-graph: a tap on a node opens its details as a whole sheet (‹ back
    to the graph), not the desktop's lower half: an agent's or the session's
    steps (still at the desktop's 11 px: the feed's rows are measured for
    it), a run's or a phase's agents as rows (a tap opens one); the bar
    holds follow, the terminal, ask and a run's fold. A second tap on a run
    doesn't fold it (the bar and the hold menu do).
57. agent-graph: the stats strip is one line under the chips (agents,
    working, done, Σ time, tokens and cost); a tap opens every agent's share
    as a sheet, with the tokens' split the strip's tooltip gives.
58. agent-graph: ⋯ holds what the desktop's keys do with no node: the
    session's own steps, the next working agent (w), every agent's share (s),
    the terminal (f), zoom in / out / fit (+ - 0). The sessions are chips
    only when there are two or more. No swipes.
59. dialogs: each draws over the whole box the app gives its overlay (on a
    phone the screen; the app places it, menu-place's rule): the menu and
    the questions bring their own veil, and the menu stands at the foot of
    that box (393x852 until the box says its size).
60. menu: its first line names what it is for (`pane · claude`, `tab ·
    code`, `space · fireflies`, `Fireflies` for the window's); entries
    that end something (close, remove worktree) are marked ✕ in the blocked
    tone, new ones +; every desktop entry stays, Change folder… too (the
    folder picker is the host's).
61. confirm: cancel and confirm side by side, confirm in the blocked tone
    (the dialog asks before something destructive); the veil cancels.
62. prompt: cancel and save, save solid; the field is focused at open (a
    name is what it's for, the screen's keyboard comes up), its return
    saves; the veil cancels.
63. toast: a line 56 tall in the look's menu frame where the app puts it
    (above the sheet's bar is the app's to place); a tap runs its action and
    dismisses it, as a click does; a login's command shows whole (the
    desktop's tooltip) with copy as a button. No ✕: it goes on its timeout.
64. help: a sheet whose ‹ closes it; the keys are a hardware keyboard's, so
    the filter in the bar isn't focused at open (the screen's keyboard
    would cover the list); each key a row: its words, its section when not
    global, the keys at the end in the accent.
65. markdown: no action bar (nothing to type); ⋯ holds raw or rendered,
    edit, the folder in files, copy the path and read again; ‹ shows in the
    head only after a link to another .md was followed; the home
    indicator's strip stays clear under the text.
66. markdown: the text at 15 px (raw 13); the desktop's 780 px line stays the
    cap (a phone on its side); a task's box is pressed in a 44 px square
    (@fireflies/markdown's `hit` option), drawn at its 12 px.
67. markdown: the keyboard's link picking (tab, enter) and `] [` headings
    are a finger's: tap the link, scroll; no link bar on a phone.
68. finder: ‹ in the head closes the picker (esc); the modes are chips
    (tab); grep's regex and fuzzy lines are in ⋯ (the files mode has no ⋯);
    no preview beside the list (too narrow).
69. finder: a tap on a row opens it as enter does (no hold, no swipe);
    grep's file heads are 44 tall, its lines 56 with their number at the
    end; the query field is alone in the bar (the keyboard's return opens
    the picked row, as the desktop's enter).
70. preview: only the pane draws the phone's sheet; a viewer embedded in
    another mod (the files pane's split, the editor's drawn tabs) keeps its
    look there.
71. preview: the bar holds the kind's steps (fit and 100% with the scale
    between, fit solid while zoomed; ‹ page p/N page ›) and the folder's
    files (‹ i/N ›); the rest of the desktop's bar and keys is in ⋯ (open in
    its app, which opens on the computer; edit as text, the folder in files,
    copy, turn right and left, the background, a PDF's first and last page, a
    patch's next and previous file, open in Databases, read again).
72. preview: a picture zooms by pinch and pans by a drag where the arena
    gives them; a double tap fits or shows 100% (the desktop's double
    click); tables and patches scroll by finger; a database's tables are
    chips under the head.
73. preview: a kind the Mac draws in its own view (a PDF there, fonts, audio,
    video) says "Shown on the desktop" on a phone; its keys stay the
    desktop's until the iOS app has views of its own.
74. A confirm's yes says what it does ("discard lines", "keep mine", "close
    space"): the asker's words, else its title as an act; "confirm" only
    for a question without a title.
75. menu: the window's own entries on a phone are only New terminal (a
    shell on the machine). New space, Keybinds and the themes go: the phone
    makes no spaces, has no keys to list, and draws Nocturne's moonfly
    without following the app's theme (menu/phone.ts, PHONE_GLOBAL).
76. orchestra (no screen in the concept): the six panels are one column
    in the order of whose move it is: needs you, the fireflies by
    repository, integrate (the bars and the ship gate), builds (disks,
    slots), the log's last 8 lines. No chips on the list (the panels are
    short enough to scroll through); the selected firefly's panel ([4]) is
    a sheet of its own.
77. orchestra: a tap on a blocked firefly's prompt opens the notifications
    overview on its terminal at once (`mod.open`, props `{role:
    "overview", terminal}`: no copy of it is open on a phone to hear
    `notifications.open`); a tap on a log ask opens its answers at the foot
    (yes and not now side by side, yes solid, not now in the blocked tone;
    copy, open, done), not a one-tap yes: a slip mustn't send a push's yes.
    Each answer is the window's key button (`press(key, i)`): the same
    log line and message.
78. orchestra: a tap on a firefly opens it in full (its track, what it
    waits for in whose colour, item and last report, the tabs as chips,
    the tab's lines); the bar holds follow-up… and terminal (solid), and
    answer its prompt (solid) above them while it is blocked. A hold: in
    full, its terminal, a follow-up…, its diff in git's review.
79. orchestra: "terminal" runs `agent.focus {terminal}`, the desktop's
    enter; on the phone it shows that terminal's pane (the iOS app's
    meaning of agent.focus). p (peek) is the screen chip: a phone has no
    floating peek.
80. orchestra: a hand-off to a mod (the report in markdown, a file in the
    editor, shots in preview, git's review) leaves the desk open on a
    phone: that mod stacks over it and ‹ (or a swipe down) comes back; the
    desktop closes the window so the pane behind shows. The terminal is
    the iOS app's own way to a pane: its sheets go and the pane shows.
81. orchestra: ⋯ on the list reads again, steps to the next or previous
    orchestrator's batch (with two or more) and opens the batch log in the
    editor; on a firefly in full it opens the tab in its mod (the screen:
    shown here), its diff in git's review, its shots, and reads again.
82. orchestra's reads on a phone, each one a channel over SSH: the batch
    log (and a running bar's log) every 10 s; git's probes (a folder each,
    a repository each) and df every 30 s, or at once when the agents'
    folders change; settings.json once; the terminals and statuses are the
    app's window model (its own 10 s read). A firefly's tab is read only
    while it is shown in full (the screen tab every 10 s with the rest).
83. orchestra stops reading while it isn't drawn: a read waits until the
    desk was drawn since the last one began, so a desk under another
    screen (the editor it opened, a terminal's pane) or in a backgrounded
    app reads nothing; drawn again, it reads within a second.

## The checklist, per mod

Counts are code sites today: R right-click handlers, H hover styles and
hover cards, K key handlers. "Concept" says whether a-panes.html /
concept-a.html draw it. Estimates are a firefly's hours, the desktop pin and
the tests included. Each firefly ticks its rows in its report.

| firefly (wave) | mods | concept | estimate |
| --- | --- | --- | --- |
| done (ios-touch) | git, file-tree | git: yes; files: flow only | done |
| done (touch-github) | github | yes: a PR's checks | done |
| done (touch-databases) | databases | yes: rows as cards, the query bar at the foot | done |
| done (touch-decks) | procs, scripts, usage | no (usage only in the flow) | done |
| done (touch-viewers) | markdown, preview, finder | no | done |
| done (touch-editor) | editor | no | done |
| done (touch-agents) | notifications, agent-graph | alerts: yes (a-reach.html) | done |
| done (touch-dialogs) | menu, confirm, prompt, toast, help | no | done |
| done (ios-orchestra) | orchestra | no | done |
| none | the rest | | desktop only |

#### github (13469 lines; R3 H21 K1): done

- Draws: Pull requests / Actions / Projects as lazygit panels; forms (a new
  PR, a workflow dispatch); the links list; cards on boards.
- Key-only today: `1 2 3 [ ]` (tabs), `r`, `p F` (fork and back), `L`,
  `n` (new PR / dispatch), every key of window-keys.ts and
  projects-keys.ts; drag between panels (resize). Hover: PR rows' chips,
  cards' hover states.
- Phone (a-panes.html "GitHub"): a PR's sheet: head `#214 ios concept`,
  repo and branch; chips PRs · checks · files · review; checks as rows with
  the desktop's coloured squares; the failing job unfolds to its failing
  step's lines; bar: full log (a pane) · re-run failed (solid, asks).
  Projects: a board's columns as chips, cards as rows, a hold moves a card.
  Forms as foot sheets.
- [x] Desktop pinned: every state of scripts/github-states.ts in both looks
  (scripts/github-touch.desktop.json).
- [x] The sheet: phone.ts (head, chips, page, bar, the held menu),
  phone-prs.ts, phone-actions.ts, phone-projects.ts, phone-popups.ts.
- [x] Every key's place: phone-acts.ts `PLACES` by the keys ? lists
  (`windowHelp` and each tab's `help()`); the test walks them and finds
  each drawn place on its screen. Right-click (the PR list's, a card's): the
  hold menus. Hover (a row's chips, a card's state): drawn in the row.
  Drags (splitters, the graph's pan): one column on a phone.
- [x] Popups as sheets: the confirm, the picker (L, the menus), the
  comment, the Projects menus and a field's value, a draft; forms take the
  sheet.
- [x] scripts/github-touch.test.ts in the bar; `"forms"` in mod.json.

#### databases (12909 lines; R6 H30 K1; look-rest owns it now)

- Draws: connections, tables, structure, the rows grid, query tabs, the log;
  forms (a connection), the k8s hand-over.
- Key-only today: keys.ts (`?`), `m` (the menu), the WHERE line, paging.
- Phone (a-panes.html "Databases"): head `orders`, the connection and the
  k8s forward; chips tables · rows · query; filters as chips (`status =
  'open' ×`, `+ filter`, `sort ▾`); rows as cards (a column per line);
  tap a card: edit in a form; rotate: the desktop's grid; the query field and
  run at the foot. Key table: phone-acts.ts like git's.
- Done (touch-databases): phone.ts (head, chips, bars), phone-lists.ts
  (connections, tables, structure, log), phone-cards.ts (cards, a row's
  form, the filter chips, the WHERE and query bars), phone-popups.ts and
  phone-forms.ts (every popup a sheet), phone-acts.ts (FINGER, HELD, MORE,
  BAR); `"forms"` in mod.json; scripts/databases-touch.test.ts pins the
  desktop (44 trees, both looks) and walks keys.ts. Decisions 13 to 20.

#### procs (4566 lines; R4 H11 K1), scripts (2965; R2 H7 K1), usage (607; H3 K1)

- procs: processes and ports, readings graphs, a row's chips on hover; keys.ts.
  Phone: chips processes · ports, rows (name, cpu, mem, port), hold: kill
  (asks), open the port in a web pane; readings as one line under the head.
  ✓ done (touch-decks): procs/phone.ts, phone-rows.ts, phone-acts.ts
  (`PLACES` by deckKeys), scripts/procs-touch.test.ts; `forms` in mod.json.
- scripts: runs and scripts; a run's chips (watch, again, remove/stop) show
  on hover or the cursor: on the phone in the hold menu; run in the bar.
  ✓ done (touch-decks): scripts/phone.ts, phone-acts.ts (`PLACES` by
  deckKeys), scripts/scripts-touch.test.ts; `forms` in mod.json.
- usage: the candle, moon and path; providers segmented: chips. Phone: the
  sky as the head, one provider at a time, nothing to act on but the chips.
  ✓ done (touch-decks): usage/phone.ts (`PLACES` by KEYS),
  scripts/usage-touch.test.ts; `forms` in mod.json.

#### markdown (1038; K1), preview (119 + @fireflies/viewer), finder (1210; H3 K1): done

- markdown: rendered text; links; task boxes tick on click; ‹ back through
  .md links. Phone: the text at the phone's width, ‹ in the head, ⋯: edit
  (editor), copy path; a tap on a box ticks it.
  ✓ done (touch-viewers): markdown/phone.ts (`PLACES` by KEYS),
  scripts/markdown-touch.test.ts; `forms` in mod.json. Decisions 38 to 40.
- preview: pictures, PDFs (native view: the desktop's; iOS has its own),
  tables, patches, fonts, clips. Phone: pinch zoom where the arena gives it;
  native kinds desktop-only until the iOS app's native views exist.
  ✓ done (touch-viewers): @fireflies/viewer's viewer-phone.ts (`placeOf`
  by keys.ts' keyList, every way of showing a file),
  scripts/preview-touch.test.ts over scripts/preview-host.ts; `forms` in
  mod.json. Decisions 43 to 46.
- finder: files / grep palette, keys up/down/enter. Phone: the query field at
  the foot (the concept's URL-bar rule), results as rows, tap opens.
  ✓ done (touch-viewers): finder/phone.ts (`PLACES` by the keys onKey
  takes), scripts/finder-touch.test.ts; `forms` in mod.json. Decisions 41
  and 42.

#### editor (16585 lines; R3 H34 K6): done

- Draws: file tabs, the code editor, find, problems, Markdown preview, the
  scratchpad.
- Key-only today: vim keys, every `space` chord, `:` commands, tab
  moves (`]B [B`), find.
- Phone: read and small edits: tabs as chips, the code at 12.5 px, find in
  the bar, save in the bar (solid when unsaved), ⋯: the commands; vim keys
  stay for a hardware keyboard. Large: a firefly of its own.
- ✓ done (touch-editor): editor/phone.ts, phone-acts.ts (`PLACES` by
  command: keys.json's mod:editor, the leader, a drawn tab's keys, the tab
  menu, the Markdown commands, the scratchpad's more, the close question),
  phone-sheets.ts, scripts/editor-touch.test.ts; `forms` in mod.json.

#### notifications (3890; R2 H6 K2), agent-graph (2854; R2 H14 K1)

- notifications: bell, overview, ask blocks. Phone (a-reach.html): the
  iOS app's own lock-screen and alert sheet are native; the mod's overview
  and ask as a sheet: requests as rows by group, tap answers in full, the
  answer buttons in the bar.
  ✓ done (touch-agents): notifications/phone.ts, phone-detail.ts,
  phone-ask.ts, phone-acts.ts (`KEY_PLACES` by the overview's KEYS,
  `COMMAND_PLACES` by COMMAND_KEYS), scripts/notifications-touch.test.ts;
  `forms` in mod.json.
- agent-graph: the graph, a node's details, right-click a node's menu.
  Phone: the graph scaled to the width, tap a node: its details as a sheet,
  hold: its menu; chips pick the session.
  ✓ done (touch-agents): agent-graph/phone.ts, phone-detail.ts,
  phone-acts.ts (`PLACES` by KEYS), scripts/agent-graph-touch.test.ts;
  `forms` in mod.json.

#### menu, confirm, prompt, toast, help (each under 210 lines): done

The app's dialog mods (`openOverlay`): on a phone `heldMenu` and
`footSheet` drawings of the same answers; toast as a line above the bar.
✓ done (touch-dialogs): menu/phone.ts (a hold's menu), confirm/phone.ts and
prompt/phone.ts (sheets at the foot), toast/phone.ts (a line), help/phone.ts
(a sheet, the filter in the bar); each with `PLACES` walked against the
desktop's key handler by scripts/<mod>-touch.test.ts (one stand-in,
scripts/dialogs-host.ts; the desktop states in scripts/dialogs-states.ts);
`forms` in each mod.json. They stay JavaScript (main.js) with a typed
phone.ts beside it, handed what it draws.

#### orchestra (3468 lines; K1): done

- Draws: the batch's six panels (needs you, fireflies, log, the selected
  firefly, integrate, builds) in one window with git's keys.
- Key-only today: keytable.ts (every act; ? lists them); the asks' key
  buttons are clickable.
- Phone: one column by whose move it is; a firefly in full as a sheet;
  an ask's answers at the foot. Decisions 76 to 83.
- ✓ done (ios-orchestra): orchestra/phone.ts (the list, the pace),
  phone-detail.ts (a firefly in full, an ask's answers, ⋯),
  phone-acts.ts (`PLACES` by keytable.ts' BINDINGS),
  scripts/orchestra-touch.test.ts (the desktop pinned: 22 states in both
  looks, scripts/orchestra-touch.desktop.json); `forms` in mod.json.
- Whole lines on a phone (t2d4's look at the first shot): a line in the
  scrolling list keeps its height (`flex_none`: a `truncate`d line has no
  minimum and shrank to a sliver); the head's counts wrap as whole parts;
  an ask's title, integrate's and builds' lines wrap; a row taller than a
  row keeps 8 px above and under its lines.

#### Desktop only (no `forms`, nothing to do)

- pip (a native picture-in-picture window; iOS has its own), win98 (a whole
  layout), browser (native WebKit views as they are; the concept's browser
  pane is the iOS app's own web view), equalize-panes (panes are the
  desktop's), nocturne (the layout: on a phone the iOS app draws its home,
  the sky, itself).
- The stock layouts' chrome: agents, spaces, tabs, pane, peek, picker,
  new-menu, terminals-bar, terminals-pane, workspace-chrome,
  workspace-status, machine-add (the iOS app has its own hosts screen),
  changes and files (stock helpers).
- diff and worktree are stubs that hand over to git: they may say `"phone"`
  once git's phone hand-over (`pane.split` there means a sheet) is the iOS
  app's.
