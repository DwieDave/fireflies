// The Databases window on a phone (docs/touch-mods.md, concept A's databases
// sheet in a-panes.html): drawn from the same state and actions as the
// desktop's at 393x852 with the phone test layer, in both looks; and the
// desktop's draw unchanged (each state's element tree recorded before the
// phone layout existed: their hashes in scripts/databases-touch.desktop.json).
// herdr and gpui are databases-host.ts' stand-ins (the elements record what
// they're asked to draw, as a tree) with the device the test says; sqlite3
// and files are real. Its own process.
//
// DBT_RECORD=<file> writes the desktop trees to <file> (and their hashes to
// <file>.hashes) instead of comparing: record twice and cmp the two.

import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { Effect } from "effect";
import { DESKTOP } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, deviceTest } from "@fireflies/kit/testing";
import { spawnReply, standIn, treeOf } from "./databases-host.ts";

const SQLITE = Bun.which("sqlite3") !== null;
const START = 1_700_000_000_000;
const LAYOUTS: Record<string, unknown> = {
  nocturne: JSON.parse(readFileSync(`${import.meta.dir}/../defaults/layouts/nocturne.json`, "utf8")),
  main: JSON.parse(readFileSync(`${import.meta.dir}/../defaults/layouts/main.json`, "utf8")),
};

const dev = deviceTest(DESKTOP);
const { h, cx, until, flush, forget, advance, services } = standIn({ disk: true, tree: true, start: START, appHome: "/tmp/herdr-test-none", zoom: () => 0.9, device: () => dev.device() });

h.reply = spawnReply;
h.platform = "macos";

const { default: Databases } = await import("../defaults/mods/databases/main.ts");
(await import("../defaults/mods/databases/app.ts")).useServices(services);
const { openTable } = await import("../defaults/mods/databases/actions.ts");
const { openForm } = await import("../defaults/mods/databases/conn-form.ts");
const { openExport } = await import("../defaults/mods/databases/export-form.ts");
const { openReview } = await import("../defaults/mods/databases/cell-edit.ts");
const menus = await import("../defaults/mods/databases/menus.ts");

const DIR = realpathSync(mkdtempSync(join(tmpdir(), "ff-dbtouch-")));
const DB = join(DIR, "orders.db");

Bun.spawnSync(["sqlite3", DB, "create table orders(id integer primary key, customer text not null, total real, status text); "
  + "insert into orders(id, customer, total, status) values (4812, 'm.huber', 129.9, 'open'), (4811, 'a.berg', 48.0, 'open'), (4807, 'k.stein', 12.5, 'open'), (4790, 'j.roth', 7.25, 'paid'); "
  + "create table moths(id integer primary key, wing text); create view big as select * from orders where total > 40;"]);

let looks = 0;

/** Draws from here on in `name`'s look (a new layout name: the look library reads it again) on `device`. */
function use(name: "nocturne" | "main", device = DESKTOP) {
  looks += 1;
  h.layout = LAYOUTS[name];
  h.shared.layout = `${name}-${looks}`;
  dev.set(device);
}

const wait = (ok: () => boolean) => Effect.promise(() => until(ok));
const settle = Effect.promise(() => flush());
const key = (k: string, mods: Record<string, boolean> = {}) => ({ key: k, key_char: k.length === 1 ? k : undefined, keystroke: k, modifiers: { shift: false, control: false, alt: false, platform: false, ...mods } });
const LITE = () => ({ id: "sq-1", name: "orders.db", kind: "sqlite", path: DB, readonly: false, secret: "none", origin: "saved" });
const PG = { id: "pg-1", name: "platform-pg", kind: "postgres", host: "localhost", port: 15432, user: "ada", database: "orders", readonly: false, secret: "ask", origin: "saved", forward: { kind: "kubectl", context: "homelab", namespace: "platform", target: "svc/platform-pg", remote: 5432, local: 15432 } };

/** A window (or a pane, `slot`) with no connection, `size` big. */
const bare = (props: Record<string, unknown> = { overlay: "w1" }, size = { width: 1100, height: 720 }) => Effect.gen(function* () {
  forget();
  const layout = h.shared.layout;

  h.shared = { layout };
  const v: any = new Databases();

  v.init({ folder: DIR, ...props }, cx);
  yield* wait(() => v.dir !== null);
  v.size = size;

  return v;
});

