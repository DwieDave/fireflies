// What the desk's keys and buttons do. The desk never merges, pushes or
// ships: its only writes are Developer's answers and follow-ups, appended to
// the batch log (bin/orchestra --log) and sent to whoever acts on them:
//
//   y / n     an ask: `answer` logged, "Developer: yes to <id> (<title>)" (or
//             "not now to") sent to the orchestrator, which acts on it
//   x         an ask that is Developer's own to do: `done` logged and said
//   enter     a blocked firefly's prompt: the notifications mod's overview on
//             its request (shared notifications.open, then notifications.open:
//             Fireflies' needs-you toast's way), which reads the screen and
//             answers it; without that mod, the firefly's tab. On a phone the
//             overview opens over the desk on that terminal (mod.open: nothing
//             else would hear notifications.open there)
//   f         a follow-up: sent to the firefly, `send` logged
//
// Everything else hands the row to the mod that does it (each offered only
// when that mod is installed): its tab (agent.focus), its report in markdown,
// its brief in the editor, its diff in git's review against the integration
// branch, its screen in a peek, its shots in preview.

import { Array as Arr, Effect, Option, Schema, String as Str } from "effect";
import { Files, execOk, hcOk, sharedKey, writeShared } from "@fireflies/kit";
import type { ExecError, ExitError, FileError } from "@fireflies/kit";
import { openOverlay, run, setShared } from "herdr";
import { phone } from "@fireflies/look";
import type { Ask, Batch, Firefly } from "./batch.ts";
import type { DeskApp } from "./fx.ts";
import { nowMs } from "./fx.ts";
import type { Tab } from "./state.ts";

/** How an action's effect fails: a program that wouldn't run or said no, a folder it can't list. */
export type ActFailure = ExecError | ExitError | FileError;

/** What an action needs of the desk. */
export interface ActHost {
  readonly batch: Batch;
  readonly installed: ReadonlySet<string>;
  /** bin/orchestra, the log's writer. */
  readonly bin: string;
  /** Starts an effect for this copy (its failure is shown). */
  start(effect: Effect.Effect<unknown, ActFailure, DeskApp>): void;
  /** Closes the desk (a hand-off to a pane behind it). */
  closeDesk(): void;
  /** A line in the desk's foot. */
  say(words: string): void;
}

/** The notifications mod's request for its overview (its engine.ts OPEN_KEY; Nocturne's toast writes it so). */
const NOTIFICATIONS_OPEN = sharedKey("notifications.open", Schema.Struct({ terminal: Schema.String, at: Schema.Finite }));

/** The mod `o` hands a tab to (null: none installed for it). */
export function opener(installed: ReadonlySet<string>, tab: Tab): string | null {
  switch (tab) {
    case "report": return installed.has("markdown") ? "markdown" : installed.has("editor") ? "the editor" : null;
    case "brief": return installed.has("editor") ? "the editor" : null;
    case "diff": return installed.has("git") ? "git's review" : null;
    case "screen": return "a peek";
    case "log": return installed.has("editor") ? "the editor" : null;
  }
}

/** Its tab: the agent's pane, wherever it is; the desk closes. */
export function goTo(h: ActHost, f: Firefly): void {
  if (f.terminal === null || f.state === "gone") return h.say(`${f.name}'s terminal is gone`);

  run("agent.focus", { terminal: f.terminal });
  h.closeDesk();
}

/** A blocked firefly's prompt: the notifications overview on its request, else its tab. */
export function answerPrompt(h: ActHost, terminal: string, f: Firefly | null): void {
  if (!h.installed.has("notifications")) {
    if (f !== null) goTo(h, f);

    return;
  }

  if (phone()) {
    run("mod.open", { mod: "notifications", props: { role: "overview", terminal } });

    return;
  }

  writeShared(setShared, NOTIFICATIONS_OPEN, { terminal, at: nowMs() });
  run("notifications.open");
}

