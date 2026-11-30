// The editor on a phone (docs/touch-mods.md, the editor's row): drawn from
// the same pane (its tabs, text, find, problems, card and commands) at
// 393x852 with the phone test layer, in both looks; and the desktop's draw
// unchanged (every state editor-look knows, in both looks, recorded before
// the phone layout existed; their hashes in scripts/editor-touch.desktop.json).
// Elements record what they're asked to draw; herdr and the pane's services
// are editor-host.ts' stand-ins with the device the test says.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.
//
// ET_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.
import { test, expect, mock, beforeEach, afterEach } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Effect } from "effect";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, deviceTest } from "@fireflies/kit/testing";
import { Element, drawBase, drawGlobals, drawKit, drawnStates, editorHerdr, editorServices, hostContext, newHost, paneOpener, seedHost, settle, shape } from "./editor-host.ts";
import { layouts } from "./draw-record.ts";

// A theme whose every color is its own (the tones the mod picks are seen).
const tone = (k: string) => `#${createHash("md5").update(k).digest("hex").slice(0, 6)}`;
const theme: any = new Proxy({}, { get: (_t, k: string) => (k === "name" ? "test" : tone(k)) });

const dev = deviceTest(DESKTOP);
const host = newHost();
mock.module("herdr", () => ({ ...editorHerdr(host, theme), device: () => dev.device() }));
mock.module("gpui-kit", drawKit);
mock.module("gpui-base", drawBase);
drawGlobals();

const { default: EditorPane } = await import("../defaults/mods/editor/main.ts");
const { runtime: editorRuntime, useServices } = await import("../defaults/mods/editor/fx.ts");
useServices(editorServices(host, await import("../defaults/mods/editor/lsp.ts")).layer);
const run = <A, E>(e: Effect.Effect<A, E, any>): Promise<A> => editorRuntime.managed().runPromise(e);
const { cx: hostCx, drain, reset, advance } = hostContext({ new: (C: unknown, props: unknown) => ({ C, props, set_props() {} }) });
const cx = (): any => hostCx;

let looks = 0;
/** Draws from here on in `name`'s look on `d` (a new layout name: the look library reads it again). */
const use = (name: "nocturne" | "main", d: DeviceInfo = DESKTOP) => { host.layout = layouts[name]; looks += 1; host.shared.layout = `${name}-${looks}`; dev.set(d); };

const open: any[] = [];
afterEach(() => run(Effect.gen(function* () {
  for (const p of open.splice(0)) p.close();
  yield* settle;
})));
beforeEach(() => {
  seedHost(host);
  reset();
  dev.set(DESKTOP);
});

const deps = { EditorPane, host, cx, drain, open };
const STATES = drawnStates(deps);
const pane = paneOpener(deps);

// ---- the desktop, pinned

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** Every state drawn in `look` on the desktop: "look:name" -> its tree as text. */
const drawDesktop = (look: "nocturne" | "main") => Effect.gen(function* () {
  const out: Record<string, string> = {};
  for (const name of Object.keys(STATES)) {
    seedHost(host);
    reset();
    use(look);
    yield* settle;
    const p = yield* STATES[name]!();
    // The rendered view measures on its first draw: draw twice, keep the second.
    p.render(cx());
    out[`${look}:${name}`] = JSON.stringify(shape(p.render(cx())));
    for (const q of open.splice(0)) q.close();
    yield* settle;
  }
  return out;
});

const RECORDED = `${import.meta.dir}/editor-touch.desktop.json`;

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", () => run(Effect.gen(function* () {
  const now = { ...(yield* drawDesktop("nocturne")), ...(yield* drawDesktop("main")) };
  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));
  if (process.env.ET_RECORD !== undefined) {
    writeFileSync(process.env.ET_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.ET_RECORD}.hashes`, JSON.stringify(hashes, null, 1));
    return;
  }
  const before: Record<string, string> = JSON.parse(readFileSync(RECORDED, "utf8"));
  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
})), 60_000);