/** A window connected to the throwaway file, `orders` open in the Rows tab. */
const opened = (props: Record<string, unknown> = { overlay: "w1" }, size = { width: 1100, height: 720 }) => Effect.gen(function* () {
  const v = yield* bare(props, size);
  const conn = LITE();

  v.saved = [conn, PG];
  v.connectTo(conn, cx);
  yield* wait(() => !v.catalog.busy && v.catalog.tables.length > 0);
  openTable(v, v.catalog.tables.find((x: any) => x.name === "orders"));
  yield* wait(() => v.rows.set !== null && v.struct.data !== null && !v.rows.busy);
  v.panel = "main";
  yield* settle;

  return v;
});

/** What a window draws now, as text, its throwaway folder named <DIR>. */
const drawn = (v: any, width = 1100): string => {
  v.size = { width, height: 720 };

  return JSON.stringify(treeOf(v.render())).split(DIR).join("<DIR>");
};

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/** Every desktop state the pin knows, by name (the look test's states). */
const desktopStates = Effect.gen(function* () {
  const out: Record<string, string> = {};
  const empty = yield* bare();

  out.empty = drawn(empty);
  const v = yield* opened();

  out.rows = drawn(v);
  out.narrow = drawn(v, 520);
  v.panel = "conns";
  out.conns = drawn(v);
  v.key(key("m"), cx);
  out.menu = drawn(v);
  v.menu = null;
  v.panel = "tables";
  out.tables = drawn(v);
  v.panel = "structure";
  out.structure = drawn(v);
  v.panel = "log";
  out.log = drawn(v);
  v.panel = "main";
  v.key(key("?", { shift: true }), cx);
  out.help = drawn(v);
  v.help = false;
  v.key(key("l"), cx);
  v.key(key("c"), cx);
  out.edit = drawn(v);
  v.cellEdit.input.type("bright one");
  v.key(key("enter"), cx);
  out.staged = drawn(v);
  openReview(v);
  out.review = drawn(v);
  v.review = null;
  openForm(v, null, cx);
  out.form = drawn(v);
  v.form = null;
  openExport(v, { table: v.catalog.tables.find((x: any) => x.name === "orders") }, cx);
  out.export = drawn(v);
  v.exporting = null;
  v.askPassword(PG, false);
  out.password = drawn(v);
  v.password = null;
  v.forwardAsk = { conn: PG, why: "down", note: null, local: 15432, starting: null };
  out.forward = drawn(v);
  v.forwardAsk = null;
  v.panel = "tables";
  v.key(key("m"), cx);
  const emptyIt = v.menu.rows.find((r: any) => r.label === "Empty it…");

  v.menu = null;
  emptyIt.go();
  out.ask = drawn(v);
  v.key(key("escape"), cx);
  out.query = drawn(v);
  menus.tabMenu(v, 1, cx);
  out.tabMenu = drawn(v);
  v.menu.rows.find((r: any) => r.label === "Rename…").go(cx);
  out.rename = drawn(v);
  v.rename = null;
  const p = yield* opened({ slot: "s1" });

  out.pane = drawn(p);
  out.paneNarrow = drawn(p, 520);

  return out;
});

const RECORDED = `${import.meta.dir}/databases-touch.desktop.json`;

test.skipIf(!SQLITE)("the desktop draws as before the phone layout, in both looks (element trees recorded then)", () => Effect.runPromise(Effect.gen(function* () {
  const now: Record<string, string> = {};

  for (const look of ["nocturne", "main"] as const) {
    use(look);

    for (const [name, tree] of Object.entries(yield* desktopStates)) now[`${look}:${name}`] = tree;
  }

  const hashes = Object.fromEntries(Object.entries(now).map(([k, s]) => [k, hash(s)]));

  if (process.env.DBT_RECORD !== undefined) {
    writeFileSync(process.env.DBT_RECORD, JSON.stringify(now, null, 1));
    writeFileSync(`${process.env.DBT_RECORD}.hashes`, JSON.stringify(hashes, null, 1));

    return;
  }

  const before: Record<string, string> = JSON.parse(readFileSync(RECORDED, "utf8"));

  expect(Object.keys(hashes).sort()).toEqual(Object.keys(before).sort());

  for (const k of Object.keys(before)) expect([k, hashes[k]]).toEqual([k, before[k]]);
})), 120_000);

