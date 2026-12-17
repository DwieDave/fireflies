// What the desk reads, every few seconds while it is open (main.ts), through
// the kit's services: herdr-core's terminals and the agents' statuses, git in
// each terminal's folder (a linked worktree? its branch, ahead and behind the
// integration branch) and in each repository (its integration branch's head,
// how far main is behind it), the disks (df), the batch log, a running bar's
// log, the notifications mod's requests and the orchestra section of
// settings.json. Nothing here writes.

import { Array as Arr, Effect, Option, Schema, String as Str } from "effect";
import { Exec, Files, Shared, Workspace, decode, decodeJsonOption, listOf, sharedKey } from "@fireflies/kit";
import { STAGES, baseName, dirName, expand, pick } from "./batch.ts";
import type { Disk, Note, Place, Progress, RepoFacts, Seen, Stage, Status, Term } from "./batch.ts";
import { parseLog, NO_LOG } from "./events.ts";
import type { Log } from "./events.ts";

const maybe = <A, I>(s: Schema.Codec<A, I>) => Schema.optionalKey(Schema.NullOr(s));

/** A terminal as herdr-core lists it: the fields read here. */
const TerminalSchema = Schema.Struct({
  address: Schema.String,
  state: maybe(Schema.String),
  status: maybe(Schema.String),
  status_ms: maybe(Schema.Finite),
  cwd: maybe(Schema.String),
  foreground: maybe(Schema.Struct({ cwd: maybe(Schema.String) })),
  name: maybe(Schema.String),
  labels: maybe(Schema.Struct({
    "nocturne.name": Schema.optionalKey(Schema.String),
    "orchestra.by": Schema.optionalKey(Schema.String),
    "orchestra.brief": Schema.optionalKey(Schema.String),
    "orchestra.log": Schema.optionalKey(Schema.String),
  })),
});

type Terminal = typeof TerminalSchema.Type;

/** An agent's status as the app gives it. */
const AgentSchema = Schema.Struct({ address: Schema.String, status: Schema.Literals(["working", "blocked", "done", "idle"]) });

/** The notifications mod's requests (its shared items), the fields the desk shows. */
export const NOTES_KEY = sharedKey("notifications.items", listOf(Schema.Struct({ address: Schema.String, title: Schema.String, line: Schema.String })));

/** settings.json's `orchestra` section (README: "For someone who orchestrates differently"). */
const OrchestraSettingsSchema = Schema.Struct({
  base: Schema.optionalKey(Schema.String),
  stages: Schema.optionalKey(listOf(Schema.Literals(STAGES))),
  reports: Schema.optionalKey(Schema.String),
  disks: Schema.optionalKey(listOf(Schema.Struct({ mount: Schema.String, floor: Schema.optionalKey(Schema.Finite), name: Schema.optionalKey(Schema.String) }))),
});

export type OrchestraSettings = typeof OrchestraSettingsSchema.Type;

export interface Settings {
  /** The integration branch; null: integrate where it exists, else the default branch. */
  readonly base: string | null;
  readonly stages: readonly Stage[];
  /** Where a firefly's report is without the log: {worktreeParent}, {worktree}, {name}. */
  readonly reports: string;
  readonly disks: readonly { readonly mount: string; readonly floor: number | null; readonly name: string | null }[];
}

export const DEFAULTS: Settings = { base: null, stages: STAGES, reports: "{worktreeParent}/{name}-report.md", disks: [] };

const readSettingsFile = decodeJsonOption(Schema.Struct({ orchestra: Schema.optionalKey(OrchestraSettingsSchema) }));

/** settings.json's orchestra section over the defaults (a file in another shape: the defaults). */
export function settingsOf(text: string): Settings {
  const o = Option.getOrUndefined(Option.flatMapNullishOr(readSettingsFile(text), (s) => s.orchestra));

  if (o === undefined) return DEFAULTS;

  const stages = o.stages ?? STAGES;

  return {
    base: o.base ?? null,
    stages: stages.length > 0 ? Arr.filter(STAGES, (s) => stages.includes(s)) : STAGES,
    reports: o.reports ?? DEFAULTS.reports,
    disks: Arr.map(o.disks ?? [], (d) => ({ mount: d.mount, floor: d.floor ?? null, name: d.name ?? null })),
  };
}