/** o: what [4] shows, in its own mod. */
export function openTab(h: ActHost, f: Firefly, tab: Tab, path: string | null): void {
  const by = opener(h.installed, tab);

  if (by === null) return h.say(`nothing installed shows its ${tab}`);

  switch (tab) {
    case "report": case "brief": {
      if (path === null) return h.say(`no ${tab} file known for ${f.name}`);

      run(tab === "report" && h.installed.has("markdown") ? "markdown.open" : "editor.open", { path });

      return h.closeDesk();
    }

    case "diff": return review(h, f);
    case "screen": return peek(h, f);
    case "log": {
      if (h.batch.logPath === null) return h.say("no batch log");

      run("editor.open", { path: h.batch.logPath });

      return h.closeDesk();
    }
  }
}

/** d's hand-off: git's review of its branch against the integration branch, as git's window. */
export function review(h: ActHost, f: Firefly): void {
  if (f.worktree === null) return h.say(`no worktree known for ${f.name}`);

  openOverlay({
    mod: "git", kind: "window", key: "git", frame: "none", scrim: true, width: 0.88, height: 0.88, resizable: { min: [420, 300] },
    props: { folder: f.worktree, review: true, scope: "branch", base: f.base ?? "integrate" },
  });
}

/** p: a peek at its terminal. */
export function peek(h: ActHost, f: Firefly): void {
  if (f.terminal === null || f.state === "gone") return h.say(`${f.name}'s terminal is gone`);

  run("terminal.peek", { terminal: f.terminal });
}

/** v: its shots (the report's `shots`: a picture, or a folder's first) in preview. */
export function shots(h: ActHost, f: Firefly): void {
  const folder = f.report?.shots ?? null;

  if (folder === null) return h.say(`${f.name}'s report names no shots`);

  if (!h.installed.has("preview")) return h.say("preview isn't installed");

  if (PICTURE.test(folder)) {
    run("preview.open", { path: folder });

    return h.closeDesk();
  }

  h.start(Effect.flatMap(Files.use((x) => x.list(folder)), (names) => Effect.sync(() => {
    const first = Option.getOrNull(Option.flatMap(names, (list) => Arr.findFirst(list, (n) => PICTURE.test(n))));

    if (first === null) return h.say(`no pictures in ${folder}`);

    run("preview.open", { path: `${folder}/${first}` });
    h.closeDesk();
  })));
}

/** A picture preview shows. */
const PICTURE = /\.(png|jpe?g|gif|webp|heic|pdf)$/i;

/** A line appended to the batch log through bin/orchestra (none without a log). */
const logLine = (h: ActHost, args: readonly string[]) => {
  const log = h.batch.logPath;

  return log === null ? Effect.void : Effect.asVoid(execOk("sh", [h.bin, "--log", log, ...args]));
};

/** Words to the orchestrator's terminal (none known: nobody to tell). */
const tell = (h: ActHost, words: string) => {
  const orch = h.batch.orchestrator;

  return orch === null ? Effect.void : Effect.asVoid(hcOk(["send", orch.address, words]));
};

/** y / n on an ask: logged, and sent to the orchestrator, which acts on it. */
export function answer(h: ActHost, a: Ask, yes: boolean): void {
  if (a.kind === "blocked" || a.answered !== null) return;

  if (h.batch.orchestrator === null) return h.say("no orchestrator to answer");

  const words = `Developer: ${yes ? "yes" : "not now"} to ${a.id} (${a.title})`;

  h.start(Effect.andThen(logLine(h, ["answer", `id=${a.id}`, "by=Developer", `yes:=${String(yes)}`]), tell(h, words)));
  h.say(`${yes ? "yes" : "not now"} sent to ${h.batch.orchestrator.name}`);
}

/** x: Developer did it (an ask of his own): logged and said. */
export function markDone(h: ActHost, a: Ask): void {
  if (a.kind === "blocked") return;

  h.start(Effect.andThen(logLine(h, ["done", `id=${a.id}`, "by=Developer"]), tell(h, `Developer: done with ${a.id} (${a.title})`)));
  h.say(`${a.id} done`);
}

/** f's line, typed and sent: to the firefly, and to the log as a `send`. */
export function followUp(h: ActHost, f: Firefly, words: string): void {
  const line = Str.trim(words);

  if (Str.isEmpty(line)) return;

  if (f.terminal === null || f.state === "gone") return h.say(`${f.name}'s terminal is gone`);

  h.start(Effect.andThen(hcOk(["send", f.terminal, line]), logLine(h, ["send", `to=${f.name}`, "by=Developer", `text=${line}`])));
  h.say(`sent to ${f.name}`);
}
