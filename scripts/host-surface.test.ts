import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DOC, KINDS, code, declared, forwardedCalls, herdrCalls, kitUses, render, surface, withTable } from "./host-surface.ts";

const root = join(import.meta.dir, "..");
const dts = readFileSync(join(root, "defaults/herdr.d.ts"), "utf8");
const functions = new Set(declared(dts));

describe("the host surface", () => {
  test("every function herdr.d.ts declares has a kind, and every kind is a declared function", () => {
    expect(declared(dts).filter((f) => KINDS[f] === undefined)).toEqual([]);
    expect(Object.keys(KINDS).filter((f) => !functions.has(f))).toEqual([]);
    expect(KINDS.device).toBe("window");
    expect(KINDS.exec).toBe("machine");
    expect(KINDS.lspStart).toBe("desktop");
  });

  test(`${DOC} holds the current table (else: bun scripts/host-surface.ts)`, () => {
    const doc = readFileSync(join(root, DOC), "utf8");
    expect(doc).toBe(withTable(doc, render(surface(root))));
  });

  test("counts named and namespace calls, not types, aliases by their herdr name", () => {
    const source = [
      'import { exec, window as appWindow, type Theme } from "herdr";',
      'import type { settings } from "herdr";',
      'import * as h from "herdr";',
      'h.panes(); const ok = "device" in h; h?.notify({});',
      "h.nope();",
    ].join("\n");
    expect([...herdrCalls(source, functions)].sort()).toEqual(["device", "exec", "notify", "panes", "window"]);
  });

  test("the same module by its other name, fireflies, counts too", () => {
    const source = 'import * as fireflies from "fireflies";\nimport { exec } from "fireflies";\nfireflies.core(); readDevice(fireflies);';
    expect([...herdrCalls(source, functions)].sort()).toEqual(["core", "exec"]);
    expect([...forwardedCalls(source, new Map([["readDevice", new Set(["device"])]]))]).toEqual(["device"]);
  });

  test("an import written in a comment counts for nothing", () => {
    const source = code('// import { exec } from "herdr";\n/* import * as h from "herdr"; h.panes() */\nconst url = "https://example.org";');
    expect(herdrCalls(source, functions).size).toBe(0);
    expect(source).toContain("https://example.org");
  });

  test("the namespace handed to a library function counts what that function reads of it", () => {
    const index = new Map([["readDevice", new Set(["device"])]]);
    expect([...forwardedCalls('import * as herdr from "herdr";\nconst d = readDevice(herdr);', index)]).toEqual(["device"]);
    expect(forwardedCalls('import * as herdr from "herdr";\nconst d = readDevice(other);', index).size).toBe(0);
  });

  test("the kit's Device service reaches herdr.device through readDevice", () => {
    const s = surface(root);
    const kit = s.libraries.find((l) => l.name === "kit")!;
    expect(kit.services.has("Device")).toBe(true);
    expect(kit.reaches.has("device")).toBe(true);
  });

  test("kit services: named ones, a Live layer's service, Live for all, toast for Notify", () => {
    const services = new Map([["Exec", 0], ["Files", 0], ["Notify", 0], ["Shared", 0]]);
    expect([...kitUses('import type { Exec, ModRuntime } from "@fireflies/kit";', services)]).toEqual(["Exec"]);
    expect([...kitUses('import { FilesLive, toast } from "@fireflies/kit/live";', services)].sort()).toEqual(["Files", "Notify"]);
    expect([...kitUses('import { Live } from "@fireflies/kit/live";', services)].sort()).toEqual(["Exec", "Files", "Notify", "Shared"]);
  });

  test("a mod reaches what its kit services and libraries call", () => {
    const s = surface(root);
    const git = s.mods.find((m) => m.name === "git")!;
    expect(git.services.has("Exec")).toBe(true);
    expect(git.reaches.has("exec")).toBe(true);
    expect(git.reaches.has("readTextFile")).toBe(true);
    const preview = s.mods.find((m) => m.name === "preview")!;
    expect(preview.libraries.has("viewer")).toBe(true);
    expect(preview.reaches.has("nativeView")).toBe(true);
  });
});