// ---- the phone

const { BINDINGS } = await import("../defaults/mods/databases/keys.ts");
const { BAR, HELD, MORE, placeOf } = await import("../defaults/mods/databases/phone-acts.ts");
const { touchOf } = await import("../defaults/mods/databases/phone.ts");
const { cellMenu, columnMenu, rowMenu } = await import("../defaults/mods/databases/menus.ts");

/** An element's calls as recorded (the raw record: its handlers are functions). */
const callsOf = (el: any): [string, any[]][] => el?.calls ?? [];
const isRec = (x: any): boolean => typeof x === "object" && x !== null && "calls" in x && "kind" in x;
const kids = (el: any): any[] => callsOf(el).flatMap(([, a]) => a.flatMap((x: any) => (Array.isArray(x) ? x.filter(isRec) : isRec(x) ? [x] : [])));

/** The element given `id` in a drawn tree. */
function byId(el: any, id: string): any {
  if (callsOf(el).some(([k, a]) => k === "id" && a[0] === id)) return el;

  for (const k of kids(el)) {
    const found = byId(k, id);

    if (found !== undefined) return found;
  }

  return undefined;
}

/** Every text a drawn tree shows, in order. */
const texts = (el: any): string[] => callsOf(el).flatMap(([k, a]) => [
  ...(k === "child" && typeof a[0] === "string" ? [a[0]] : []),
  ...a.flatMap((x: any) => (Array.isArray(x) ? x.filter(isRec).flatMap(texts) : isRec(x) ? texts(x) : [])),
]);

const callOf = (el: any, name: string): any[][] => callsOf(el).filter(([k]) => k === name).map(([, a]) => a);
const json = (el: unknown): string => JSON.stringify(treeOf(el));

/** A window on the phone in `look`, `orders` open, drawn at 393x852. */
const onPhone = (look: "nocturne" | "main", size: { width: number; height: number } = PHONE_SIZE) => Effect.gen(function* () {
  use(look, PHONE);

  return yield* opened({ overlay: "w1" }, { ...size });
});

/** A finger on `id`: down, then up on the sheet's root (a tap). */
const finger = (v: any, id: string): void => {
  const d = v.render();

  callOf(byId(d, id), "on_mouse_down")[0]![1]({ position: { x: 20, y: 300 } }, cx);
  callOf(byId(d, "databases-phone"), "on_mouse_up")[0]![1]({}, cx);
};

/** A finger held on `id` (the hold's time on the host's clock), then let go. */
const hold = (v: any, id: string) => Effect.gen(function* () {
  const d = v.render();

  callOf(byId(d, id), "on_mouse_down")[0]![1]({ position: { x: 20, y: 300 } }, cx);
  yield* Effect.promise(() => advance(450));
  callOf(byId(v.render(), "databases-phone"), "on_mouse_up")[0]![1]({}, cx);
});

/** A press on a button or chip (its click). */
const tap = (v: any, id: string): void => {
  const el = byId(v.render(), id);

  if (el === undefined) throw new Error(`nothing drawn as ${id}`);

  callOf(el, "on_click")[0]![0]({}, cx);
};

/** The acts a menu lists (its rows' actions). */
const actsOf = (v: any): string[] => (v.menu?.rows ?? []).flatMap((r: any) => (r.act !== undefined ? [r.act] : []));

const restore = () => Bun.spawnSync(["sqlite3", DB, "update orders set customer = 'a.berg' where id = 4811;"]);