export const readSettings = (appHome: string): Effect.Effect<Settings, never, Files> =>
  Files.use((f) => f.read(`${appHome}/settings.json`)).pipe(
    Effect.map((text) => Option.match(text, { onNone: () => DEFAULTS, onSome: settingsOf })),
    // A settings file the mod can't read: the defaults, as with none.
    Effect.orElseSucceed(() => DEFAULTS),
  );

const STATUSES: readonly string[] = ["working", "blocked", "done", "idle"];

const isStatus = (s: string): s is Status => STATUSES.includes(s);

/** A label that is there and not empty. */
const label = (v: string | undefined): string | null => (v === undefined || Str.isEmpty(v) ? null : v);

/** The live terminals as the desk reads them: names, statuses (the app's agents first), folders, labels. */
export function termsOf(terminals: readonly Terminal[], agents: readonly (typeof AgentSchema.Type)[]): readonly Term[] {
  const statusOf = new Map(Arr.map(agents, (a) => [a.address, a.status] as const));

  return Arr.flatMap(terminals, (t): Term[] => {
    if ((t.state ?? "live") !== "live") return [];

    const own = t.status ?? "";
    const status = statusOf.get(t.address) ?? (isStatus(own) ? own : null);
    const l = t.labels ?? {};

    return [{
      address: t.address,
      name: label(l["nocturne.name"]) ?? label(t.name ?? undefined) ?? t.address,
      status,
      since: t.status_ms ?? null,
      cwd: t.foreground?.cwd ?? t.cwd ?? null,
      by: label(l["orchestra.by"]),
      brief: label(l["orchestra.brief"]),
      log: label(l["orchestra.log"]),
    }];
  });
}

/** The terminals and the agents, read now (one of another shape left out). */
export const readTerms: Effect.Effect<readonly Term[], never, Workspace> = Effect.gen(function* () {
  const w = yield* Workspace;
  const terminals = yield* Effect.flatMap(w.terminals, decode(listOf(TerminalSchema), "the terminals"));
  const agents = yield* Effect.flatMap(w.agents, decode(listOf(AgentSchema), "the agents"));

  return termsOf(terminals, agents);
}).pipe(Effect.orElseSucceed((): readonly Term[] => []));

// A folder's git facts: top, git dir, common dir, branch, the base, "behind ahead".
// The base: $2, else integrate where it exists, else origin's default, else main.
export const GIT_PROBE = `cd "$1" 2>/dev/null || exit 3
top=$(git rev-parse --show-toplevel 2>/dev/null) || exit 4
gd=$(git rev-parse --path-format=absolute --git-dir)
cd_=$(git rev-parse --path-format=absolute --git-common-dir)
br=$(git branch --show-current)
base="$2"
if [ -z "$base" ]; then
  if git rev-parse -q --verify refs/heads/integrate >/dev/null; then base=integrate
  else base=$(git symbolic-ref -q --short refs/remotes/origin/HEAD | sed 's#^origin/##'); [ -n "$base" ] || base=main; fi
fi
ab=$(git rev-list --left-right --count "$base...HEAD" 2>/dev/null)
printf '%s\\n' "$top" "$gd" "$cd_" "$br" "$base" "$ab"`;

/** A number git printed, or null. */
const num = (s: string | undefined): number | null => {
  const n = Number(s ?? "");

  return s === undefined || Str.isEmpty(Str.trim(s)) || !Number.isFinite(n) ? null : n;
};

/** GIT_PROBE's lines as a Place (null: not a git folder). */
export function placeOf(out: string): Place | null {
  const [top = "", gd = "", common = "", branch = "", base = "", ab = ""] = Str.split(out, "\n");

  if (Str.isEmpty(top) || Str.isEmpty(common)) return null;

  const [behind, ahead] = Arr.filter(Str.split(Str.trim(ab), /\s+/), Str.isNonEmpty);

  return {
    linked: gd !== common,
    top,
    repo: baseName(common) === ".git" ? dirName(common) : common,
    branch: Str.isEmpty(branch) ? null : branch,
    base,
    ahead: num(ahead),
    behind: num(behind),
  };
}

