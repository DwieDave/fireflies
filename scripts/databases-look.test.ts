// The Databases window by layout (defaults/mods/databases, docs/plain-look.md):
// in nocturne it draws what integrate drew, call for call
// (scripts/fixtures/databases/nocturne.json, recorded from integrate's window at
// a fixed clock over a throwaway SQLite file: no connection, a table's rows,
// narrow, as a pane, the connection form, a row's menu, the keys, a cell
// edited, the changes reviewed, the ask before a write, the export form, the
// password and rename panels, the port-forward ask, a missing client); in
// main's plain look cards on the canvas, the shared title bar (none in a
// pane), upstream's popovers and veil, no checker, no art.
// herdr and gpui are stand-ins (the elements record what they're asked to
// draw, as a tree); sqlite3 and files are real. Its own process.
// With no fixture it records one from the code as it is and fails: record on
// integrate's code only.

import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnReply, standIn, treeOf } from "./databases-host.ts";

const SQLITE = Bun.which("sqlite3") !== null;
const START = 1_700_000_000_000;
const FIXTURE = `${import.meta.dir}/fixtures/databases/nocturne.json`;
const LAYOUTS: Record<string, unknown> = {
  nocturne: JSON.parse(readFileSync(`${import.meta.dir}/../defaults/layouts/nocturne.json`, "utf8")),
  main: JSON.parse(readFileSync(`${import.meta.dir}/../defaults/layouts/main.json`, "utf8")),
};

const { h, cx, until, flush, forget, services } = standIn({ disk: true, tree: true, start: START, appHome: "/tmp/herdr-test-none", zoom: () => 0.9 });

h.reply = spawnReply;
h.platform = "macos";

const { default: Databases } = await import("../defaults/mods/databases/main.ts");
(await import("../defaults/mods/databases/app.ts")).useServices(services);
const { openTable } = await import("../defaults/mods/databases/actions.ts");
const { openForm } = await import("../defaults/mods/databases/conn-form.ts");
const { openExport } = await import("../defaults/mods/databases/export-form.ts");
const { openReview } = await import("../defaults/mods/databases/cell-edit.ts");
const menus = await import("../defaults/mods/databases/menus.ts");
const { rowAnchor } = await import("../defaults/mods/databases/menu-anchor.ts");

const DIR = realpathSync(mkdtempSync(join(tmpdir(), "ff-dblook-")));
const DB = join(DIR, "lantern.db");

Bun.spawnSync(["sqlite3", DB, "create table lanterns(id integer primary key, name text not null, lumens integer, note text); "
  + "insert into lanterns(id, name, lumens, note) with recursive n(i) as (select 1 union all select i + 1 from n limit 40) select i, 'lantern ' || i, i * 10, null from n; "
  + "create table moths(id integer primary key, wing text); create view bright as select * from lanterns where lumens > 200;"]);

let looks = 0;

/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
function use(name: string) {
  looks += 1;
  h.layout = LAYOUTS[name];
  h.shared.layout = `${name}-${looks}`;
}

const key = (k: string, mods: Record<string, boolean> = {}) => ({ key: k, key_char: k.length === 1 ? k : undefined, keystroke: k, modifiers: { shift: false, control: false, alt: false, platform: false, ...mods } });
const LITE = (readonly = false) => ({ id: "sq-1", name: "lantern.db", kind: "sqlite", path: DB, readonly, secret: "none", origin: "saved" });
const PG = { id: "pg-1", name: "lantern-dev", kind: "postgres", host: "db.invalid", port: 5432, user: "ada", database: "lantern", readonly: false, secret: "ask", origin: "saved" };

/** A window (or a pane, `slot`) with no connection. */
async function bare(props: Record<string, unknown> = { overlay: "w1" }) {
  forget();
  const layout = h.shared.layout;

  h.shared = { layout };
  const v: any = new Databases();

  v.init({ folder: DIR, ...props }, cx);
  await until(() => v.dir !== null);
  v.size = { width: 1100, height: 720 };

  return v;
}

/** A window connected to the throwaway file, `lanterns` open in the Rows tab. */
async function opened(props: Record<string, unknown> = { overlay: "w1" }) {
  const v = await bare(props);
  const conn = LITE();

  v.saved = [conn, PG];
  await v.connectTo(conn, cx);
  await until(() => !v.catalog.busy && v.catalog.tables.length > 0);
  openTable(v, v.catalog.tables.find((x: any) => x.name === "lanterns"));
  await until(() => v.rows.set !== null && v.struct.data !== null && !v.rows.busy);
  v.panel = "main";
  await flush();

  return v;
}

