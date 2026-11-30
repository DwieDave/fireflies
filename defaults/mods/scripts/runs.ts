// A run is a script started in a terminal of its own with no pane
// (`hc run --bg`), labeled so every copy of every mod can find it in
// terminals(): the core is the record, so runs outlive the deck, the window
// and an app restart. The labels:
//
//   nocturne.script         the script's id (detect.ts)
//   nocturne.script.name    its name, runner, shell line and folder
//   nocturne.script.runner
//   nocturne.script.cmd
//   nocturne.script.folder
//   nocturne.script.admin   "sudo" when it runs as root, asking for the password
//                           in its terminal ("osascript" from before: sudo too)
//   nocturne.script.plan    a nix switch: "darwin-rebuild:<name>" / "nixos-rebuild:<name>",
//                           built as the person, activated as root (nix.ts switchPlan)
//
// A finished run keeps its terminal (and its output) until it's dismissed
// (`hc rm`) or restarted. Watching floats the terminal over the tab
// (terminal.peek {float: true}); its bar's ✕ hides it again, still running.
// ../nocturne/scripts.ts reads the same labels for the tab strip (a mod can't
// import another mod's files).

import { Array as Arr, Option, Order, Schema, String as Str } from "effect";
import { listOf, mapOf, readShared, sharedKey, writeShared } from "@fireflies/kit";
import { run, shared, setShared, terminals } from "herdr";
import { nowMs } from "./fx.ts";
import { shellLine, CANCELLED } from "./nix.ts";

export const LABEL = "nocturne.script";

/** Every other field a record carries, kept as it is (the strip wrote it, the strip reads it). */
const Rest = [Schema.Record(Schema.String, Schema.Json)] as const;

const text = Schema.optionalKey(Schema.String);

/** The labels a run's terminal carries (see the top); its others are kept as they are. */
const LabelsSchema = Schema.StructWithRest(Schema.Struct({
  "nocturne.script": text,
  "nocturne.script.name": text,
  "nocturne.script.runner": text,
  "nocturne.script.cmd": text,
  "nocturne.script.folder": text,
  "nocturne.script.admin": text,
  "nocturne.script.plan": text,
}), Rest);

const maybe = <A, I>(s: Schema.Codec<A, I>) => Schema.optionalKey(Schema.NullOr(s));

/** A terminal as terminals() lists it (and ../nocturne/scripts.ts keeps an
 *  ended one in ENDED), the fields read here; the others kept. */
export const TerminalSchema = Schema.StructWithRest(Schema.Struct({
  address: Schema.String,
  labels: LabelsSchema,
  state: Schema.optionalKey(Schema.String),
  exit_code: maybe(Schema.Finite),
  reason: maybe(Schema.String),
  created_ms: maybe(Schema.Finite),
  finished_ms: maybe(Schema.Finite),
  cwd: maybe(Schema.String),
  argv: maybe(Schema.Array(Schema.String)),
}), Rest);

export type Terminal = typeof TerminalSchema.Type;

/** terminals() read entry by entry: one in another shape is left out. */
const readTerminals = Schema.decodeUnknownOption(listOf(TerminalSchema));

// Ended runs' records, kept by the tab strip (../nocturne/scripts.ts ENDED),
// and the runs it follows until they end (TRACK, when it first saw each):
// terminals() lists only live terminals, so a run that ends is read back with `hc get`.
export const ENDED = "scripts.ended";

const ENDED_KEY = sharedKey(ENDED, mapOf(TerminalSchema));

const TRACK_KEY = sharedKey("scripts.track", mapOf(Schema.Finite));

/** terminals() plus the ended runs the strip kept that the core no longer lists. */
export function withEnded(all: readonly Terminal[], ended: ReadonlyMap<string, Terminal>): Terminal[] {
  const here = new Set(Arr.map(all, (t) => t.address));

  return [...all, ...Arr.filter(Arr.fromIterable(ended.values()), (t) => !here.has(t.address))];
}

/** A run's state in the color it's drawn in. */
export type Tone = "running" | "ok" | "failed" | "stopped";

