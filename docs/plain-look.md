# The plain look: Fireflies' mods in herdr-app's default layout

Developer's words:

> it should be exactly herdr default theme, add it too but keep the 3 still
> present to choose from. Basically the herdr default layout! but all panes
> and dialogs and uis should support it (the non dithered non nocturne theme)

> can the themes agent brief effect agents to include the theme work too??

He picked **concept A, "cards"**
(/Volumes/data/coding/fireflies-wt/themes-shots/concepts/concept-a.png, its
HTML beside it). This page is the brief section the Effect conversion
fireflies get: while each rewrites its mods (docs/effect-mods.md, waves 1
and 2), it also draws them through `@fireflies/look`, mechanically, by the
checklist below. Nocturne must come out pixel-identical.

## How a mod knows the look

The shown layout says it, in fields it already has (no new layout key, no
core change):

- `"scrim": {"dither": true}` (nocturne's): **dithered**, Nocturne's 1-bit
  look. Absent or false (`main`, upstream's default; a person's own layout):
  **plain**, upstream's look.
- `"corners": "square"`: every corner square (the app squares them, so a
  `rounded(n)` costs nothing there); otherwise they round as asked.

`@fireflies/look` reads both from `layout()` once per layout (cached by
`shared("layout")`, the layout's name), and that name once per call into the
mod (a render, a key, a timer: the look is kept until the engine runs its
queued microtasks after the call), however many rows a draw asks; every
primitive branches on it.
The theme's colors are items 1 and 2's (tones.ts' `edge(t)`, `t.muted`):
they follow any theme in either look.

## @fireflies/look

`defaults/lib/@fireflies/look`, a library module (served by the app, in the
Effect lint pass). `import { panel, fill, … } from "@fireflies/look"`.
scripts/look.test.ts proves the nocturne branches draw what the mods draw
(recorded element trees, equal to git's `panel()`, `dither()`, `band()`).

| primitive | nocturne (dithered) draws | plain (concept A) draws |
| --- | --- | --- |
| `fill(color, cell)` | the 50% checker the mods' `dither()` draws | the color flat at half strength (a coarse checker, cell > 2, stays: a picture's transparency) |
| `rule(t, at, {height, color, opacity})` | a bar's dithered 2 px strip (1 px at 60% under a field) | a 1 px line in `t.border` |
| `hairline(t)` | the inline dithered rule after a section's name | a 1 px `t.border` line |
| `lit(t, el, active, {mark, band})` | the chosen row's band: a checker of the edge tone (dimmer off focus) and a 2 px accent edge | `t.selected` (`t.hover` off focus), rounded 6 |
| `veil(id)` | `#0000008c` dithered over the window under an in-window popup | black at 35%, flat (upstream's dialog veil) |
| `plate(t)` | a title bar's dithered plate and lit foot | `t.popover` and a 1 px line |
| `panel(t, id, title, active, body, {foot, right, onTitle})` | lazygit's frame, the title cut into the top edge (git's `panel()`, call for call) | a card: `t.background`, 1 px `t.border` (`t.accent` while focused), rounded 8, a 26 px header row with `title`, `right`, `foot` |
| `canvas(t, el)` | `el` as it is (frames meet edge to edge) | `t.canvas` with a 6 px gutter and padding |
| `segmented(t, tabs)` | (plain only: nocturne keeps its own title) | a card header's tabs as a segmented control |
| `titleBar(t, {id, art, plain, title}, parts)` | git's window header: the plate, the moon, the caps name, 34 px | a 40 px header row (`TITLE_BAR`): line icon, the name, `parts`, a 1 px line under it |
| `tag(t, el)` | `el` | a raised, rounded tag (the branch) |
| `kbd(t, key)` | (plain only) | a key as a chip: mono, raised, bordered, rounded 4 |
| `heading(t, text)` | caps, 11 px, muted | as written (capitalized), 11.5 px, dim |
| `menuBox(t, el)` | `t.background` with the accent frame | `t.popover`, `t.input` border, rounded 8 |
| `boxed(t, el, color)` | a square 1 px border in `color` or the edge tone | the same, `t.border` by default, rounded 5 |
| `frameBox(t, el)` | a window's 1 px edge | upstream's popover: `t.input` border, rounded 10 |
| `button(t, el)` | the edge-toned block | upstream's raised button with its border, rounded 6 |
| `dot(color, size)` | nocturne's pip art | a round dot |
| `icon(art, plain)` | `mods/nocturne/art/<art>.svg` | `mods/nocturne/plain/<plain>.svg` (Lucide, as upstream's Settings; ISC), or null where plain has no picture |
| `glyph(text, plain)` | the text glyph (✕ ↻ ◧ ⧉ ‹) | the line icon |
| `textWidth(text, size)` | 7 px a character at 11 px (Departure Mono) | an estimate of Geist's proportional widths (prefer flex layout) |
| `pick(nocturne, plain)` | the first value | the second (a pixel size 11 → 12.5, a 9 px pixel icon → 12) |
| `titleShown(inPane)` | true | false in a pane: main's pane header names the mod |
| `radius(n)`, `dithered()`, `square()` | 0, true, true | n, false, as the layout says |

The two costs of cards, handled in the library:

1. **Gutters in the five-panel windows (git, github, databases).** A 6 px
   gutter and padding (the concept's 10 would cost a column of five 40 px),
   a 26 px card header (the concept's 36 cost a row a panel), rows from the
   header's foot. A panel sized to its content (git's status and stash)
   grows by the header and keeps every row; the flexible ones (files,
   branches, commits) give up about one row each at Developer's window sizes
   and zoom 0.9.
2. **Nesting inside a pane** (main's panes are cards already): in a pane the
   pane is the canvas. No outer card (`frameBox` only where the mod is a
   window), no own title bar (`titleShown(inPane)` false), the panels are
   cards on `canvas()`.

## The reference: scripts, converted

Commits 3c95167 and 732b324. Before and after; nocturne unchanged:

```ts
// a section's head (rows-view.ts section)
-    .child(eyebrow(t, label))
-    .child(div().flex_1().h(1).relative().opacity(0.6).child(dither(t.muted, 1)));
+    .child(heading(t, label))
+    .child(hairline(t));

// the row under the cursor (rows-view.ts band)
-  return on ? el.child(dither(edge(t), 1)).child(div().absolute().left(0).top(0).bottom(0).w(2).bg(t.accent)) : el;
+  return on ? lit(t, el, true) : el;

// a badge's border (rows-view.ts badge)
-  return (w === undefined ? el : el.w(w).justify_center()).flex().items_center()
-    .border(1).border_color(on ? t.muted : edge(t)).text_size(9)…
+  return boxed(t, (w === undefined ? el : el.w(w).justify_center()).flex().items_center(), on ? t.muted : null).text_size(9)…

// the foot's top edge, the filter line's (bars.ts)
-    .child(div().absolute().left(0).right(0).top(0).h(2).child(dither(edge(t), 1)));
+    .child(rule(t, "top"));
-        .child(div().absolute().left(0).right(0).bottom(0).h(1).opacity(0.6).child(dither(t.muted, 1)));
+        .child(rule(t, "bottom", { height: 1, color: t.muted, opacity: 0.6 }));

// the head (bars.ts deckHead): the shared title bar in a plain layout, its own in nocturne
+  if (!dithered()) return titleBar(t, { id: "scripts-head", art: "play", plain: "play", title: "Scripts" }, [where, moveChip(v, t)]);

// no own head in a plain layout's pane, and the heights that count it (place.ts, main.ts, run-menu.ts)
+export const headHeight = (v: ScriptsDeck): number => (titleShown(inPane(v)) ? pick(HEAD, TITLE_BAR) : 0);
-      .child(deckHead(this, t))
+      .when(titleShown(inPane(this)), (el) => el.child(deckHead(this, t)))

// the deck's own frame, the run menu's box, glyphs, icons
-    const deck = inPane(this) ? root : root.border(1).border_color(edge(t));
+    const deck = inPane(this) ? root : frameBox(t, root);
-    …w(MENU_W).py(6).bg(t.background).border(1).border_color(t.accent)
+    menuBox(t, v_flex()…w(MENU_W).py(6))
-    .child(pane ? "⧉" : "◧");
+    .child(glyph(pane ? "⧉" : "◧", pane ? "app-window" : "panel-left"));
-    svg(`${ART}/lock.svg`).size(9)
+    svg(icon("lock", "lock")).size(pick(9, 12))
```

`paint.ts` lost its own `dither()` and caps `eyebrow`. scripts has no
panels: git's conversion is the first `panel()` user (look.test.ts already
proves `panel()` equals git's in nocturne).

## How to convert a mod's look

1. Replace the mod's own `dither()`/`checker()` with `fill` (import it under
   the old name where that keeps the diff small: `import { fill as dither }`).
   Its `flat()` call (items 1+2) goes with it.
2. Walk the mod's table below, function by function: each drawn kind
   becomes its primitive. The primitive's nocturne branch is the code you
   remove: if a site differs from it (another height, color, order), keep
   the site's nocturne code and branch with `dithered()` / `pick()` rather
   than changing nocturne.
3. Panels: a column of `panel()`s on `canvas()`. A title made of tabs
   ([2] Files · Review · Worktrees) stays as it is in nocturne; in plain it
   is the panel's name and `segmented()` with its tabs.
4. Title bars: `titleBar()` in a window; in a pane nothing
   (`titleShown(inPane)`), and every height that counted it counts 0.
5. Popups inside a window: `veil()` under them, `menuBox()` / `frameBox()`
   for their box; dialogs (a commit, a confirm) as upstream's confirm:
   `t.popover`, 32 px buttons (`button()`), fields with an accent ring.
6. Foot keys: `kbd()` chips in plain. (The shared bar is
   `@fireflies/keyhelp`'s: see "Libraries".)
7. Icons: `icon(art, plain)`; art with no plain counterpart passes `null`
   and the plain look draws nothing there. Pixel sizes go through `pick()`.

What must not change: anything in nocturne (each mod's shots against
integrate), behavior, keys, commands, shared records, sizes in nocturne.
In plain only what the cards need: header heights, gutters.

## Libraries (wave 0's, then the look)

| library | plain look | who |
| --- | --- | --- |
| `@fireflies/keyhelp` (0a) | `hint()` / `hintBar()`: keys as `kbd()` chips, the bar's top edge `rule()`; `keysView()`'s rule and chosen row `rule()` / `lit()`. ✓ (look-rest) its own dither is look's `fill()` | themes firefly, right after wave 0 merges (one library, one firefly) |
| `@fireflies/toolground` (0a) | the tab strip's plate and ledge: `fill()` flat, the horizon `rule()`. ✓ (look-rest) `dither` is look's `fill()`, the plate's foot and the ledge `rule()` (1 px in plain) | themes firefly, after wave 0 |
| `@fireflies/viewer` (0b) | `viewer-bars.ts` buttons and chips; `viewer-views.ts` checker stays (a picture's transparency). ✓ (look-rest) `checker()` is look's `fill()` (a cell over 2 px stays a checker in plain); `emptyView`'s moon is `icon("moon-8", null)`: none in plain | themes firefly, after wave 0 |

The three were proven in look-rest (2026-11-30): scripts/libs-look.test.ts
pins keyhelp's bar, overview and chip, toolground's plate and ledge, the
viewer's checker and empty page to integrate's calls in nocturne
(scripts/fixtures/libs) and checks plain has no checker but the coarse one,
a 1 px horizon and no moon.
| `@fireflies/form-keys`, `@fireflies/menu-place`, `@fireflies/dividers` | no chrome of their own | none |
| `@fireflies/tones`, `@fireflies/layout-look` (0a) | look imports them by name and re-exports them (`import { edge, dithered } from "@fireflies/look"` works) | done |

A test that loads a mod importing `@fireflies/look` (or a library itself)
uses scripts/mod-source.ts: `importMod` loads `@fireflies/*` with the test's
stand-ins, `importLibrary(spec, standins)` loads one library; a stand-in for
`herdr` gives `layout` (a layout tree, nocturne's for the dithered look) and
`shared("layout")` (its name), as scripts/look.test.ts does.

## Opened outside nocturne: the folder

In nocturne each window opens through nocturne's own opener, which passes
the folder it found (props `{ folder, on }`). Elsewhere (`mod.open {name}`,
the palette's Window rows, a pane made by `pane.split {mod}`) a mod gets no
props and must find the folder itself: the shown space's own folder, else
the focused terminal's, else a terminal's in the shown tab, else the space's
(nocturne/panels.ts `here()`; scripts' `here.ts` is the small copy).

| mod | opened without props | to do (its conversion firefly) |
| --- | --- | --- |
| scripts | fixed: `here.ts` (scripts-pane.test.ts proves both ways) | none |
| git, github, databases | already: their own `here()` when `folder` is missing | none (keep it through the conversion) |
| procs | needs none: the machine's processes; its tab defaults to "procs" | none |
| file-tree | fixed (2026-11-30): the kit's `hereOf`, else home (file-tree.test.ts "opened without a folder") | none |
| finder | fixed: the kit's `here` (finder-folder.test.ts proves it) | none |
| notifications | fixed: mod.json's overlay gives `role: overview`; the palette's Window row opens it | none |
| editor, markdown, preview | need a file (`path`): "no file given" | nothing: they open from a file (the files pane, a link) |



Not chrome, drawn as it is in every layout: nocturne's sky, moon, stars,
hills, meadow and jar glass (`sky.ts`, `rail.ts`, `meadow.ts`, `glow.ts`, the
fireflies' glow), procs' dotted
sparklines (`vitals-view.ts`) and list guides, the git graph's lanes, the
agent graph's nodes, the PDF page's paper, the video's letterbox. Their
colors are the theme's (items 1+2). Where such art sits in chrome (an empty
page's moon) `icon(art, null)` drops it in plain. The usage pane is all
art (its sky, candle, moon and sheep), so a plain layout draws none of it:
the cards carry its numbers (see usage below).

Nocturne's own chrome (its dialogs, menus, toasts, palette, pane header,
tab strip) shows only where a layout loads the nocturne mod: the nocturne
firefly converts it last and lowest.

## Shots

Each firefly hands back, in /Volumes/data/coding/fireflies-wt/<firefly>-shots/:
every window and pane in its table in nocturne (moonfly) next to
integrate's, pixel-identical (one binary, integrate's mods beside one copy,
the branch's beside the other: CLAUDE.md's ff.app bundle twice); and in main
(graphite, and paper for one), plain: no checker anywhere, cards on the
canvas, no second title bar in a pane.

## The checklist, per mod

Every function of each mod's own files (shared files and wave 0's libraries
left out) that draws Nocturne chrome, what it draws (counts are code sites:
frame = lazygit frames, title = a title bar or caps name, lit = a chosen
row's band, box = a 1 px border, art = 1-bit art, glyph = a text control,
metric = a pixel-font width), and the primitive it becomes. The firefly
checks each row off in its report.

| firefly (wave) | mods | functions | shoot |
| --- | --- | --- | --- |
| git (1) | git | 28 | the git window, git as a pane, the commit popup, a menu |
| github (1) | github | 45 | the github window (PRs, actions, projects), a form, a menu |
| databases (1) | databases | 46 | the window, a table open, the connection form, a menu, as a pane |
| editor (1) | editor, markdown, finder | 35, 5, 5 | an editor pane with tabs and find, the markdown viewer, the finder |
| panes (1) | preview, file-tree, agent-graph, notifications, browser | 0, 18, 9, 23, 9 | each as a pane; notifications' overview and an ask |
| nocturne (1) | nocturne | 101 (the sky's art stays) | in a plain layout that loads it: a dialog, a menu, a toast, the palette |
| small (2) | procs, scripts (done), pip, diff, equalize-panes | 23, 0, 7, 1, 1 | procs window and pane, pip's bar, the equalize popup |

#### nocturne (14953 lines of its own, 101 functions)

Done (fx-nocturne, 2026-11-30), the rows ticked: what a plain layout loads
nocturne for (a dialog, a menu, a toast, the palette, the keys dialog), plus
`kit.ts:eyebrow` (now the look's `heading`) and every `fill()` (kit.ts's
`dither` is the look's `fill`). The rest are open: they draw only in
nocturne's own layout (the sky, rail, meadow and jar, the tab strip, the pane
header and parked chips, "+ new", the new-space picker, the welcome, keys,
update and what's-new screens, which only nocturne's layout names as its
dialog_mods), so a plain layout never shows them. Nocturne's element trees
are integrate's, byte for byte (the report's look harness); the plain side is
scripts/nocturne-look.test.ts.


| file: function | draws | becomes |
| --- | --- | --- |
| ✓ `dialog.ts:button` | box ×1 | `boxed()` / `frameBox()` / `button()` ✓ |
| ✓ `dialog.ts:cap` | title ×1 | `titleBar()` / `heading()` ✓ |
| ✓ `dialog.ts:frame` | box ×1 | `boxed()` / `frameBox()` / `button()` ✓ |
| ✓ `dialog.ts:render` | lit ×1, box ×1 | `lit()`, `boxed()` / `frameBox()` / `button()` ✓ |
| ✓ `dialog.ts:titleRow` | rule ×1, fill ×1 | `rule()`, `fill()` ✓ |
| `glow.ts:drawGlow` | fill ×1, art ×3 | `fill()`, `icon(art, plain)` / `dot()` |
| `header.ts:(top)` | art ×1 | `icon(art, plain)` / `dot()` |
| `header.ts:headerControls` | art ×1 | `icon(art, plain)` / `dot()` |
| `header.ts:lazygit` | fill ×1 | `fill()` |
| `header.ts:markPath` | art ×2 | `icon(art, plain)` / `dot()` |
| `header.ts:render` | fill ×1 | `fill()` |
| `inline.ts:check` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `inline.ts:confirm` | box ×2 | `boxed()` / `frameBox()` / `button()` |
| `inline.ts:field` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `inline.ts:working` | art ×1 | `icon(art, plain)` / `dot()` |
| `kit.ts:(top)` | art ×1, metric ×1 | `icon(art, plain)` / `dot()`, `textWidth()` / `pick()` |
| ✓ `kit.ts:eyebrow` | title ×1 | `titleBar()` / `heading()` ✓ |
| `kit.ts:navRing` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `kit.ts:navRow` | lit ×1, fill ×1 | `lit()`, `fill()` |
| `kit.ts:pip` | art ×1 | `icon(art, plain)` / `dot()` |
| `meadow.ts:doneBadge` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `meadow.ts:firefly` | lit ×1, fill ×2, art ×1 | `lit()`, `fill()`, `icon(art, plain)` / `dot()` |
| `meadow.ts:glass` | fill ×4 | `fill()` |
| `meadow.ts:jarGlow` | art ×1 | `icon(art, plain)` / `dot()` |
| `meadow.ts:railGlass` | fill ×4 | `fill()` |
| ✓ `menu.ts:menuItems` | art ×2 | `icon(art, plain)` / `dot()` ✓ |
| ✓ `menu.ts:render` | box ×1 | `boxed()` / `frameBox()` / `button()` ✓ |
| `newbutton.ts:render` | fill ×1 | `fill()` |
| `newmenu.ts:foot` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `newmenu.ts:head` | rule ×1, fill ×1, box ×1 | `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `newmenu.ts:mark` | art ×2 | `icon(art, plain)` / `dot()` |
| `newmenu.ts:picture` | fill ×3, box ×1 | `fill()`, `boxed()` / `frameBox()` / `button()` |
| `newmenu.ts:render` | box ×2 | `boxed()` / `frameBox()` / `button()` |
| `newmenu.ts:row` | lit ×1, fill ×1 | `lit()`, `fill()` |
| `newmenu.ts:section` | hairline ×1, fill ×1 | `hairline()`, `fill()` |
| `newmenu.ts:switcher` | fill ×1 | `fill()` |
| `newmenu.ts:tile` | fill ×1, box ×1 | `fill()`, `boxed()` / `frameBox()` / `button()` |
| `newspace-draw.ts:fieldBox` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `newspace-draw.ts:pickRow` | lit ×1, fill ×1 | `lit()`, `fill()` |
| `newspace-draw.ts:pickerFoot` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `newspace-draw.ts:pickerHead` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `newspace.ts:listItems` | fill ×1 | `fill()` |
| `newspace.ts:render` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `palette-entries.ts:sections` | metric ×1 | `textWidth()` / `pick()` |
| `palette-entries.ts:titleOf` | title ×1 | `titleBar()` / `heading()` |
| `palette-entries.ts:windowEntries` | art ×1 | `icon(art, plain)` / `dot()` |
| `palette.ts:(top)` | art ×1 | `icon(art, plain)` / `dot()` |
| ✓ `palette.ts:groupHead` | fill ×1 | `fill()` ✓ |
| ✓ `palette.ts:keycap` | box ×1 | `boxed()` / `frameBox()` / `button()` ✓ |
| ✓ `palette.ts:render` | lit ×1, rule ×2, fill ×4, box ×1 | `lit()`, `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` ✓ |
| `panels.ts:panels` | art ×5 | `icon(art, plain)` / `dot()` |
| `parked.ts:render` | fill ×1 | `fill()` |
| `peek.ts:buttons` | glyph ×1 | `glyph(text, plain)` |
| `peek.ts:frame` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `peek.ts:views` | fill ×1 | `fill()` |
| ✓ `popup.ts:render` | lit ×1, rule ×2, fill ×4, box ×1 | `lit()`, `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` ✓ |
| `procs.ts:procsControl` | art ×1 | `icon(art, plain)` / `dot()` |
| `rail.ts:openKey` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `rail.ts:railFly` | fill ×1, art ×1 | `fill()`, `icon(art, plain)` / `dot()` |
| `rail.ts:railSpace` | fill ×1 | `fill()` |
| `rail.ts:railView` | fill ×2, art ×2 | `fill()`, `icon(art, plain)` / `dot()` |
| `screens.ts:bullet` | art ×1 | `icon(art, plain)` / `dot()` |
| `screens.ts:button` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `screens.ts:eyebrow` | title ×1 | `titleBar()` / `heading()` |
| `screens.ts:fly` | art ×1 | `icon(art, plain)` / `dot()` |
| `screens.ts:frame` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `screens.ts:header` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `screens.ts:hero` | art ×2 | `icon(art, plain)` / `dot()` |
| `screens.ts:horizon` | rule ×1 | `rule()` |
| `screens.ts:machineRow` | art ×1 | `icon(art, plain)` / `dot()` |
| `screens.ts:pageThree` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `screens.ts:pageTwo` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `screens.ts:release` | fill ×1, box ×1, art ×1 | `fill()`, `boxed()` / `frameBox()` / `button()`, `icon(art, plain)` / `dot()` |
| `screens.ts:render` | lit ×1, rule ×3, fill ×5, box ×2, glyph ×1, art ×2 | `lit()`, `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()`, `glyph(text, plain)`, `icon(art, plain)` / `dot()` |
| `scripts.ts:scriptsControl` | fill ×1, art ×1 | `fill()`, `icon(art, plain)` / `dot()` |
| `shelf.ts:newTile` | fill ×1, box ×1 | `fill()`, `boxed()` / `frameBox()` / `button()` |
| `shelf.ts:pinTile` | fill ×1, box ×2 | `fill()`, `boxed()` / `frameBox()` / `button()` |
| `shelf.ts:shelfView` | fill ×1 | `fill()` |
| `shelf.ts:tabEar` | fill ×1 | `fill()` |
| `sky.ts:header` | title ×1, art ×1 | `titleBar()` / `heading()`, `icon(art, plain)` / `dot()` |
| `sky.ts:hints` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `sky.ts:render` | art ×7 | `icon(art, plain)` / `dot()` |
| `spaces.ts:row` | fill ×1 | `fill()` |
| `tabdrag.ts:lift` | menu ×1, fill ×1, box ×1 | `menuBox()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `tabdrag.ts:stake` | lit ×1 | `lit()` |
| `tabs.ts:gitButton` | glyph ×1 | `glyph(text, plain)` |
| `tabs.ts:render` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `tabs.ts:seam` | fill ×1 | `fill()` |
| `tabs.ts:seamFade` | fill ×2 | `fill()` |
| `tabs.ts:tabItem` | fill ×1 | `fill()` |
| `tabs.ts:toolFrame` | fill ×1 | `fill()` |
| ✓ `toast.ts:render` | rule ×1, fill ×1, box ×1, art ×1 | `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()`, `icon(art, plain)` / `dot()` ✓ |
| `usage.ts:hourglass` | art ×2 | `icon(art, plain)` / `dot()` |
| `usage.ts:moon` | art ×1 | `icon(art, plain)` / `dot()` |
| `usage.ts:path` | fill ×1, art ×1 | `fill()`, `icon(art, plain)` / `dot()` |
| `usage.ts:rail` | fill ×1 | `fill()` |
| `usage.ts:render` | glyph ×1 | `glyph(text, plain)` |
| `usage.ts:switcher` | art ×1 | `icon(art, plain)` / `dot()` |
| `winged.ts:flyMark` | art ×2 | `icon(art, plain)` / `dot()` |
| `winged.ts:wings` | art ×1 | `icon(art, plain)` / `dot()` |
| `worktrees.ts:render` | title ×1, box ×1, art ×1 | `titleBar()` / `heading()`, `boxed()` / `frameBox()` / `button()`, `icon(art, plain)` / `dot()` |

#### github (12275 lines of its own, 45 functions): done

Done on 2026-11-30: every row below. Nocturne's element trees are unchanged:
scripts/github-look.test.ts records 16 states (the pull requests' list,
checks and detail; Actions' runs, graph and log; the Projects board, its
fields menu, a card in hand and the detail; the new pull request and run
workflow forms; the window, its picker and its yes / no; a pane) and pins
each by the SHA-256 of its tree, recorded before the change; in main the same
states draw no checker, no nocturne art, no text glyph and no square box. The
window's header is the shared title bar in a plain window and a row of the
tabs and controls in a plain pane (its header names the mod); the body stands
on `canvas()`, the window's own frame is `frameBox()`. Boxes go through
`ring()` (kit.ts: look's `boxed()` with a color for each look), menus
through `menuBox()`, row hovers through `hoverTone()`. Not seen by the
recorder (a callback): the hover fill itself. The shots are owed while
scratch apps are off.

| file: function | draws | becomes |
| --- | --- | --- |
| `actions-panels.ts:graphPanel` | frame ×4 | `panel()` (+ `canvas()` on the column) |
| `actions-panels.ts:logPanel` | frame ×2 | `panel()` (+ `canvas()` on the column) |
| `actions-panels.ts:runsPanel` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `actions-panels.ts:stepsPanel` | frame ×2, fill ×1 | `panel()` (+ `canvas()` on the column), `fill()` |
| `dispatchForm.ts:side` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `form-draw.ts:button` | fill ×1 | `fill()` |
| `form-draw.ts:chipOf` | fill ×1 | `fill()` |
| `form-draw.ts:fieldCell` | fill ×2, box ×3, glyph ×1 | `fill()`, `boxed()` / `frameBox()` / `button()`, `glyph(text, plain)` |
| `form-draw.ts:footer` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `form-draw.ts:pickerBox` | menu ×1, box ×2, glyph ×1 | `menuBox()`, `boxed()` / `frameBox()` / `button()`, `glyph(text, plain)` |
| `form-draw.ts:reviewBody` | fill ×1 | `fill()` |
| `form-draw.ts:section` | title ×1, fill ×1 | `titleBar()` / `heading()`, `fill()` |
| `form.ts:render` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `graph.ts:jobNode` | fill ×1, box ×1 | `fill()`, `boxed()` / `frameBox()` / `button()` |
| `graph.ts:runNode` | box ×1, art ×1 | `boxed()` / `frameBox()` / `button()`, `icon(art, plain)` / `dot()` |
| `graph.ts:strip` | fill ×1 | `fill()` |
| `kit.ts:(top)` | art ×1 | `icon(art, plain)` / `dot()` |
| `kit.ts:band` | lit ×1, fill ×1 | `lit()`, `fill()` |
| `kit.ts:chip` | fill ×1 | `fill()` |
| `kit.ts:dither` | veil ×3 | `veil()` |
| `kit.ts:empty` | art ×1 | `icon(art, plain)` / `dot()` |
| `kit.ts:eyebrow` | title ×1 | `titleBar()` / `heading()` |
| `kit.ts:hints` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `kit.ts:panel` | frame ×1, rule ×1, fill ×1, box ×1 | `panel()` (+ `canvas()` on the column), `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `kit.ts:pip` | box ×1, art ×1 | `boxed()` / `frameBox()` / `button()`, `icon(art, plain)` / `dot()` |
| `kit.ts:popupScrim` | veil ×2, fill ×1 | `veil()`, `fill()` |
| `main.ts:render` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `pr-draw.ts:prHead` | fill ×2 | `fill()` |
| `pr-draw.ts:saidCard` | fill ×1 | `fill()` |
| `pr-draw.ts:sweepLite` | fill ×1 | `fill()` |
| `prForm.ts:side` | frame ×1, fill ×2 | `panel()` (+ `canvas()` on the column), `fill()` |
| `projects-draw.ts:bar` | fill ×2, box ×1 | `fill()`, `boxed()` / `frameBox()` / `button()` |
| `projects-draw.ts:card` | rule ×1, fill ×3, box ×1, art ×1 | `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()`, `icon(art, plain)` / `dot()` |
| `projects-draw.ts:column` | rule ×1, fill ×1, box ×2 | `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `projects-draw.ts:detail` | rule ×1, fill ×5, box ×1 | `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `projects-draw.ts:foldStrip` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `projects-draw.ts:laneRow` | fill ×1 | `fill()` |
| `projects-draw.ts:menuPanel` | menu ×1, lit ×1, rule ×1, fill ×3, box ×1 | `menuBox()`, `lit()`, `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `projects.ts:render` | title ×1, fill ×1, art ×1 | `titleBar()` / `heading()`, `fill()`, `icon(art, plain)` / `dot()` |
| `prs.ts:checksPanel` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `prs.ts:listPanel` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `prs.ts:mainPanel` | frame ×2, fill ×2, box ×1 | `panel()` (+ `canvas()` on the column), `fill()`, `boxed()` / `frameBox()` / `button()` |
| `window-chrome.ts:confirmBar` | fill ×1 | `fill()` |
| `window-chrome.ts:header` | title ×2, rule ×1, fill ×2, glyph ×4, art ×2 | `titleBar()` / `heading()`, `rule()`, `fill()`, `glyph(text, plain)`, `icon(art, plain)` / `dot()` |
| `window-chrome.ts:pickerPanel` | menu ×1, veil ×1, box ×1 | `menuBox()`, `veil()`, `boxed()` / `frameBox()` / `button()` |

#### databases (11939 lines of its own, 46 functions): done

In look-rest (2026-11-30). Nocturne is unchanged: the window's whole element
tree in 22 states over a real SQLite file (no connection, a table's rows,
narrow, each panel focused, a row's menu, the keys, a cell edited and staged,
the review, the connection form, the export form, the password, the forward's
ask, the ask before a write, a query tab, its menu, its rename, as a pane, a
narrow pane) equals integrate's (scripts/databases-look.test.ts,
scripts/fixtures/databases; databases-host.ts records a tree with
`standIn({ tree: true })`). In plain: panels are cards on `t.canvas`, the
shared title bar in a window and none in a pane, upstream's popovers and flat
veil, no checker or art. Menus a key opens stand at the row in both looks
(menu-anchor.ts reads the top bar, the body's top and the panel's head by
look: kit.ts `topBar`, `bodyTop`, `panelTop`, `panelInset`). Its own line
icons (Lucide, ISC: chevron-left, square, square-check) are in
`mods/databases/plain`. Open, by design: the main panel's tabs stay text
tabs (they drag, rename and close); the log's ✓ ✕ and the ask's ! stay words.

| file: function | draws | becomes |
| --- | --- | --- |
| `chrome.ts:header` ✓ | title ×2, rule ×1, fill ×2, glyph ×4, art ×1 | `titleBar()` in a plain window, none in a plain pane (`titleShown`); `glyph()` for ◧ ⧉ ↻ ✕; `icon("moon-6", "database")` |
| `chrome.ts:keyBar` ✓ | rule ×1, fill ×1 | `rule()`; the place's name as written in plain |
| `conn-form.ts:draw` ✓ | menu ×1, veil ×1, box ×1 | `menuBox()`, `veil()` (kit's popupScrim) |
| `conn-form.ts:fieldGrid` ✓ | box ×1 | plain: upstream's field (`t.input`, rounded 6, the accent while focused); the toggles' ▣ □ are checkbox line icons; buttons `button()` 32 px |
| `connmark.ts:statePip` ✓ | art ×1 | `dot()` (kit's pip); off: a ring in plain |
| `export-form.ts:draw` ✓ | menu ×1, veil ×1, box ×2 | `menuBox()`, `veil()`, kit's `fieldBox()`, rings rounded by `radius(6)` |
| `forward-view.ts:forwardAskPanel` ✓ | box ×1 | kit's `dialogBox()` (the popover, its accent or yellow frame) |
| `grid.ts:editCell` ✓ | title ×1 | rounded 4 in plain (its "title" is NULL's word) |
| `grid.ts:header` ✓ | fill ×1 | plain: `t.raised`, `t.border` between the columns |
| `grid.ts:row` ✓ | lit ×1, fill ×3 | the cursor's row `t.selected`; a range and a staged change `fill()` (flat) |
| `kit.ts:(top)` ✓ | art ×1 | look's `ART`, `icon()` |
| `kit.ts:band` ✓ | lit ×1, fill ×1 | `litRow()` = `lit()` in plain |
| `kit.ts:chip` ✓ | fill ×1 | plain: rounded 6, `t.selected` when on, `t.hover` |
| `kit.ts:dither` ✓ | veil ×1 | look's `fill()` |
| `kit.ts:edgeRow` ✓ | frame ×1 | nocturne only (a plain panel is look's card) |
| `kit.ts:empty` ✓ | art ×1 | `icon(moon, null)`: no moon in plain |
| `kit.ts:groupRule` ✓ | fill ×1 | a 1 px `t.border` line in plain |
| `kit.ts:kindBadge` ✓ | box ×1 | `boxed()` |
| `kit.ts:lock` ✓ | art ×1 | `icon("lock", "lock")` |
| `kit.ts:panel` ✓ | frame ×3 | look's `panel()` card in plain; the body on `t.canvas` |
| `kit.ts:pip` ✓ | art ×1 | `dot()` |
| `kit.ts:popupScrim` ✓ | veil ×2, fill ×1 | `veil()` |
| `main-view.ts:filterLine` ✓ | rule ×1, fill ×1, box ×1 | `rule()`, the field rounded in plain; "✕ clear" is "Clear" |
| `main-view.ts:mainPanel` ✓ | frame ×1 | kit's panel; its tabs stay text tabs in plain (they drag, rename and close: no segmented control) |
| `main-view.ts:orderPart` ✓ | glyph ×1 | `glyph("✕", "x")` |
| `main-view.ts:pager` ✓ | glyph ×2 | chevrons (this mod's own chevron-left, Lucide) |
| `main-view.ts:resultHead` ✓ | rule ×1, fill ×1, glyph ×1 | `rule()`, `glyph("✕", "x")` |
| `main.ts:render` ✓ | box ×1 | `frameBox()` in a plain window |
| `panels.ts:connsPanel` ✓ | frame ×1 | kit's panel |
| `panels.ts:emptyDbView` ✓ | title ×1, art ×1 | no moon in plain |
| `panels.ts:logPanel` ✓ | frame ×1, glyph ×1 | kit's panel; ✓ ✕ stay words (a status, not a control) |
| `panels.ts:pinMark` ✓ | art ×1 | `icon("pin", "pin")` |
| `panels.ts:secretMark` ✓ | art ×1 | `icon("shield", "shield")` |
| `panels.ts:structPanel` ✓ | frame ×1 | kit's panel, its tabs `segmented()` in plain; the Value box raised and rounded |
| `panels.ts:tablesPanel` ✓ | frame ×1 | kit's panel, its tabs `segmented()` in plain |
| `popups.ts:askBar` ✓ | fill ×1, box ×1, glyph ×1 | `fill()` (flat tint), kit's `fieldBox()`, `glyph("✕", "x")` |
| `popups.ts:dimLayer` ✓ | veil ×1 | `veil()` |
| `popups.ts:menuLayer` ✓ | menu ×1, box ×1 | `menuBox()`; rows inset and rounded in plain |
| `popups.ts:passwordPanel` ✓ | menu ×1, box ×2 | `menuBox()`, `fieldBox()` |
| `popups.ts:renamePanel` ✓ | menu ×1, box ×2 | `menuBox()`, `fieldBox()` |
| `press.ts:ghost` ✓ | fill ×1 | plain: a rounded raised tag |
| `read-view.ts:missingView` ✓ | title ×1, box ×1, art ×1 | no moon in plain, `boxed()` |
| `read-view.ts:readingView` ✓ | title ×1, art ×1 | no moon in plain; "■ stop" is "Stop" |
| `review.ts:changesBar` ✓ | fill ×1 | `fill()` (a flat yellow tint) |
| `review.ts:reviewPanel` ✓ | veil ×1, fill ×1, box ×1 | `veil()`, kit's `dialogBox()`, a 1 px `t.border` line |
| `review.ts:reviewRow` ✓ | glyph ×1 | `glyph("✕", "x", 11)` |

#### editor (16109 lines of its own, 35 functions): done

Done on 2026-11-30: every row below. pane-kit.ts lost its own `dither()`:
every checker is `fill()` (the rendered view's too, through its host), so
the bands under the lit block, a callout, a missing picture and the drop zone
are flat tints in plain at the opacity they had. The bars' edges are
`rule()`, the inline rules `hairline()` (the add line's, at 50%, and a
Markdown rule keep nocturne's own and draw a 1 px `t.border` line in
plain), the problems drawer's and the tab menu's chosen row `lit()` (the
menu's, at 60%, keeps nocturne's band), the shown tab `t.selected` in plain.
The marks and chips (unsaved, the problems' squares, the save's square, the
ask, conflict, find and level chips, a task's box, the add button, the drop
zone) are `boxed()`, the lifted tab's plate `menuBox()`, the tab menu
`menuBox()` with a popover shadow in plain (nocturne's dithered shadow
stays), the leader's keys and the Markdown commands' list `frameBox()`.
The moon on an empty page and an unreadable file is `icon("moon-8", null)`
(none in plain), the scratchpad's mark `icon("scratchpad", "notebook-pen")`,
find's ‹ › `glyph()` (chevrons in plain), the LINKS and PROBLEMS names
`heading()` in plain, the card's waiting pip `dot()`, a list item's
indent a level `pick(7, 6)` (the rendered view's clicks count it the same
way: rendered-keys.ts `indentStep`). Not drawn, so unchanged:
`vim-ops.ts:applyOperator` (the detector's "title" is vim's `gU`),
`md-pane.ts:renderedHost`'s "title" (a shifted key's letter, a command's
name in the bar's note, the empty page's words), the drop stake `tabStake`
(an accent bar, no checker). Nocturne's element tree
is unchanged in 44 states (scripts/editor-look.test.ts records them,
editor-look.nocturne.json holds their hashes from before the look: an
element's calls compared as a set, its children in order); the same test
proves main's: no checker of 1-2 px and no Nocturne art in any of them, the
shown tab and the menu's row in the selected tone, the menu a rounded
popover. The shots are owed while scratch apps are off.

| file: function | draws | becomes |
| --- | --- | --- |
| `card-view.ts:cardLinksView` | title ×1, fill ×1 | `titleBar()` / `heading()`, `fill()` |
| `card-view.ts:parts` | fill ×1 | `fill()` |
| `card-view.ts:problemRow` | fill ×1 | `fill()` |
| `drawn-tabs.ts:lookHints` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `find.ts:findLine` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `find.ts:findRow` | glyph ×2 | `glyph(text, plain)` |
| `md-pane.ts:mdMenuView` | fill ×1 | `fill()` |
| `md-pane.ts:renderedHost` | title ×1, art ×1 | `titleBar()` / `heading()`, `icon(art, plain)` / `dot()` |
| `pane-bar.ts:(top)` | art ×1 | `icon(art, plain)` / `dot()` |
| `pane-bar.ts:modeChip` | fill ×1 | `fill()` |
| `pane-bar.ts:oneFile` | fill ×1 | `fill()` |
| `pane-bar.ts:problemChips` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `pane-bar.ts:stripTab` | menu ×1, fill ×3, box ×1 | `menuBox()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `pane-bar.ts:tabStake` | lit ×1 | `lit()` |
| `pane-bar.ts:tabStrip` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `pane-lines.ts:askLine` | fill ×1 | `fill()` |
| `pane-lines.ts:bodyView` | fill ×1 | `fill()` |
| `pane-lines.ts:conflictLine` | fill ×1 | `fill()` |
| `pane-lines.ts:drawerView` | title ×1, lit ×1, fill ×2, box ×1 | `titleBar()` / `heading()`, `lit()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `pane-lines.ts:exLine` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `pane-lines.ts:hints` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `pane-lines.ts:noteView` | title ×1, art ×1 | `titleBar()` / `heading()`, `icon(art, plain)` / `dot()` |
| `pane-lines.ts:whichView` | fill ×1 | `fill()` |
| `rendered-column.ts:litView` | lit ×1, fill ×1 | `lit()`, `fill()` |
| `rendered-column.ts:scrollbar` | fill ×1 | `fill()` |
| `rendered-keys.ts:pressedAt` | metric ×1 | `textWidth()` / `pick()` |
| `rendered-units.ts:addView` | fill ×1, box ×1 | `fill()`, `boxed()` / `frameBox()` / `button()` |
| `rendered-units.ts:calloutBody` | lit ×1, box ×1 | `lit()`, `boxed()` / `frameBox()` / `button()` |
| `rendered-units.ts:imagesView` | lit ×1, box ×1 | `lit()`, `boxed()` / `frameBox()` / `button()` |
| `rendered-units.ts:itemBody` | fill ×1, metric ×1 | `fill()`, `textWidth()` / `pick()` |
| `rendered-units.ts:unitBody` | fill ×1 | `fill()` |
| `scratch-bar.ts:saveWord` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `scratch-bar.ts:moreChip` ✓ (look-rest) | box ×1, art ×1 | `boxed()`; nocturne's pixel dots (mods/editor/art/more.svg), the ellipsis line icon in plain (editor-look.test.ts) |
| `tab-menu.ts:dropZone` | fill ×1 | `fill()` |
| `tab-menu.ts:tabMenuView` | menu ×1, lit ×1, fill ×2, box ×1 | `menuBox()`, `lit()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `vim-ops.ts:applyOperator` | title ×1 | `titleBar()` / `heading()` |

#### markdown (960 lines of its own, 5 functions): done

Done on 2026-11-30: every row below. Nocturne's element tree is unchanged
(recorded whole in eight states: a file, back with a link chosen, raw, the
keys, can't show, reading, narrow, another machine; the dither's color and
cell recorded too): the same calls, but for `children([x])` for `child(x)`
(the moon that a plain layout leaves out). The shots are owed while scratch
apps are off.

| file: function | draws | becomes |
| --- | --- | --- |
| `bars.ts:(top)` | art ×1 | `icon(art, plain)` / `dot()` |
| `bars.ts:chip` | fill ×1 | `fill()` |
| `bars.ts:empty` | title ×1, art ×1 | `titleBar()` / `heading()`, `icon(art, plain)` / `dot()` |
| `bars.ts:linkBar` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `bars.ts:toolbar` | rule ×1, fill ×1, glyph ×1 | `rule()`, `fill()`, `glyph(text, plain)` |

#### finder (1065 lines of its own, 5 functions): done

Done on 2026-11-30: every row below. Nocturne's element tree is unchanged
(recorded whole in seven states, files and grep, wide with a preview and
narrow, the notes and the empty lists, before the look and after: the same
calls, but for `when(false, …)` that add nothing and the order of style
setters within one element). Foot keys are `kbd()` chips in plain, a row's
hover `t.hover`, the preview's borders `t.border`. The shots are owed while
scratch apps are off.

| file: function | draws | becomes |
| --- | --- | --- |
| `main.ts:headRow` | fill ×1 | `fill()` |
| `main.ts:keysLine` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `main.ts:previewView` | lit ×1 | `lit()` |
| `main.ts:render` | rule ×1, fill ×2, box ×3, glyph ×1 | `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()`, `glyph(text, plain)` |
| `main.ts:selected` | lit ×1 | `lit()` |

#### preview (109 lines of its own, 0 functions): done

Nothing of its own to draw: the pane is @fireflies/viewer's (defaults/lib), whose look is the library's.

| file: function | draws | becomes |
| --- | --- | --- |

#### file-tree (4795 lines of its own, 18 functions): done

Done on 2026-11-30: the checkers through `fill()` (paint.ts lost its own
`dither()`), the bars' edges through `rule()`, the keyboard's row through
`lit()` (in plain a marked one in the accent's tint), the drop target's and
the filter's frames and the tab ring through `boxed()`, the hint line's keys
as `kbd()` chips, the branch a `tag()`, the menu `menuBox()` (nocturne's
frame of accent sides with the name cut in stays its own), the empty page's
moon `icon("moon-8", null)`, hovers in the theme's hover tone. In a plain
layout the pane draws no FILES of its own (main's pane header names it, as
`titleShown(inPane)`), sizes through `pick()` (11 → 12), the menu's key
column measured with `textWidth()`. Nocturne's element tree is unchanged in
23 states (recorded at ffbd5bc2, before the look: scripts/file-tree-look.test.ts
and its .nocturne.json); the same test proves main's. The detector's `frame`
rows in main.ts (`isFocusedPane`, `leave`, `panel`), opening.ts
`closePane` and search.ts `openWeb` are the docked panel (the word), and
state.ts `isEdit`'s art is nocturne-edit (the program): nothing drawn there.
fit.ts `lensStep` and logic.ts `keyColumn` / `marks` stay on nocturne's 7 px
a character: they choose labels and a column the plain font fits in as well
(Geist at 12 px is about as wide), and their tests pin the nocturne numbers.
The back and forward controls stay `‹` `›` in both looks (the plain icons
have no left-and-right pair). The shots are owed while scratch apps are off.

| file: function | draws | becomes |
| --- | --- | --- |
| `fit.ts:lensStep` | metric ×1 | `textWidth()` / `pick()` |
| `list-view.ts:drawFolderView` | title ×1, rule ×1, fill ×1 | `titleBar()` / `heading()`, `rule()`, `fill()` |
| `list-view.ts:drawRow` | lit ×1, fill ×6, box ×1 | `lit()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `list-view.ts:drawSplit` | fill ×1 | `fill()` |
| `list-view.ts:emptyView` | title ×1, art ×1 | `titleBar()` / `heading()`, `icon(art, plain)` / `dot()` |
| `list-view.ts:listBody` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `logic.ts:keyColumn` | metric ×1 | `textWidth()` / `pick()` |
| `logic.ts:marks` | metric ×1 | `textWidth()` / `pick()` |
| `main.ts:isFocusedPane` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `main.ts:leave` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `main.ts:panel` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `menu.ts:menuBox` | lit ×1, fill ×1, metric ×1 | `lit()`, `fill()`, `textWidth()` / `pick()` |
| `opening.ts:closePane` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `paint.ts:ring` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `search.ts:openWeb` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `state.ts:isEdit` | art ×1 | `icon(art, plain)` / `dot()` |
| `toolbar.ts:drawLens` | rule ×2, fill ×2, box ×1 | `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `toolbar.ts:drawToolbar` | title ×1, rule ×1, fill ×1, glyph ×2 | `titleBar()` / `heading()`, `rule()`, `fill()`, `glyph(text, plain)` |

#### agent-graph (2302 lines of its own, 9 functions): done

Done on 2026-11-23: the checkers through `fill()`, the bars' edges through
`rule()`, the stats group's line through `hairline()`, the chosen stats strip
through `lit()`, a node's frame through `boxed()` (rounded, on `t.raised`, in
the plain look), pips through `dot()`. Section names as written in the plain
look (`pick`), the feed's line width by the look's font. The night sky is
nocturne's only (`icon("stars", null)`): the plain look draws the graph on
the pane's ground. Claude's mark on the session node stays its 1-bit art in
both looks (the agent's identity, as notifications' logos). Nocturne's
element tree is unchanged in twelve states (recorded at integrate,
scripts/agent-graph-look.test.ts), but for the node menu's handlers and its
`m` row in ? keys.

| file: function | draws | becomes |
| --- | --- | --- |
| `feed-view.ts:details` | rule ×2, fill ×3 | `rule()`, `fill()` |
| `feed-view.ts:drawToolbar` | title ×1, rule ×1, fill ×2 | `titleBar()` / `heading()`, `rule()`, `fill()` |
| `feed-view.ts:feedList` | title ×1, metric ×1 | `titleBar()` / `heading()`, `textWidth()` / `pick()` |
| `graph.ts:node` | title ×1, fill ×2, box ×1, art ×1 | `titleBar()` / `heading()`, `fill()`, `boxed()` / `frameBox()` / `button()`, `icon(art, plain)` / `dot()` |
| `graph.ts:sky` | fill ×1, art ×1 | `fill()`, `icon(art, plain)` / `dot()` |
| `kit.ts:(top)` | art ×1 | `icon(art, plain)` / `dot()` |
| `kit.ts:pip` | art ×1 | `icon(art, plain)` / `dot()` |
| `stats-view.ts:statsBody` | title ×1, hairline ×1, fill ×3 | `titleBar()` / `heading()`, `hairline()`, `fill()` |
| `stats-view.ts:statsStrip` | title ×1, lit ×1, fill ×1 | `titleBar()` / `heading()`, `lit()`, `fill()` |

#### notifications (3394 lines of its own, 23 functions): done

Done on 2026-11-23: every row below draws through the primitive named
(fill, lit, boxed, frameBox, rule, dot, icon). An agent's logo stays its
1-bit mark in both looks (it is the agent's identity, as the agent graph's
nodes); the empty overview's fireflies art only in nocturne (`icon(art,
null)`). Nocturne's element tree is unchanged (recorded in sixteen states,
before and after: identical but for the overview's new `m menu` key row and
zero radii); scripts/notifications-look.test.ts proves both looks. The
overview opens without a role from `mod.open {"name": "notifications"}`
(mod.json's overlay gives it `role: overview`) and from the palette's
Window row. The shots are owed while scratch apps are off.

| file: function | draws | becomes |
| --- | --- | --- |
| `ask-dialog.ts:cells` | fill ×1, box ×1 | `fill()`, `boxed()` / `frameBox()` / `button()` |
| `ask-dialog.ts:footer` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `ask-dialog.ts:question` | lit ×1, fill ×1, box ×1 | `lit()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `ask-dialog.ts:render` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `ask-dialog.ts:review` | lit ×1, fill ×1 | `lit()`, `fill()` |
| `bell.ts:mark` | art ×1 | `icon(art, plain)` / `dot()` |
| `bell.ts:render` | fill ×1, box ×1 | `fill()`, `boxed()` / `frameBox()` / `button()` |
| `kit.ts:(top)` | art ×1 | `icon(art, plain)` / `dot()` |
| `kit.ts:button` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `kit.ts:horizon` | rule ×1 | `rule()` |
| `kit.ts:kbd` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `kit.ts:logo` ✓ (look-rest) | art ×1 | `icon(logo, "sparkles")`: an agent's 1-bit logo in nocturne, the sparkles line icon in plain, as github's graph marks an agent (`icon("wings", "sparkles")`); the row names the agent. Nocturne pinned call for call (scripts/fixtures/notifications) |
| `kit.ts:pip` | art ×1 | `icon(art, plain)` / `dot()` |
| `overview.ts:butBox` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `overview.ts:empty` | art ×1 | `icon(art, plain)` / `dot()` |
| `overview.ts:entry` | lit ×1, fill ×1 | `lit()`, `fill()` |
| `overview.ts:footer` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `overview.ts:main` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `overview.ts:permission` | lit ×1, fill ×1 | `lit()`, `fill()` |
| `overview.ts:plate` | fill ×1 | `fill()` |
| `overview.ts:questions` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `overview.ts:render` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `overview.ts:screenTail` | box ×1 | `boxed()` / `frameBox()` / `button()` |

#### browser (2966 lines of its own, 9 functions): done

Done on 2026-11-30: dither.ts is `fill()` now; the bar's foot and the
strip's horizon are `rule()`; every tab-ring, the address field's edit frame
and the Chromium chip through `boxed()` (rounded in plain); hovers in the
theme's hover tone and rounded in plain (`pick`); the tab menu's chosen row
`lit()` and, in plain, the menu `frameBox()` (it is a window of its own:
upstream's popover; nocturne keeps its edge-toned frame); the drag's lift
plate `boxed()` on the popover tone; a blank page's moon `icon("moon-8",
null)`. The progress line and the shown tab's line stay fills (flat in
plain). `strip.ts:stake` (the drop marker) is accent bars, the same in
both looks, as the app's own strip draws it. Nocturne's element tree is
unchanged in 17 states (recorded before the look: scripts/browser-look.test.ts
and its .nocturne.json); the same test proves main's. The shots are owed while
scratch apps are off (and a native web view never shows in one).

| file: function | draws | becomes |
| --- | --- | --- |
| `bar.ts:addressField` | box ×2 | `boxed()` / `frameBox()` / `button()` |
| `bar.ts:barIcon` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `bar.ts:barView` | rule ×1, fill ×2, box ×1 | `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `bar.ts:blankPage` | title ×1, art ×1 | `titleBar()` / `heading()`, `icon(art, plain)` / `dot()` |
| `bar.ts:keysButton` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `strip.ts:lift` | menu ×1, fill ×1, box ×1 | `menuBox()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `strip.ts:stake` | lit ×1 | `lit()` |
| `strip.ts:stripView` | rule ×2, fill ×2, box ×2 | `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `tab-menu.ts:renderMenu` | lit ×1, fill ×2, box ×1 | `lit()`, `fill()`, `boxed()` / `frameBox()` / `button()` |

#### git (8745 lines of its own, 28 functions): done

Done on 2026-11-22: every row below. Nocturne's element tree is unchanged
(recorded whole in ten states, before and after: identical);
scripts/git-look.test.ts proves both looks. The look is read once per draw
(draw.ts `isDithered`, `byLook`, `mark`, `ageWidth`: look's `pick`,
`glyph` and `textWidth` asked the app per call); the age column is the
widest age measured in the plain font. The shots are owed while scratch apps
are off.

| file: function | draws | becomes |
| --- | --- | --- |
| `bars.ts:windowHeader` | title ×2, rule ×1, fill ×2, glyph ×4, art ×2 | `titleBar()` / `heading()`, `rule()`, `fill()`, `glyph(text, plain)`, `icon(art, plain)` / `dot()` |
| `draw.ts:(top)` | art ×1 | `icon(art, plain)` / `dot()` |
| `draw.ts:band` | lit ×1, fill ×1 | `lit()`, `fill()` |
| `draw.ts:busyMark` | fill ×1 | `fill()` |
| `draw.ts:chip` | fill ×1 | `fill()` |
| `draw.ts:diffLine` | lit ×1, fill ×3, box ×1 | `lit()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `draw.ts:dither` | veil ×2 | `veil()` |
| `draw.ts:edgeRow` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `draw.ts:empty` | art ×1 | `icon(art, plain)` / `dot()` |
| `draw.ts:graphCell` | box ×1, art ×1 | `boxed()` / `frameBox()` / `button()`, `icon(art, plain)` / `dot()` |
| `draw.ts:hints` | rule ×1, fill ×1 | `rule()`, `fill()` |
| `draw.ts:panel` | frame ×3 | `panel()` (+ `canvas()` on the column) |
| `draw.ts:popupScrim` | veil ×2, fill ×1 | `veil()`, `fill()` |
| `main-view.ts:logPanel` | frame ×1 | `panel()` (+ `canvas()` on the column) |
| `main-view.ts:mainPanel` | frame ×4 | `panel()` (+ `canvas()` on the column) |
| `main.ts:render` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `parse.ts:age` | metric ×2 | `textWidth()` / `pick()` |
| `parse.ts:relativeDate` | metric ×1 | `textWidth()` / `pick()` |
| `popups.ts:commitBox` | title ×1, box ×2 | `titleBar()` / `heading()`, `boxed()` / `frameBox()` / `button()` |
| `popups.ts:frame` | frame ×2 | `panel()` (+ `canvas()` on the column) |
| `popups.ts:menuBox` | title ×1, lit ×1, fill ×1, metric ×2 | `titleBar()` / `heading()`, `lit()`, `fill()`, `textWidth()` / `pick()` |
| `popups.ts:promptBox` | lit ×1, fill ×1, box ×1 | `lit()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `popups.ts:render` | veil ×2 | `veil()` |
| `rows.ts:drawRow` | fill ×1, box ×1 | `fill()`, `boxed()` / `frameBox()` / `button()` |
| `rows.ts:fileRow` | glyph ×1 | `glyph(text, plain)` |
| `rows.ts:wideCommit` | rule ×1, fill ×1, box ×1 | `rule()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `side.ts:modeChip` | glyph ×1 | `glyph(text, plain)` |
| `side.ts:sidePanel` | frame ×1, box ×1 | `panel()` (+ `canvas()` on the column), `boxed()` / `frameBox()` / `button()` |

#### procs (4167 lines of its own, 23 functions): done

In fx-wave2. Its own `dither()` is the look's `fill` (paint.ts re-exports it), so every fill site below draws flat in plain; the rules are `rule()`, the chosen rows `lit()` (the menu's too), the badges and the question's buttons `boxed()`, the window `frameBox()`, the menu upstream's popover in plain (`menuBox()`, its row's name as its first line), the art `icon()` (tree → list-tree, plug, shield, fold arrows → chevrons), the pips `dot()`, the move glyph `glyph()`, sizes `pick()` / `textWidth()`. The column heads keep their caps in both looks. The sparklines and graphs are art and stay.

| file: function | draws | becomes |
| --- | --- | --- |
| `bars.ts:emptyView` ✓ | art ×1 | `icon(art, plain)` / `dot()` |
| `bars.ts:footBar` ✓ | rule ×1, fill ×1 | `rule()`, `fill()` |
| `bars.ts:headBar` ✓ | rule ×1, fill ×1, art ×1 | `rule()`, `fill()`, `icon(art, plain)` / `dot()` |
| `bars.ts:moveChip` ✓ | glyph ×2 | `glyph(text, plain)` ✓ |
| `heads.ts:portHeads` ✓ | title ×3 | `titleBar()` / `heading()` |
| `heads.ts:procHeads` ✓ | title ×2, box ×1 | `titleBar()` / `heading()`, `boxed()` / `frameBox()` / `button()` |
| `main.ts:render` ✓ | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `menu-view.ts:menuBox` ✓ | lit ×1, fill ×1, metric ×1 | `lit()`, `fill()`, `textWidth()` / `pick()` |
| `paint.ts:dither` ✓ | fill ×1 | `fill()` ✓ |
| `pointer.ts:scrollbar` ✓ | fill ×1 | `fill()` ✓ |
| `ports-view.ts:portRow` ✓ | art ×1 | `icon(art, plain)` / `dot()` |
| `procs-view.ts:badge` ✓ | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `procs-view.ts:band` ✓ | lit ×1, fill ×1 | `lit()`, `fill()` |
| `procs-view.ts:command` ✓ | fill ×1 | `fill()` ✓ |
| `procs-view.ts:confirmBand` ✓ | lit ×1, fill ×1, box ×1 | `lit()`, `fill()`, `boxed()` / `frameBox()` / `button()` |
| `procs-view.ts:detail` ✓ | rule ×1, fill ×3, art ×1 | `rule()`, `fill()`, `icon(art, plain)` / `dot()` |
| `procs-view.ts:foldArrow` ✓ | art ×1 | `icon(art, plain)` / `dot()` |
| `procs-view.ts:pip` ✓ | art ×1 | `icon(art, plain)` / `dot()` |
| `procs-view.ts:treeRow` ✓ | art ×1 | `icon(art, plain)` / `dot()` |
| `state.ts:(top)` ✓ | art ×1 | `icon(art, plain)` / `dot()` |
| `vitals-view.ts:cell` ✓ | title ×2, rule ×1, fill ×1 | `titleBar()` / `heading()`, `rule()`, `fill()` |
| `vitals-view.ts:spark` ✓ | rule ×1, fill ×1 | `rule()`, `fill()` |
| `vitals-view.ts:vitalsStrip` ✓ | rule ×1, fill ×1 | `rule()`, `fill()` |

#### scripts (2771 lines of its own, 3 functions): done

The reference. Its Effect conversion (fx-wave2, 2026-11-30) left nocturne as it
was, proven by draw tests against integrate's trees in eight states
(scripts-look.test.ts). The three rows the scan still finds are converted: the glyphs
go through `glyph()`, `runChip` keeps its border with `radius(5)`, `state.ts`
names the art folder the primitives take over.

| file: function | draws | becomes |
| --- | --- | --- |
| `bars.ts:moveChip` | glyph ×2 | `glyph(text, plain)` |
| `rows-view.ts:runChip` | box ×1 | `boxed()` / `frameBox()` / `button()` |
| `state.ts:(top)` | art ×1 | `icon(art, plain)` / `dot()` |

#### pip (846 lines of its own, 7 functions): done

In fx-wave2. Open, by design: « » ❚❚ ▶ have no line icon in the plain set
(@fireflies/look's `PlainIcon`), so they stay glyphs there; the window's own
edge stays a square 1 px `t.border` line in both looks (the video is a native
view, which a rounded frame can't clip).

| file: function | draws | becomes |
| --- | --- | --- |
| `look.ts:seamTone` ✓ | glyph ×2 | a color, not chrome (the seams' tone, both looks) |
| `main.ts:label` ✓ (now controls.ts) | glyph ×2 | a line icon per control where the set has one (`arrow-left`, `panel-left`, `pin`, `maximize-2`, `keyboard`, `x`) |
| `main.ts:more` ✓ | glyph ×1 | `glyph("⋯", "ellipsis")` |
| `main.ts:render` ✓ | box ×1 | stays (see above) |
| `main.ts:renderKeys` ✓ | box ×1 | `frameBox()` |
| `main.ts:renderMenu` ✓ | lit ×1, fill ×2, box ×1 | `lit()`, `fill()`, `frameBox()` in nocturne / `menuBox()` in plain |
| `main.ts:seam` ✓ | fill ×1 | `fill()` |

#### diff (118 lines of its own, 1 functions): done

Its one view ("The diff lives in Git now") in fx-wave2: the moon is `icon("moon-8", null)` (none in plain), the open line `button()` with `kbd("enter")` in plain, nocturne's accent-framed line as it was; its text 11 → 12.5 by `pick()`. No title bar or box of its own to convert: the scan's "title" is its first line.

| file: function | draws | becomes |
| --- | --- | --- |
| `main.ts:render` ✓ | title ×1, box ×1, art ×1 | the text by `pick()`, `button()` + `kbd()`, `icon(art, null)` |

#### equalize-panes (231 lines of its own, 1 functions): done

In fx-wave2: its own `dither()` gone; in plain the rows sit 4 px in from the popover's rounded edge and a row's keys are `kbd()` chips.

| file: function | draws | becomes |
| --- | --- | --- |
| `main.ts:render` ✓ | lit ×1, rule ×1, fill ×2, box ×1 | `lit()`, `rule()` (the head's foot), `frameBox()`, `kbd()`; the text sizes by `pick()` |

#### win98: none applies

A layout of its own (layouts/win98.json, themes/win98.json, this mod in roles:
taskbar, desktop, pane title bars, menus, dialogs, the games): its chrome is
Windows 98's (bevels, title bars, its own fonts), drawn only in that layout,
never in main or nocturne, so there is no plain look to draw (fx-wave2,
2026-11-30). It doesn't use @fireflies/look and shouldn't.

#### usage (568 lines of its own, 9 functions): done

In look-rest (2026-11-30). Nocturne is unchanged: its whole element tree in
fifteen states (side by side, stacked, 2x, a burnt-out candle, a drowsy sheep,
no reset time, short and tiny panes, asking, no login, rate limited, failed,
an expired login over the last read, Codex, the keys) is pinned to
integrate's (scripts/usage-look.test.ts, scripts/fixtures/usage). In plain
the pane is a pane only (main's header names it): no sky, no candle, moon or
sheep (the meadow's foot goes, the cards take the room); the two cards on
`t.canvas` with the name as written, the big number, the words, when it comes
back, the path as a rounded bar with a round dot where the clock is; a scoped
limit's small moon is a dot in its tone. The toolbar has no name, the
providers are `segmented()`, the plan a `tag()`, read again `refresh-cw` (`loader-circle`
while asking), a 1 px `rule()` under it.

| file: function | draws | becomes |
| --- | --- | --- |
| `kit.ts:(top)` ✓ | art ×1 | look's `ART`; its own `dither()` is look's `fill` |
| `main.ts:candle` ✓ | fill ×2, art ×1 | nocturne only (art); plain draws no figure |
| `main.ts:card` ✓ | box ×1 | nocturne's frame; plain a card (`t.border`, rounded 8), the name capitalized |
| `main.ts:moon` ✓ | art ×2 | nocturne only (art); a scoped limit's moon is `dot()` in plain |
| `main.ts:page` ✓ | art ×1 | the sky in nocturne only; plain stands on `t.canvas` |
| `main.ts:path` ✓ | fill ×1, art ×1 | plain: a rounded track and bar, `dot()` for the clock |
| `main.ts:providers` ✓ | art ×1 | nocturne's logos; plain `segmented()` (no logo: no line icon for them) |
| `main.ts:sheep` ✓ | box ×1 | nocturne only (art) |
| `main.ts:toolbar` ✓ | title ×1, rule ×1, fill ×2, glyph ×1 | `rule()`, `glyph("↻", "refresh-cw")`; plain: `plainBar` (no name, `segmented()`, `tag()`) |
