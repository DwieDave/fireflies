// The desk's own state and its contract with the other mods (defaults/AGENTS.md,
// "The orchestra desk"):
//
//   shared("orchestra.request")  { kind: "open" | "focus" | "answer", terminal?, name?, id?, yes?, at }
//                                what another mod asks of the desk; it runs
//                                `mod.open {name: "orchestra"}` (no desk open:
//                                shared("orchestra.window") is stale) or the
//                                command of the same name (orchestra.open,
//                                orchestra.focus, orchestra.answer) for an open one
//   shared("orchestra.window")   { id, beat, terminal }: a desk is open (beat within 10 s)
//   shared("orchestra.batch")    the batch folded, for other mods (BatchNoteSchema)

import { Array as Arr, Schema } from "effect";
import { sharedKey } from "@fireflies/kit";
import { STAGES } from "./batch.ts";
import type { Batch } from "./batch.ts";

/** The panel that has the keyboard: what needs you, the fireflies, the log. */
export type Focus = "asks" | "flies" | "log";

export const FOCUSES: readonly Focus[] = ["asks", "flies", "log"];

/** What the selected firefly's panel ([4]) shows. */
export type Tab = "report" | "brief" | "diff" | "screen" | "log";

export const TABS: readonly Tab[] = ["report", "brief", "diff", "screen", "log"];

/** The desk's props: its overlay, and the orchestrator to show (else the focused or the first). */
export const DeskPropsSchema = Schema.Struct({
  overlay: Schema.optionalKey(Schema.String),
  terminal: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

export const RequestSchema = Schema.Struct({
  kind: Schema.Literals(["open", "focus", "answer"]),
  terminal: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.String),
  yes: Schema.optionalKey(Schema.Boolean),
  at: Schema.Finite,
});

export type Request = typeof RequestSchema.Type;

/** What another mod asks of the desk (see the top). */
export const REQUEST_KEY = sharedKey("orchestra.request", Schema.NullOr(RequestSchema));

/** A desk is open: its overlay, when it last said so, the orchestrator it shows. */
export const WINDOW_KEY = sharedKey("orchestra.window", Schema.NullOr(Schema.Struct({ id: Schema.String, beat: Schema.Finite, terminal: Schema.NullOr(Schema.String) })));

/** A request older than this is an old one: a desk opening later doesn't act on it. */
export const FRESH_MS = 10_000;

const FireflyNoteSchema = Schema.Struct({
  name: Schema.String,
  terminal: Schema.NullOr(Schema.String),
  state: Schema.String,
  stage: Schema.String,
  mark: Schema.NullOr(Schema.String),
  waits: Schema.String,
  text: Schema.String,
  repo: Schema.NullOr(Schema.String),
  branch: Schema.NullOr(Schema.String),
});

/** The batch for other mods (the sidebar's track, the Dock badge, the phone): shared("orchestra.batch"). */
export const BatchNoteSchema = Schema.Struct({
  orchestrator: Schema.NullOr(Schema.Struct({ address: Schema.String, name: Schema.String })),
  tier: Schema.Finite,
  fireflies: Schema.Array(FireflyNoteSchema),
  asks: Schema.Array(Schema.Struct({ id: Schema.String, kind: Schema.String, title: Schema.String, terminal: Schema.NullOr(Schema.String), answered: Schema.Boolean })),
  bars: Schema.Array(Schema.Struct({ repo: Schema.String, state: Schema.String, commit: Schema.String, passed: Schema.Finite, failed: Schema.Array(Schema.String) })),
  slots: Schema.Array(Schema.Struct({ slot: Schema.String, holder: Schema.NullOr(Schema.String), queue: Schema.Array(Schema.String) })),
  ship: Schema.Struct({ state: Schema.String, text: Schema.String }),
  at: Schema.Finite,
});

export type BatchNote = typeof BatchNoteSchema.Type;

export const BATCH_KEY = sharedKey("orchestra.batch", Schema.NullOr(BatchNoteSchema));

/** The batch as other mods read it. */
export function noteOf(b: Batch, at: number): BatchNote {
  return {
    orchestrator: b.orchestrator,
    tier: b.tier,
    fireflies: Arr.map(b.fireflies, (f) => ({
      name: f.name, terminal: f.terminal, state: f.state, stage: STAGES[f.now] ?? "brief", mark: f.mark, waits: f.wait.who, text: f.wait.text, repo: f.repo, branch: f.branch,
    })),
    asks: Arr.map(b.asks, (a) => ({ id: a.id, kind: a.kind, title: a.title, terminal: a.terminal, answered: a.answered !== null })),
    bars: Arr.flatMap(b.repos, (r) => (r.bar === null ? [] : [{ repo: r.root, state: r.bar.state, commit: r.bar.commit, passed: r.bar.passed, failed: r.bar.failed }])),
    slots: Arr.map(b.slots, (s) => ({ slot: s.slot, holder: s.holder, queue: s.queue })),
    ship: b.ship,
    at,
  };
}
