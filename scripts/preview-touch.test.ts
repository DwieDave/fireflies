// The preview on a phone (docs/touch-mods.md): the pane (preview/main.ts over
// @fireflies/viewer) drawn from the same state as the desktop's at 393x852
// with the phone test layer, in both looks; and the desktop's draw unchanged
// (each of preview-host.ts' STATES recorded before the phone layout existed,
// in both looks; their hashes in scripts/preview-touch.desktop.json). herdr is
// preview-host.ts' one stand-in, with the look and the device the test says;
// gpui records. Its own process: mock.module is process-wide.
//
// PVT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PHONE } from "@fireflies/kit/testing";
import { STATES, byId, callOf, handler, newHost, standIn, texts, theme, tree, use } from "./preview-host.ts";
import type { State } from "./preview-host.ts";

const host = newHost();

standIn(host, theme);

const Pane: typeof import("../defaults/mods/preview/main.ts") = require("../defaults/mods/preview/main.ts");
const Table: typeof import("../defaults/lib/@fireflies/viewer/table.ts") = require("../defaults/lib/@fireflies/viewer/table.ts");
const Diff: typeof import("../defaults/lib/@fireflies/viewer/diff.ts") = require("../defaults/lib/@fireflies/viewer/diff.ts");

/** A context whose timers wait (a render asks none here). */
const cx: any = { notify() {}, stop_propagation() {}, write_to_clipboard(t: string) { cx.clip = t; }, timer: { after: () => ({ cancel() {} }) } };

/** A preview pane in `state` (its slot p1), as a read leaves it. */
const pane = (state: State): any => {
  const v: any = new Pane.default();

  v.slot = "p1";
  Object.assign(v, state.set);

  if (state.table !== undefined) v.grid = Table.table(state.table, { header: true });

  if (state.patch !== undefined) v.patch = Diff.parse(state.patch);

  return v;
};

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

test("the desktop draws as before the phone layout, in both looks (element trees recorded then)", async () => {
  const now: Record<string, string> = {};

  for (const look of ["nocturne", "main"] as const) {
    for (const [name, state] of Object.entries(STATES)) {
      use(host, look);
      await Promise.resolve();
      now[`${look}:${name}`] = JSON.stringify(tree(pane(state).render(cx)));
    }
  }

  const hashes = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, hash(v)]));

  if (process.env.PVT_RECORD !== undefined) {
    writeFileSync(process.env.PVT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.PVT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(`${import.meta.dir}/preview-touch.desktop.json`, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());
  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
});

// ---- the phone

const VP: typeof import("../defaults/lib/@fireflies/viewer/viewer-phone.ts") = require("../defaults/lib/@fireflies/viewer/viewer-phone.ts");
const Keys: typeof import("../defaults/lib/@fireflies/viewer/keys.ts") = require("../defaults/lib/@fireflies/viewer/keys.ts");
const Pan: typeof import("../defaults/lib/@fireflies/viewer/viewer-pan.ts") = require("../defaults/lib/@fireflies/viewer/viewer-pan.ts");

/** A pane on the phone in `look`, in `state`, 393 wide (its file's place 393x600). */
const onPhone = async (look: "nocturne" | "main", state: State = STATES.picture!, extra: Record<string, unknown> = {}) => {
  use(host, look, PHONE);
  await Promise.resolve();

  const v = pane(state);

  Object.assign(v, { port: { width: 393, height: 600 } }, extra);

  return v;
};
const words = (v: unknown) => texts(v).filter((w) => w !== "" && w !== "⋯");
const press = (v: any, id: string) => handler(byId(v.render(cx), id), "on_click")({}, cx);
const json = (v: unknown) => JSON.stringify(tree(v));

for (const look of ["nocturne", "main"] as const) {
  test(`${look} on the phone: the file over its kind, facts and place in the head, ⋯, the picture at the phone's width, fit / 100% and the folder in the bar, no keys`, async () => {
    const v = await onPhone(look);
    const drawn = v.render(cx);

    expect(byId(drawn, "preview-phone")).toBeDefined();
    expect(byId(drawn, "preview-toolbar")).toBeUndefined();
    expect(words(byId(drawn, "pv-head"))).toEqual(["moon.png", "IMG · 1920 × 1080 · 3 of 5"]);
    expect(JSON.stringify(callOf(byId(drawn, "pv-head-more"), "size"))).toBe("[[44]]");
    expect(json(byId(drawn, "preview-view")).includes('image([\\"cache/preview/1-245000.png\\"])')).toBe(true);
    expect(words(byId(drawn, "pv-bar"))).toEqual(["fit", "19%", "100%", "‹", "3/5", "›"]);
    expect(callOf(byId(drawn, "pv-fit"), "h")).toEqual([[48]]);
    expect(callOf(byId(drawn, "pv-bar"), "pb")).toEqual([[12 + 34]]);
    expect(words(drawn).some((w) => /^(o|y|f|e|\?|open|copy|files|turn|checker)$/.test(w))).toBe(false);
    expect(json(drawn).includes('"rounded"')).toBe(look === "main");
  });
}

