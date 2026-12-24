// "fireflies" (defaults/lib/fireflies): the app's module for mods under the app's own name.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copier } from "./mod-source.ts";

test("a mod importing \"fireflies\" gets core(), and the rest of the \"herdr\" module", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fireflies-module-"));
  writeFileSync(join(dir, "main.ts"), 'import * as fireflies from "fireflies";\nimport { home } from "fireflies";\nexport const seen = [fireflies.core().command, home()];\n');
  const copy = copier("fireflies-module-copy-", { herdr: { core: () => ({ command: "ffc", name: "fireflies-core", env: "FF_", path: "/bin/ffc" }), home: () => "/home/x" } });
  copy.write(join(dir, "main.ts"), join(copy.dir, "main.ts"));
  copy.standins();
  expect((await import(join(copy.dir, "main.ts"))).seen).toEqual(["ffc", "/home/x"]);
  // By name from node_modules too, as tsc, oxlint and a test without the copier find it.
  expect(Bun.resolveSync("fireflies", import.meta.dir)).toBe(join(import.meta.dir, "../defaults/lib/fireflies/index.ts"));
  for (const d of [dir, copy.dir]) rmSync(d, { recursive: true });
});
