// The batch as the desk shows it, folded from what the desk read (read.ts):
// herdr-core's terminals and their labels, git's facts about their folders,
// the batch log, the notifications mod's requests and the disks. Free of the
// view and of the app (scripts/orchestra.test.ts runs it on this session's
// batch).
//
// Three tiers, each working without the one above it:
//   0  no orchestrator known: every agent in a linked worktree, by repository
//   1  terminals labelled orchestra.by=<orchestrator> (and orchestra.brief)
//   2  the orchestrator's terminal labelled orchestra.log=<the batch log>
//
// A firefly's track runs brief → work → report → merge → bar → ship. Where it
// stands comes from the log (spawn, send, report, merge, bar, ship), else
// from its status; what it waits for is coloured by whose move it is: yours,
// the orchestrator's, a build slot's or another firefly's.

import { Array as Arr, Option, Order, String as Str } from "effect";
import { about, clock, timeOf, waitFor } from "./events.ts";
import type { Event, Log } from "./events.ts";

export const STAGES = ["brief", "work", "report", "merge", "bar", "ship"] as const;

export type Stage = (typeof STAGES)[number];

export type Status = "working" | "blocked" | "done" | "idle";

/** A terminal as the desk reads it (read.ts terminalsOf). */
export interface Term {
  readonly address: string;
  /** Its given name (nocturne.name), else herdr-core's, else the address. */
  readonly name: string;
  /** Its agent status; null: not an agent. */
  readonly status: Status | null;
  readonly since: number | null;
  readonly cwd: string | null;
  readonly by: string | null;
  readonly brief: string | null;
  readonly log: string | null;
}

/** What git says about a terminal's folder. */
export interface Place {
  /** A linked worktree (its git dir isn't the common one). */
  readonly linked: boolean;
  readonly top: string;
  /** The main checkout: the common git dir's folder. */
  readonly repo: string;
  readonly branch: string | null;
  readonly base: string;
  readonly ahead: number | null;
  readonly behind: number | null;
}

/** What git says about a repository's integration branch. */
export interface RepoFacts {
  readonly base: string;
  readonly head: string | null;
  /** The default branch, and how far the integration branch is ahead of it (to push). */
  readonly main: string;
  readonly toPush: number | null;
}

/** A volume the worktrees or caches sit on (df), its floor from settings (GB). */
export interface Disk {
  readonly mount: string;
  readonly name: string;
  readonly size: number;
  readonly free: number;
  readonly floor: number | null;
}

/** A request the notifications mod keeps for a blocked agent (its shared items). */
export interface Note {
  readonly address: string;
  readonly title: string;
  readonly line: string;
}

/** Everything a fold reads. */
export interface Seen {
  readonly terms: readonly Term[];
  readonly places: ReadonlyMap<string, Place>;
  readonly repos: ReadonlyMap<string, RepoFacts>;
  readonly log: Log;
  /** The batch log's path (its orchestrator's orchestra.log), or null. */
  readonly logPath: string | null;
  readonly notes: readonly Note[];
  readonly disks: readonly Disk[];
  /** A running bar's progress, by its log's path (read.ts barProgress). */
  readonly running: ReadonlyMap<string, Progress>;
  readonly home: string;
  readonly now: number;
}

export interface Progress {
  readonly passed: number;
  readonly failed: number;
}

export type Who = "you" | "orchestrator" | "slot" | "firefly" | "none";

export interface Wait {
  readonly who: Who;
  readonly text: string;
}

export interface Reported {
  readonly t: string;
  readonly line: string;
  readonly file: string | null;
  readonly shots: string | null;
  readonly ok: boolean | null;
}

export interface Firefly {
  readonly name: string;
  readonly terminal: string | null;
  readonly state: Status | "gone";
  readonly repo: string | null;
  readonly worktree: string | null;
  readonly branch: string | null;
  readonly base: string | null;
  readonly ahead: number | null;
  readonly behind: number | null;
  readonly item: string | null;
  /** The stage it is at (STAGES' index), and a mark on it: a red bar, or held by you. */
  readonly now: number;
  readonly mark: "fail" | "hold" | null;
  readonly wait: Wait;
  readonly report: Reported | null;
  readonly brief: string | null;
}

