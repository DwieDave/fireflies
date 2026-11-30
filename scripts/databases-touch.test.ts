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