for (const look of ["nocturne", "main"] as const) {
  test.skipIf(!SQLITE)(`${look} on the phone: the sheet: the table, the chips, rows as cards (a column per line), filter chips, the WHERE line and run at the foot, no key hints`, () => Effect.runPromise(Effect.gen(function* () {
    const v = yield* onPhone(look);
    const d = v.render();
    const words = texts(d);

    expect(byId(d, "databases-phone")).toBeDefined();
    expect(byId(d, "db-head")).toBeUndefined(); // the desktop's top bar
    expect(byId(d, "db-keys")).toBeUndefined(); // and its key bar
    expect(texts(byId(d, "dbp-head"))).toContain("orders");
    for (const chip of ["connections", "tables 3", "rows", "query", "structure", "log", "+ filter", "sort ▾"]) expect(words).toContain(chip);
    // Rows as cards: a line per column, its name and its value (the rowid's order).
    expect(texts(byId(d, "dbp-card-0"))).toEqual(["id", "4790", "customer", "j.roth", "total", "7.25", "status", "paid"]);
    expect(byId(d, "dbp-card-3")).toBeDefined();
    expect(texts(byId(d, "dbp-pager"))).toEqual(["rows 1–4 of 4", "‹ page", "page ›"]);
    expect(texts(byId(d, "dbp-bar"))).toEqual(["select … where", "run"]);
    expect(JSON.stringify(callOf(byId(d, "dbp-bar"), "pb"))).toBe(`[[${12 + 34}]]`);
    expect(JSON.stringify(callOf(byId(d, "dbp-head-more"), "size"))).toBe("[[44]]");
    expect(JSON.stringify(callOf(byId(d, "dbp-tab-rows"), "h"))).toBe("[[44]]");
    expect(words.some((w) => /^(esc|enter|\? keys|ctrl-.*)$/.test(w))).toBe(false);
    expect(json(d).includes("checker")).toBe(look === "nocturne");
    expect(json(d).includes('"rounded"')).toBe(look === "main");
    // The connections: rows 56 tall, grouped; the forward named under a k8s one.
    tap(v, "dbp-tab-conns");
    const c = v.render();

    expect(v.panel).toBe("conns");
    expect(JSON.stringify(callOf(byId(c, "dbp-conn-0"), "min_h"))).toBe("[[56]]");
    expect(texts(byId(c, "dbp-conn-1"))).toEqual(["○", "platform-pg", "localhost:15432/orders · k8s forward :15432", "pg"]);
    expect(texts(byId(c, "dbp-bar"))).toEqual(["+ connection"]);
  })), 60_000);
}

test.skipIf(!SQLITE)("a tap on a card opens the row as a form; a tap on a value changes it (a sheet), save shows the review, commit writes it", () => Effect.runPromise(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");

  finger(v, "dbp-card-2");
  expect(touchOf(v).card).toBe(2);
  let d = v.render();

  expect(texts(byId(d, "dbp-head"))).toContain("orders · row 3");
  expect(byId(d, "dbp-head-back")).toBeDefined();
  expect(texts(byId(d, "dbp-field-1"))).toEqual(["a.berg", "customer"]);
  expect(texts(byId(d, "dbp-bar"))).toEqual(["‹ row", "row ›"]);
  finger(v, "dbp-field-1");
  expect(v.cellEdit?.column).toBe("customer");
  d = v.render();
  expect(texts(byId(d, "dbp-cell-box"))).toContain("customer · row 3");
  expect(byId(d, "dbp-cell-field")).toBeDefined();
  v.cellEdit.input.type("z.new");
  tap(v, "dbp-cell-yes");
  expect(v.cellEdit).toBe(null);
  d = v.render();
  expect(texts(byId(d, "dbp-field-1"))).toEqual(["z.new", "customer", "changed"]);
  expect(texts(byId(d, "dbp-bar"))).toEqual(["discard", "save 1 change", "‹ row", "row ›"]);
  tap(v, "dbp-save");
  expect(v.review).not.toBe(null);
  expect(texts(byId(v.render(), "dbp-review-box"))[0]).toBe("Save 1 change to orders");
  tap(v, "dbp-review-yes");
  yield* wait(() => v.review === null && !v.rows.busy);
  expect(Bun.spawnSync(["sqlite3", DB, "select customer from orders where id = 4811;"]).stdout.toString().trim()).toBe("z.new");
  restore();
  tap(v, "dbp-head-back");
  expect(touchOf(v).card).toBe(null);
})), 60_000);

