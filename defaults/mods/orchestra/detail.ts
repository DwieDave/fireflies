// The selected firefly's panel ([4]): what its tab shows, read when the
// selection or the tab changes. Each tab is a look; `o` hands it to the mod
// that does it in full (acts.ts): the report to markdown, the brief to the
// editor, the diff to git's review against the integration branch, the
// screen to a peek.
//
//   report  the report file's lines (the log's `file`, else settings' `reports`
//           pattern), after the log's report line
//   brief   the brief's lines (orchestra.brief, the spawn's `brief`)
//   diff    the branch against its base: git log --oneline and git diff --stat
//   screen  its terminal's visible screen (hc read --lines 0)
//   log     the batch log's events about it, newest first

import { Array as Arr, Effect, Option, String as Str } from "effect";
import { Exec, Files, Hc } from "@fireflies/kit";
import { baseName, dirName } from "./batch.ts";
import type { Firefly } from "./batch.ts";
import { about, clock } from "./events.ts";
import type { Event } from "./events.ts";
import type { Tab } from "./state.ts";

export interface Detail {
  readonly name: string;
  readonly tab: Tab;
  readonly lines: readonly string[];
  /** The file the tab shows (`o` opens it), or null. */
  readonly path: string | null;
  /** Why there is nothing to show, or null. */
  readonly note: string | null;
}

/** How many lines a tab keeps. */
const MAX = 60;

/** Where a firefly's report is without the log: settings' pattern filled in. */
export function reportPath(f: Firefly, pattern: string): string | null {
  if (f.report?.file !== null && f.report?.file !== undefined) return f.report.file;

  const wt = f.worktree;

  if (wt === null) return null;

  return Str.replaceAll("{name}", f.name)(Str.replaceAll("{worktree}", wt)(Str.replaceAll("{worktreeParent}", dirName(wt))(pattern)));
}

const lines = (text: string): readonly string[] => Arr.take(Str.split(Str.trimEnd(text), "\n"), MAX);

const none = (f: Firefly, tab: Tab, note: string, path: string | null = null): Detail => ({ name: f.name, tab, lines: [], path, note });

/** A file's lines, or why not. */
const fileTab = (f: Firefly, tab: Tab, path: string | null, what: string): Effect.Effect<Detail, never, Files> => {
  if (path === null) return Effect.succeed(none(f, tab, `no ${what} known: the log names none`));

  return Files.use((x) => x.read(path)).pipe(
    Effect.map((text) => Option.match(text, {
      onNone: () => none(f, tab, `${baseName(path)} isn't there yet`, path),
      onSome: (t) => ({ name: f.name, tab, lines: lines(t), path, note: null }),
    })),
    Effect.catchTag("FileError", (e) => Effect.succeed(none(f, tab, e.message, path))),
  );
};

/** The branch against its base: its commits, then the files it changed. */
const diffTab = (f: Firefly): Effect.Effect<Detail, never, Exec> => {
  const wt = f.worktree;
  const base = f.base ?? "integrate";

  if (wt === null) return Effect.succeed(none(f, "diff", "no worktree known"));

  const git = (args: readonly string[]) => Exec.use((x) => x.run("git", ["-C", wt, ...args])).pipe(
    Effect.map((r) => (r.code === 0 ? Str.split(Str.trimEnd(r.stdout), "\n") : [])),
    // git can't read the worktree (gone, or not git): nothing to list from it.
    Effect.orElseSucceed((): readonly string[] => []),
  );

  return Effect.gen(function* () {
    const log = yield* git(["log", "--oneline", "-n", "20", `${base}..HEAD`]);
    const changed = yield* git(["diff", "--stat=80", `${base}...HEAD`]);
    const commits = Arr.filter(log, Str.isNonEmpty);
    const stat = Arr.filter(changed, Str.isNonEmpty);
    const all = [...Arr.map(commits, (c) => `● ${c}`), ...(commits.length > 0 && stat.length > 0 ? [""] : []), ...stat];

    return all.length === 0 ? none(f, "diff", `nothing on ${f.branch ?? "its branch"} that ${base} lacks`) : { name: f.name, tab: "diff", lines: Arr.take(all, MAX), path: wt, note: null };
  });
};

/** Its terminal's visible screen. */
const screenTab = (f: Firefly): Effect.Effect<Detail, never, Hc> => {
  const terminal = f.terminal;

  if (terminal === null || f.state === "gone") return Effect.succeed(none(f, "screen", "its terminal is gone"));

  return Hc.use((h) => h.run(["read", terminal, "--lines", "0"])).pipe(
    Effect.map((r) => (r.code === 0 ? { name: f.name, tab: "screen" as const, lines: Arr.takeRight(Str.split(Str.trimEnd(r.stdout), "\n"), MAX), path: null, note: null } : none(f, "screen", `its screen can't be read: ${Str.trim(r.stderr)}`))),
    Effect.catchTag("ExecError", (e) => Effect.succeed(none(f, "screen", e.message))),
  );
};

/** What an event is about, before its words: a send's firefly, a bar's state and commit, a merge's item. */
function whoOf(e: Event): string {
  switch (e.ev) {
    case "send": return `→ ${e.to ?? ""}`;
    case "bar": return `${e.state ?? ""} ${e.commit ?? ""}`;
    case "merge": return `${e.item ?? ""} ${e.commit ?? ""}`;
    default: return e.item ?? e.slot ?? e.id ?? "";
  }
}

/** What an event says, after its name: "3b done: …", "→ ios-look 4: the pane map". */
export function eventWords(e: Event): string {
  const words = e.line ?? e.text ?? e.title ?? e.why ?? e.what ?? e.for ?? "";

  return Str.trim(`${whoOf(e)} ${words}`);
}

/** One event as a line of the desk's log: "09:51  report  3b done: …". */
export const eventLine = (e: Event): string => Str.trim(`${clock(e.t)}  ${e.ev}  ${eventWords(e)}`);

/** The log's events about it, newest first. */
export function logTab(f: Firefly, events: readonly Event[]): Detail {
  const mine = Arr.reverse(Arr.filter(events, (e) => about(e, f.name) || (e.ev === "slot" && (e.holder === f.name || (e.queue ?? []).includes(f.name)))));

  return mine.length === 0 ? none(f, "log", "the log says nothing of it yet") : { name: f.name, tab: "log", lines: Arr.take(Arr.map(mine, eventLine), MAX), path: null, note: null };
}

/** The tab `tab` of firefly `f`. */
export function loadDetail(f: Firefly, tab: Tab, events: readonly Event[], reports: string): Effect.Effect<Detail, never, Exec | Files | Hc> {
  switch (tab) {
    case "report": return fileTab(f, "report", reportPath(f, reports), "report");
    case "brief": return fileTab(f, "brief", f.brief, "brief");
    case "diff": return diffTab(f);
    case "screen": return screenTab(f);
    case "log": return Effect.succeed(logTab(f, events));
  }
}