export interface Bar {
  readonly commit: string;
  readonly state: "run" | "green" | "red";
  readonly passed: number;
  readonly failed: readonly string[];
  readonly total: number | null;
  readonly t: string;
  readonly log: string | null;
}

export interface Merged {
  readonly name: string;
  readonly item: string;
  readonly commit: string;
  readonly held: boolean;
}

export interface Repo {
  readonly root: string;
  readonly name: string;
  readonly facts: RepoFacts | null;
  /** Where its worktrees sit. */
  readonly folder: string | null;
  readonly bar: Bar | null;
  /** Merged since the last green bar: in the bar, or held by a red one. */
  readonly merges: readonly Merged[];
}

export interface Answered {
  readonly t: string;
  readonly yes: boolean | null;
  readonly choice: number | null;
}

export interface Ask {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly detail: string;
  readonly from: string;
  readonly since: string;
  /** A blocked firefly's terminal (its prompt is answered through notifications). */
  readonly terminal: string | null;
  readonly yes: string | null;
  readonly cmd: string | null;
  readonly path: string | null;
  readonly answered: Answered | null;
}

export interface Slot {
  readonly slot: string;
  readonly holder: string | null;
  readonly queue: readonly string[];
  readonly why: string;
  readonly since: number | null;
}

export interface Ship {
  readonly state: "none" | "wait" | "held" | "ok";
  readonly text: string;
}

export interface Orchestrator {
  readonly address: string;
  readonly name: string;
}

export interface Batch {
  readonly orchestrator: Orchestrator | null;
  readonly tier: 0 | 1 | 2;
  readonly fireflies: readonly Firefly[];
  readonly repos: readonly Repo[];
  readonly asks: readonly Ask[];
  readonly slots: readonly Slot[];
  readonly ship: Ship;
  readonly events: readonly Event[];
  readonly unread: number;
  /** Where the log is (tier 2): Developer's answers go there too. */
  readonly logPath: string | null;
  readonly disks: readonly Disk[];
  readonly since: string;
}

export const EMPTY: Batch = { orchestrator: null, tier: 0, fireflies: [], repos: [], asks: [], slots: [], ship: { state: "none", text: "nothing to ship" }, events: [], unread: 0, logPath: null, disks: [], since: "" };

/** "~/x" with the home written out; other paths as they are. */
export const expand = (path: string, home: string): string => (Str.startsWith("~/")(path) ? `${home}${Str.slice(1)(path)}` : path);

/** The last part of a path. */
export const baseName = (path: string): string => Option.getOrElse(Arr.last(Arr.filter(Str.split(path, "/"), Str.isNonEmpty)), () => path);

/** A path's folder. */
export const dirName = (path: string): string => Option.match(Option.filter(Str.lastIndexOf("/")(path), (i) => i > 0), {
  onNone: () => "/",
  onSome: (i) => Str.slice(0, i)(path),
});

/** The orchestrators the terminals name: a batch log's label, or another's orchestra.by. */
export function orchestrators(terms: readonly Term[]): readonly Orchestrator[] {
  const named = new Set(Arr.flatMap(terms, (t) => (t.by === null ? [] : [t.by])));

  return Arr.flatMap(terms, (t) => (t.log !== null || named.has(t.address) ? [{ address: t.address, name: t.name }] : []));
}

/** The orchestrator shown: `want`, else the first one there is (none: tier 0). */
export function pick(terms: readonly Term[], want: string | null): Orchestrator | null {
  const all = orchestrators(terms);

  return Option.getOrNull(Option.orElse(Arr.findFirst(all, (o) => o.address === want), () => Arr.head(all)));
}

/** The batch of `want` (an orchestrator's address; else the first; none: tier 0). */
export function fold(seen: Seen, want: string | null): Batch {
  const orch = pick(seen.terms, want);
  const term = orch === null ? null : Option.getOrNull(Arr.findFirst(seen.terms, (t) => t.address === orch.address));
  const tier = orch === null ? 0 : term?.log === null || term === null ? 1 : 2;
  const events = tier === 2 ? seen.log.events : [];
  const slots = slotsOf(events);
  const found = Arr.map(members(seen, orch, events), (m) => firefly(seen, m, events, slots, orch));
  const repos = reposOf(seen, found, events);
  // As [2] draws them: repository by repository, then those in none.
  const flies = [...Arr.flatMap(repos, (r) => Arr.filter(found, (f) => f.repo === r.root)), ...Arr.filter(found, (f) => f.repo === null)];
  const working = Arr.filter(flies, (f) => f.state === "working").length;

  return {
    orchestrator: orch,
    tier,
    fireflies: flies,
    repos,
    asks: asksOf(seen, flies, events),
    slots,
    ship: shipOf(seen, repos, events, working),
    events,
    unread: tier === 2 ? seen.log.unread : 0,
    logPath: tier === 2 ? seen.logPath : null,
    disks: seen.disks,
    since: sinceOf(events),
  };
}

