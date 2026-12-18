// The orchestra desk on a phone (docs/touch-mods.md): the window's batch,
// reads and acts (main.ts, acts.ts) drawn as one column for a finger, in the
// order of whose move it is:
//
//   needs you   a blocked firefly's prompt (a tap: the notifications overview
//               on its request, which answers it), then the log's asks (a tap:
//               their answers at the foot: yes, not now, copy, done)
//   fireflies   by repository: state, name, track, what it waits for in the
//               colour of whose move it is, its item and last report line; a
//               tap opens one in full (phone-detail.ts), a hold its acts
//   integrate   each repository's test bar and what it holds, the ship gate
//   builds      the disks and their floors, the build slots
//   log         the batch log's tail, newest first; a tap on a line about a
//               firefly opens that firefly
//
// ⋯ reads again, steps to another orchestrator's batch, opens the log in the
// editor. As on the desktop it never merges, pushes or ships: a yes goes to
// the orchestrator as a message, and into the log.
//
// What it reads on a phone, each read a channel over SSH (docs/touch-mods.md,
// decisions 76 to 83): every PACE while the desk is drawn the batch log (and a
// running bar's log); every GIT_EVERY, or when the agents' folders change, git
// in each folder and repository and df; settings.json once. The terminals and
// statuses are the app's window model (its own 10 s read). A desk that wasn't
// drawn since its last read (a mod over it, the app away) reads nothing until
// it is drawn again.

import { div } from "gpui-kit";
import type { Color, Context, Element } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, home, run, theme } from "herdr";
import type { Theme } from "herdr";
import { Array as Arr, Effect, Option, String as Str } from "effect";
import { density, groupHead, heldMenu, hintLine, pressRoot, pressable, sheetHead, touchRow } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { Presses } from "@fireflies/menu-place";
import type { Box } from "@fireflies/menu-place";
import type { Ask, Batch, Firefly, Repo } from "./batch.ts";
import { eventWords } from "./detail.ts";
import { clock } from "./events.ts";
import { answerPrompt, goTo, review } from "./acts.ts";
import { nowMs } from "./fx.ts";
import { barColor, barWords, cells, evColor, gauge, stateColor, track, whoColor } from "./parts.ts";
import { kindColor } from "./left.ts";
import { readSeen, readSettings } from "./read.ts";
import type { Facts } from "./read.ts";
import { askSheet, detailSheet, flyMore } from "./phone-detail.ts";
import type { default as OrchestraDesk } from "./main.ts";

/** How often a drawn desk reads the batch log. */
export const PACE = "10 seconds";

/** How long git's facts and the disks are kept (ms). */
export const GIT_EVERY = 30_000;

/** How often a desk that wasn't drawn looks whether it is again. */
const SHOWN_CHECK = "1 second";

/** How many of the log's lines the list shows. */
const LOG_LINES = 8;

/** A row's hold menu: the firefly or the blocked prompt it is for. */
export type Held = { readonly kind: "fly"; readonly name: string } | { readonly kind: "prompt"; readonly id: string };

/** What the phone keeps beside the desk's state. */
export interface Touch {
  readonly presses: Presses<Context>;
  /** The firefly shown in full (its name), else the list. */
  open: string | null;
  /** The ask whose answers are open at the foot (its id). */
  ask: string | null;
  held: Held | null;
  /** ⋯'s menu is open. */
  more: boolean;
  /** The sheet's size (layout px), for a menu at the foot. */
  size: Box;
  /** When the desk was last drawn, and when its last read began (ms). */
  drawnAt: number;
  readAt: number;
  /** git's facts and the disks, and when they were read (ms). */
  facts: Facts | null;
  factsAt: number;
  /** settings.json was read (once on a phone). */
  settled: boolean;
}

const touches = new WeakMap<OrchestraDesk, Touch>();

/** `v`'s phone state (made the first time it is asked for). */
export function touchOf(v: OrchestraDesk): Touch {
  const known = touches.get(v);

  if (known !== undefined) return known;

  const made: Touch = {
    presses: new Presses<Context>(), open: null, ask: null, held: null, more: false, size: { width: 393, height: 852 },
    drawnAt: 0, readAt: 0, facts: null, factsAt: 0, settled: false,
  };

  touches.set(v, made);

  return made;
}

