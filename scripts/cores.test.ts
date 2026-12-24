// The mods, their scripts and the tools beside them on either core, herdr-core
// (hc) or fireflies-core (ffc): what has no test file of its own, and a scan
// that no mod says or runs one core's words where the other may be in use.
// Its own process: dialog-stubs.ts stands in for herdr and gpui.
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Glob } from "bun";
import { Effect, Layer } from "effect";
import { cx, state, texts } from "./dialog-stubs.ts";
import { CORES } from "./cores.ts";
import { code } from "./host-surface.ts";

const { hcOk } = await import("@fireflies/kit");
const { HcLive } = await import("@fireflies/kit/live");
const { hcTest } = await import("@fireflies/kit/testing");
const { answer } = await import("../defaults/mods/notifications/drive.ts");
const { describe: describeClaude } = await import("../defaults/mods/notifications/request.ts");
const { default: Win98 } = await import("../defaults/mods/win98/dialog.js");

const root = join(import.meta.dir, "..");

test("a failed run of the core is named by the command of the core in use", async () => {
  for (const core of CORES) {
    state.core = core;
    // dialog-stubs' hc exits 1 without a word.
    const failed = await Effect.runPromise(Effect.flip(Effect.provide(hcOk(["read", "t9"]), HcLive)));
    expect(failed.message).toBe(`${core.command} read exited 1`);
  }
});

test("an answer whose keys the core refuses without a word says which command failed", async () => {
  const screen = readFileSync(join(root, "scripts/fixtures/notifications/perm-bash.txt"), "utf8");
  const request: any = describeClaude(screen, null);

  for (const { command } of CORES) {
    const core = hcTest((args) => ({ code: args[0] === "read" ? 0 : 1, stdout: args[0] === "read" ? screen : "", stderr: "" }), command);
    const got = await Effect.runPromise(Effect.provide(answer({ app: "claude", address: "t1" } as any, { type: "permission", request, option: 1 } as any), Layer.mergeAll(core.layer)));
    expect(got).toEqual({ ok: false, reason: `The keys didn't go through: ${command} keys failed` });
  }
});

test("About Fireflies 98 names the core", () => {
  for (const core of CORES) {
    state.core = core;
    const d: any = new Win98();
    d.init({ kind: "about" }, cx());
    d.frame = (_u: unknown, _title: string, body: unknown) => body; // its title bar paints a gradient the stubs lack
    expect(texts(d.render(cx()))).toContain(`${core.name}:  1.0`);
  }
});

test("scripts/sandbox: core commands go through the app as fireflies core, on a session of its own under both cores", () => {
  const dir = mkdtempSync(join(tmpdir(), "cores-sandbox-"));
  const run = (bin: string, ...args: string[]) => Bun.spawnSync(["bash", join(root, "scripts/sandbox"), ...args], {
    env: { PATH: process.env["PATH"], HERDR_APP_SANDBOX: "cores-test", HERDR_APP_BIN: bin, HC_TERMINAL_ID: "t1", FF_TERMINAL_ID: "t2", FF_SOCKET: "/x" },
  });
  try {
    const app = join(dir, "app");
    writeFileSync(app, '#!/bin/sh\necho "$*|$HC_SESSION|$FF_SESSION|${HC_TERMINAL_ID-none}|${FF_TERMINAL_ID-none}|${FF_SOCKET-none}"\n');
    chmodSync(app, 0o755);
    for (const word of ["core", "hc"]) {
      expect(run(app, word, "ls", "--json").stdout.toString()).toBe("core ls --json|herdr-app-cores-test|herdr-app-cores-test|none|none|none\n");
    }
    // The name decides that `core` is the core's (src/cli.rs combined): bash says what it was called as.
    expect(run("/bin/bash", "core").stderr.toString()).toStartWith("fireflies: core:");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Where one core's name is right: [file, what is left out of the scan].
const RIGHT: [string, RegExp][] = [
  // herdr-core's app bundle, chosen by core().name.
  ["mods/scripts/nix.ts", /const appManagement = [\s\S]*?\n};/],
  ["mods/nocturne/scripts.ts", /const appManagement = [\s\S]*?\n};/],
  // The process list shows both cores by their own names.
  ["mods/procs/logic.ts", /if \(p\.name === "herdr-core".*/],
  // A decode error's source, never shown (the list is asked again).
  ["mods/nocturne/screens.ts", /"hc machine ls"/],
  // The old error kind, beside core().command's.
  ["mods/machine-add/main.js", /"hc_missing"/],
];

test("no shipped mod or its script names one core where the other may run", () => {
  const found: string[] = [];
  const right = new Map(RIGHT);
  const files = ["{mods,frame}/**/*.{js,ts}", "mods/**/bin/*"].flatMap((g) => [...new Glob(g).scanSync(join(root, "defaults"))]);
  expect(files).toEqual(expect.arrayContaining(["mods/spaces/main.js", "frame/settings/main.js", "mods/orchestra/bin/orchestra"]));
  for (const file of files) {
    if (/\/(art|img)\//.test(file)) continue;
    const text = readFileSync(join(root, "defaults", file), "utf8");
    const own = right.get(file);
    if (own) expect([file, own.test(text)]).toEqual([file, true]);
    const said = (/\.(js|ts)$/.test(file) ? code(text) : text.replace(/^\s*#.*$/gm, "")).replace(own ?? /$^/, "");
    // A name, a variable, a message tag, or a command in words ("hc ls", `hc ${x}`).
    for (const m of said.matchAll(/herdr-core|Herdr Core|<hc |["'`\s]hc (?:[a-z]+\b|\$\{)|command -v hc|HC_[A-Z_]+/g)) {
      const line = said.slice(said.lastIndexOf("\n", m.index) + 1).split("\n")[0]!.trim();
      if (/FF_TERMINAL_ID/.test(line)) continue;
      found.push(`${file}: ${line.slice(0, 120)}`);
    }
  }
  expect(found).toEqual([]);
});
