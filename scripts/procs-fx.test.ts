// The process deck on its runtime (defaults/mods/procs, docs/effect-mods.md):
// what can't run is said, not swallowed: a probe that can't run in the list,
// a kill that can't run and a folder lsof can't read in the foot; close ends
// every run of the copy. herdr and the deck's services are procs-host.ts'
// stand-in (mock.module is process-wide: this file runs alone).

import { beforeEach, expect, test } from "bun:test";
import { Effect } from "effect";
import { context, newHost, procsServices, resetHost, standIn, texts, tree, until } from "./procs-host.ts";

const host = newHost();

standIn(host);

const deck: typeof import("../defaults/mods/procs/main.ts") = require("../defaults/mods/procs/main.ts");

const key = (k: string) => ({ key: k, key_char: k.length === 1 ? k : null, keystroke: k, modifiers: { shift: false, control: false, alt: false, platform: false, function: false } }) as any;

beforeEach(() => {
  resetHost(host);
  for (const p of [50112, 50118, 50121, 52214, 52391, 41872]) host.alive.add(p);
});

/** A deck over the tab, its first reading in (or failed). */
const open = () => Effect.gen(function* () {
  host.props = { overlay: "w1", tab: "procs" };
  deck.useServices(procsServices(host).layer);

  const ctx = context(host);
  const d = new deck.default();

  d.init(undefined, ctx.cx);
  yield* until(() => d.snap !== null || d.failed !== null);

  return { d, ...ctx };
});

/** The cursor onto a process's row. */
const onProcess = (d: InstanceType<typeof deck.default>, pid: number) => {
  const items = d.list();

  d.cur.procs = { key: `p:${pid}`, at: items.findIndex((x) => x.key === `p:${pid}`) };
};

test("a probe that can't run is said in the list, with its reason", () => Effect.runPromise(Effect.gen(function* () {
  host.refuse.add("sh");

  const { d } = yield* open();

  expect(d.failed).toBe("sh: not found");
  expect(texts(JSON.parse(JSON.stringify(tree(d.render()))))).toEqual(expect.arrayContaining(["Couldn't read the processes", "sh: not found"]));
})));

test("a kill that can't run is said in the foot, and the question goes", () => Effect.runPromise(Effect.gen(function* () {
  const { d, cx } = yield* open();

  host.refuse.add("kill");
  onProcess(d, 50118);
  d.onKey(key("x"), cx);
  expect(d.ask?.phase).toBe("ask");
  d.onKey(key("enter"), cx);
  yield* until(() => d.ask === null);
  expect(d.note?.text).toMatch(/^couldn't end .+: kill: not found$/);
})));

test("a folder lsof can't read is said in the foot with its reason", () => Effect.runPromise(Effect.gen(function* () {
  const { d, cx } = yield* open();

  host.refuse.add("lsof");
  onProcess(d, 50118);
  d.onKey(key("f"), cx);
  yield* until(() => d.note !== null);
  expect(d.note?.text).toMatch(/its folder can't be read \(lsof: not found\)$/);
  expect(host.runs.filter(([name]) => name === "files.open")).toEqual([]);
})));

test("close: the strip learns the deck is gone, and every run of the copy ends", () => Effect.runPromise(Effect.gen(function* () {
  const { d } = yield* open();

  host.store.set("procs.deck", { id: "w1", tab: "procs", beat: 1 });
  expect(d.fx?.running()).toBeGreaterThan(0);
  yield* Effect.tryPromise({ try: () => d.close() ?? Promise.reject(new Error("no runtime")), catch: (cause) => new Error(String(cause)) });
  expect(host.store.get("procs.deck")).toBeNull();
  expect(d.fx?.running()).toBe(0);
})));
