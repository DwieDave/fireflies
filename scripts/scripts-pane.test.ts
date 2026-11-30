// The script runner's deck as a normal pane (scripts/place.ts,
// docs/mods-in-panes.md): no frame in a pane, esc and running a script
// leave it open (q closes it), its height is the pane's, moving it between
// the tab and a pane keeps the filter and cursor, and q / ctrl-t find its own
// pane by slot. Stand-ins for gpui and herdr (mock.module is process-wide:
// this file runs alone).
import { test, expect, beforeEach } from "bun:test";
import { find, texts, cx as mkcx } from "./dialog-stubs.ts";
import { newHost, scriptsServices, standIn } from "./scripts-host.ts";

const host = newHost();

standIn(host, {}, { gpui: false });

beforeEach(() => {
  host.store.clear();
  host.runs.length = 0;
  host.closed.length = 0;
  host.opened.length = 0;
  host.panes = [];
  host.spaces = [];
  host.focused = null;
  host.props = { overlay: "d1", folder: "/src" };
});

const { default: Deck, useServices }: typeof import("../defaults/mods/scripts/main.ts") = require("../defaults/mods/scripts/main.ts");

function open(props: any) {
  host.props = props;
  useServices(scriptsServices(host).layer);
  const d: any = new Deck();
  const c = mkcx();
  c.timer = { after(_ms: number, f: Function) { f(c); }, every() {} };
  d.init({}, c);
  d.scripts = [{ id: "bun:test", name: "test", runner: "bun", cmd: "bun test", manifest: "package.json", admin: false }];
  d.looking = false;
  return { d, c, draw: () => d.render() };
}
const k = (name: string, mods: any = {}) => ({ key: name, key_char: name.length === 1 ? name : null, modifiers: { shift: false, control: false, platform: false, alt: false, ...mods } });
const press = (o: any, name: string, mods: any = {}) => { o.draw(); o.d.onKey(k(name, mods), o.c, o.d.items); };
const closes = () => host.runs.filter(([n]: any) => n === "pane.close");

test("in a pane: no frame, the ⧉ out over the tab; over the tab: its frame and ◧", () => {
  let o = open({ folder: "/src", slot: "s1" });
  let r: any = o.draw();
  expect(r.calls.border).toBeUndefined();
  expect(texts(find(r, "scripts-move"))).toContain("⧉");
  expect(find(r, "scripts-move")!.calls.tooltip?.[0]).toBe("Out over the tab · ctrl-t");

  o = open({ folder: "/src", overlay: "d1" });
  r = o.draw();
  expect(r.calls.border?.[0]).toBe(1);
  expect(texts(find(r, "scripts-move"))).toContain("◧");
});

test("a pane's height is its own: a taller pane lists more rows", () => {
  const o = open({ folder: "/src", slot: "s1" });
  o.draw();
  const small = o.d.page;
  o.d.height = 900;
  o.draw();
  expect(o.d.page).toBeGreaterThan(small);
  o.d.height = 120; // shorter than the deck's own parts: still draws
  expect(() => o.draw()).not.toThrow();
});

test("esc leaves a pane open; q closes its own pane (by slot); over the tab q closes the overlay", () => {
  host.panes = [{ pane: "p7", mod: "scripts", props: { folder: "/x", slot: "x" } }, { pane: "p2", mod: "scripts", props: { folder: "/src", slot: "s1" } }];
  const o = open({ folder: "/src", slot: "s1" });
  press(o, "escape");
  expect(closes()).toEqual([]);
  expect(host.closed).toEqual([]);
  press(o, "q");
  expect(closes()).toEqual([["pane.close", { pane: "p2" }]]);

  const w = open({ folder: "/src", overlay: "d1" });
  press(w, "q");
  expect(host.closed).toContain("d1");
});

test("the foot names q close where it has room: nothing to run; not on a script's full bar, nor while the filter types", () => {
  const o = open({ folder: "/src", overlay: "d1" });
  let r: any = o.draw();
  expect(find(r, "k-run")).toBeDefined();
  expect(find(r, "k-close")).toBeUndefined();
  o.d.scripts = [];
  r = o.draw();
  expect(texts(find(r, "k-close"))).toEqual(["q", "close"]);
  o.d.typing = true;
  r = o.draw();
  expect(find(r, "k-close")).toBeUndefined();
});

test("ctrl-t moves the deck into a pane and back out, with its filter and cursor", () => {
  host.focused = { pane: "p1" };
  const w = open({ folder: "/src", on: "vps", overlay: "d1" });
  w.d.query = "te";
  w.d.cursor = 0;
  press(w, "t", { control: true });
  const split = host.runs.find(([n]: any) => n === "pane.split");
  expect(split?.[1]).toMatchObject({ direction: "auto", pane: "p1", mod: "scripts", props: { folder: "/src", on: "vps" } });
  expect(typeof split?.[1].props.slot).toBe("string");
  expect(host.closed).toContain("d1");

  host.panes = [{ pane: "p3", mod: "scripts", props: split?.[1].props }];
  const p = open(split?.[1].props);
  expect(p.d.overlay).toBe(null);
  expect(p.d.query).toBe("te");
  expect(p.d.cursor).toBe(0);
  expect(host.store.get("scripts.handover")).toBe(null);

  host.runs.length = 0;
  press(p, "t", { control: true });
  expect(host.opened.at(-1)).toMatchObject({ mod: "scripts", kind: "dialog", props: { folder: "/src", on: "vps", focus: "pick" } });
  expect(closes()).toEqual([["pane.close", { pane: "p3" }]]);
  expect((host.store.get("scripts.deck") as any)?.id).toBe("ov1");
  expect(open({ ...host.opened.at(-1).props, overlay: "o9" }).d.query).toBe("te");
});

// Opened without a folder (mod.open {name: "scripts"}, the palette's Scripts in any
// layout, or a scripts pane) it reads the shown space's, as nocturne's opener finds it.
const space = (over: any) => ({ id: "s1", name: "themes", active: true, attached: false, folder: "/home/a", machine: null, tabs: [{ id: "t1", active: true }], ...over });

test("a folder given (nocturne's opener) is the folder, on its machine; none given is looked up", () => {
  host.spaces = [space({ attached: true, folder: "/elsewhere" })];
  const given = open({ folder: "/src", on: "box", overlay: "d1" });
  expect([given.d.folder, given.d.on]).toEqual(["/src", "box"]);
  const none = open({ overlay: "d1" });
  expect([none.d.folder, none.d.on]).toEqual(["/elsewhere", null]);
});

test("opened without one: the space's own folder, else the focused terminal's, else a terminal's in the shown tab", () => {
  host.spaces = [space({ attached: true, folder: "/repo", machine: "lab" })];
  expect([open({ slot: "s9" }).d.folder, open({ slot: "s9" }).d.on]).toEqual(["/repo", "lab"]);
  // not chosen for the space: the focused terminal's live folder
  host.spaces = [space({})];
  host.panes = [{ pane: "p1", tab: "t1", terminal: "1:a", cwd: "/work/app", focused: true }, { pane: "p2", tab: "t1", terminal: null, mod: "scripts" }];
  host.focused = { pane: "p1", cwd: "/work/app" };
  expect(open({ slot: "s9" }).d.folder).toBe("/work/app");
  // the scripts pane itself has the focus (a mod pane, no folder): a terminal's in the tab
  host.focused = { pane: "p2", cwd: null };
  expect(open({ slot: "s9" }).d.folder).toBe("/work/app");
  // no terminal with a folder: the space's folder
  host.panes = [];
  expect(open({ slot: "s9" }).d.folder).toBe("/home/a");
});