/** One run (a script started in a terminal of its own; see the top). */
export interface Run {
  readonly address: string;
  /** The script's id (detect.ts). */
  readonly id: string;
  readonly name: string;
  readonly runner: string;
  readonly cmd: string;
  readonly folder: string | null;
  /** The machine it runs on; null: this one. */
  readonly on: string | null;
  readonly live: boolean;
  readonly code: number | null;
  readonly reason: string | null;
  readonly started: number | null;
  readonly ended: number | null;
  readonly admin: string | null;
  readonly plan: string | null;
  /** Its state in words (word). */
  readonly word: string;
}

/** A label's text, or null when it's missing or empty. */
const filled = (v: string | null | undefined) => (v === undefined || v === null || v === "" ? null : v);

/** Running first, then the newest first. */
const RUN_ORDER = Order.combine(Order.mapInput(Order.flip(Order.Boolean), (r: Run) => r.live), Order.mapInput(Order.flip(Order.Number), (r: Run) => r.started ?? 0));

/** The run a terminal is, or none when it carries no script label. */
function runOf(t: Terminal): Option.Option<Run> {
  const l = t.labels;
  const id = filled(l["nocturne.script"]);

  if (id === null) return Option.none();

  const live = t.state !== "finished";
  const code = live ? null : (t.exit_code ?? null);
  const at = Option.getOrElse(Str.lastIndexOf("/")(t.address), () => -1);
  const admin = filled(l["nocturne.script.admin"]);
  const reason = t.reason ?? null;

  return Option.some({
    address: t.address, id, name: filled(l["nocturne.script.name"]) ?? id, runner: l["nocturne.script.runner"] ?? "",
    cmd: filled(l["nocturne.script.cmd"]) ?? Arr.join(t.argv ?? [], " "), folder: filled(l["nocturne.script.folder"]) ?? filled(t.cwd),
    on: at > 0 ? Str.slice(0, at)(t.address) : null,
    live, code, reason,
    started: t.created_ms ?? null, ended: t.finished_ms ?? null,
    admin,
    plan: filled(l["nocturne.script.plan"]),
    word: word(live, code, reason, admin),
  });
}

/** Every run among `all` (the terminals with a script label), the running ones first, newest first. */
export function runs(all: readonly Terminal[]): Run[] {
  return Arr.sort(Arr.getSomes(Arr.map(all, runOf)), RUN_ORDER);
}

/** Every run now: terminals() and the ended ones the strip kept. */
export const allRuns = () => runs(withEnded(Option.getOrElse(readTerminals(terminals()), () => []), readShared(shared, ENDED_KEY, new Map())));

/** The state in words: running, ok, exit N, stopped, cancelled (an admin run's ctrl-c). */
export function word(live: boolean, code: number | null, reason: string | null, admin?: string | null) {
  if (live) return "running";

  if (reason === "killed") return "stopped";

  if (filled(admin) !== null && code === CANCELLED) return "cancelled";

  if (code === 0) return "ok";

  return code === null ? "ended" : `exit ${code}`;
}

/** running, ok, failed or stopped: the color a run is drawn in. */
export function tone(r: Pick<Run, "live" | "reason" | "code">): Tone {
  if (r.live) return "running";

  if (r.reason === "killed") return "stopped";

  return r.code === 0 ? "ok" : "failed";
}

const two = (n: number) => Str.padStart(2, "0")(String(n));