/** When the batch began: its first event's time, with its day when that isn't the newest event's ("12-08 10:12"). */
function sinceOf(events: readonly Event[]): string {
  const first = Option.getOrUndefined(Option.flatMapNullishOr(Arr.head(events), (e) => e.t));
  const last = Option.getOrUndefined(Option.flatMapNullishOr(Arr.last(events), (e) => e.t));
  const day = (t: string | undefined) => (t !== undefined && Str.charAt(t, 10).pipe(Option.getOrElse(() => "")) === "T" ? Str.slice(5, 10)(t) : "");

  return day(first) === day(last) ? clock(first) : `${day(first)} ${clock(first)}`;
}

/** One firefly before folding: its name, its terminal, its spawn event. */
interface Member {
  readonly name: string;
  readonly term: Term | null;
  readonly spawn: Event | null;
}

/** Who is in the batch: the spawned and the labelled (tiers 1 and 2), or every agent in a linked worktree (tier 0). */
function members(seen: Seen, orch: Orchestrator | null, events: readonly Event[]): readonly Member[] {
  if (orch === null) {
    return Arr.flatMap(seen.terms, (t) => {
      const place = t.cwd === null ? undefined : seen.places.get(t.cwd);

      return t.status !== null && place?.linked === true ? [{ name: t.name, term: t, spawn: null }] : [];
    });
  }

  const spawned = Arr.flatMap(events, (e): Member[] => {
    if (e.ev !== "spawn" || e.name === undefined) return [];

    const name = e.name;
    const term = Arr.findFirst(seen.terms, (t) => t.address === e.terminal || (t.by === orch.address && t.name === name));

    return [{ name, term: Option.getOrNull(term), spawn: e }];
  });

  const named = new Set(Arr.map(spawned, (m) => m.name));
  const labelled = Arr.flatMap(seen.terms, (t) => (t.by === orch.address && !named.has(t.name) && !Arr.some(spawned, (m) => m.term?.address === t.address) ? [{ name: t.name, term: t, spawn: null }] : []));
  // A name spawned twice (a fresh firefly in a finished one's worktree) is one row: the latest.
  const latest = Arr.dedupeWith(Arr.reverse(spawned), (a, b) => a.name === b.name);

  return [...Arr.reverse(latest), ...labelled];
}

/** Where a firefly stands from the log's events: its stage, a red mark, its item and report. */
interface Standing {
  readonly stage: number;
  readonly fail: boolean;
  readonly item: string | null;
  readonly report: Reported | null;
  readonly mergeRepo: string | null;
  readonly done: boolean;
  /** The index of its last send or report (a wait before that is stale). */
  readonly fresh: number;
}

const START: Standing = { stage: 0, fail: false, item: null, report: null, mergeRepo: null, done: false, fresh: -1 };

/** One event's step for the firefly `name` in `repo`. */
function step(s: Standing, e: Event, i: number, name: string, home: string): Standing {
  const repoOf = (r: string | undefined) => (r === undefined ? null : expand(r, home));

  switch (e.ev) {
    case "spawn": return e.name === name ? { ...START, stage: 1, item: e.item ?? null, fresh: i } : s;
    case "send": return e.to === name ? { ...s, stage: 1, fail: false, item: e.item ?? s.item, fresh: i } : s;
    case "report": return e.name === name ? { ...s, stage: Math.max(s.stage, 2), item: e.item ?? s.item, fresh: i, report: { t: clock(e.t), line: e.line ?? e.text ?? "", file: e.file ?? null, shots: e.shots ?? null, ok: e.ok ?? null } } : s;
    case "merge": return e.name === name ? { ...s, stage: 3, fail: false, item: e.item ?? s.item, mergeRepo: repoOf(e.repo), fresh: i } : s;
    case "bar": {
      if (s.stage !== 3 || s.mergeRepo === null || s.mergeRepo !== repoOf(e.repo)) return s;

      if (e.state === "green") return { ...s, stage: 4, fail: false };

      return e.state === "red" ? { ...s, fail: true } : s;
    }

    case "ship": return s.stage === 4 && s.mergeRepo === repoOf(e.repo) ? { ...s, stage: 5 } : s;
    case "done": return e.name === name ? { ...s, done: true } : s;
    default: return s;
  }
}