/** What a window draws now, as plain data, its throwaway folder named <DIR>. */
const drawn = (v: any, width = 1100): unknown => {
  v.size = { width, height: 720 };

  return JSON.parse(JSON.stringify(treeOf(v.render())).split(DIR).join("<DIR>"));
};

/** Every state the look is pinned in, by name. */
async function states(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const empty = await bare();

  out.empty = drawn(empty);
  const v = await opened();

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
  openExport(v, { table: v.catalog.tables.find((x: any) => x.name === "lanterns") }, cx);
  out.export = drawn(v);
  v.exporting = null;
  v.askPassword(PG, false);
  out.password = drawn(v);
  v.password = null;
  v.forwardAsk = { conn: { ...PG, forward: { kind: "kubectl", namespace: "db", target: "svc/pg", remote: 5432, local: 15432 } }, why: "down", note: null, local: 15432, starting: null };
  out.forward = drawn(v);
  v.forwardAsk = null;
  // The ask before a write (a table emptied through a query tab), then the tab's rename.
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
  const p = await opened({ slot: "s1" });

  out.pane = drawn(p);
  out.paneNarrow = drawn(p, 520);

  return out;
}

test.skipIf(!SQLITE)("nocturne draws what integrate drew, in every state", async () => {
  use("nocturne");
  const now = await states();

  if (!existsSync(FIXTURE)) {
    mkdirSync(`${import.meta.dir}/fixtures/databases`, { recursive: true });
    writeFileSync(FIXTURE, JSON.stringify(now));
    throw new Error(`recorded ${FIXTURE}: run again`);
  }

  const before = JSON.parse(readFileSync(FIXTURE, "utf8"));

  for (const name of Object.keys(before)) expect([name, now[name]]).toEqual([name, before[name]]);
}, 60_000);

/** Whether a drawn tree has an element given `id`. */
const hasId = (tree: unknown, id: string): boolean => JSON.stringify(tree).includes(`["id",["${id}"]]`);

test.skipIf(!SQLITE)("main's plain look: no checker, no art; cards, popovers and the flat veil; the title bar in a window only", async () => {
  use("main");
  const now = await states();

  for (const [name, tree] of Object.entries(now)) {
    const text = JSON.stringify(tree);

    expect([name, text.includes("paint_path")]).toEqual([name, false]);
    expect([name, text.includes("mods/nocturne/art/")]).toEqual([name, false]);
  }

  const rows = JSON.stringify(now.rows);

  expect(rows).toContain('["rounded",[8]]'); // the panels are cards
  expect(rows).toContain('["rounded",[10]]'); // the window's popover frame
  expect(rows).toContain('["h",[40]]'); // the shared title bar
  expect(rows).toContain("mods/nocturne/plain/database.svg");
  expect(hasId(now.rows, "db-head")).toBe(true);
  // In a pane main's header names it: no title bar of its own.
  expect(hasId(now.pane, "db-head")).toBe(false);
  expect(hasId(now.paneNarrow, "db-head")).toBe(false);
  // The tables panel's tabs as a segmented control, labelled.
  expect(hasId(now.rows, "tables-tab-tables")).toBe(true);
  // Popups: the flat veil, upstream's popover.
  for (const name of ["menu", "form", "export", "password", "rename", "review", "forward"]) expect([name, JSON.stringify(now[name]).includes('"#00000059"')]).toEqual([name, true]);
  expect(JSON.stringify(now.menu)).toContain('["mx",[4]]'); // the rows inset in the popover
  // The toggles' checkboxes and the pager's chevrons are line icons.
  expect(JSON.stringify(now.form)).toContain("mods/databases/plain/square");
  expect(rows).toContain("mods/databases/plain/chevron-left.svg");
}, 60_000);

test.skipIf(!SQLITE)("a key's menu stands at the cursor's row in either look: nocturne's frame, a plain card's header", async () => {
  use("nocturne");
  const w = await opened();

  w.panel = "conns";
  // Under the top bar (34), the body's top (12), the frame's top padding (7), the pinned group's rule (20).
  expect(rowAnchor(w, "conns")?.y).toBe(34 + 12 + 7 + 20);
  use("main");
  await flush(); // the look is read once a turn
  // A plain window: the title bar (40), the gutter (6), the card's border and header (27), the rule.
  expect(rowAnchor(w, "conns")?.y).toBe(40 + 6 + 27 + 20);
  const p = await opened({ slot: "s1" });

  p.panel = "conns";
  // A plain pane has no title bar.
  expect(rowAnchor(p, "conns")?.y).toBe(6 + 27 + 20);
  use("nocturne");
}, 60_000);
