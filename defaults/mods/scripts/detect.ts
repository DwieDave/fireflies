// What a folder can run, whatever its tools: one shell probe reads the
// folder's manifests in a single round trip (so it works on another machine
// too), and plain parsers turn them into scripts. No runner is assumed; each
// manifest that is there adds its own group.
//
//   package.json     scripts, run with the package manager its lockfile names
//                    (bun.lock / bun.lockb: bun, pnpm-lock.yaml: pnpm,
//                    yarn.lock: yarn, else packageManager, else npm)
//   justfile         recipes (not _private or [private] ones)
//   Makefile         targets
//   Cargo.toml       build, run, test, clippy, each [[bin]] and example
//   deno.json(c)     tasks
//   pyproject.toml   [project.scripts], poetry / pdm scripts (uv run when
//                    uv.lock is there, poetry run / pdm run for theirs)
//   Taskfile.yml     tasks
//   mise.toml        [tasks.*]
//   composer.json    scripts (not its pre-/post- event hooks)
//   go.mod           run, test, build, and each cmd/<name>
//   scripts/, bin/   executable files
//   flake.nix        nix flake check / update here; its outputs and system
//                    configurations come from nix.ts (an evaluation, in the
//                    background)
//
// A script: { id, runner, group, name, cmd, hint? }. `cmd` is one shell line
// for `hc run`; `id` stays the same between looks (recents go by it).

import { Array as Arr, Option, Order, Record as Rec, Schema, String as Str } from "effect";
import { decodeJsonOption } from "@fireflies/kit";
import type { Codec } from "@fireflies/kit";
import type { JsonObject, Sys } from "./nix.ts";
import { JsonObjectSchema, NO_SYS, nixStatic, scriptId } from "./nix.ts";

/** One thing a folder can run (see the top); what the deck lists, keeps in
 *  shared("scripts.found") and starts. `hint`: what it runs, shown beside its
 *  name; `admin`: it runs as root, asking for the password in its terminal
 *  ("osascript" from runs before: sudo too); `plan`: a nix switch
 *  ("darwin-rebuild:<name>" / "nixos-rebuild:<name>", nix.ts switchPlan);
 *  `here`: this machine's own configuration. */
export const ScriptSchema = Schema.Struct({
  id: Schema.String,
  runner: Schema.String,
  group: Schema.String,
  name: Schema.String,
  cmd: Schema.String,
  hint: Schema.optionalKey(Schema.String),
  admin: Schema.optionalKey(Schema.Literals(["sudo", "osascript"])),
  plan: Schema.optionalKey(Schema.String),
  here: Schema.optionalKey(Schema.Boolean),
});

export type Script = typeof ScriptSchema.Type;

/** Runs as root, asking for the password in its terminal. */
export type Admin = NonNullable<Script["admin"]>;

/** A script before its id. */
type Unnamed = Omit<Script, "id">;

/** Manifests the probe reads, at most 256 KiB each. */
export const MANIFESTS = [
  "package.json", "justfile", "Justfile", ".justfile", "Makefile", "makefile", "GNUmakefile",
  "Cargo.toml", "deno.json", "deno.jsonc", "pyproject.toml", "Taskfile.yml", "Taskfile.yaml",
  "taskfile.yml", "taskfile.yaml", "mise.toml", ".mise.toml", "composer.json", "go.mod",
] as const;

export type Manifest = (typeof MANIFESTS)[number];

const isManifest = Schema.is(Schema.Literals(MANIFESTS));

/** The probe: a POSIX sh script run in the folder. Its output is sections,
 *  each opened by a line "\x1e<name>" (a record separator). */
export const PROBE = Arr.join([
  `printf '\\036ls\\n'; ls -1A 2>/dev/null`,
  // Who and where: this host's name (a Mac's LocalHostName), the user, the OS and CPU.
  `printf '\\036sys\\n'; (scutil --get LocalHostName 2>/dev/null || hostname -s 2>/dev/null || hostname); id -un; uname -s; uname -m`,
  `printf '\\036exec\\n'; for d in scripts bin; do [ -d "$d" ] && find "$d" -maxdepth 1 \\( -type f -o -type l \\) -perm -u+x 2>/dev/null; done`,
  `printf '\\036examples\\n'; [ -d examples ] && ls -1 examples 2>/dev/null`,
  `printf '\\036cmd\\n'; [ -d cmd ] && for d in cmd/*/; do [ -d "$d" ] && echo "$d"; done`,
  `for f in ${Arr.join(MANIFESTS, " ")}; do [ -f "$f" ] && { printf '\\036file %s\\n' "$f"; head -c 262144 "$f"; echo; }; done`,
  "true",
], "; ");

