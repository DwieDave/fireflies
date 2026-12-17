// The batch log (tier 2): one JSON object a line, appended by the orchestrator
// (bin/orchestra, one line per event) and by the desk for Developer's answers,
// never rewritten. Each line names its event in `ev`; the fields each event
// carries are in the README of the mod's contract (defaults/AGENTS.md,
// "Orchestra"). A line in another shape is counted and left out, never the
// whole log.
//
//   spawn   a firefly started: name, terminal, repo, worktree, branch, base, brief, item
//   send    a follow-up: to, item, text
//   report  a firefly reported: name, item, line, file, shots (a folder of screenshots), ok
//   wait    what a firefly waits for: name, for ("you", "orchestrator", "slot:<s>", "firefly:<n>", words)
//   slot    a build slot: slot, holder, queue, why
//   merge   a branch merged: name, item, repo, into, commit
//   bar     the test bar on an integration branch: repo, commit, state (run, green, red), passed, failed, total, log
//   ship    shipped: repo, what, commit
//   ask     something only Developer can give: id, kind, title, detail, cmd, yes, path
//   answer  his answer (the desk writes it): id, by, yes, choice
//   done    the batch is over for a firefly (name) or an ask (id)

import { Array as Arr, Option, Schema, String as Str } from "effect";
import { decodeJsonOption } from "@fireflies/kit";

const text = Schema.optionalKey(Schema.String);
const count = Schema.optionalKey(Schema.Finite);

/** One line of the log, every field an event may carry (each event reads its own). */
export const EventSchema = Schema.Struct({
  ev: Schema.String,
  t: text,
  from: text,
  name: text,
  terminal: text,
  repo: text,
  worktree: text,
  branch: text,
  base: text,
  brief: text,
  item: text,
  to: text,
  text,
  line: text,
  file: text,
  shots: text,
  ok: Schema.optionalKey(Schema.Boolean),
  for: text,
  slot: text,
  holder: Schema.optionalKey(Schema.NullOr(Schema.String)),
  queue: Schema.optionalKey(Schema.Array(Schema.String)),
  why: text,
  into: text,
  commit: text,
  state: text,
  passed: count,
  total: count,
  failed: Schema.optionalKey(Schema.Array(Schema.String)),
  log: text,
  what: text,
  id: text,
  kind: text,
  title: text,
  detail: text,
  cmd: text,
  yes: Schema.optionalKey(Schema.Union([Schema.Boolean, Schema.String])),
  choice: count,
  by: text,
  path: text,
});

export type Event = typeof EventSchema.Type;

/** The log as read: its events in order, and how many lines weren't in its shape. */
export interface Log {
  readonly events: readonly Event[];
  readonly unread: number;
}

export const NO_LOG: Log = { events: [], unread: 0 };

const readLine = decodeJsonOption(EventSchema);

/** The log's text as events (blank lines skipped, a line of another shape counted). */
export function parseLog(body: string): Log {
  const lines = Arr.filter(Arr.map(Str.split(body, "\n"), Str.trim), Str.isNonEmpty);
  const read = Arr.map(lines, (l) => readLine(l));

  return { events: Arr.getSomes(read), unread: Arr.filter(read, Option.isNone).length };
}

/** "09:23" from a log time ("2026-12-17T09:23:41+0100" or already "09:23"). */
export function clock(t: string | undefined): string {
  if (t === undefined) return "";

  return Str.charAt(t, 10).pipe(Option.getOrElse(() => "")) === "T" ? Str.slice(11, 16)(t) : Str.slice(0, 5)(t);
}

/** A log time in ms since the epoch, when it carries a date ("2026-12-17T09:23:41+0100"). */
export function timeOf(t: string | undefined): number | null {
  if (t === undefined) return null;

  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?(?:([+-])(\d\d):?(\d\d)|Z)?$/.exec(t);

  if (m === null) return null;

  const n = (i: number): number => Number(m[i] ?? "0");
  const utc = Date.UTC(n(1), n(2) - 1, n(3), n(4), n(5), n(6));
  const sign = m[7] === "-" ? -1 : 1;
  const offset = m[7] === undefined ? 0 : sign * (n(8) * 60 + n(9)) * 60_000;

  return utc - offset;
}

/** Whether `e` concerns the firefly `name` (it names it, or sends to it). */
export const about = (e: Event, name: string): boolean => e.name === name || e.to === name;

/** The firefly a `wait`'s `for` waits on: "slot:simulator" → { who: "slot", what: "simulator" }. */
export interface WaitFor {
  readonly who: "you" | "orchestrator" | "slot" | "firefly" | "other";
  readonly what: string;
}

export function waitFor(f: string): WaitFor {
  if (f === "you" || f === "Developer") return { who: "you", what: "" };

  if (f === "orchestrator") return { who: "orchestrator", what: "" };

  if (Str.startsWith("slot:")(f)) return { who: "slot", what: Str.slice(5)(f) };

  if (Str.startsWith("firefly:")(f)) return { who: "firefly", what: Str.slice(8)(f) };

  return { who: "other", what: f };
}