/** The firefly shown in full on a phone (null: the list, or the desktop). */
export function phoneOpen(v: OrchestraDesk): Firefly | null {
  const name = touches.get(v)?.open ?? null;

  return name === null ? null : Option.getOrNull(Arr.findFirst(v.batch.fireflies, (f) => f.name === name));
}

/** A read is due: the desk was drawn since the last one began (or there was none). */
export const due = (tc: Touch): boolean => tc.readAt === 0 || tc.drawnAt >= tc.readAt;

/** What the fold reads, at the phone's pace: settings once, git's facts kept GIT_EVERY. */
export function phoneSeen(v: OrchestraDesk) {
  const tc = touchOf(v);

  return Effect.gen(function* () {
    if (!tc.settled) {
      v.settings = yield* readSettings(appHome());
      tc.settled = true;
    }

    const now = nowMs();
    const keep = now - tc.factsAt < GIT_EVERY ? tc.facts : null;
    const seen = yield* readSeen(v.want, { home: home(), now, settings: v.settings }, keep);

    if (seen.facts !== keep) tc.factsAt = now;

    tc.facts = seen.facts;

    return seen;
  });
}

/** The phone's reads: one now, then one every PACE while the desk is drawn (none while it isn't). */
export function phoneLoop(v: OrchestraDesk) {
  const tc = touchOf(v);
  const shown = Effect.repeat(Effect.sleep(SHOWN_CHECK), { until: () => due(tc) });

  return Effect.forever(Effect.gen(function* () {
    if (!due(tc)) yield* shown;

    tc.readAt = nowMs();
    yield* v.refresh();
    yield* Effect.sleep(PACE);
  }));
}

/** Opens firefly `f` in full: its detail read for the tab shown. */
export function openFly(v: OrchestraDesk, f: Firefly): void {
  const tc = touchOf(v);

  tc.open = f.name;
  tc.held = null;
  v.note = null;
  v.focus = "flies";
  v.sel.flies = Math.max(0, v.batch.fireflies.indexOf(f));
  v.detail = null;
  v.reload();
}

/** The orchestrator and the counts, in their colours. */
function headSub(t: Theme, b: Batch): Element {
  const working = Arr.filter(b.fireflies, (f) => f.state === "working").length;
  const blocked = Arr.filter(b.fireflies, (f) => f.state === "blocked").length;
  const open = Arr.filter(b.asks, (a) => a.answered === null).length;
  const part = (color: Color, words: string) => div().flex_none().text_color(color).child(words);

  // Whole parts wrap onto a second line (a narrow phone): the dot leads a part, never ends a line.
  return h_flex().flex_wrap().gap_x(6).min_w(0)
    .child(part(b.orchestrator === null ? t.muted : t.accent, b.orchestrator?.name ?? "no orchestrator"))
    .child(part(t.working, `· ${working} working`))
    .when(blocked > 0, (el) => el.child(part(t.blocked, `· ${blocked} blocked`)))
    .child(part(open > 0 ? t.blocked : t.dim, `· ${open} need you`));
}

const flyOf = (b: Batch, a: Ask): Firefly | null => Option.getOrNull(Arr.findFirst(b.fireflies, (f) => (a.terminal !== null && f.terminal === a.terminal) || f.name === a.from));

/** A row taller than the look's row keeps this much room above and under its lines (px). */
const ROOM = 8;

/** A row's dim second line, as the look's rows draw it (touchRow's `sub`). */
const subLine = (t: Theme, d: Density, words: string): Element => div().truncate().text_size(d.small - 1).text_color(t.dim).child(words);

/** One thing that needs you: a tap answers (a prompt through notifications, an ask at the foot), a hold its acts. */
function askRow(v: OrchestraDesk, t: Theme, d: Density, tc: Touch, a: Ask): Element {
  const id = `op-ask-${a.id}`;
  const answered = a.answered;
  const orch = v.batch.orchestrator?.name ?? "the orchestrator";
  const sub = answered === null ? Arr.join(Arr.filter([a.kind === "blocked" ? "" : a.kind, a.detail], Str.isNonEmpty), " · ") : `${answered.yes === false ? "not now" : "sent"} ${answered.t} · waiting for ${orch}`;

  // The question wraps (it is what Developer reads); the row's own room above and under it once it is taller than a row.
  const title = v_flex().py(ROOM).gap(2)
    .child(div().child(a.title))
    .when(Str.isNonEmpty(sub), (el) => el.child(subLine(t, d, sub)));

  const row = touchRow(t, d, {
    id, mark: "◆", markColor: answered === null ? kindColor(t, a.kind) : t.dim, title, titleColor: answered === null ? null : t.muted, wrap: true,
    trail: a.since, trailColor: t.dim, lit: tc.ask === a.id,
  });

  const prompt = () => {
    if (a.terminal !== null) answerPrompt(v, a.terminal, flyOf(v.batch, a));
  };

  return pressable(row, tc.presses, id, {
    tap: () => {
      v.note = null;

      if (a.kind === "blocked") prompt();
      else tc.ask = a.id;
    },
    hold: () => {
      if (a.kind === "blocked") tc.held = { kind: "prompt", id: a.id };
      else tc.ask = a.id;
    },
  });
}

