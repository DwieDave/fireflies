// The host surface (docs/ios-submodule.md): per shipped mod and library, the
// `herdr` functions it calls directly, the kit services it uses and the
// libraries it builds on; per `herdr` function, whether it is the window's own
// state, a call that goes to the machine, or desktop-only. An app embedding the
// mods (the iOS app) implements the `herdr` module; this is its work list.
//
//   bun scripts/host-surface.ts      rewrites the table in docs/ios-submodule.md
//
// scripts/host-surface.test.ts fails when the table there is stale.

import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Where a `herdr` function's answer comes from, for a host that is not the desktop app. */
export type Kind = "window" | "machine" | "desktop";

/** Every declared function (and the `nativeView` component), by kind. A function
 *  added to herdr.d.ts fails the test until it is placed here. */
export const KINDS: Record<string, Kind> = {
  // The machine's processes, files, folder watch and search.
  exec: "machine", hc: "machine", readTextFile: "machine", writeTextFile: "machine",
  watchFolder: "machine", findFiles: "machine", grep: "machine", knownAgents: "machine",
  home: "machine", appHome: "machine", core: "machine",
  // The window's model, look and state: answered by the host itself (on a phone,
  // from the machine's window through a cache the connection keeps current).
  checking: "window", device: "window", highlight: "window", languageOf: "window",
  setUnsaved: "window", playSound: "window", run: "window", nextCommand: "window", commands: "window",
  machines: "window", spaces: "window", agents: "window", panes: "window", terminals: "window",
  setAgentOrder: "window", focused: "window", layout: "window", layouts: "window", placement: "window",
  window: "window", setWindowTitle: "window", setBadge: "window",
  theme: "window", themes: "window", fonts: "window", settings: "window", keys: "window",
  openOverlay: "window", closeOverlay: "window", notify: "window",
  props: "window", shared: "window", setShared: "window",
  // The desktop's own: language servers, native views, system pickers, its updates and feedback.
  lspStart: "desktop", lspRequest: "desktop", lspNotify: "desktop", lspNextMessage: "desktop",
  lspRelease: "desktop", lspSessions: "desktop",
  pickFolder: "desktop", pickFile: "desktop",
  updates: "desktop", presentUpdateNotes: "desktop", feedbackIssue: "desktop",
  nativeView: "desktop", nativeViewCapabilities: "desktop", nativeViewCall: "desktop", nextNativeViewEvent: "desktop",
};

/** The functions (and components) herdr.d.ts declares, in its order. */
export const declared = (dts: string): string[] =>
  [...dts.matchAll(/^export (?:function|const) (\w+)/gm)].map((m) => m[1]!);

/** One file's direct `herdr` calls (`fireflies` is the same module): named value imports, and `NS.name` or
 *  `"name" in NS` for a namespace import. Type-only imports call nothing. */
