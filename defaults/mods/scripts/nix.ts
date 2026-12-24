// Nix flakes for the script runner. A folder with flake.nix gets
// `nix flake check` and `nix flake update` at once (detect.ts); its outputs
// come from `nix flake show --json` (FLAKE_SHOW), which the deck runs in the
// background and caches, so the picker never waits on an evaluation:
//
//   flake.nix     packages (nix build .#x), apps (nix run .#x), devShells
//                 (nix develop .#x), checks (nix build .#checks.<system>.x)
//   nix-darwin    darwinConfigurations (on a Mac): build, switch
//   nixos         nixosConfigurations (on Linux): build, switch
//   home-manager  homeConfigurations: build, switch
//
// This machine's configuration (its LocalHostName / hostname; user@host or
// user for home-manager) comes first, marked. A switch that needs root is
// `admin: "sudo"`: it builds as the person, then activates through sudo in
// the run's own terminal (switchPlan), with a prompt the tab strip knows
// (SUDO_PROMPT): ../nocturne/prompt.ts shows that line in a small window to
// type the password into. Builds stay unprivileged.
//
// Both shapes of `nix flake show --json` are read: the classic one
// ({ packages: { <system>: { x: { type } } } }) and the inventory one newer
// Nix prints ({ inventory: { packages: { output: { children } } }, version: 2 }).

import { Array as Arr, Option, Order, Record as Rec, Schema, String as Str } from "effect";
import type { Script } from "./detect.ts";

export const FLAKE_SHOW = ["flake", "show", "--json", "--no-write-lock-file"];

/** Any JSON object: its fields are data (systems, packages, names). */
export const JsonObjectSchema = Schema.Record(Schema.String, Schema.Json);

export type JsonObject = typeof JsonObjectSchema.Type;

const isObject = Schema.is(JsonObjectSchema);

/** A script's id: its group and name. It goes on its terminal as a label, so
 *  it's plain text; ids from before kept a NUL between them (oldId). */
export const scriptId = (group: string, name: string) => `${group}#${name}`;

export const oldId = (id: string) => Str.replaceAll("\x00", "#")(id);

/** A password prompt the person cancels (ctrl-c) makes the run exit with this; it reads "cancelled". */
export const CANCELLED = 130;