function firefly(seen: Seen, m: Member, events: readonly Event[], slots: readonly Slot[], orch: Orchestrator | null): Firefly {
  const st = Arr.reduce(events, START, (s, e, i) => step(s, e, i, m.name, seen.home));
  const term = m.term;
  const state: Status | "gone" = term === null || term.status === null ? "gone" : term.status;
  const place = term?.cwd === null || term === null ? undefined : seen.places.get(term.cwd);
  const spawnRepo = m.spawn?.repo;
  const repo = spawnRepo === undefined ? place?.repo ?? null : expand(spawnRepo, seen.home);
  const tierZero = m.spawn === null && st.stage === 0;
  const stage = state === "working" && st.stage < 3 ? 1 : tierZero ? (state === "working" || state === "blocked" ? 1 : 2) : st.stage;
  const mark = state === "blocked" ? "hold" : st.fail && state !== "working" ? "fail" : null;
  const wait = waitOf(seen, m, { ...st, stage }, state, events, slots, orch);
  const worktree = m.spawn?.worktree ?? place?.top ?? term?.cwd ?? null;

  return {
    name: m.name,
    terminal: term?.address ?? m.spawn?.terminal ?? null,
    state,
    repo,
    worktree: worktree === null ? null : expand(worktree, seen.home),
    branch: place?.branch ?? m.spawn?.branch ?? null,
    base: place?.base ?? m.spawn?.base ?? null,
    ahead: place?.ahead ?? null,
    behind: place?.behind ?? null,
    item: st.item,
    now: stage,
    mark,
    wait,
    report: st.report,
    brief: term?.brief ?? m.spawn?.brief ?? null,
  };
}

const ORDINALS: readonly string[] = ["first", "second", "third"];

const ordinal = (n: number): string => ORDINALS[n] ?? `${n + 1}th`;

/** Minutes since `ms`, as "14 min" ("" when unknown). */
export const minutes = (now: number, ms: number | null): string => (ms === null ? "" : `${Math.max(0, Math.round((now - ms) / 60_000))} min`);

/** What a firefly waits for, by precedence: its prompt, a stated wait, a slot, its stage. */
function waitOf(seen: Seen, m: Member, st: Standing, state: Status | "gone", events: readonly Event[], slots: readonly Slot[], orch: Orchestrator | null): Wait {
  const orchName = orch?.name ?? "the orchestrator";

  if (state === "blocked") {
    const note = Arr.findFirst(seen.notes, (n) => n.address === m.term?.address);

    return { who: "you", text: Option.match(note, { onNone: () => Arr.join(Arr.filter(["a prompt on its screen", minutes(seen.now, m.term?.since ?? null)], Str.isNonEmpty), " · "), onSome: (n) => n.title }) };
  }

  const stated = Option.getOrNull(Arr.findLast(events, (e) => e.ev === "wait" && e.name === m.name));
  const statedAt = stated === null ? -1 : events.indexOf(stated);

  if (stated !== null && statedAt > st.fresh && stated.for !== undefined && stated.for !== "none") {
    const w = waitFor(stated.for);
    const words = stated.text ?? stated.why;

    if (w.who === "you") return { who: "you", text: words ?? "your answer" };

    if (w.who === "orchestrator") return { who: "orchestrator", text: words ?? `${orchName}'s move` };

    if (w.who === "firefly") return { who: "firefly", text: words ?? `waits for ${w.what}` };

    if (w.who === "other") return { who: "orchestrator", text: w.what };
  }

  const slot = slotWait(seen, m.name, slots);

  if (slot !== null) return slot;

  return stageWait(st, state, orchName, events, m.name);
}