/** Each folder's git facts (a folder git doesn't know is left out). */
export const readPlaces = (folders: readonly string[], base: string | null): Effect.Effect<ReadonlyMap<string, Place>, never, Exec> =>
  Effect.map(Effect.forEach(Arr.dedupe(folders), (folder) => Exec.use((x) => x.run("sh", ["-c", GIT_PROBE, "sh", folder, base ?? ""])).pipe(
    Effect.map((r) => (r.code === 0 ? placeOf(r.stdout) : null)),
    // git can't run there (a folder gone, no git): not a worktree this time.
    Effect.orElseSucceed(() => null),
    Effect.map((p) => [folder, p] as const),
  ), { concurrency: 4 }), (pairs) => new Map(Arr.flatMap(pairs, ([k, p]) => (p === null ? [] : [[k, p] as const]))));

// A repository's integration branch ($2): the default branch, the head, how many commits main lacks.
export const REPO_PROBE = `cd "$1" 2>/dev/null || exit 3
def=$(git symbolic-ref -q --short refs/remotes/origin/HEAD | sed 's#^origin/##'); [ -n "$def" ] || def=main
head=$(git rev-parse --short "$2" 2>/dev/null)
n=$(git rev-list --count "$def..$2" 2>/dev/null)
printf '%s\\n' "$def" "$head" "$n"`;

export function repoOf(base: string, out: string): RepoFacts {
  const [main = "main", head = "", n = ""] = Str.split(out, "\n");

  return { base, main, head: Str.isEmpty(head) ? null : head, toPush: num(n) };
}

/** Each repository's integration branch (`bases`: root → its branch). */
export const readRepos = (bases: ReadonlyMap<string, string>): Effect.Effect<ReadonlyMap<string, RepoFacts>, never, Exec> =>
  Effect.map(Effect.forEach(Array.from(bases.entries()), ([root, base]) => Exec.use((x) => x.run("sh", ["-c", REPO_PROBE, "sh", root, base])).pipe(
    Effect.map((r) => (r.code === 0 ? repoOf(base, r.stdout) : null)),
    // git can't read the repository this time: its line shows without the facts.
    Effect.orElseSucceed(() => null),
    Effect.map((f) => [root, f] as const),
  ), { concurrency: 4 }), (pairs) => new Map(Arr.flatMap(pairs, ([k, f]) => (f === null ? [] : [[k, f] as const]))));

/** df -kP's lines as volumes, each mount once. */
export function disksOf(out: string, settings: Settings): readonly Disk[] {
  const rows = Arr.flatMap(Arr.drop(Str.split(out, "\n"), 1), (line): Disk[] => {
    const parts = Arr.filter(Str.split(line, /\s+/), Str.isNonEmpty);
    const size = num(parts[1]);
    const free = num(parts[3]);
    const mount = Arr.join(Arr.drop(parts, 5), " ");

    if (size === null || free === null || Str.isEmpty(mount)) return [];

    const set = Arr.findFirst(settings.disks, (d) => d.mount === mount);
    const name = Option.getOrNull(Option.flatMapNullishOr(set, (d) => d.name)) ?? (mount === "/" ? "boot" : baseName(mount));

    return [{ mount, name, size: size * 1024, free: free * 1024, floor: Option.getOrNull(Option.flatMapNullishOr(set, (d) => d.floor)) }];
  });

  return Arr.dedupeWith(rows, (a, b) => a.mount === b.mount);
}

/** The volumes under `paths` and the settings' mounts. */
export const readDisks = (paths: readonly string[], settings: Settings): Effect.Effect<readonly Disk[], never, Exec> => {
  const all = Arr.dedupe([...Arr.map(settings.disks, (d) => d.mount), ...paths]);

  if (all.length === 0) return Effect.succeed([]);

  return Exec.use((x) => x.run("df", ["-kP", ...all])).pipe(
    // df prints what it could read and fails for a path that's gone: read its lines either way.
    Effect.map((r) => disksOf(r.stdout, settings)),
    Effect.orElseSucceed((): readonly Disk[] => []),
  );
};

/** The batch log (none, or one that can't be read: empty). */
export const readLog = (path: string | null): Effect.Effect<Log, never, Files> =>
  path === null ? Effect.succeed(NO_LOG) : Files.use((f) => f.read(path)).pipe(
    Effect.map((text) => Option.match(text, { onNone: () => NO_LOG, onSome: parseLog })),
    Effect.orElseSucceed(() => NO_LOG),
  );