/** What needs you: blocked prompts first, then the log's asks. */
function asksGroup(v: OrchestraDesk, t: Theme, d: Density, tc: Touch): Element[] {
  const b = v.batch;
  const open = Arr.filter(b.asks, (a) => a.answered === null).length;
  const none = b.tier === 2 ? "Nothing waits on you." : "Nothing waits on you that the desk can see: asks come from the batch log.";

  return [
    groupHead(t, d, `needs you · ${open}`),
    ...(b.asks.length === 0 ? [div().px(d.gutter).py(10).text_size(d.small).text_color(t.dim).child(none)] : Arr.map(b.asks, (a) => askRow(v, t, d, tc, a))),
  ];
}

/** A firefly: state, name and track; what it waits for in whose colour; its item and last report. */
function flyRow(v: OrchestraDesk, t: Theme, d: Density, tc: Touch, f: Firefly): Element {
  const id = `op-fly-${f.name}`;
  const last = f.report === null ? "no report yet" : `${f.report.t} ${f.report.line}`;
  const waits = Str.isEmpty(f.wait.text) ? f.state : f.wait.text;

  // Three lines: taller than a row, so its own room above and under them.
  const title = v_flex().w_full().min_w(0).py(ROOM).gap(2)
    .child(h_flex().w_full().gap(10).items_center()
      .child(div().flex_1().min_w(0).truncate().child(f.name))
      .child(track(t, f, v.stages)))
    .child(div().truncate().text_size(d.small).text_color(whoColor(t, f.wait.who)).child(waits))
    .child(subLine(t, d, Str.trim(`${f.item ?? ""} ${last}`)));

  const row = touchRow(t, d, {
    id, mark: "●", markColor: stateColor(t, f.state), title, lit: tc.open === f.name,
  });

  return pressable(row, tc.presses, id, {
    tap: () => openFly(v, f),
    hold: () => {
      tc.held = { kind: "fly", name: f.name };
    },
  });
}

/** The fireflies by repository, each repository's line over them; then those in none. */
function fliesGroups(v: OrchestraDesk, t: Theme, d: Density, tc: Touch): Element[] {
  const b = v.batch;

  if (b.fireflies.length === 0) return [groupHead(t, d, "fireflies"), div().px(d.gutter).py(10).text_size(d.small).text_color(t.dim).child("No fireflies: no agent in a worktree, no orchestrator's labels.")];

  const repoHead = (r: Repo) => {
    const to = r.facts?.toPush ?? null;

    return groupHead(t, d, `${r.name}${r.facts === null ? "" : ` · ${r.facts.base}${to === null || to === 0 ? "" : ` · ${r.facts.main} ↓${to}`}`}`);
  };

  const rows = (fs: readonly Firefly[]) => Arr.map(fs, (f) => flyRow(v, t, d, tc, f));
  const loose = Arr.filter(b.fireflies, (f) => f.repo === null);

  return [
    ...Arr.flatMap(b.repos, (r) => {
      const mine = Arr.filter(b.fireflies, (f) => f.repo === r.root);

      return mine.length === 0 ? [] : [repoHead(r), ...rows(mine)];
    }),
    ...(loose.length === 0 ? [] : [groupHead(t, d, "fireflies"), ...rows(loose)]),
  ];
}

/** A line of words at the list's sides, in `color`: it wraps, never cut (the ship gate, a held merge, a slot's queue). */
const line = (d: Density, color: Color, words: string, id: string | null = null): Element => {
  const el = div().flex_none().px(d.gutter).py(4).text_size(d.small).text_color(color).whitespace_normal().child(words);

  return id === null ? el : el.id(id);
};