/** A slot's holder or a place in its queue. */
function slotWait(seen: Seen, name: string, slots: readonly Slot[]): Wait | null {
  for (const s of slots) {
    if (s.holder === name) return { who: "slot", text: `holds the ${s.slot} build · ${minutes(seen.now, s.since)}` };

    const at = s.queue.indexOf(name);

    if (at >= 0) return { who: "slot", text: at === 0 ? `next for the ${s.slot}` : `${ordinal(at)} in line for the ${s.slot}` };
  }

  return null;
}

/** What its stage leaves it waiting for. */
function stageWait(st: Standing, state: Status | "gone", orchName: string, events: readonly Event[], name: string): Wait {
  const sent = Option.getOrNull(Arr.findLast(events, (e) => e.ev === "send" && e.to === name));

  if (state === "working") return sent !== null && events.indexOf(sent) === st.fresh && sent.item !== undefined ? { who: "firefly", text: `${sent.item}: ${sent.text ?? "working"}` } : { who: "none", text: "" };

  if (st.done || st.stage === 5) return { who: "none", text: "shipped · worktree can go" };

  if (st.fail) return { who: "orchestrator", text: "its merge turned the bar red" };

  if (st.stage === 4) return { who: "orchestrator", text: "green · ships with the batch" };

  if (st.stage === 3) return { who: "orchestrator", text: "merged · in the bar" };

  if (st.stage === 2) return { who: "orchestrator", text: `report waits for ${orchName}` };

  if (state === "gone") return { who: "none", text: "its terminal is gone" };

  return { who: "none", text: Arr.some(events, (e) => about(e, name)) ? "stopped" : "its turn ended" };
}

/** Each build slot as its last event left it. */
export function slotsOf(events: readonly Event[]): readonly Slot[] {
  const last = new Map<string, Slot>();

  for (const e of events) {
    if (e.ev === "slot" && e.slot !== undefined) last.set(e.slot, { slot: e.slot, holder: e.holder ?? null, queue: e.queue ?? [], why: e.why ?? "", since: timeOf(e.t) });
  }

  return Array.from(last.values());
}

/** The repositories: the fireflies' (in their order), then any a bar names. */
function reposOf(seen: Seen, flies: readonly Firefly[], events: readonly Event[]): readonly Repo[] {
  const roots = Arr.dedupe([
    ...Arr.flatMap(flies, (f) => (f.repo === null ? [] : [f.repo])),
    ...Arr.flatMap(events, (e) => (e.ev === "bar" && e.repo !== undefined ? [expand(e.repo, seen.home)] : [])),
  ]);

  return Arr.map(roots, (root) => {
    const mine = (r: string | undefined) => r !== undefined && expand(r, seen.home) === root;
    const bars = Arr.filter(events, (e) => e.ev === "bar" && mine(e.repo));
    // A running bar's size: the last finished one's.
    const done = Arr.findLast(bars, (e) => e.state === "green" || e.state === "red");
    const before = Option.getOrNull(Option.map(done, (e) => e.total ?? (e.passed ?? 0) + (e.failed ?? []).length));
    const bar = Option.getOrNull(Option.map(Arr.last(bars), (e) => barOf(seen, e, before)));
    const lastGreen = Arr.findLastIndex(events, (e) => e.ev === "bar" && e.state === "green" && mine(e.repo));
    const since = Option.getOrElse(lastGreen, () => -1);

    const merges = Arr.flatMap(events, (e, i) => (e.ev === "merge" && i > since && mine(e.repo)
      ? [{ name: e.name ?? "", item: e.item ?? "", commit: e.commit ?? "", held: bar?.state === "red" }]
      : []));

    const first = Arr.findFirst(flies, (f) => f.repo === root && f.worktree !== null);

    return { root, name: baseName(root), facts: seen.repos.get(root) ?? null, folder: Option.getOrNull(Option.flatMapNullishOr(first, (f) => (f.worktree === null ? null : dirName(f.worktree)))), bar, merges };
  });
}

function barOf(seen: Seen, e: Event, before: number | null): Bar {
  const state = e.state === "red" || e.state === "green" ? e.state : "run";
  const progress = state === "run" && e.log !== undefined ? seen.running.get(expand(e.log, seen.home)) : undefined;
  const failed = e.failed ?? [];

  return {
    commit: e.commit ?? "",
    state,
    passed: progress?.passed ?? e.passed ?? 0,
    failed: progress === undefined ? failed : Arr.makeBy(progress.failed, (i) => failed[i] ?? "a test"),
    total: e.total ?? (state === "run" ? before : (e.passed ?? 0) + failed.length),
    t: clock(e.t),
    log: e.log === undefined ? null : expand(e.log, seen.home),
  };
}