/** Shell-quotes one word: 'it''s' style, so nothing in it is ever code. */
export const sq = (s: string) => `'${Str.replaceAll("'", `'\\''`)(s)}'`;

const q = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : sq(s));

/** Who and where the folder is (detect.ts's probe): this host's name, the user, `uname -s`, `uname -m`. */
export interface Sys {
  readonly host: string | null;
  readonly user: string | null;
  readonly os: string | null;
  readonly arch: string | null;
}

/** Nothing known about the machine (no probe yet). */
export const NO_SYS: Sys = { host: null, user: null, os: null, arch: null };

const CPUS: ReadonlyMap<string, string> = new Map([
  ["arm64", "aarch64"], ["aarch64", "aarch64"], ["x86_64", "x86_64"], ["amd64", "x86_64"], ["i686", "i686"], ["armv7l", "armv7l"], ["riscv64", "riscv64"],
]);

const KERNELS: ReadonlyMap<string, string> = new Map([["darwin", "darwin"], ["linux", "linux"]]);

const lower = (s: string | null) => Str.toLowerCase(s ?? "");

/** Nix's system name for `uname -s` / `uname -m`: aarch64-darwin, x86_64-linux, … */
export function nixSystem(os: string | null, arch: string | null) {
  const cpu = CPUS.get(lower(arch));
  const kernel = KERNELS.get(lower(os));

  return cpu !== undefined && kernel !== undefined ? `${cpu}-${kernel}` : null;
}

/** An output (a package, an app, a configuration): what nix calls it, if it says. */
export interface FlakeLeaf {
  readonly leaf: true;
  readonly what: string | null;
}

/** A flake's outputs as a plain tree: each name a subtree or a leaf. */
export type FlakeNode = FlakeLeaf | FlakeTree;

export type FlakeTree = ReadonlyMap<string, FlakeNode>;

const leaf = (what: string | null): FlakeLeaf => ({ leaf: true, what });

// The classic shape: { packages: { <system>: { x: { type } } } }.
const isTyped = Schema.is(Schema.Struct({ type: Schema.String }));

// The inventory one: { inventory: { packages: { output: { children } } }, version: 2 }.
const isInventory = Schema.is(Schema.Struct({ inventory: JsonObjectSchema }));

const isOutput = Schema.is(Schema.Struct({ output: JsonObjectSchema }));

const isParent = Schema.is(Schema.Struct({ children: JsonObjectSchema }));

const isWhat = Schema.is(Schema.Struct({ what: Schema.String }));

/** Each field of `o` as a node, by `f`. */
const tree = (o: JsonObject, f: (node: Schema.Json) => FlakeNode): FlakeTree => new Map(Arr.map(Rec.toEntries(o), ([name, node]) => [name, f(node)] as const));

/** One classic node: a leaf has a `type`, another object is a subtree, anything else a leaf. */
function classic(node: Schema.Json): FlakeNode {
  if (!isObject(node)) return leaf(null);

  if (isTyped(node)) return leaf(node.type);

  return tree(node, classic);
}

/** One inventory node: its `children` a subtree, else a leaf (`what` it is). */
function inventory(node: Schema.Json): FlakeNode {
  if (isParent(node)) return tree(node.children, inventory);

  return leaf(isWhat(node) ? node.what : null);
}

/** The flake's outputs (`nix flake show --json`, either shape) as plain trees: output → name → subtree | leaf. */
export function flakeOutputs(json: JsonObject): FlakeTree {
  if (isInventory(json)) return tree(json.inventory, (o) => (isOutput(o) ? inventory(o.output) : new Map()));

  return tree(json, classic);
}

/** The node under `name`, when `node` is a subtree that has one. */
const under = (node: FlakeNode | undefined, name: string | null): FlakeNode | undefined =>
  node === undefined || name === null || "leaf" in node ? undefined : node.get(name);

/** The names of a subtree's leaves (none for a leaf or nothing). */
const names = (node: FlakeNode | undefined): readonly string[] => (node === undefined || "leaf" in node ? [] : Arr.flatMap(Arr.fromIterable(node), ([k, v]) => ("leaf" in v ? [k] : [])));

const ref = (attr: string) => q(`.#${attr}`);

/** A script nix.ts makes, before its runner and id. */
type Unnamed = Omit<Script, "runner" | "id">;

/** One output's scripts, `make` for each of its leaves. */
const each = (node: FlakeNode | undefined, make: (n: string) => Unnamed): readonly Unnamed[] => Arr.map(names(node), make);

/** A kind of system configuration: its output, group, tool, whether its switch needs root, home-manager's naming. */
interface Systems {
  readonly output: string;
  readonly group: string;
  readonly tool: string;
  readonly admin: "sudo" | null;
  readonly home: boolean;
}

/** Whether configuration `n` is this machine's (its host; user@host or user for home-manager). */
const isHere = (sys: Sys, n: string, home: boolean) => sys.host !== null && sys.host !== "" && (home ? n === `${sys.user ?? ""}@${sys.host}` || n === sys.user : n === sys.host);

/** Each configuration's switch and build, this machine's first, marked. */
function systems(out: FlakeTree, sys: Sys, s: Systems): readonly Unnamed[] {
  const here = (n: string) => isHere(sys, n, s.home);
  const all = Arr.sort(names(out.get(s.output)), Order.mapInput(Order.Boolean, (n: string) => !here(n)));

  return Arr.flatMap(all, (n) => {
    // A switch builds as the person first, then only activates with root (switchPlan).
    const plain = { group: s.group, name: `switch ${n}`, cmd: `${s.tool} switch --flake ${ref(n)}` };
    const sw: Unnamed = s.admin === null ? plain : { ...plain, admin: s.admin, plan: `${s.tool}:${n}` };
    const build: Unnamed = { group: s.group, name: `build ${n}`, cmd: `${s.tool} build --flake ${ref(n)}` };

    return here(n) ? [{ ...sw, here: true }, { ...build, here: true }] : [sw, build];
  });
}