/** Each repository's test bar (its cells, in words, what it holds) and the ship gate. */
function integrateGroup(v: OrchestraDesk, t: Theme, d: Density): Element[] {
  const b = v.batch;
  const bars = Arr.filter(b.repos, (r) => r.bar !== null || r.merges.length > 0);
  const ship = { none: t.dim, wait: t.ansi3, held: t.ansi1, ok: t.ansi2 }[b.ship.state];

  const repo = (r: Repo): Element[] => [
    line(d, t.foreground, `${r.name} ${r.facts?.base ?? "integrate"}${r.facts?.head === null || r.facts === null ? "" : ` ${r.facts.head}`}`),
    ...(r.bar === null ? [] : [div().flex_none().px(d.gutter).py(2).child(cells(t, `op-cells-${r.name}`, r.bar)), line(d, barColor(t, r.bar.state), barWords(r.bar))]),
    ...Arr.map(r.merges, (m) => line(d, m.held ? t.ansi1 : t.muted, `${m.held ? "held" : "merged"} ${m.name} ${m.item} ${m.commit}`)),
  ];

  return [groupHead(t, d, "integrate"), ...Arr.flatMap(bars, repo), line(d, ship, `ship · ${b.ship.text}`, "op-ship")];
}

/** The disks with their floors, then the build slots: who holds each, who waits. */
function buildsGroup(v: OrchestraDesk, t: Theme, d: Density): Element[] {
  const b = v.batch;

  if (b.disks.length === 0 && b.slots.length === 0) return [];

  const slot = (s: Batch["slots"][number]) => line(d, s.holder === null ? t.dim : t.ansi3,
    `${s.slot} · ${s.holder === null ? "free" : `${s.holder} holds it`}${s.queue.length === 0 ? "" : ` · then ${Arr.join(s.queue, ", ")}`}`);

  return [
    groupHead(t, d, "builds"),
    ...Arr.map(b.disks, (x) => div().flex_none().px(d.gutter).py(4).text_size(d.small).child(gauge(t, x))),
    ...Arr.map(b.slots, slot),
  ];
}

/** The log's tail, newest first; a line about a firefly opens it. */
function logGroup(v: OrchestraDesk, t: Theme, d: Density, tc: Touch): Element[] {
  const b = v.batch;

  if (b.tier !== 2) return [];

  const shown = Arr.take(Arr.reverse(b.events), LOG_LINES);

  return [groupHead(t, d, `log · ${b.events.length}`), ...Arr.map(shown, (e, i) => {
    const id = `op-log-${i}`;
    const of = Option.getOrNull(Arr.findFirst(b.fireflies, (f) => f.name === e.name || f.name === e.to));

    const el = h_flex().id(id).min_h(d.touch ? 36 : 22).px(d.gutter).gap(8).items_center().text_size(d.small)
      .child(div().flex_none().text_color(t.dim).child(clock(e.t)))
      .child(div().flex_none().text_color(evColor(t, e)).child(e.ev))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(eventWords(e)));

    return of === null ? el : pressable(el, tc.presses, id, { tap: () => openFly(v, of) });
  })];
}

/** The list: its head, what the last act did, the groups in one scrolling column. */
function listSheet(v: OrchestraDesk, t: Theme, d: Density, tc: Touch): Element[] {
  const head = sheetHead(t, d, { id: "op-head", title: "Batch", art: "moon-6", plain: "list-checks", sub: headSub(t, v.batch), more: () => { tc.more = true; } });
  const said = v.note === null ? [] : [div().id("op-said").px(d.gutter).py(6).text_size(d.small).text_color(t.done).child(v.note)];

  const body = v_flex().id("op-list").flex_1().min_h(0).overflow_y_scroll().pb(12 + d.insets.bottom)
    .children([
      ...asksGroup(v, t, d, tc),
      ...fliesGroups(v, t, d, tc),
      ...integrateGroup(v, t, d),
      ...buildsGroup(v, t, d),
      ...logGroup(v, t, d, tc),
      hintLine(t, d, "tap: answer it · open a firefly · hold: its acts · ⋯: read again"),
    ]);

  return [head, ...said, body];
}

