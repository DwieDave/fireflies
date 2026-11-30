// The Markdown viewer on a phone (docs/touch-mods.md): drawn from the same
// state as the desktop's at 393x852 with the phone test layer, in both looks;
// and the desktop's draw unchanged (each state below recorded before the
// phone layout existed, in both looks; their hashes in
// scripts/markdown-touch.desktop.json). herdr is markdown-host.ts' one
// stand-in, with the look and the device the test says; gpui records.
// Its own process: mock.module is process-wide.
//
// MDT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, mock, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { PHONE } from "@fireflies/kit/testing";
import { byId, callOf, handler, layouts, texts, theme, tree } from "./draw-record.ts";
import { hostContext, markdownHerdr, newHost, recordingGpui } from "./markdown-host.ts";

const host = newHost();

mock.module("herdr", () => markdownHerdr(host, theme));
recordingGpui();

const M: typeof import("../defaults/mods/markdown/main.ts") = require("../defaults/mods/markdown/main.ts");
const { cx } = hostContext();

const TEXT = [
  "# Notes", "", "Some *text* with a [link](other.md), a [table](data.csv) and https://example.com.", "",
  "- [ ] one task", "- [x] a done one", "", "![pic](pic.png)", "", "## Code", "", "```ts", "const a = 1;", "```", "",
].join("\n");

let looks = 0;

/** Draws from the next turn in `name`'s look on `d`. */
const use = async (name: "nocturne" | "main", d: DeviceInfo = DESKTOP) => {
  looks += 1;
  host.layout = layouts[name];
  host.shared.layout = `${name}-${looks}`;
  host.device = d;
  await Promise.resolve();
};

/** A viewer showing `text` from /d/notes.md (no runs: what a render reads is set here), then `extra`. */
const viewer = (text: string | null = TEXT, extra: Record<string, unknown> = {}): any => {
  const v: any = new M.default();

  v.path = "/d/notes.md";
  v.show({ text, error: null });
  Object.assign(v, extra);

  return v;
};

/** The desktop states drawn, by name. */
const STATES: Record<string, () => any> = {
  doc: () => viewer(),
  raw: () => viewer(TEXT, { raw: true }),
  back: () => viewer(TEXT, { history: [{ path: "/d/index.md", scrollY: 40 }] }),
  link: () => viewer(TEXT, { sel: 1 }),
  keys: () => viewer(TEXT, { keysShown: true }),
  gone: () => viewer(null, { error: "It isn't there (moved or deleted?)" }),
  reading: () => viewer(null),
  remote: () => viewer(TEXT, { on: "box" }),
};

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", async () => {
  const now: Record<string, string> = {};

  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      await use(look);
      now[`${look}:${name}`] = JSON.stringify(tree(state().render(cx)));
    }
  }

  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));

  if (process.env.MDT_RECORD !== undefined) {
    writeFileSync(process.env.MDT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.MDT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/markdown-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});

// ---- the phone

const P: typeof import("../defaults/mods/markdown/phone.ts") = require("../defaults/mods/markdown/phone.ts");

/** A viewer on the phone in `look`, its page 800 tall (every block drawn). */
const onPhone = async (look: "nocturne" | "main", extra: Record<string, unknown> = {}) => {
  await use(look, PHONE);

  const v = viewer(TEXT, extra);

  v.doc.viewH = 800;
  v.rawDoc.viewH = 800;

  return v;
};

