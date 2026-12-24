// The script runner's jobs: what the deck (scripts) asks to be done
// to runs: start, stop, restart, dismiss. The deck closes the moment a
// script is picked, and work started in a closed overlay's tasks is dropped
// with it, so the deck only queues the `hc` calls in shared(JOBS) and the tab
// strip, which lives as long as the window, runs them (runJobs: on its next
// render, which the queueing itself causes, and on its timer).
//
// A job: { at, name, watch?, steps: [{ hc: argv, start? }] }, in order. A
// `start` step is `hc run --json`: its address is followed until it ends
// (scripts.ts trackRuns) and, with `watch`, floated over the tab; when it
// fails, a toast says why.

import { shared } from "herdr";
import type { ExecResult } from "herdr";
import { String as Str, Schema, Option, Array as Arr, Effect, Semaphore } from "effect";
import { sharedKey, listOf, mapOf, decodeJsonOption } from "@fireflies/kit";
import { readNow, writeNow } from "./draw.ts";
import { nowMs } from "./fx.ts";
import { Commands, Hc, Notify, hcName } from "@fireflies/kit";

export const JOBS = "scripts.jobs";

/** A job as the scripts mod queues it (scripts/runs.ts enqueue). */
const JobSchema = Schema.Struct({ at: Schema.optionalKey(Schema.Finite), name: Schema.optionalKey(Schema.String), watch: Schema.optionalKey(Schema.Boolean), steps: Schema.optionalKey(Schema.Array(Schema.Struct({ hc: Schema.Array(Schema.String), start: Schema.optionalKey(Schema.Boolean) }))) });

type Job = typeof JobSchema.Type;

const JOBS_KEY = sharedKey(JOBS, listOf(JobSchema));

/** Runs to follow: address -> when it was started (ms). */
const TRACK = sharedKey("scripts.track", mapOf(Schema.Finite));

/** `hc run --json`'s answer, as far as it's read: the new terminal's address. */
const StartedSchema = Schema.Struct({ address: Schema.String });

// A job left from before a restart is stale, not something to do now.
const STALE = 60000;

/** One run of the jobs at a time (two copies of the strip, a render and the timer): a run while one is under way does nothing. */
const one = Semaphore.makeUnsafe(1);

/** Jobs are waiting. */
export const pendingJobs = (): boolean => {
  const jobs = shared(JOBS);

  return Arr.isArray(jobs) && jobs.length > 0;
};

/** Takes every waiting job (so another window's strip doesn't run them too)
 *  and runs them in order, until none is waiting. */
export const runJobs: Effect.Effect<void, never, Hc | Notify | Commands> = Effect.suspend(() => Effect.asVoid(one.withPermitsIfAvailable(1)(Effect.whileLoop({
  while: pendingJobs,
  body: () => takeJobs,
  step: () => undefined,
}))));

/** The waiting jobs, taken, and run in order (a stale one left over from before a restart is dropped). */
const takeJobs = Effect.suspend(() => {
  const jobs = readNow(JOBS_KEY, []);

  writeNow(JOBS_KEY, []);

  return Effect.forEach(Arr.filter(jobs, (job) => nowMs() - (job.at ?? 0) < STALE), (job) => runJob(job), { concurrency: 1, discard: true });
});

/** A step's answer: hc's, or what it said when it couldn't run (as hc's own failure). */
const stepRun = (argv: readonly string[]): Effect.Effect<ExecResult, never, Hc> =>
  Effect.catchTag(Hc.use((x) => x.run(argv)), "ExecError", (e) => Effect.succeed({ code: -1, stdout: "", stderr: e.message }));

/** One job's steps in order; a start that fails says why in a toast and ends the job. */
const runJob = Effect.fnUntraced(function* (job: Job) {
  for (const step of job.steps ?? []) {
    const r = yield* stepRun(step.hc);

    if (step.start !== true) continue;

    if (r.code !== 0) {
      const said = Str.trim(r.stderr !== "" ? r.stderr : r.stdout !== "" ? r.stdout : yield* Hc.use((x) => Effect.succeed(`${hcName(x, step.hc)} failed`)));

      yield* Notify.use((n) => n.post({ title: `couldn't start ${job.name ?? "the script"}`, body: Option.getOrElse(Arr.last(Str.split(said, "\n")), () => ""), level: "error" }));

      return;
    }

    // Started; without an address in the answer, there's nothing to follow.
    const address = Option.getOrUndefined(decodeJsonOption(StartedSchema)(r.stdout))?.address ?? "";

    if (address === "") continue;

    // A short script can end before the strip ever sees it live: follow it from here.
    writeNow(TRACK, new Map(readNow(TRACK, new Map())).set(address, nowMs()));

    if (job.watch === true) yield* Commands.use((c) => c.run("terminal.peek", { terminal: address, float: true }));
  }
});