/** ⋯ on the list: read again, the other orchestrators' batches, the log in the editor. */
function listMore(v: OrchestraDesk): HeldItem[] {
  const many = v.orchs.length > 1;
  const log = v.batch.logPath;

  return [
    { id: "op-x-read", label: "read again now", mark: "↻", go: () => v.act("refresh", 0) },
    ...(many ? [{ id: "op-x-next", label: "the next orchestrator's batch", mark: "›", go: () => v.act("next-batch", 0) }, { id: "op-x-prev", label: "the previous orchestrator's batch", mark: "‹", go: () => v.act("prev-batch", 0) }] : []),
    { id: "op-x-log", label: "the batch log in the editor", sub: log, mark: "≡", off: log === null || !v.installed.has("editor"), go: () => {
      if (log !== null) run("editor.open", { path: log });
    } },
  ];
}

/** A row's hold menu: a firefly's acts, or a blocked prompt's. */
function heldItems(v: OrchestraDesk, h: Held): { title: string; items: HeldItem[] } | null {
  if (h.kind === "prompt") {
    const a = Option.getOrNull(Arr.findFirst(v.batch.asks, (x) => x.id === h.id));
    const f = a === null ? null : flyOf(v.batch, a);

    if (a === null || a.terminal === null) return null;

    const terminal = a.terminal;

    return {
      title: a.title,
      items: [
        { id: "op-h-answer", label: "answer its prompt", mark: "◆", go: () => answerPrompt(v, terminal, f) },
        ...(f === null ? [] : [{ id: "op-h-open", label: `${f.name} in full`, mark: "›", go: () => openFly(v, f) }, { id: "op-h-terminal", label: "its terminal", mark: ">_", go: () => goTo(v, f) }]),
      ],
    };
  }

  const f = Option.getOrNull(Arr.findFirst(v.batch.fireflies, (x) => x.name === h.name));

  if (f === null) return null;

  return {
    title: `${f.name} · ${f.branch ?? f.state}`,
    items: [
      { id: "op-h-open", label: "open it in full", mark: "›", go: () => openFly(v, f) },
      { id: "op-h-terminal", label: "its terminal", mark: ">_", off: f.terminal === null || f.state === "gone", go: () => goTo(v, f) },
      { id: "op-h-follow", label: "a follow-up…", mark: "✎", off: f.terminal === null || f.state === "gone", go: () => {
        openFly(v, f);
        v.act("follow", 0);
      } },
      { id: "op-h-diff", label: "its diff in git's review", mark: "±", off: f.worktree === null || !v.installed.has("git"), go: () => review(v, f) },
    ],
  };
}

/** What lies over the sheet: an ask's answers, a hold's menu, ⋯. */
function overSheet(v: OrchestraDesk, t: Theme, d: Density, tc: Touch): Element | null {
  const ask = tc.ask === null ? null : Option.getOrNull(Arr.findFirst(v.batch.asks, (a) => a.id === tc.ask));

  if (ask !== null) return askSheet(v, t, d, tc, ask);

  tc.ask = null;

  const held = tc.held === null ? null : heldItems(v, tc.held);

  if (held !== null) return heldMenu(t, d, { id: "op-held", title: held.title, items: held.items, close: () => { tc.held = null; } }, tc.size);

  tc.held = null;

  if (!tc.more) return null;

  const f = phoneOpen(v);
  const items = f === null ? listMore(v) : flyMore(v, f);

  return heldMenu(t, d, { id: "op-more", title: f === null ? "the batch" : f.name, items, close: () => { tc.more = false; } }, tc.size);
}

/** The whole sheet: the list, or a firefly in full; what lies over it. */
export function phoneDesk(v: OrchestraDesk): Element {
  const t = theme();
  const d = density();
  const tc = touchOf(v);

  v.now = nowMs();
  tc.drawnAt = v.now;

  const f = phoneOpen(v);

  // Gone from the batch: back to the list.
  if (f === null) tc.open = null;

  const root = pressRoot(v_flex().id("orch-phone").relative().size_full().bg(t.background).text_color(t.foreground), tc.presses)
    .on_key_down((e, cx) => v.key(e, cx))
    .on_size_change((size) => {
      tc.size = { width: size.width, height: size.height };
    })
    .children(f === null ? listSheet(v, t, d, tc) : detailSheet(v, t, d, tc, f));

  const over = overSheet(v, t, d, tc);
  const drawn = over === null ? root : root.child(over);

  return v.handle === null ? drawn : drawn.track_focus(v.handle);
}