/** The flake's scripts (see the top). `sys`: { host, user, os, arch } from the probe. */
export function nixScripts(json: JsonObject, sys: Sys = NO_SYS): Script[] {
  const out = flakeOutputs(json);
  const system = nixSystem(sys.os, sys.arch);
  const g = "flake.nix";
  const per = (o: string) => under(out.get(o), system);
  const verb = (word: string, tool: string) => (n: string): Unnamed => ({ group: g, name: n === "default" ? word : `${word} ${n}`, cmd: n === "default" ? tool : `${tool} ${ref(n)}` });

  const list: readonly Unnamed[] = [
    ...each(per("packages"), verb("build", "nix build")),
    ...each(per("apps"), verb("run", "nix run")),
    ...each(per("devShells"), verb("develop", "nix develop")),
    ...each(per("checks"), (n) => ({ group: g, name: `check ${n}`, cmd: `nix build ${ref(`checks.${system ?? ""}.${n}`)}` })),
    ...(lower(sys.os) === "darwin" ? systems(out, sys, { output: "darwinConfigurations", group: "nix-darwin", tool: "darwin-rebuild", admin: "sudo", home: false }) : []),
    ...(lower(sys.os) === "linux" ? systems(out, sys, { output: "nixosConfigurations", group: "nixos", tool: "nixos-rebuild", admin: "sudo", home: false }) : []),
    ...systems(out, sys, { output: "homeConfigurations", group: "home-manager", tool: "home-manager", admin: null, home: true }),
  ];

  return Arr.map(list, (s) => ({ runner: "nix", ...s, id: scriptId(s.group, s.name) }));
}

/** What every flake can do, before (or without) an evaluation. */
export function nixStatic(): Script[] {
  const both: Omit<Script, "id">[] = [
    { runner: "nix", group: "flake.nix", name: "flake check", cmd: "nix flake check" },
    { runner: "nix", group: "flake.nix", name: "flake update", cmd: "nix flake update" },
  ];

  return Arr.map(both, (s) => ({ ...s, id: scriptId(s.group, s.name) }));
}

/** sudo's prompt in a switch's terminal: the tab strip watches for it
 *  (../nocturne/prompt.ts keeps a copy) to show it in a small window. */
export const SUDO_PROMPT = "password to activate (sudo): ";

const NIX = `nix --extra-experimental-features ${sq("nix-command flakes")}`;
const PROFILE = "/nix/var/nix/profiles/system";

/** What root does with a built nix-darwin system ($1; $2 the person), as
 *  darwin-rebuild switch does after its build: point the system profile at
 *  it, run the legacy activate-user as the person (unless it says it's
 *  deprecated), activate. */
export const DARWIN_ACTIVATE = `nix-env -p ${PROFILE} --set "$1" && if [ -x "$1/activate-user" ] && ! grep -q '^# nix-darwin: deprecated$' "$1/activate-user"; then sudo --user="$2" --set-home -- "$1/activate-user"; fi && "$1/activate"`;

/** The same for NixOS, as nixos-rebuild switch does: the profile, then switch-to-configuration. */
export const NIXOS_ACTIVATE = `nix-env -p ${PROFILE} --set "$1" && "$1/bin/switch-to-configuration" switch`;

/** Runs `script` as root through sudo in this terminal, the built system
 *  ($ARG) and the person as its arguments, never spliced in. It exits with
 *  the script's code (sudo's own, 1, after three wrong passwords); ctrl-c,
 *  at the prompt or later, ends it as CANCELLED. sudo reads the password
 *  from the terminal itself: nothing else ever sees it. */
export function activateStep(script: string) {
  return Arr.join([
    `trap 'echo; echo cancelled; exit ${CANCELLED}' INT`,
    `sudo -p ${sq(SUDO_PROMPT)} -- sh -c ${sq(script)} _ "$ARG" "$(id -un)"`,
  ], "; ");
}