/** What the probe found: the folder's names, executable files under
 *  scripts/ and bin/, examples/, cmd/'s folders, each manifest's text, the machine. */
export interface Probe {
  readonly ls: ReadonlySet<string>;
  readonly exec: readonly string[];
  readonly examples: readonly string[];
  readonly cmd: readonly string[];
  readonly files: ReadonlyMap<Manifest, string>;
  readonly sys: Sys;
}

/** A section's lines, trimmed, the empty ones left out. */
const linesOf = (body: string): string[] => Arr.filter(Arr.map(Str.split("\n")(body), Str.trim), Str.isNonEmpty);

/** Splits the probe's output into its sections (Probe). */
export function parseProbe(out: string): Probe {
  let ls: ReadonlySet<string> = new Set<string>();
  let exec: readonly string[] = [];
  let examples: readonly string[] = [];
  let cmd: readonly string[] = [];
  let sys = NO_SYS;
  const files = new Map<Manifest, string>();

  for (const part of Arr.drop(Str.split("\x1e")(out), 1)) {
    const nl = Option.getOrElse(Str.indexOf("\n")(part), () => -1);
    const head = nl < 0 ? part : Str.slice(0, nl)(part);
    const body = nl < 0 ? "" : Str.slice(nl + 1)(part);
    const file = Str.startsWith("file ")(head) ? Str.slice(5)(head) : null;

    if (head === "ls") ls = new Set(linesOf(body));
    else if (head === "exec") exec = linesOf(body);
    else if (head === "examples") examples = linesOf(body);
    else if (head === "sys") {
      const [host, user, os, arch] = linesOf(body);

      sys = { host: host ?? null, user: user ?? null, os: os ?? null, arch: arch ?? null };
    } else if (head === "cmd") cmd = Arr.map(linesOf(body), Str.replace(/\/+$/, ""));
    else if (file !== null && isManifest(file)) files.set(file, body);
  }

  return { ls, exec, examples, cmd, files, sys };
}

const q = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${Str.replaceAll("'", `'\\''`)(s)}'`);

const first = <M extends Manifest>(files: ReadonlyMap<Manifest, string>, names: readonly M[]): M | undefined => Option.getOrUndefined(Arr.findFirst(names, (n) => files.has(n)));

/** // and /* comments and trailing commas taken out of JSON (deno.jsonc), strings left as they are. */
const bareJson = (text: string): string =>
  Str.replace(/,(\s*[}\]])/g, "$1")(Str.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "$1")(text));

/** JSON with // and /* comments and trailing commas (deno.jsonc) in `schema`'s shape, or none. */
export function looseJson<A, I>(schema: Codec<A, I>): (text: string) => Option.Option<A> {
  const read = decodeJsonOption(schema);

  return (text) => Option.orElse(read(text), () => read(bareJson(text)));
}

/** A little TOML: each table's keys and their raw values. Enough for names and keys, not values. */
export interface Toml {
  /** By table name ("" the top, "tool.poetry.scripts"), key → its raw value. */
  readonly tables: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** Arrays of tables ([[bin]]), by name ("bin"). */
  readonly arrays: ReadonlyMap<string, readonly ReadonlyMap<string, string>[]>;
}

