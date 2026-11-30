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

import { hc, run, shared, setShared, notify } from "herdr";
import type { ExecResult } from "herdr";
import { String as Str, Schema, Option, Array as Arr } from "effect";
import { sharedKey, listOf, mapOf, decodeJsonOption } from "@fireflies/kit";
import { readNow, writeNow } from "./draw.ts";
import { nowMs } from "./fx.ts";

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

let working = false;

/** Jobs are waiting. */
export const pendingJobs = (): boolean => {
  const jobs = shared(JOBS);

  return Arr.isArray(jobs) && jobs.length > 0;
};

/** Takes every waiting job (so another window's strip doesn't run them too)
 *  and runs them in order. */
export async function runJobs(): Promise<void> {
  if (working || !pendingJobs()) return;

  working = true;

  const jobs = readNow(JOBS_KEY, []);

  setShared(JOBS, []);

  try {
    for (const job of jobs) if (nowMs() - (job.at ?? 0) < STALE) await runJob(job);
  } finally {
    working = false;
  }

  if (pendingJobs()) await runJobs();
}

async function runJob(job: Job): Promise<void> {
  for (const step of job.steps ?? []) {
    const r = await hc([...step.hc]).catch((cause: unknown): ExecResult => ({ code: -1, stdout: "", stderr: cause instanceof Error ? cause.message : String(cause) }));

    if (step.start !== true) continue;

    if (r.code !== 0) {
      notify({ title: `couldn't start ${job.name ?? "the script"}`, body: Str.split(Str.trim((r.stderr || r.stdout || "hc run failed")), "\n").pop() ?? "", level: "error" });

      return;
    }

    // Started; without an address in the answer, there's nothing to follow.
    const address = Option.getOrUndefined(decodeJsonOption(StartedSchema)(r.stdout))?.address ?? null;

    if (address == null || address === "") continue;

    // A short script can end before the strip ever sees it live: follow it from here.
    writeNow(TRACK, new Map(readNow(TRACK, new Map())).set(address, nowMs()));

    if (job.watch === true) run("terminal.peek", { terminal: address, float: true });
  }
}