/** One attribute name in a nix attribute path: bare when plain, else in
 *  double quotes ("my.host" stays one name, not two). */
export const attrName = (n: string) => (/^[A-Za-z_][\w'-]*$/.test(n) ? n : `"${Str.replace(/["\\$]/g, "\\$&")(n)}"`);

/** Builds `attr` of the flake here as the person (its log streams to the
 *  terminal) and leaves the store path in $ARG; a failed build ends the run
 *  with the build's code, before anything asks for a password. */
export function buildStep(attr: string) {
  return Arr.join([
    `echo "building the system configuration..."`,
    `ARG=$(${NIX} build --no-link --print-out-paths -- ${ref(attr)}) || exit $?`,
    `ARG=$(printf '%s\\n' "$ARG" | tail -n 1)`,
    `[ -d "$ARG" ] || { echo "the build gave no system to activate"; exit 1; }`,
    `echo "built $ARG"`,
  ], "; ");
}

/** A switch, in two steps: build as the person (evaluating a flake the
 *  person owns: as root, git refuses another user's repository), then
 *  activate the result as root through sudo in the same terminal. That
 *  terminal is in the person's desktop session, so macOS credits Fireflies
 *  Core's permissions (App Management) to nix-darwin's activation.
 *  `plan`: "darwin-rebuild:<name>" or "nixos-rebuild:<name>". */
export function switchPlan(plan: string) {
  const at = Option.getOrElse(Str.indexOf(":")(plan), () => -1);
  const tool = Str.slice(0, at)(plan);
  const name = Str.slice(at + 1)(plan);

  if (tool === "darwin-rebuild") return `${buildStep(`darwinConfigurations.${attrName(name)}.system`)}; ${activateStep(DARWIN_ACTIVATE)}`;

  if (tool === "nixos-rebuild") return `${buildStep(`nixosConfigurations.${attrName(name)}.config.system.build.toplevel`)}; ${activateStep(NIXOS_ACTIVATE)}`;

  return null;
}

/** The line a script runs as: its command; a switch's two steps; or with sudo
 *  in front ("osascript", from runs before, is sudo too). */
export function shellLine(cmd: string, admin?: string | null, plan?: string | null) {
  const asRoot = admin !== undefined && admin !== null && admin !== "";
  const planned = asRoot && plan !== undefined && plan !== null && plan !== "" ? switchPlan(plan) : null;

  if (planned !== null) return planned;

  return asRoot ? `sudo ${cmd}` : cmd;
}

// nix-darwin's activation touches /Applications/Nix Apps/*.app to check it
// may update them, which macOS allows only with App Management for whoever
// owns the process: for a run, the core (it holds terminals, not the
// app). Activated through sudo in the run's terminal, that's credited; if it
// still fails, the permission is off or stale (an updated core is a new
// binary to macOS). ../nocturne/scripts.ts keeps a copy for the failure toast.
export const APP_MANAGEMENT = "permission denied when trying to update apps";

/** What that failure says and opens, for the core in use (`fireflies.core()`). */
export const appManagement = (core: { readonly name: string }) => {
  // herdr-core is an app bundle; fireflies-core has none yet, so its binary is what macOS lists.
  const bundled = core.name === "herdr-core";
  const who = bundled ? "Herdr Core" : core.name;
  const place = bundled ? '"$HOME/.local/share/herdr-core/active/Herdr Core.app"' : `"$(command -v ${core.name} || echo "$HOME/.local/bin/${core.name}")"`;

  return {
    who,
    hint: `${who} needs App Management (System Settings > Privacy & Security). If it is already on, remove it and add it again`,
    // Opens the setting and shows the core in Finder, to drag into its list.
    open: `open 'x-apple.systempreferences:com.apple.preference.security?Privacy_AppBundles'; open -R ${place}`,
  } as const;
};

/** A nix-darwin switch that failed because the core lacks App Management. */
export const needsAppManagement = (r: { readonly plan: string | null }, text: string | null) =>
  Str.startsWith("darwin-rebuild:")(r.plan ?? "") && Str.includes(APP_MANAGEMENT)(text ?? "");