test("the bar: fit and 100% set the scale, ‹ › step through the folder; a PDF's pages step in the bar", async () => {
  const v = await onPhone("nocturne");
  const opened: string[] = [];

  v.open = (path: string) => { opened.push(path); };
  press(v, "pv-actual");
  expect([v.view.fit, v.view.scale]).toEqual([false, 1]);
  expect(words(byId(v.render(cx), "pv-bar")).slice(0, 3)).toEqual(["fit", "100%", "100%"]);
  press(v, "pv-fit");
  expect(v.view.fit).toBe(true);
  press(v, "pv-next");
  press(v, "pv-prev");
  expect(opened).toEqual(["/home/me/pics/sky.webp", "/home/me/pics/b.jpg"]);

  const pdf = await onPhone("main", STATES.pages);
  let drawnPage = 0;

  pdf.rasterPage = () => { drawnPage = pdf.page; };
  expect(words(byId(pdf.render(cx), "pv-bar"))).toContain("p 3/12");
  press(pdf, "pv-page-next");
  expect(drawnPage).toBe(4);
});

test("⋯ holds what the desktop's bar and keys do beyond the bar's: open, the folder, copy, turn, the background, read again", async () => {
  const v = await onPhone("main");

  v.draw = () => {};
  press(v, "pv-head-more");
  expect(words(byId(v.render(cx), "pv-held-box"))).toEqual(["moon.png", "open in its app", "on the computer", "the folder in files", "copy the path", "turn right", "turn left", "a dark background", "read again"]);
  press(v, "pv-x-turn");
  expect(v.view.rot).toBe(1);
  expect(byId(v.render(cx), "pv-held-box")).toBeUndefined();
  press(v, "pv-head-more");
  press(v, "pv-x-bg");
  expect(v.checker).toBe(false);
  press(v, "pv-head-more");
  press(v, "pv-x-copy");
  expect(cx.clip).toBe("/home/me/pics/moon.png");
});

test("a kind the Mac's own view shows says it's the desktop's; a database's tables are chips; a patch steps its files from ⋯", async () => {
  const pdf = await onPhone("nocturne", STATES.pdf);
  const drawn = pdf.render(cx);

  expect(words(byId(drawn, "preview-view"))).toContain("Shown on the desktop");
  expect(json(drawn).includes("nativeView")).toBe(false);
  expect(byId(drawn, "pv-bar")).toBeUndefined();

  const db = await onPhone("main", STATES.sqlite);
  const picked: number[] = [];

  db.pickTable = (i: number) => { picked.push(i); };
  expect(words(byId(db.render(cx), "pv-tables"))).toEqual(["users", "recent (view)"]);
  press(db, "pv-table-1");
  expect(picked).toEqual([1]);

  const patch = await onPhone("nocturne", STATES.patch);

  press(patch, "pv-head-more");
  press(patch, "pv-x-file-next");
  expect(patch.cursor).toBe(patch.patch.rows.findLastIndex((r: any) => r.kind === "file"));
});

test("a viewer embedded in another mod (the files pane's split) keeps its own look on a phone", async () => {
  const v = await onPhone("nocturne", STATES.picture, { embedded: true });

  expect(byId(v.render(cx), "look")).toBeDefined();
  expect(byId(v.render(cx), "preview-phone")).toBeUndefined();
});

test("every key of every way of showing a file has a place on the phone: the bar, a chip, ⋯, a finger's own, or the desktop's view", async () => {
  const missing: string[] = [];

  for (const [name, state] of Object.entries(STATES)) {
    if (name === "keys" || name === "reading") continue;

    const v = await onPhone("nocturne", state, { names: ["a.x", basename(state.set.path as string)], dbMod: true });
    const drawn = v.render(cx);
    const more = new Set(VP.moreItems(v).map((x) => x.id));
    const how = v.how?.how ?? null;
    const list = Keys.keyList(how === "none" ? null : how, v.kind, { editable: Pan.editable(v), db: v.db !== null, paged: how === "raster" && v.pages > 1 });

    for (const [key] of list) {
      const at = VP.placeOf(v, key);

      if (at === undefined) missing.push(`${name} ${key}: no place`);
      else if (at.where === "more" && !more.has(at.id)) missing.push(`${name} ${key}: no ${at.id} in ⋯`);
      else if ((at.where === "bar" || at.where === "chip") && byId(drawn, at.id) === undefined) missing.push(`${name} ${key}: no ${at.id} drawn`);
      else if (at.where === "desktop" && how !== "native") missing.push(`${name} ${key}: the desktop's, but shown here`);
    }
  }

  expect(missing).toEqual([]);
});

const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);