test.skipIf(!SQLITE)("an ask that runs no statement says its asker's word (unpin), not run", () => Effect.runPromise(Effect.gen(function* () {
  const v = yield* onPhone("main");
  v.ask = { verdict: { risk: "write", verb: "unpin", target: null }, yes: "unpin", text: "Unpin moths.db?", step: 1, input: null, go: () => {} };
  expect(texts(byId(v.render(), "dbp-ask-box"))).toEqual(expect.arrayContaining(["cancel", "unpin"]));
  expect(texts(byId(v.render(), "dbp-ask-box"))).not.toContain("run");
})), 60_000);

test.skipIf(!SQLITE)("a hold on a card opens its row's menu at the foot, without keys; a hold on a value its cell menu", () => Effect.runPromise(Effect.gen(function* () {
  const v = yield* onPhone("main");

  yield* hold(v, "dbp-card-1");
  const box = byId(v.render(), "dbp-menu-box");
  const [height] = callOf(box, "h")[0] as number[];

  expect((callOf(box, "top")[0] as number[])[0]).toBe(852 - 34 - 8 - height!);
  expect(texts(box)[0]).toBe("row 2");
  expect(texts(box)).toContain("Copy the row");
  expect(texts(box).includes("Y")).toBe(false);
  tap(v, "dbp-mi-1"); // copy the row
  expect(h.clipboard).toBe("4807\tk.stein\t12.5\topen");
  expect(v.menu).toBe(null);
  finger(v, "dbp-card-1");
  yield* hold(v, "dbp-field-2");
  expect(texts(byId(v.render(), "dbp-menu-box"))).toContain("Set it NULL");
  expect(actsOf(v)).toContain("column-menu");
})), 60_000);

test.skipIf(!SQLITE)("tables: tap opens a table's cards, hold its menu; the sub-tabs as chips; the find in the bar", () => Effect.runPromise(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");

  tap(v, "dbp-tab-tables");
  let d = v.render();

  for (const id of ["dbp-table-orders", "dbp-table-moths", "dbp-sub-tables", "dbp-sub-views", "dbp-sub-schemas", "dbp-find-open"]) expect([id, byId(d, id) !== undefined]).toEqual([id, true]);
  yield* hold(v, "dbp-table-orders");
  expect(texts(byId(v.render(), "dbp-menu-box"))).toContain("Export…");
  v.menu = null;
  tap(v, "dbp-find-open");
  expect(byId(v.render(), "dbp-find")).toBeDefined();
  v.tableFind = null;
  v.findTyping = false;
  finger(v, "dbp-table-moths");
  yield* wait(() => v.rows.browse?.table.name === "moths" && !v.rows.busy && v.rows.set !== null);
  expect(v.panel).toBe("main");
  d = v.render();
  expect(texts(byId(d, "dbp-head"))).toContain("moths");
  tap(v, "dbp-tab-tables");
  tap(v, "dbp-sub-views");
  expect(v.tablesTab).toBe("views");
  expect(byId(v.render(), "dbp-table-big")).toBeDefined();
})), 60_000);

test.skipIf(!SQLITE)("the filter chip and the WHERE line: typed and run, the chip clears it; sort ▾ picks a column", () => Effect.runPromise(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");

  tap(v, "dbp-filter-add");
  expect(v.rows.filtering).toBe(true);
  expect(byId(v.render(), "dbp-where")).toBeDefined();
  v.filterInput.set_value("total > 40");
  tap(v, "dbp-run");
  yield* wait(() => !v.rows.busy && v.rows.browse.filter === "total > 40" && v.rows.set?.rows.length === 2);
  let d = v.render();

  expect(texts(byId(d, "dbp-filters"))).toContain("total > 40 ✕");
  expect(texts(byId(d, "dbp-bar"))).toEqual(["where total > 40", "run"]);
  tap(v, "dbp-filter-clear");
  yield* wait(() => !v.rows.busy && v.rows.set?.rows.length === 4);
  tap(v, "dbp-sort");
  expect(texts(byId(v.render(), "dbp-held-box")).filter((w) => w !== "")).toEqual(["sort by", "id", "customer", "total", "status"]);
  tap(v, "dbp-sort-2");
  yield* wait(() => !v.rows.busy && v.rows.browse.sort?.column === "total" && v.rows.set?.rows[0]?.[0] === "4790");
  d = v.render();
  expect(texts(byId(d, "dbp-filters"))).toContain("total ↑ ▾");
})), 60_000);