export const herdrCalls = (source: string, functions: ReadonlySet<string>): Set<string> => {
  const found = new Set<string>();
  for (const m of source.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*["'](?:herdr|fireflies)["']/g)) {
    if (m[1]) continue;
    for (const spec of m[2]!.split(",")) {
      const name = spec.trim().split(/\s+as\s+/)[0]!.trim();
      if (name && !name.startsWith("type ") && functions.has(name)) found.add(name);
    }
  }
  for (const m of source.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s*["'](?:herdr|fireflies)["']/g)) {
    const ns = m[1]!;
    for (const use of source.matchAll(new RegExp(`\\b${ns}\\??\\.(\\w+)|["'](\\w+)["']\\s+in\\s+${ns}\\b`, "g"))) {
      const name = use[1] ?? use[2]!;
      if (functions.has(name)) found.add(name);
    }
  }
  return found;
};

/** Functions in the libraries that read the `herdr` namespace handed to them
 *  (`readDevice(herdr)`): name → the functions they reach through that parameter. */
export const forwarders = (files: string[], functions: ReadonlySet<string>): Map<string, Set<string>> => {
  const index = new Map<string, Set<string>>();
  for (const file of files) {
    const source = code(readFileSync(file, "utf8"));
    const heads = /(?:function\s+(\w+)\s*(?:<[^>]*>)?\s*\(\s*(\w+)|const\s+(\w+)\s*=\s*(?:<[^>]*>)?\s*\(\s*(\w+))/g;
    for (const m of source.matchAll(heads)) {
      const name = (m[1] ?? m[3])!;
      const param = (m[2] ?? m[4])!;
      const rest = source.slice(m.index);
      const end = rest.search(/\n(?:export |function |const )/);
      const body = end > 0 ? rest.slice(0, end) : rest;
      const calls = herdrCalls(`import * as ${param} from "herdr";\n${body}`, functions);
      if (calls.size > 0) index.set(name, new Set([...(index.get(name) ?? []), ...calls]));
    }
  }
  return index;
};

/** What a file reaches by handing its `herdr` namespace to one of `index`'s functions. */
export const forwardedCalls = (source: string, index: ReadonlyMap<string, Set<string>>): Set<string> => {
  const found = new Set<string>();
  for (const m of source.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s*["'](?:herdr|fireflies)["']/g)) {
    for (const call of source.matchAll(new RegExp(`\\b(\\w+)\\(\\s*${m[1]}\\s*[,)]`, "g"))) {
      for (const f of index.get(call[1]!) ?? []) found.add(f);
    }
  }
  return found;
};

/** The names a file imports from a module specifier (value and type imports alike). */
const importsFrom = (source: string, specifier: RegExp): { module: string; names: string[] }[] =>
  [...source.matchAll(new RegExp(`import\\s+(?:type\\s+)?\\{([^}]*)\\}\\s*from\\s*["'](${specifier.source})["']`, "g"))].map((m) => ({
    module: m[2]!,
    names: m[1]!.split(",").map((s) => s.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!.trim()).filter(Boolean),
  }));

/** The `@fireflies/*` libraries a file imports, by package name. */
export const libraryImports = (source: string): Set<string> =>
  new Set([...source.matchAll(/from\s*["']@fireflies\/([\w-]+)/g)].map((m) => m[1]!));

/** The kit's services (`class X extends Context.Service`) and the `herdr`
 *  functions each one's Live layer calls (live.ts `XLive = Layer.succeed(X, …)`). */
export const kitServices = (kitDir: string, functions: ReadonlySet<string>, index: ReadonlyMap<string, Set<string>> = new Map()): Map<string, Set<string>> => {
  const services = new Map<string, Set<string>>();
  for (const file of sources(kitDir)) {
    for (const m of readFileSync(file, "utf8").matchAll(/export class (\w+) extends Context\.Service/g)) services.set(m[1]!, new Set());
  }
  const live = code(readFileSync(join(kitDir, "live.ts"), "utf8"));
  const blocks = live.split(/\n(?=export const )/);
  for (const block of blocks) {
    const m = /^export const (\w+)Live = Layer\.succeed\((\w+)/.exec(block);
    if (!m || !services.has(m[2]!)) continue;
    const withNs = `import * as herdr from "herdr";\n${block}`;
    services.set(m[2]!, new Set([...herdrCalls(withNs, functions), ...forwardedCalls(withNs, index)]));
  }
  return services;
};

/** The services a file names from the kit: those imported from `@fireflies/kit`,
 *  and for `@fireflies/kit/live` the service behind each `XLive` (`Live`: all). */
export const kitUses = (source: string, services: ReadonlyMap<string, unknown>): Set<string> => {
  const used = new Set<string>();
  for (const { module, names } of importsFrom(source, /@fireflies\/kit(?:\/live)?/)) {
    for (const name of names) {
      if (module.endsWith("/live")) {
        if (name === "Live") for (const s of services.keys()) used.add(s);
        else if (name === "toast") used.add("Notify");
        else if (services.has(name.replace(/Live$/, ""))) used.add(name.replace(/Live$/, ""));
      } else if (services.has(name)) used.add(name);
    }
  }
  return used;
};

/** A mod's or library's code: its .ts and .js files, not tests, declarations or node_modules. */
export const sources = (dir: string): string[] =>
  readdirSync(dir).sort().flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sources(path);
    return /\.(ts|js)$/.test(name) && !/\.(d|test)\.ts$/.test(name) ? [path] : [];
  });

export interface Unit {
  name: string;
  direct: Set<string>;
  services: Set<string>;
  libraries: Set<string>;
  /** Every function it reaches: directly, through the kit's services and its libraries'. */
  reaches: Set<string>;
}

export interface Surface {
  functions: string[];
  mods: Unit[];
  libraries: Unit[];
}

/** Source without comments, so an import written in one (a usage example) counts for nothing. */
export const code = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\`\\])\/\/.*$/gm, "$1");

const scan = (name: string, dir: string, functions: ReadonlySet<string>, services: ReadonlyMap<string, unknown>, index: ReadonlyMap<string, Set<string>>, self?: string): Unit => {
  const unit: Unit = { name, direct: new Set(), services: new Set(), libraries: new Set(), reaches: new Set() };
  // The kit offers every service; its Live layers are counted per service.
  if (self === "kit") for (const s of services.keys()) unit.services.add(s);
  for (const file of sources(dir)) {
    const source = code(readFileSync(file, "utf8"));
    // The kit's own live.ts is what its services are made of, counted per service.
    if (self === "kit" && file.endsWith("live.ts")) continue;
    for (const f of herdrCalls(source, functions)) unit.direct.add(f);
    for (const f of forwardedCalls(source, index)) unit.direct.add(f);
    for (const s of kitUses(source, services)) unit.services.add(s);
    for (const lib of libraryImports(source)) if (lib !== "kit" && lib !== self) unit.libraries.add(lib);
  }
  return unit;
};

/** Reads every shipped mod (defaults/mods/*) and library (defaults/lib/@fireflies/*). */
export const surface = (root: string): Surface => {
  const functions = declared(readFileSync(join(root, "defaults/herdr.d.ts"), "utf8"));
  const known = new Set(functions);
  const libDir = join(root, "defaults/lib/@fireflies");
  const index = forwarders(sources(libDir), known);
  const kit = kitServices(join(libDir, "kit"), known, index);
  const modDir = join(root, "defaults/mods");
  const dirs = (dir: string) => readdirSync(dir).sort().filter((n) => statSync(join(dir, n)).isDirectory());
  const libraries = dirs(libDir).map((n) => scan(n, join(libDir, n), known, kit, index, n));
  const mods = dirs(modDir).map((n) => scan(n, join(modDir, n), known, kit, index));
  const byName = new Map(libraries.map((l) => [l.name, l]));
  const reach = (unit: Unit, seen: Set<string>): Set<string> => {
    if (unit.reaches.size > 0 || seen.has(unit.name)) return unit.reaches;
    seen.add(unit.name);
    const all = new Set(unit.direct);
    for (const s of unit.services) for (const f of kit.get(s) ?? []) all.add(f);
    for (const l of unit.libraries) { const lib = byName.get(l); if (lib) for (const f of reach(lib, seen)) all.add(f); }
    unit.reaches = all;
    return all;
  };
  for (const unit of [...libraries, ...mods]) reach(unit, new Set());
  return { functions, mods, libraries };
};

const list = (names: Iterable<string>): string => [...names].sort().map((n) => `\`${n}\``).join(", ") || "—";

/** The markdown the doc holds between its host-surface markers. */
export const render = (s: Surface): string => {
  const rows: string[] = [];
  rows.push("| function | kind | mods that reach it |", "| --- | --- | --- |");
  for (const f of s.functions) {
    const users = s.mods.filter((m) => m.reaches.has(f)).map((m) => m.name);
    rows.push(`| \`${f}\` | ${KINDS[f] ?? "?"} | ${users.length ? `${users.length}: ${users.join(", ")}` : "—"} |`);
  }
  const units = (title: string, us: Unit[]) => {
    rows.push("", `| ${title} | \`herdr\` directly | kit services | libraries | machine and desktop calls it reaches |`, "| --- | --- | --- | --- | --- |");
    for (const u of us) {
      const off = [...u.reaches].filter((f) => KINDS[f] !== "window");
      rows.push(`| ${u.name} | ${list(u.direct)} | ${list(u.services)} | ${list(u.libraries)} | ${list(off)} |`);
    }
  };
  units("mod", s.mods);
  units("library", s.libraries);
  return rows.join("\n");
};

export const DOC = "docs/ios-submodule.md";
const START = "<!-- host-surface:start -->";
const END = "<!-- host-surface:end -->";

/** The doc with its table replaced by `table`. */
export const withTable = (doc: string, table: string): string => {
  const [head, rest] = doc.split(START);
  const tail = rest?.split(END)[1];
  if (head === undefined || tail === undefined) throw new Error(`${DOC} lacks the ${START} … ${END} markers`);
  return `${head}${START}\n${table}\n${END}${tail}`;
};

if (import.meta.main) {
  const root = join(import.meta.dir, "..");
  const path = join(root, DOC);
  writeFileSync(path, withTable(readFileSync(path, "utf8"), render(surface(root))));
  console.log(`wrote the host surface into ${DOC}`);
}