/** Every recorded element under `v`, in drawing order. */
const all = (v: unknown, out: any[] = []): any[] => {
  if (Array.isArray(v)) {
    for (const x of v) all(x, out);

    return out;
  }

  if (v === null || typeof v !== "object" || !("calls" in v)) return out;

  out.push(v);
  for (const [, a] of (v as any).calls) all(a, out);

  return out;
};
const words = (v: unknown) => texts(v).filter((w) => w !== "" && w !== "‹" && w !== "⋯");
const press = (v: any, id: string) => handler(byId(v.render(cx), id), "on_click")({}, cx);

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the file over its folder in the head, ⋯, the text at 15 px, the home indicator clear, no toolbar and no keys`, async () => {
    const v = await onPhone(look);
    const drawn = v.render(cx);

    expect(byId(drawn, "markdown-phone")).toBeDefined();
    expect(byId(drawn, "md-toolbar")).toBeUndefined();
    expect(words(byId(drawn, "md-head"))).toEqual(["notes.md", "/d"]);
    expect(byId(drawn, "md-head-back")).toBeUndefined();
    expect(JSON.stringify(callOf(byId(drawn, "md-head-more"), "size"))).toBe("[[44]]");
    expect(callOf(byId(drawn, "md-page"), "pb")).toEqual([[34]]);
    expect(all(drawn).some((e) => e.kind.startsWith("markdown(") )).toBe(true);
    expect(all(drawn).filter((e) => callOf(e, "text_size").some(([s]) => s === 15)).length).toBeGreaterThan(0);
    expect(words(drawn).some((w) => /^(r|e|f|y|esc|enter|\?|MD|rendered|raw)$/.test(w))).toBe(false);
    expect(JSON.stringify(tree(drawn)).includes(look === "nocturne" ? "mods/nocturne/art/scratchpad.svg" : "mods/nocturne/plain/notebook-pen.svg")).toBe(true);
  });
}

test("a task's box is a finger's square (44), its tap ticks the task in the file", async () => {
  const v = await onPhone("main");
  const boxes = all(v.render(cx)).filter((e) => /-box-\d+$/.test(String(callOf(e, "id")[0]?.[0] ?? "")));
  const ticked: number[] = [];

  expect(boxes.length).toBe(2);
  for (const b of boxes) expect(callOf(b, "size")).toEqual([[44]]);
  v.tick = (line: number) => { ticked.push(line); };
  handler(boxes[0], "on_click")({}, cx);
  expect(ticked).toEqual([4]);
});

test("a tap on a link to another .md opens it here, and ‹ in the head goes back", async () => {
  const v = await onPhone("nocturne");
  const text = all(v.render(cx)).find((e) => e.kind.startsWith("markdown(") && callOf(e, "on_link_click").length > 0);

  handler(text, "on_link_click")("other.md", cx);
  expect(v.path).toBe("/d/other.md");
  expect(words(byId(v.render(cx), "md-head"))[0]).toBe("other.md");
  press(v, "md-head-back");
  expect(v.path).toBe("/d/notes.md");
  expect(byId(v.render(cx), "md-head-back")).toBeUndefined();
});

test("⋯ holds raw or rendered, edit, the folder in files, copy the path, read again; an entry closes it", async () => {
  const v = await onPhone("main");

  press(v, "md-head-more");
  expect(words(byId(v.render(cx), "md-held-box"))).toEqual(["notes.md", "show the source", "edit", "in the editor", "the folder in files", "copy the path", "read again"]);
  press(v, "md-x-raw");
  expect(v.raw).toBe(true);
  expect(byId(v.render(cx), "md-held-box")).toBeUndefined();
  press(v, "md-head-more");
  expect(words(byId(v.render(cx), "md-x-raw"))).toEqual(["show it rendered"]);
  press(v, "md-x-copy");
  expect(cx.clip).toBe("/d/notes.md");
  press(v, "md-head-more");
  press(v, "md-x-files");
  expect(host.commands.at(-1)).toEqual(["pane.split", { edge: "right", px: 280, mod: "file-tree", props: { folder: "/d", on: null } }]);
});

test("another machine's file: its name in the head's second line, edit runs $EDITOR there", async () => {
  const v = await onPhone("nocturne", { on: "box" });

  expect(words(byId(v.render(cx), "md-head"))[1]).toBe("box:/d");
  press(v, "md-head-more");
  expect(words(byId(v.render(cx), "md-x-edit"))).toEqual(["edit", "$EDITOR on box"]);
});

test("every key of the viewer has a place on the phone: the head, ⋯ or a finger's own", async () => {
  const v = await onPhone("nocturne", { history: [{ path: "/d/index.md", scrollY: 0 }] });
  const drawn = v.render(cx);
  const more = new Set(P.moreItems(v).map((x) => x.id));
  const missing: string[] = [];

  for (const [k] of M.KEYS) {
    const at = P.PLACES.get(k);

    if (at === undefined) missing.push(`${k}: no place`);
    else if (at.where === "more" && !more.has(at.id)) missing.push(`${k}: no ${at.id} in ⋯`);
    else if (at.where === "head" && byId(drawn, at.id) === undefined) missing.push(`${k}: no ${at.id} in the head`);
  }

  expect(missing).toEqual([]);
  expect([...P.PLACES.keys()].sort()).toEqual(M.KEYS.map(([k]) => k).sort());
});