test.skipIf(!SQLITE)("query: the editor and run in the bar, the result as cards; a destructive one asks twice in a sheet", () => Effect.runPromise(Effect.gen(function* () {
  const v = yield* onPhone("main");

  tap(v, "dbp-tab-query");
  expect(v.queries.length).toBe(1);
  let d = v.render();

  expect(byId(d, "dbp-editor")).toBeDefined();
  expect(texts(byId(d, "dbp-bar"))).toEqual(["run all", "run"]);
  v.shownQuery().editor.set_value("select count(*) as n from orders;");
  tap(v, "dbp-run");
  yield* wait(() => v.shownQuery().outcome !== null && v.shownQuery().running === null);
  d = v.render();
  expect(texts(byId(d, "dbp-card-0"))).toEqual(["n", "4"]);
  expect(texts(byId(d, "dbp-queries"))).toContain("+");
  // Empty it…: the ask, then its name typed.
  tap(v, "dbp-tab-tables");
  yield* hold(v, "dbp-table-moths");
  const i = v.menu.rows.findIndex((r: any) => r.label === "Empty it…");

  tap(v, `dbp-mi-${i}`);
  expect(v.ask).not.toBe(null);
  // Its buttons say what it does: the statement's verb, with … while the name is still to type.
  const verb = v.ask.verdict.verb;
  expect(verb).toMatch(/^(delete every row|truncate)$/);
  expect(texts(byId(v.render(), "dbp-ask-box"))).toContain(`${verb}…`);
  tap(v, "dbp-ask-yes");
  expect(v.ask.step).toBe(2);
  expect(byId(v.render(), "dbp-ask-field")).toBeDefined();
  expect(texts(byId(v.render(), "dbp-ask-box"))).toContain(verb);
  expect(texts(byId(v.render(), "dbp-ask-box")).some((w: string) => /^yes/.test(w))).toBe(false);
  tap(v, "dbp-ask-no");
  expect(v.ask).toBe(null);
})), 60_000);

test.skipIf(!SQLITE)("⋯ has the window's acts; + connection opens the form as a sheet; turned sideways the rows are the desktop's grid", () => Effect.runPromise(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");

  tap(v, "dbp-head-more");
  const more = texts(byId(v.render(), "dbp-held-box"));

  for (const w of ["Read again", "History", "New query tab", "Save the changes", "Discard every change", "The tab's menu"]) expect([w, more.includes(w)]).toEqual([w, true]);
  touchOf(v).held = null;
  tap(v, "dbp-tab-conns");
  tap(v, "dbp-conn-new");
  let d = v.render();

  expect(texts(byId(d, "dbp-form-box"))).toContain("New connection");
  for (const id of ["dbp-form-host", "dbp-form-port", "dbp-form-t-ssl", "dbp-form-t-readonly", "dbp-form-yes", "dbp-form-test"]) expect([id, byId(d, id) !== undefined]).toEqual([id, true]);
  tap(v, "dbp-form-kind-sqlite");
  d = v.render();
  expect(byId(d, "dbp-form-path")).toBeDefined();
  expect(byId(d, "dbp-form-host")).toBeUndefined();
  tap(v, "dbp-form-no");
  expect(v.form).toBe(null);
  tap(v, "dbp-tab-rows");
  v.size = { width: 852, height: 393 };
  d = v.render();
  expect(byId(d, "dbp-grid")).toBeDefined();
  expect(byId(d, "dbp-card-0")).toBeUndefined();
})), 60_000);

test("every key's action has a place on the phone: the bar, a row's hold menu, ⋯, or a finger's own", () => {
  const missing: string[] = [];

  for (const [place, list] of Object.entries(BINDINGS)) {
    for (const [, , action] of list as readonly (readonly [readonly string[], string, string])[]) if (placeOf(place as any, action) === null) missing.push(`${place}:${action}`);
  }

  expect(missing).toEqual([]);
});

