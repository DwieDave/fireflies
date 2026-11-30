# fx-nocturne: the nocturne layout mod

One mod, the largest risk of the batch: nocturne draws the sidebar and the window's chrome, so a slip here is seen everywhere. 15.8k lines, 65 uses of async code. Only fx.ts and usage.ts are converted on integrate.

## Start

This worktree was paused on 2026-11-16 and is 323 commits behind integrate. It holds one commit (the lint's mechanical findings, 2,600 of 2,822: Effect's array and string functions, strict conditions) and 38 uncommitted files (36 changed, plus new gaps.ts and schemas.ts). integrate has changed 17 nocturne files since (+762 lines).

Commit the uncommitted work as wip, then `git merge integrate`. If the mechanical commit fights the merge file after file, the cheaper way is allowed: take integrate's version of a conflicted file and redo the mechanical findings on it (they are mechanical). Say in your report which way you went. Types and tests green before anything new.

## What to protect

- The sidebar's draw time. On 2026-11-16 a conversion made every draw run past the render's 50 ms budget ("could not be re-rendered · interrupted", no spaces, no fireflies): each `labelsOf()` asked the app for the whole terminal listing, per row and per sort comparison, and a schema decode ran in every dither(). The fix (`oneListing`, labels looked up once, the layout's name decoded only when it changes) must survive. Lesson recorded then: one space and no agents proves nothing. So: a draw test of the sidebar with three spaces and at least a dozen labelled agents, and a test that counts the app calls and schema decodes of one draw (bounded, not per row). No decode in a per-frame or per-row path.
- The nocturne look, exactly: the element tree before and after, as fx-git did.
- Its plain look is new work (docs/plain-look.md, nocturne's rows): do it last, after the conversion is green and reported.

Report the conversion and the plain look separately, so the first merges while you do the second.
