// A nix switch's password, typed where it's asked. A switch activates through
// sudo in its run's own terminal (../scripts/nix.ts switchPlan), and
// that terminal has no pane: so when its last line is sudo's prompt
// (SUDO_PROMPT), a small window shows it, the run's name and "password" in a
// bar over the terminal itself, cut down to its last lines. The person types
// into the terminal: sudo reads the password there, and nothing else sees it.
// Once the output moves past the prompt (the password was taken), the window
// goes and the run carries on in the background. "Sorry, try again." keeps
// it open for the next try. Its bar's cancel presses ctrl-c in the run, which
// ends it as "cancelled".
//
// Not when the run's terminal already floats (the person is watching it:
// it's typed there), nor without a prompt (sudo took a cached password, or
// Touch ID's own dialog asks). The strip's timer calls watchPrompts.

import { openOverlay, closeOverlay } from "herdr";
import type { OverlaySpec } from "herdr";
import { Array as Arr, String as Str, Schema, Effect, Semaphore } from "effect";
import { sharedKey, mapOf } from "@fireflies/kit";
import { LabelsSchema } from "./schemas.ts";
import { readNow, writeNow, terminalsNow } from "./draw.ts";
import { Hc } from "@fireflies/kit";

/** A copy of ../scripts/nix.ts SUDO_PROMPT (a mod can't import another's files). */
export const SUDO_PROMPT = "password to activate (sudo): ";

// The small windows open now: { address: { id } }, or { closed: true } once
// cancelled, so it doesn't come back while the run ends.
export const PROMPTS = "scripts.prompts";

/** A run's small window: { id } (null while it opens), or { closed: true } (the scripts mod, on cancel). */
const PromptWindowSchema = Schema.Union([Schema.Struct({ id: Schema.NullOr(Schema.String) }), Schema.Struct({ closed: Schema.Literal(true) })]);

type PromptWindow = typeof PromptWindowSchema.Type;

const PROMPTS_KEY = sharedKey(PROMPTS, mapOf(PromptWindowSchema));

/** The small windows now, by run address. */
const promptsNow = (): Map<string, PromptWindow> => new Map(readNow(PROMPTS_KEY, new Map()));

/** A window's overlay id, if it has one open. */
const idOf = (w: PromptWindow | undefined): string | null => (w != null && "id" in w ? w.id : null);

export const PROMPT_W = 440;
export const PROMPT_H = 34 + 58;

/** Whether a terminal's screen is waiting for the password: its last line is
 *  the prompt, or sudo's "Sorry, try again." just before it asks again. */
export function asking(screen: string | null | undefined): boolean {
  const lines = Arr.filter(Arr.map(Str.split((screen ?? ""), "\n"), (l) => Str.replace(/\s+$/, "")(l)), Boolean);
  const last = lines[lines.length - 1] ?? "";

  return Str.endsWith(Str.trim(SUDO_PROMPT))(last) || /^Sorry, try again\.?$/.test(last);
}

/** The small window: a bar (scripts with { password }) over the terminal. */
export function promptOverlay(address: string, name: string | undefined): OverlaySpec {
  return {
    kind: "dialog", modal: true, width: PROMPT_W, height: PROMPT_H,
    layout: {
      type: "column",
      children: [
        { type: "block", size: { px: 34 }, content: { mod: "scripts", props: { password: address, name } } },
        { type: "block", padding: [4, 10], content: { terminal: address } },
      ],
    },
  };
}

/** A terminal as far as the watch reads it: its address, labels and whether
 *  it floats. Only these: a stricter field here (guards.ts isTerminal once
 *  took `status` as a string, and a script run has null) would refuse every
 *  run, and no window would open, without a word. */
const RunSchema = Schema.Struct({ address: Schema.String, labels: Schema.optionalKey(LabelsSchema), floating: Schema.optionalKey(Schema.Boolean) });

const isRun = Schema.is(RunSchema);

/** One watch at a time (the strip's timer while a read is slow): a look while one is under way does nothing. */
const one = Semaphore.makeUnsafe(1);

/** A run's screen, or null when hc couldn't read it (the next look reads it again). */
const screenOf = (address: string): Effect.Effect<string | null, never, Hc> =>
  Hc.use((x) => x.run(["read", address, "--lines", "0"])).pipe(
    Effect.map((r) => (r.code === 0 ? r.stdout : null)),
    Effect.catchTag("ExecError", () => Effect.succeed(null)),
  );

/** Opens and closes the small windows for the live switch runs' prompts. */
export const watchPrompts: Effect.Effect<void, never, Hc> = Effect.suspend(() => {
  const live = Arr.filter(Arr.filter(terminalsNow(), (t) => isRun(t)), (t) => (t.labels?.["nocturne.script.plan"] ?? "") !== "");

  if (live.length === 0 && promptsNow().size === 0) return Effect.void;

  return Effect.asVoid(one.withPermitsIfAvailable(1)(Effect.andThen(Effect.forEach(live, (t) => Effect.map(screenOf(t.address), (screen) => {
    if (screen === null) return;

    const now = promptsNow();
    const mine = now.get(t.address);

    if (asking(screen)) {
      if (mine != null || t.floating === true) return;

      // Claimed before it opens, so another copy of the strip doesn't open one too.
      writeNow(PROMPTS_KEY, now.set(t.address, { id: null }));

      const id = openOverlay(promptOverlay(t.address, t.labels?.["nocturne.script.name"] || t.labels?.["nocturne.script"]));

      writeNow(PROMPTS_KEY, promptsNow().set(t.address, { id }));
    } else {
      const id = idOf(mine);

      if (id != null && id !== "") {
        closeOverlay(id);
        now.delete(t.address);
        writeNow(PROMPTS_KEY, now);
      }
    }
  }), { concurrency: 1, discard: true }), Effect.sync(() => {
    // A run that ended takes its window with it (an overlay with its terminal closes by itself).
    const left = promptsNow();
    const gone = Arr.filter([...left.keys()], (a) => !Arr.some(live, (t) => t.address === a));

    for (const a of gone) {
      const id = idOf(left.get(a));

      if (id != null && id !== "") closeOverlay(id);

      left.delete(a);
    }

    if (gone.length !== 0) writeNow(PROMPTS_KEY, left);
  }))));
});