test.skipIf(!SQLITE)("each place draws what the table says it has: the hold menus' acts, ⋯'s, the bars'", () => Effect.runPromise(Effect.gen(function* () {
  const v = yield* onPhone("nocturne");
  const held: Record<string, Set<string>> = {};
  const add = (place: string) => {
    held[place] ??= new Set();
    for (const a of actsOf(v)) held[place]!.add(a);
    v.menu = null;
  };

  // A pinned connection, connected and not; a sent one.
  v.sent = [{ id: "sent-1", name: "sent", kind: "sqlite", path: DB, readonly: false, secret: "none", origin: "sent" }];
  tap(v, "dbp-tab-conns");
  for (const i of [0, 1, 2]) {
    yield* hold(v, `dbp-conn-${i}`);
    add("conns");
  }

  tap(v, "dbp-tab-tables");
  yield* hold(v, "dbp-table-orders");
  add("tables");
  tap(v, "dbp-tab-structure");
  yield* hold(v, "dbp-struct-0");
  add("structure");
  v.logLine({ sql: "select 1", ok: true, ms: 1, said: "1 row", conn: "orders.db" });
  tap(v, "dbp-tab-log");
  yield* hold(v, "dbp-log-0");
  add("log");
  // The rows: a card's row menu, a value's cell menu and its column's.
  tap(v, "dbp-tab-rows");
  // A change staged on a value (its menu then has undo).
  finger(v, "dbp-card-0");
  finger(v, "dbp-field-1");
  v.cellEdit.input.type("x");
  tap(v, "dbp-cell-yes");
  touchOf(v).card = null;
  rowMenu(v, 0, cx);
  add("rows");
  cellMenu(v, 0, 1, cx);
  add("rows");
  columnMenu(v, 1, cx);
  add("rows");
  tap(v, "dbp-discard");
  // A query's result: the same three.
  tap(v, "dbp-tab-query");
  v.shownQuery().editor.set_value("select * from orders;");
  tap(v, "dbp-run");
  yield* wait(() => v.shownQuery().outcome !== null && v.shownQuery().running === null);
  for (const open of [() => rowMenu(v, 0, cx), () => cellMenu(v, 0, 1, cx), () => columnMenu(v, 1, cx)]) {
    open();
    add("results");
  }

  for (const [place, acts] of Object.entries(HELD)) {
    for (const a of acts) expect([place, a, held[place]?.has(a) ?? false]).toEqual([place, a, true]);
  }

  // ⋯ in the rows and in a query tab.
  const moreSeen = new Set<string>();

  for (const sheet of ["dbp-tab-rows", "dbp-tab-query"]) {
    tap(v, sheet);
    tap(v, "dbp-head-more");
    for (const it of touchOf(v).held?.items ?? []) moreSeen.add(it.id);
    touchOf(v).held = null;
  }

  for (const [p, a] of MORE) expect([p, a, moreSeen.has(`dbp-more-${p}-${a}`)]).toEqual([p, a, true]);

  // The bars: each place's drawn controls.
  const BAR_IDS: Record<string, readonly string[]> = { conns: ["dbp-conn-new"], tables: ["dbp-find-open"], rows: ["dbp-where"], editor: ["dbp-run", "dbp-run-all"], window: ["dbp-save", "dbp-discard"] };

  expect(Object.keys(BAR_IDS).sort()).toEqual(Object.entries(BAR).filter(([, a]) => a.length > 0).map(([p]) => p).sort());
  tap(v, "dbp-tab-conns");
  expect(byId(v.render(), "dbp-conn-new")).toBeDefined();
  tap(v, "dbp-tab-tables");
  expect(byId(v.render(), "dbp-find-open")).toBeDefined();
  tap(v, "dbp-tab-query");
  for (const id of BAR_IDS.editor!) expect(byId(v.render(), id)).toBeDefined();
  tap(v, "dbp-tab-rows");
  expect(byId(v.render(), "dbp-where")).toBeDefined();
  finger(v, "dbp-card-0");
  finger(v, "dbp-field-1");
  v.cellEdit.input.type("x");
  tap(v, "dbp-cell-yes");
  for (const id of BAR_IDS.window!) expect(byId(v.render(), id)).toBeDefined();
  tap(v, "dbp-discard");
})), 60_000);