/** How long it ran or has been running: 0:07, 12:04, 1:02:03. */
export function elapsed(r: Pick<Run, "live" | "started" | "ended">, now = nowMs()) {
  if (r.started === null) return "";

  const s = Math.max(0, Math.floor(((r.live ? now : r.ended ?? now) - r.started) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);

  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** A control character (C0 or DEL): nothing a label or the filter takes. */
export const isControl = (ch: string) => {
  const n = Option.getOrElse(Str.charCodeAt(0)(ch), () => 0);

  return n < 0x20 || n === 0x7f;
};

/** What starting a script takes: a script (detect.ts), or a run started again. */
export interface Startable {
  readonly id: string;
  readonly name: string;
  readonly runner: string;
  readonly cmd: string;
  readonly admin?: string | null;
  readonly plan?: string | null;
}

/** A label's argument: one argv word, without control characters (hc can't take a NUL in one, nor should a newline sit in it). */
const label = (k: string, v: string) => ["--label", `${k}=${Arr.join(Arr.map(Arr.fromIterable(v), (c) => (isControl(c) ? " " : c)), "")}`];

/** The arguments to `hc run` for a script in a folder (on a machine). One
 *  shell line, as `hc run "cd app && bun test"` takes it. */
export function runArgs(s: Startable, folder: string | null, on: string | null) {
  const machine = filled(on);
  const where = filled(folder);
  const admin = filled(s.admin);
  const plan = filled(s.plan);

  return [
    "run", "--bg", "--no-parent", "--no-notify", "--json",
    ...(machine === null ? [] : ["--on", machine]),
    ...(where === null ? [] : ["--cwd", where]),
    ...label(LABEL, s.id), ...label(`${LABEL}.name`, s.name), ...label(`${LABEL}.runner`, s.runner),
    ...label(`${LABEL}.cmd`, s.cmd), ...(where === null ? [] : label(`${LABEL}.folder`, where)),
    // Nocturne's name for a terminal: the float's bar says "dev", not "sh".
    ...label("nocturne.name", s.name),
    ...(admin === null ? [] : label(`${LABEL}.admin`, admin)),
    ...(plan === null ? [] : label(`${LABEL}.plan`, plan)),
    "--", shellLine(s.cmd, s.admin, s.plan),
  ];
}

// The deck doesn't run `hc` itself: it closes as soon as a script is picked,
// and a closed overlay's tasks go with it. It queues jobs in shared(JOBS)
// for the tab strip, which outlives it (../nocturne/jobs.ts runs them). The
// queue is written at once (not as an effect of the deck's): a job must be
// in it before the deck closes.
export const JOBS = "scripts.jobs";

/** One `hc` call of a job; `start`: it starts a run (the strip follows it). */
const StepSchema = Schema.Struct({ hc: Schema.Array(Schema.String), start: Schema.optionalKey(Schema.Boolean) });

const JobSchema = Schema.Struct({ at: Schema.Finite, name: Schema.String, steps: Schema.Array(StepSchema), watch: Schema.optionalKey(Schema.Boolean) });

export type Job = typeof JobSchema.Type;

/** The queue, read entry by entry (a job of another shape is left out). */
const JOBS_KEY = sharedKey(JOBS, listOf(JobSchema));

/** Queues a job: { name, watch?, steps: [{ hc, start? }] }. */
export function enqueue(job: Omit<Job, "at">) {
  writeShared(setShared, JOBS_KEY, [...readShared(shared, JOBS_KEY, []), { at: nowMs(), ...job }]);
}

/** Starts a script (in the background; `look`: floated to watch). */
export function start(s: Startable, folder: string | null, on: string | null, look = false) {
  enqueue({ name: s.name, watch: look, steps: [{ hc: runArgs(s, folder, on), start: true }] });
}

/** Floats its terminal over the tab, to watch it or type into it. */
export const watch = (r: Run) => run("terminal.peek", { terminal: r.address, float: true });

/** Ends a running script (its terminal shows "stopped"). */
export const stop = (r: Run) => enqueue({ name: r.name, steps: [{ hc: ["kill", r.address] }] });

/** Forgets what the strip kept about a run (and any entry kept in another shape). */
function forget(r: Run) {
  const ended = new Map(readShared(shared, ENDED_KEY, new Map()));
  const tracked = new Map(readShared(shared, TRACK_KEY, new Map()));

  ended.delete(r.address);
  tracked.delete(r.address);
  writeShared(setShared, ENDED_KEY, ended);
  writeShared(setShared, TRACK_KEY, tracked);
}

/** Forgets a finished run (its terminal goes with it). */
export function dismiss(r: Run) {
  forget(r);
  enqueue({ name: r.name, steps: [{ hc: ["rm", r.address] }] });
}

/** Runs it again in the same folder: the old run goes, a new one starts. */
export function restart(r: Run) {
  forget(r);

  const s = { id: r.id, name: r.name, runner: r.runner, cmd: r.cmd, admin: r.admin, plan: r.plan };

  enqueue({ name: r.name, steps: [
    ...(r.live ? [{ hc: ["kill", r.address] }] : []),
    { hc: ["rm", r.address] },
    { hc: runArgs(s, r.folder, r.on), start: true },
  ] });
}