/** Reads `text`'s tables (Toml). */
export function tomlTables(text: string): Toml {
  const top = new Map<string, string>();
  const tables = new Map<string, Map<string, string>>([["", top]]);
  const arrays = new Map<string, Map<string, string>[]>();
  let cur = top;

  for (const raw of Str.split("\n")(text)) {
    const line = Str.trimStart(raw);

    if (line === "" || Str.startsWith("#")(line)) continue;

    const array = /^\[\[\s*([^\]]+?)\s*\]\]/.exec(line)?.[1];

    if (array !== undefined) {
      const list = arrays.get(array) ?? [];

      cur = new Map();
      list.push(cur);
      arrays.set(array, list);
      continue;
    }

    const name = /^\[\s*([^\]]+?)\s*\]/.exec(line)?.[1];

    if (name !== undefined) {
      const k = Str.replaceAll('"', "")(Str.replace(/\s*\.\s*/g, ".")(name));
      const table = tables.get(k) ?? new Map<string, string>();

      tables.set(k, table);
      cur = table;
      continue;
    }

    const m = /^("(?:[^"\\]|\\.)*"|'[^']*'|[\w.-]+)\s*=\s*(.*)$/.exec(line);

    if (m?.[1] !== undefined && m[2] !== undefined) cur.set(Str.replace(/^["']|["']$/g, "")(m[1]), Str.trim(m[2]));
  }

  return { tables, arrays };
}

const unquote = (v: string | undefined) => Str.replace(/^["']|["']$/g, "")(Str.trim(v ?? ""));

/** A hint: the first 120 characters. */
const hintOf = Str.slice(0, 120);

/** An object's fields that are text, by name. */
const texts = (o: JsonObject): ReadonlyMap<string, string> => new Map(Arr.flatMap(Rec.toEntries(o), ([k, v]) => (Schema.is(Schema.String)(v) ? [[k, v] as const] : [])));

/** package.json's fields read here. */
const PackageSchema = Schema.Struct({ scripts: Schema.optionalKey(JsonObjectSchema), packageManager: Schema.optionalKey(Schema.String) });

const readPackage = looseJson(PackageSchema);

/** The package manager a folder's lockfile names, else package.json's `packageManager`, else npm. */
function managerOf(ls: ReadonlySet<string>, declared: string | undefined): string {
  if (ls.has("bun.lock") || ls.has("bun.lockb")) return "bun";

  if (ls.has("pnpm-lock.yaml")) return "pnpm";

  if (ls.has("yarn.lock")) return "yarn";

  if (ls.has("package-lock.json")) return "npm";

  return /^(bun|pnpm|yarn|npm)@/.exec(declared ?? "")?.[1] ?? "npm";
}

function packageScripts(files: ReadonlyMap<Manifest, string>, ls: ReadonlySet<string>): Unnamed[] {
  const pkg = Option.getOrUndefined(readPackage(files.get("package.json") ?? ""));
  const scripts = pkg?.scripts === undefined ? [] : Rec.keys(pkg.scripts);

  if (scripts.length === 0 || pkg?.scripts === undefined) return [];

  const lines = texts(pkg.scripts);
  const pm = managerOf(ls, pkg.packageManager);

  // npm's own lifecycle hooks of another script (prebuild for build) run by themselves.
  const hook = (n: string) => /^(pre|post)/.test(n) && Arr.contains(scripts, Str.replace(/^(pre|post)/, "")(n));

  return Arr.flatMap(scripts, (n) => (hook(n) ? [] : [{
    runner: pm, group: "package.json", name: n, cmd: `${pm} run ${q(n)}`, hint: hintOf(lines.get(n) ?? ""),
  }]));
}

/** A just recipe: its name and its parameters as written. */
export interface Recipe {
  readonly name: string;
  readonly params: string;
}

const NOT_RECIPES = /^(alias|set|export|import|mod)$/;

/** just recipes: `name params:` at the start of a line; `_name` and [private] stay out. */
export function justRecipes(text: string): Recipe[] {
  const out: Recipe[] = [];
  let privateNext = false;

  for (const line of Str.split("\n")(text)) {
    if (/^\[[^\]]*\bprivate\b[^\]]*\]/.test(line)) {
      privateNext = true;
      continue;
    }

    if (Str.startsWith("[")(line)) continue;

    const m = /^@?([A-Za-z_][\w-]*)((?:\s+[^:]*?)?)\s*:(?!=)/.exec(line);
    const name = m?.[1];

    if (name !== undefined && !NOT_RECIPES.test(name) && !privateNext && !Str.startsWith("_")(name)) out.push({ name, params: Str.trim(m?.[2] ?? "") });

    if (Str.trim(line) !== "" && !Str.startsWith("#")(line) && !/^\s/.test(line)) privateNext = false;
  }

  return out;
}

/** make targets: `name:` (not `name :=`), without special, pattern or variable targets. */
export function makeTargets(text: string): string[] {
  const out = new Set<string>();

  for (const line of Str.split("\n")(text)) {
    const targets = /^([A-Za-z0-9][\w./-]*(?:\s+[A-Za-z0-9][\w./-]*)*)\s*:(?![:=])/.exec(line)?.[1];

    if (targets === undefined) continue;

    for (const t of Str.split(/\s+/)(targets)) if (!Str.includes("%")(t) && !Str.startsWith(".")(t)) out.add(t);
  }

  return Arr.fromIterable(out);
}

/** Taskfile tasks: the keys one level under the top-level `tasks:`. */
export function taskfileTasks(text: string): string[] {
  const out: string[] = [];
  let inTasks = false;
  let indent: number | null = null;

  for (const line of Str.split("\n")(text)) {
    const trimmed = Str.trim(line);

    if (trimmed === "" || Str.startsWith("#")(trimmed)) continue;

    if (/^\S/.test(line)) {
      inTasks = /^tasks\s*:/.test(line);
      indent = null;
      continue;
    }

    if (!inTasks) continue;

    const lead = line.length - Str.trimStart(line).length;

    indent ??= lead;

    const m = lead === indent ? /^\s*("[^"]+"|'[^']+'|[\w:.-]+)\s*:/.exec(line) : null;

    if (m?.[1] !== undefined) out.push(unquote(m[1]));
  }

  return out;
}

/** mise tasks: [tasks.name] tables and keys of a [tasks] table. */
export function miseTasks(text: string): string[] {
  const t = tomlTables(text);
  const names = new Set(t.tables.get("tasks")?.keys() ?? []);

  for (const k of t.tables.keys()) if (Str.startsWith("tasks.")(k)) names.add(Str.slice(6)(k));

  return Arr.fromIterable(names);
}

function cargo(files: ReadonlyMap<Manifest, string>, probe: Probe): Unnamed[] {
  const text = files.get("Cargo.toml");

  if (text === undefined) return [];

  const t = tomlTables(text);
  const g = "Cargo.toml";
  const r = "cargo";
  const out: Unnamed[] = [];

  if (t.tables.has("package") || t.tables.has("workspace")) {
    for (const c of ["build", "run", "test", "clippy"]) out.push({ runner: r, group: g, name: c, cmd: `cargo ${c}` });
  }

  for (const b of t.arrays.get("bin") ?? []) {
    const n = unquote(b.get("name"));

    if (n !== "") out.push({ runner: r, group: g, name: `run ${n}`, cmd: `cargo run --bin ${q(n)}` });
  }

  const examples = new Set(Arr.flatMap(t.arrays.get("example") ?? [], (e) => {
    const n = unquote(e.get("name"));

    return n === "" ? [] : [n];
  }));

  for (const f of probe.examples) {
    const m = /^([\w-]+)(\.rs)?$/.exec(f);

    if (m?.[1] !== undefined && (m[2] !== undefined || !Str.includes(".")(f))) examples.add(m[1]);
  }

  for (const n of examples) out.push({ runner: r, group: g, name: `example ${n}`, cmd: `cargo run --example ${q(n)}` });

  return out;
}

/** The runner of pyproject's [project.scripts]: uv with uv.lock or without poetry or pdm, else theirs. */
function pyRunner(ls: ReadonlySet<string>, t: Toml): string {
  const poetry = ls.has("poetry.lock") || t.tables.has("tool.poetry");
  const pdm = ls.has("pdm.lock") || t.tables.has("tool.pdm");

  if (ls.has("uv.lock") || !(poetry || pdm)) return "uv";

  return poetry ? "poetry" : "pdm";
}

function python(files: ReadonlyMap<Manifest, string>, ls: ReadonlySet<string>): Unnamed[] {
  const text = files.get("pyproject.toml");

  if (text === undefined) return [];

  const t = tomlTables(text);

  const add = (table: string, runner: string): Unnamed[] =>
    Arr.map(Arr.fromIterable(t.tables.get(table) ?? []), ([n, v]) => ({ runner, group: "pyproject.toml", name: n, cmd: `${runner} run ${q(n)}`, hint: hintOf(unquote(v)) }));

  const all = [...add("project.scripts", pyRunner(ls, t)), ...add("tool.poetry.scripts", "poetry"), ...add("tool.pdm.scripts", "pdm")];

  return Arr.dedupeWith(all, (a, b) => a.cmd === b.cmd);
}

/** deno.json's and composer.json's field read here. */
const readTasks = looseJson(Schema.Struct({ tasks: JsonObjectSchema }));

const readComposer = looseJson(Schema.Struct({ scripts: JsonObjectSchema }));

/** deno tasks: each by name, its line as the hint when it's a plain string. */
function deno(group: Manifest, tasks: JsonObject): Unnamed[] {
  const lines = texts(tasks);

  return Arr.map(Rec.keys(tasks), (n) => {
    const task = { runner: "deno", group, name: n, cmd: `deno task ${q(n)}` };
    const line = lines.get(n);

    return line === undefined ? task : { ...task, hint: hintOf(line) };
  });
}

/** The groups that are a manifest's names: just, make, deno, Taskfile, mise. */
function named(files: ReadonlyMap<Manifest, string>): Unnamed[] {
  const out: Unnamed[] = [];
  const jf = first(files, ["justfile", "Justfile", ".justfile"]);

  if (jf !== undefined) {
    out.push(...Arr.map(justRecipes(files.get(jf) ?? ""), (r) => {
      const recipe = { runner: "just", group: "justfile", name: r.name, cmd: `just ${q(r.name)}` };

      return r.params === "" ? recipe : { ...recipe, hint: r.params };
    }));
  }

  const mf = first(files, ["GNUmakefile", "makefile", "Makefile"]);

  if (mf !== undefined) out.push(...Arr.map(makeTargets(files.get(mf) ?? ""), (n) => ({ runner: "make", group: "Makefile", name: n, cmd: `make ${q(n)}` })));

  return out;
}

/** The groups of the less common manifests: deno, Taskfile, mise, composer, go. */
function others(files: ReadonlyMap<Manifest, string>, probe: Probe): Unnamed[] {
  const out: Unnamed[] = [];
  const df = first(files, ["deno.json", "deno.jsonc"]);
  const tasks = df === undefined ? Option.none() : Option.map(readTasks(files.get(df) ?? ""), (x) => x.tasks);

  if (df !== undefined && Option.isSome(tasks)) out.push(...deno(df, tasks.value));

  out.push(...python(files, probe.ls));

  const tf = first(files, ["Taskfile.yml", "Taskfile.yaml", "taskfile.yml", "taskfile.yaml"]);

  if (tf !== undefined) out.push(...Arr.map(taskfileTasks(files.get(tf) ?? ""), (n) => ({ runner: "task", group: tf, name: n, cmd: `task ${q(n)}` })));

  const mi = first(files, ["mise.toml", ".mise.toml"]);

  if (mi !== undefined) out.push(...Arr.map(miseTasks(files.get(mi) ?? ""), (n) => ({ runner: "mise", group: mi, name: n, cmd: `mise run ${q(n)}` })));

  const composer = Option.map(readComposer(files.get("composer.json") ?? ""), (x) => x.scripts);

  if (Option.isSome(composer)) {
    out.push(...Arr.flatMap(Rec.keys(composer.value), (n) => (/^(pre|post)-/.test(n) ? [] : [{ runner: "composer", group: "composer.json", name: n, cmd: `composer run-script ${q(n)}` }])));
  }

  if (files.has("go.mod")) {
    out.push({ runner: "go", group: "go.mod", name: "run", cmd: "go run ." }, { runner: "go", group: "go.mod", name: "test", cmd: "go test ./..." }, { runner: "go", group: "go.mod", name: "build", cmd: "go build ./..." });
    out.push(...Arr.flatMap(probe.cmd, (d) => {
      const n = Str.replace(/^cmd\//, "")(d);

      return n === "" ? [] : [{ runner: "go", group: "go.mod", name: `run ${n}`, cmd: `go run ./cmd/${q(n)}` }];
    }));
  }

  return out;
}

/** The executable files under scripts/ and bin/. */
const files = (probe: Probe): Unnamed[] => Arr.map(probe.exec, (f) => {
  const path = Str.replace(/^\.\//, "")(f);
  const dir = Str.split("/")(path)[0] ?? "";

  return { runner: "file", group: `${dir}/`, name: Str.slice(dir.length + 1)(path), cmd: `./${q(path)}` };
});

/** Every script the probe found, in group order. */
export function detect(probe: Probe): Script[] {
  const out: Unnamed[] = [
    ...packageScripts(probe.files, probe.ls),
    ...named(probe.files),
    ...cargo(probe.files, probe),
    ...others(probe.files, probe),
    ...(probe.ls.has("flake.nix") ? nixStatic() : []),
    ...files(probe),
  ];

  // A recipe written once per platform ([unix] / [windows]) is one script.
  return Arr.dedupeWith(Arr.map(out, (s) => ({ ...s, id: scriptId(s.group, s.name) })), (a, b) => a.id === b.id);
}

/** How well a query matches: its score, and the matched positions. */
export interface Match {
  readonly score: number;
  readonly hits: readonly number[];
}

/** Fuzzy score of `qs` in `text` (the palette's), with the matched positions; none: no match. */
export function fuzzy(qs: string, text: string): Option.Option<Match> {
  const t = Str.toLowerCase(text);
  let score = 0;
  let at = 0;
  let streak = 0;
  const hits: number[] = [];

  for (const ch of Str.toLowerCase(qs)) {
    const found = Option.map(Str.indexOf(ch)(Str.slice(at)(t)), (j) => j + at);

    if (Option.isNone(found)) return Option.none();

    const i = found.value;

    const start = i === 0 || /[\s:/._-]/.test(t[i - 1] ?? "");

    streak = i === at && hits.length > 0 ? streak + 1 : 0;
    score += 1 + (start ? 6 : 0) + streak * 3 - Math.min(i - at, 6) * 0.3;
    hits.push(i);
    at = i + 1;
  }

  return Option.some({ score: score - text.length * 0.02, hits });
}

/** A row of the picker: the script, its group's head (or "recent"; none while
 *  filtering), the matched letters of its name. */
export interface Row {
  readonly s: Script;
  readonly head: string | null;
  readonly hits: readonly number[];
}

/** A match and its score, while ranking. */
interface Scored extends Row {
  readonly score: number;
}

/** What the picker lists: with no query, recents (up to 5) then every group in
 *  order; with one, the best matches first (name over runner and command), recents
 *  breaking ties. `runner` narrows to one runner. */
export function rank(scripts: readonly Script[], query: string, recent: readonly string[] = [], runner: string | null = null): Row[] {
  const pool = runner === null ? scripts : Arr.filter(scripts, (s) => s.runner === runner);
  const qs = Str.trim(query);

  if (qs === "") {
    const rec = Arr.take(Arr.flatMap(recent, (id) => Option.toArray(Arr.findFirst(pool, (x) => x.id === id))), 5);
    const ids = new Set(Arr.map(rec, (s) => s.id));

    return [...Arr.map(rec, (s) => ({ s, head: "recent", hits: [] })), ...Arr.flatMap(pool, (s) => (ids.has(s.id) ? [] : [{ s, head: s.group, hits: [] }]))];
  }

  const order = (s: Script) => Option.getOrElse(Arr.findFirstIndex(recent, (x) => x === s.id), () => 99);

  const scored = Arr.flatMap(pool, (s): Scored[] => {
    const best = Option.orElse(fuzzy(qs, s.name), () => Option.map(fuzzy(qs, `${s.runner} ${s.group} ${s.name} ${s.cmd}`), (m) => ({ score: m.score - 4, hits: [] })));

    return Option.match(best, { onNone: () => [], onSome: (m) => [{ s, head: null, score: m.score, hits: m.hits }] });
  });

  const byScore = Order.combine(Order.mapInput(Order.flip(Order.Number), (x: Scored) => x.score), Order.mapInput(Order.Number, (x: Scored) => order(x.s)));

  return Arr.map(Arr.sort(scored, byScore), ({ s, head, hits }) => ({ s, head, hits }));
}
