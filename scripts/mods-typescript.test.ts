// The TypeScript mods' boundary parsing (docs/mods-typescript.md): every mod
// is on the Effect kit now and decodes with Schema through @fireflies/kit;
// guard.ts, once a copy in every mod, is gone, and none may come back.
import { test, expect } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const MODS = `${import.meta.dir}/../defaults/mods`;
const mods = readdirSync(MODS).filter((m) => !m.startsWith("."));
const sources = (m: string) => readdirSync(`${MODS}/${m}`).filter((f) => /\.(js|ts)$/.test(f) && !f.endsWith(".d.ts"));
const imports = (m: string, file: string) => sources(m).some((f) => readFileSync(`${MODS}/${m}/${f}`, "utf8").includes(`from "./${file}"`));

test("no mod carries guard.ts: what a mod decodes goes through Schema (@fireflies/kit)", () => {
  expect(mods.filter((m) => existsSync(`${MODS}/${m}/guard.ts`))).toEqual([]);
  expect(mods.filter((m) => imports(m, "guard.ts"))).toEqual([]);
});

test("no mod keeps a hand-written .d.ts for a shared file: the shared files are TypeScript", () => {
  expect(mods.flatMap((m) => readdirSync(`${MODS}/${m}`).filter((f) => f.endsWith(".d.ts") && f !== "gpui-kit.d.ts").map((f) => `${m}/${f}`))).toEqual([]);
});