/** What needs Developer: blocked fireflies first, then the log's open asks. */
function asksOf(seen: Seen, flies: readonly Firefly[], events: readonly Event[]): readonly Ask[] {
  const blocked = Arr.flatMap(flies, (f): Ask[] => {
    if (f.state !== "blocked" || f.terminal === null) return [];

    const term = Arr.findFirst(seen.terms, (t) => t.address === f.terminal);
    const note = Option.getOrNull(Arr.findFirst(seen.notes, (n) => n.address === f.terminal));

    return [{
      id: `blocked:${f.terminal}`,
      kind: "blocked",
      title: note === null ? `${f.name} waits on a prompt` : `${f.name} asks: ${note.title}`,
      detail: note?.line ?? "its screen holds the question",
      from: f.name,
      since: minutes(seen.now, Option.getOrNull(Option.flatMapNullishOr(term, (t) => t.since))),
      terminal: f.terminal,
      yes: null,
      cmd: null,
      path: null,
      answered: null,
    }];
  });

  const closed = new Set(Arr.flatMap(events, (e) => (e.ev === "done" && e.id !== undefined ? [e.id] : [])));
  const asked = Arr.flatMap(events, (e): Ask[] => (e.ev !== "ask" || e.id === undefined || closed.has(e.id) ? [] : [askOf(e, e.id, events)]));

  return [...Arr.sort(blocked, Order.mapInput(Order.String, (a: Ask) => a.id)), ...asked];
}

function askOf(e: Event, id: string, events: readonly Event[]): Ask {
  const answer = Option.getOrNull(Arr.findLast(events, (x) => x.ev === "answer" && x.id === id));
  const yes = e.yes;

  return {
    id,
    kind: e.kind ?? "yours",
    title: e.title ?? id,
    detail: e.detail ?? e.cmd ?? "",
    from: e.from ?? e.name ?? "",
    since: clock(e.t),
    terminal: null,
    yes: yes === undefined || yes === false ? null : yes === true ? "yes" : yes,
    cmd: e.cmd ?? null,
    path: e.path ?? null,
    answered: answer === null ? null : { t: clock(answer.t), yes: answer.yes === undefined ? null : answer.yes === true || answer.yes === "yes", choice: answer.choice ?? null },
  };
}

/** The ship gate: held by a red bar, done, waiting for the batch, or nothing to ship. */
function shipOf(seen: Seen, repos: readonly Repo[], events: readonly Event[], working: number): Ship {
  const red = Arr.findFirst(repos, (r) => r.bar?.state === "red");

  if (Option.isSome(red)) return { state: "held", text: `held: ${red.value.name} ${red.value.facts?.base ?? "integrate"} is red at ${red.value.bar?.commit ?? ""}` };

  const mine = (e: Event, root: string) => e.repo !== undefined && expand(e.repo, seen.home) === root;

  // A repository with merges after its own last ship has something to ship.
  const pending = Arr.filter(repos, (r) => {
    const after = Option.getOrElse(Arr.findLastIndex(events, (e) => e.ev === "ship" && mine(e, r.root)), () => -1);

    return Arr.some(events, (e, i) => e.ev === "merge" && i > after && mine(e, r.root));
  });

  const last = Option.getOrNull(Arr.findLast(events, (e) => e.ev === "ship"));
  const shipped = last === null ? "" : `${baseName(expand(last.repo ?? "", seen.home))} ${last.what ?? "shipped"} ${clock(last.t)}`;

  if (pending.length > 0) {
    const names = Arr.join(Arr.map(pending, (r) => r.name), ", ");
    const text = working > 0 ? `after the last working firefly (${working} working)` : `${names}: ready, the orchestrator ships`;

    return { state: "wait", text: Str.isEmpty(shipped) ? text : `${text} · ${shipped}` };
  }

  return Str.isEmpty(shipped) ? { state: "none", text: "nothing to ship yet" } : { state: "ok", text: shipped };
}