const PASS = /\.\.\. ok$|^\(pass\)|^\s*✓/;
const FAIL = /\.\.\. FAILED$|^\(fail\)|^\s*✗/;

/** A running test log's counts: cargo's "… ok" / "… FAILED", bun's (pass) / (fail). */
export function progressOf(text: string): Progress {
  const lines = Str.split(text, "\n");

  return { passed: Arr.filter(lines, (l) => PASS.test(l)).length, failed: Arr.filter(lines, (l) => FAIL.test(l)).length };
}

export const readProgress = (paths: readonly string[]): Effect.Effect<ReadonlyMap<string, Progress>, never, Files> =>
  Effect.map(Effect.forEach(paths, (p) => Files.use((f) => f.read(p)).pipe(
    Effect.map((t) => Option.map(t, (text) => [p, progressOf(text)] as const)),
    Effect.orElseSucceed(() => Option.none<readonly [string, Progress]>()),
  ), { concurrency: 1 }), (pairs) => new Map(Arr.getSomes(pairs)));

/** The notifications mod's requests (none without it). */
export const readNotes: Effect.Effect<readonly Note[], never, Shared> = Effect.map(Shared.use((s) => s.get(NOTES_KEY)), Option.getOrElse((): readonly Note[] => []));

/** Where the desk looks, and when. */
export interface Ask {
  readonly home: string;
  readonly now: number;
  readonly settings: Settings;
}

/** The slower facts (git in each folder and repository, the disks), for the folders they were read for. */
export interface Facts {
  /** The terminals' folders they were read for, one per line. */
  readonly folders: string;
  readonly places: ReadonlyMap<string, Place>;
  readonly repos: ReadonlyMap<string, RepoFacts>;
  readonly disks: readonly Disk[];
}

/** The agents' folders: what git is asked about. */
const foldersOf = (terms: readonly Term[]): readonly string[] => Arr.flatMap(terms, (t) => (t.cwd === null || t.status === null ? [] : [t.cwd]));

/** git's facts and the disks for the agents' folders; `keep` again when it was read for the same folders. */
export const readFacts = (terms: readonly Term[], settings: Settings, keep: Facts | null): Effect.Effect<Facts, never, Exec> => Effect.gen(function* () {
  const folders = foldersOf(terms);
  const key = Arr.join(Arr.dedupe(folders), "\n");

  if (keep !== null && keep.folders === key) return keep;

  const places = yield* readPlaces(folders, settings.base);
  const bases = new Map(Arr.map(Array.from(places.values()), (p) => [p.repo, p.base] as const));
  const repos = yield* readRepos(bases);
  const worktreeDirs = Arr.dedupe(Arr.map(Arr.filter(Array.from(places.values()), (p) => p.linked), (p) => dirName(p.top)));

  return { folders: key, places, repos, disks: yield* readDisks([...worktreeDirs, ...Array.from(bases.keys())], settings) };
});

/** Everything a fold reads, for the batch of `want` (its log is the one its terminal names); git's
 *  facts and the disks read again unless `keep` holds them for the same folders (the phone's pace). */
export const readSeen = (want: string | null, ask: Ask, keep: Facts | null = null): Effect.Effect<Seen & { readonly facts: Facts }, never, Exec | Files | Shared | Workspace> => Effect.gen(function* () {
  const terms = yield* readTerms;
  const facts = yield* readFacts(terms, ask.settings, keep);
  const orch = pick(terms, want);
  const term = Arr.findFirst(terms, (t) => t.address === orch?.address);
  const logPath = Option.getOrNull(Option.flatMapNullishOr(term, (t) => (t.log === null ? null : expand(t.log, ask.home))));
  const log = yield* readLog(logPath);
  const running = Arr.flatMap(log.events, (e) => (e.ev === "bar" && e.state === "run" && e.log !== undefined ? [expand(e.log, ask.home)] : []));

  return {
    terms,
    places: facts.places,
    repos: facts.repos,
    log,
    logPath,
    notes: yield* readNotes,
    disks: facts.disks,
    running: yield* readProgress(Arr.takeRight(running, 1)),
    home: ask.home,
    now: ask.now,
    facts,
  };
});
