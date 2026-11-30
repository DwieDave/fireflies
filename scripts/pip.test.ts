// The picture in picture player (defaults/mods/pip): its bar in sections
// (a dithered seam between), wide and narrow, its ⋯ menu's sections, the keys
// popup, snapping, moving between places, out of Fireflies, parking; the
// native view's events and the key commands it hears; a refused action said in
// the bar; a pane that never gets its video; close ending its loops. Nocturne
// draws what integrate drew (scripts/fixtures/pip/nocturne.json, recorded from
// it); main's plain look draws upstream's. The video itself is a native view:
// no test sees it.
// herdr and gpui are stand-ins (pip-host.ts; mock.module is process-wide: this file runs alone).

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { byId, callOf, context, handler, idOf, kids, newHost, pipServices, standIn, texts, tree, turns, until, use } from "./pip-host.ts";

const host = newHost();

standIn(host);

const pip: typeof import("../defaults/mods/pip/main.ts") = require("../defaults/mods/pip/main.ts");
const { default: Pip, fit, sections, lift, GLYPH_DROP } = pip;
const BEFORE = JSON.parse(readFileSync(`${import.meta.dir}/fixtures/pip/nocturne.json`, "utf8"));
const theme: any = (require("herdr") as any).theme();

type Player = InstanceType<typeof Pip>;

/** A copy opened with `props` on fresh services, its fields then set as a test needs; its services and context. */
function open(props: unknown, extra: Partial<Player> = {}) {
  host.props = props;

  const services = pipServices(host);

  pip.useServices(services.layer);

  const ctx = context();
  const p = new Pip();

  p.init(undefined, ctx.cx);
  Object.assign(p, extra);

  return { p, ...services, ...ctx };
}

/** A window `width` px wide on the video "1:web" (the props as they are). */
const player = (width: number, extra: Partial<Player> = {}) => open(host.props, { width, ...extra }).p;

const plain = (v: unknown) => JSON.parse(JSON.stringify(tree(v)));

const fresh = () => {
  host.props = { of: "1:web" };
  host.store.clear();
  host.runs.length = 0;
  host.opened.length = 0;
  host.closed.length = 0;
  host.calls.length = 0;
  host.panes = [];
  host.focused = null;
  host.native = true;
  host.answer = () => null;
};

/** The bar's row, left to right: control ids ("more" for ⋯) and "|" for a seam. */
function row(p: Player) {
  return kids(p.bar(theme)).slice(1).map((el) => {
    const id = idOf(el);

    return id !== null && id.startsWith("pip-") ? id.slice(4) : "|";
  });
}

test("nocturne draws what integrate drew: the window wide, narrow, paused, hovered, refusing; as a pane; the ⋯ menu; the keys popup", () => {
  fresh();
  use(host, "nocturne");
  host.props = { of: "1:web", overlay: "o7" };
  expect(plain(player(480).render())).toEqual(BEFORE.wide);
  expect(plain(player(260).render())).toEqual(BEFORE.narrow);
  expect(plain(player(480, { playing: false, muted: true }).render())).toEqual(BEFORE.paused);
  expect(plain(player(480, { hover: { id: "toggle", name: "Pause" } }).render())).toEqual(BEFORE.hover);
  expect(plain(player(480, { error: "the view refused" }).render())).toEqual(BEFORE.error);
  expect(plain(open({ of: "1:web", pane: true }, { width: 480 }).p.render())).toEqual(BEFORE.pane);
  expect(plain(open({ menu: ["rewind", "forward", "pane", "out", "snap", "keys"], playing: true, muted: false }, { cursor: 3 }).p.render())).toEqual(BEFORE.menu);
  expect(plain(open({ keys: true }).p.render())).toEqual(BEFORE.keys);
});

test("main's plain look: no checker, line icons where the set has them (« ❚❚ » stay glyphs), upstream's popovers and selected row", () => {
  fresh();
  use(host, "main");
  host.props = { of: "1:web", overlay: "o7" };

  const bar = JSON.stringify(plain(player(480).render()));

  expect(bar).not.toContain("paint_path");

  for (const icon of ["arrow-left", "panel-left", "pin", "maximize-2", "keyboard", "x"]) expect([icon, bar.includes(`mods/nocturne/plain/${icon}.svg`)]).toEqual([icon, true]);

  expect(texts(plain(player(480).bar(theme)))).toEqual(["picture in picture", "«", "❚❚", "»"]);
  // Narrow: ⋯ is the line icon.
  expect(JSON.stringify(plain(player(260).bar(theme)))).toContain("plain/ellipsis.svg");

  const menu = JSON.stringify(plain(open({ menu: ["rewind", "snap"], playing: true }, { cursor: 0 }).p.render()));

  expect(menu).toContain('"rounded",[8]');
  expect(menu).toContain('"bg",["#1c1c1c"]');
  expect(menu).not.toContain("paint_path");
  expect(JSON.stringify(plain(open({ keys: true }).p.render()))).toContain('"rounded",[10]');
  use(host, "nocturne");
});

test("wide, the bar is four sections with a seam between: where it came from, playback, where it goes, the window's own", () => {
  fresh();
  expect(row(player(480))).toEqual(["back", "|", "rewind", "toggle", "forward", "mute", "|", "pane", "park", "out", "|", "snap", "keys", "close"]);

  // A seam: a short dithered upright, not a control (no id, no click): 1 px
  // wide, 8 tall (the icons are 12, the bar 21), its dots half lit, in the
  // seam tone (a step darker than the icons' dim); its 8 px place, the seam in the middle.
  const seam = kids(player(480).bar(theme))[2];

  expect([callOf(seam, "w"), callOf(seam, "h"), callOf(seam, "mx"), callOf(seam, "on_click").length, kids(seam).length]).toEqual([[[1]], [[8]], [[3.5]], 0, 1]);
  expect(kids(seam)[0]?.kind).toContain(`"checker":"${pip.seamTone(theme)}"`);
  // As a pane (◧ is the window's): its section keeps ⤓ ⇱.
  host.props = { of: "1:web", pane: true };
  expect(row(player(480, { inPane: true }))).toEqual(["back", "|", "rewind", "toggle", "forward", "mute", "|", "park", "out", "|", "snap", "keys", "close"]);
});

test("narrow, what doesn't fit goes into ⋯ (before ✕): a section left empty takes its seam along", () => {
  fresh();

  const widths = [480, 344, 343, 300, 260, 240];
  const rows = widths.map((w) => row(player(w)));

  // 344 px: everything (eleven controls, three seams, the title's room).
  expect(rows[1]).toEqual(["back", "|", "rewind", "toggle", "forward", "mute", "|", "pane", "park", "out", "|", "snap", "keys", "close"]);
  // A px less: the snapping toggle and ? go into ⋯ (it takes a place itself).
  expect(rows[2]).toEqual(["back", "|", "rewind", "toggle", "forward", "mute", "|", "pane", "park", "out", "|", "more", "close"]);
  expect(rows[3]).toEqual(["back", "|", "rewind", "toggle", "forward", "mute", "|", "pane", "park", "|", "more", "close"]);
  expect(rows[4]).toEqual(["back", "|", "rewind", "toggle", "mute", "|", "park", "|", "more", "close"]);
  // The window's narrowest.
  expect(rows[5]).toEqual(["back", "|", "toggle", "mute", "|", "park", "|", "more", "close"]);

  for (const r of rows) {
    // Never a seam at an end, never two together; play / pause and close always stay.
    expect(r[0]).not.toBe("|");
    expect(r.join(" ")).not.toContain("| |");
    expect(r).toEqual(expect.arrayContaining(["toggle", "close"]));
    expect(r.at(-1)).toBe("close");
  }

  // What fits is counted with its seams: the bar's row is never wider than the window.
  const widthOf = (r: string[]) => 8 + 70 + r.filter((x) => x !== "|").length * 22 + r.filter((x) => x === "|").length * 8;

  for (const [i, w] of widths.entries()) expect(widthOf(rows[i] ?? [])).toBeLessThanOrEqual(w);

  // The tightest: two controls and ⋯.
  expect(fit(player(100).controls(), 100).shown.map((c) => c.id)).toEqual(["toggle", "close"]);
});

test("sections() cuts a run of controls where the section changes; an empty run gives none", () => {
  const c = (id: string, section: string) => ({ id, section });

  expect(sections([c("a", "x"), c("b", "x"), c("d", "y"), c("e", "x")]).map((s) => s.map((x) => x.id))).toEqual([["a", "b"], ["d"], ["e"]]);
  expect(sections([])).toEqual([]);
});

test("the ⋯ menu lists the controls that went into it in the same sections, a dithered rule between; its height counts them", () => {
  fresh();

  const p = player(240);
  const more = fit(p.controls(), 240).more.map((c) => c.id);

  expect(more).toEqual(["rewind", "forward", "pane", "out", "snap", "keys"]);
  p.openMore(more);
  expect(host.opened.at(-1)).toMatchObject({ mod: "pip", kind: "popup", height: 6 * 26 + 2 * 9 + 10, props: { menu: more } });

  const m = open({ menu: more, playing: true, muted: false }, { cursor: 0 }).p;
  const menu = m.renderMenu(theme);
  const kinds = kids(menu).map((el) => {
    const id = idOf(el);

    return id !== null && id.startsWith("pm-") ? id.slice(3) : "rule";
  });

  expect(kinds).toEqual(["rewind", "forward", "rule", "pane", "out", "rule", "snap", "keys"]);
  // Its rules in the bar's seams' tone.
  expect(kids(kids(kids(menu)[2])[0])[0]?.kind).toContain(`"checker":"${pip.seamTone(theme)}"`);
  // The cursor walks the rows alone (the rules aren't stops): from ⇱ (3) j goes to the toggle (4).
  expect(pip.menuMove("j", 3, 6)).toBe(4);
  // The row under the cursor is lit by its index among the rows, past a rule too.
  m.cursor = 3;
  expect(callOf(byId(m.renderMenu(theme), "pm-out"), "text_color")[0]?.[0]).toBe(theme.foreground);
});

test("the ⋯ menu's keys: j k move, enter picks (the popup closes, the player gets the command), esc and q close", () => {
  fresh();

  const o = open({ menu: ["rewind", "snap", "keys"], overlay: "o9" });
  const press = (key: string) => handler(o.p.render(), "on_key_down")({ key, modifiers: {} }, o.cx);

  press("j");
  press("j");
  press("j");
  expect(o.p.cursor).toBe(0);
  press("k");
  expect(o.p.cursor).toBe(2);
  press("enter");
  expect(host.closed).toEqual(["o9"]);
  expect(host.runs).toEqual([["pip.keys", {}]]);
  press("escape");
  press("q");
  expect(host.closed).toEqual(["o9", "o9", "o9"]);
});

test("every mark sits on the bar's middle line: an svg centres on its box, each glyph is lifted by its own drop", () => {
  fresh();

  // Where each glyph's ink sat on Developer's shot (zoom 0.9, 2× pixels: the
  // bar's middle at 42.5, its svg there too), in device pixels below it.
  const measured: Record<string, number> = { "↩": 0.7, "«": 0.5, "❚❚": 1.6, "»": 0.5, "◧": 1.7, "⤓": 0.5, "⇱": 1.5, "?": -0.5, "✕": 1 };

  expect([...GLYPH_DROP.keys()].sort()).toEqual(Object.keys(measured).sort());

  for (const [g, drop] of Object.entries(measured)) {
    // The lift is in px of the bar's 11 px text; the window scales it by the zoom, the screen by 2.
    expect([g, Math.abs(lift(g, 11) * 0.9 * 2 - drop) <= 0.25]).toEqual([g, true]);
    // At zoom 1 the text and the lift grow alike: the ink lands in the middle all the same.
    expect([g, Math.abs(lift(g, 11) * 1 * 2 - drop / 0.9) <= 0.3]).toEqual([g, true]);
  }

  // In the ⋯ menu (12 px text) the lift grows with the text.
  expect(lift("❚❚", 12)).toBeGreaterThan(lift("❚❚", 11));
  expect(lift("▶", 11)).toBe(0); // not measured: left where its font puts it

  // Drawn: each glyph moved up by its lift; the svg (sound) not moved.
  const bar = player(480).bar(theme);
  const markOf = (id: string) => kids(byId(bar, `pip-${id}`))[0];

  expect(callOf(markOf("toggle"), "top")).toEqual([[-lift("❚❚", 11)]]);
  expect(callOf(markOf("close"), "top")).toEqual([[-lift("✕", 11)]]);
  expect(callOf(markOf("keys"), "top")).toEqual([[-lift("?", 11)]]); // ? sat high: moved down
  expect(callOf(markOf("mute"), "top")).toEqual([]);

  // Every place on the bar is its full height, its mark centred in it.
  for (const id of ["back", "toggle", "mute", "keys", "close"]) expect([id, callOf(byId(bar, `pip-${id}`), "items_center").length, callOf(byId(bar, `pip-${id}`), "h_full").length]).toEqual([id, 1, 1]);
});

test("the keys popup is as tall as its list: a popup sizes to its content, and the overview inside fills it absolutely", () => {
  fresh();
  player(480).openKeys();

  const spec = host.opened.at(-1);

  expect(spec).toMatchObject({ mod: "pip", kind: "popup", width: 340, props: { keys: true } });

  const k = open({ keys: true }).p.renderKeys(theme);

  // Its own height, the popup's: never size_full (0 in a popup that fits its content).
  expect(callOf(k, "h")).toEqual([[spec.height]]);
  expect(callOf(k, "size_full")).toEqual([]);
  expect(spec.height).toBeGreaterThan(200);
  // Centred on the player: its window (props().overlay), where the core draws it now.
  host.props = { of: "1:web", overlay: "o7" };
  player(480).openKeys();
  expect(host.opened.at(-1).at).toEqual({ over: "o7" });
  // As a pane: on its pane (the one it noted).
  host.panes = [{ pane: "p4", mod: "pip", parked: false }];
  open({ of: "1:web", pane: true }, { width: 480 }).p.openKeys();
  expect(host.opened.at(-1).at).toEqual({ over: "p4" });
});

test("the seam tone: a third of the way from the icons' dim to the edge (tones.ts), one small step darker", () => {
  const moonfly: any = { dim: "#5F6D6D", input: "#323437", background: "#080808" };
  const edge = moonfly.input; // moonfly's input is opaque: the edge is it

  expect(pip.seamTone(moonfly)).toBe("#505a5b");

  const lum = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).reduce((a, b) => a + b, 0);

  // Darker than the dim, still well above the edge (the hover colour): a step, not gone.
  expect(lum(pip.seamTone(moonfly))).toBeLessThan(lum(moonfly.dim));
  expect(lum(pip.seamTone(moonfly)) - lum(edge)).toBeGreaterThan((lum(moonfly.dim) - lum(edge)) / 2);
  // Not a hex colour: the dim as it was.
  const red: any = "red";

  expect(pip.mix(red, "#000000", 0.5)).toBe(red);
});

test("snapping: on unless set false; the toggle (s, pip.snap, the bar's magnet) flips the shared mode and the window now", () => {
  fresh();
  expect(pip.snapOn()).toBe(true);
  host.props = { of: "1:web", overlay: "o7" };

  const p = player(480);
  // The magnet: in the accent while on, dim off; its name says which.
  const mark = (pl: Player) => kids(byId(pl.bar(theme), "pip-snap"))[0];

  expect(callOf(mark(p), "text_color")).toEqual([[theme.accent]]);
  p.command(pip.keyControl({ key: "s", key_char: "s" }) ?? "keys");
  expect(host.store.get("pip.snap")).toBe(false);
  expect(host.runs.at(-1)).toEqual(["overlay.snap", { id: "o7", on: false }]);
  expect(callOf(mark(p), "text_color")).toEqual([[theme.dim]]);
  // Set, not flipped: pip.snap:on.
  p.command(pip.parseCommand("snap:on") ?? "keys");
  expect([host.store.get("pip.snap"), host.runs.at(-1)]).toEqual([true, ["overlay.snap", { id: "o7", on: true }]]);
  // As a pane there's no window to tell: the mode alone.
  host.runs.length = 0;
  host.props = { of: "1:web", pane: true };
  player(480, { inPane: true }).command("snap");
  expect([host.store.get("pip.snap"), host.runs]).toEqual([false, []]);
});

test("from place to place: shift with the arrows and H J K L move the window over the pane grid (overlay.snap to)", () => {
  fresh();

  const key = (k: string, c: string | null = null, shift = false) => pip.keyControl({ key: k, key_char: c, modifiers: { shift } });

  expect([key("left", null, true), key("right", null, true), key("up", null, true), key("down", null, true)]).toEqual(["to:left", "to:right", "to:up", "to:down"]);
  expect([key("h", "H", true), key("l", "L", true), key("k", "K", true), key("j", "J", true)]).toEqual(["to:left", "to:right", "to:up", "to:down"]);
  // Unshifted they stay what they were: 10 s back / on, pause.
  expect([key("left"), key("right"), key("h", "h"), key("k", "k")]).toEqual(["rewind", "forward", "rewind", "toggle"]);
  // Commands too, for keys.json: pip.to:<place | direction>.
  expect(pip.parseCommand("to:bottom-right")).toBe("to:bottom-right");
  expect(pip.parseCommand("to:middle")).toBeNull();
  host.props = { of: "1:web", overlay: "o7" };
  player(480).command("to:up");
  player(480).command("to:top-left");
  expect(host.runs).toEqual([["overlay.snap", { id: "o7", to: "up" }], ["overlay.snap", { id: "o7", to: "top-left" }]]);
  // A pane doesn't move.
  host.runs.length = 0;
  host.props = { of: "1:web", pane: true };

  const pane = open(host.props, { width: 480, inPane: true });

  pane.p.key({ key: "left", modifiers: { shift: true } } as any, pane.cx);
  expect([host.runs, pane.seen.stopped]).toEqual([[], 0]);

  // Every key it takes is listed in ?.
  const listed = pip.KEYS.map(([k]) => k).join(" ");

  for (const k of ["s", "H", "L", "K", "J", "⇧←", "⇧→", "⇧↑", "⇧↓"]) expect([k, listed.includes(k)]).toEqual([k, true]);
});

test("its keys: space pauses on the view, esc gives the keyboard back to the pane, a key with cmd is left alone", () => {
  fresh();
  host.props = { of: "1:web", overlay: "o7" };

  const o = open(host.props, { width: 480 });
  const press = (key: string, key_char: string | null, modifiers: Record<string, boolean> = {}) => handler(o.p.render(), "on_key_down")({ key, key_char, modifiers }, o.cx);

  press("space", " ");
  expect(host.calls.at(-1)).toEqual(["pip", "pip.toggle", {}]);
  press("escape", null);
  expect(host.runs.at(-1)).toEqual(["overlay.focus", { dir: "none" }]);
  press("k", "k", { platform: true });
  expect(host.calls.length).toBe(1);
  expect(o.seen.stopped).toBe(2);
});

test("out of Fireflies, the window gets the mode and the colours of its seams and its lit toggle, then goes", () => {
  fresh();
  host.store.set("pip.snap", false);
  host.props = { of: "1:web", overlay: "o7" };
  player(480).command("out");

  const [, action, args] = host.calls.at(-1) ?? [];

  expect(action).toBe("pip.popOut");
  expect(args.snap).toBe(false);
  expect(args.colors).toMatchObject({ accent: theme.accent, seam: pip.seamTone(theme), dim: theme.dim });
  expect(host.closed).toEqual(["o7"]);
});

test("park (⤓, P): the chip is made parked, never a pane in the tab for a moment; unparked, the window comes back", () => {
  fresh();
  host.props = { of: "1:web", overlay: "o7" };
  host.focused = { pane: "p1" };

  const p = player(480);

  p.intoPane(true);

  const [name, args] = host.runs.at(-1) ?? [];

  expect(name).toBe("pane.split");
  expect(args).toMatchObject({ direction: "right", pane: "p1", mod: "pip", park: true, props: { of: "1:web", pane: true, park: true } });
  // Into a pane (◧) lays it out, as before; with nothing focused, at the tab's right edge.
  host.focused = null;
  p.intoPane(false);
  expect(host.runs.at(-1)?.[1]).toEqual({ edge: "right", mod: "pip", props: { of: "1:web", pane: true } });
  // The chip's copy hears `unpark` (a click on the chip): the window, snapping as the mode is.
  host.props = { of: "1:web", pane: true, park: true };
  open(host.props, { width: 480, inPane: true, parks: true, closing: false }).p.unpark();
  expect(host.opened.at(-1)).toMatchObject({ mod: "pip", kind: "window", key: "pip", snap: true, props: { of: "1:web" } });
  // A pane that isn't a chip doesn't.
  host.opened.length = 0;
  open(host.props, { width: 480, inPane: true, parks: false }).p.unpark();
  expect(host.opened).toEqual([]);
});

test("the view's events: how it plays fits the window to the video; pip.moved notes the pane made and goes; another shape is passed over", () => {
  fresh();
  host.props = { of: "1:web", overlay: "o7" };

  const o = open(host.props, { width: 480 });

  return Effect.runPromise(Effect.gen(function* () {
    o.send("not json");
    o.send(JSON.stringify({ event: "pip.state", data: { result: "paused", muted: true, width: 1280, height: 720 } }));
    yield* until(() => !o.p.playing);
    expect([o.p.playing, o.p.muted]).toEqual([false, true]);
    expect(host.runs.at(-1)).toEqual(["overlay.resizable", { id: "o7", resizable: { min: [240, 158], aspect: 1280 / 720, chrome: [2, 24] } }]);
    // The same shape again: no new resize.
    o.send(JSON.stringify({ event: "pip.state", data: { result: "playing", width: 1280, height: 720 } }));
    yield* until(() => o.p.playing);
    expect(host.runs.length).toBe(1);
    // Into a pane, then the new pane takes the video: it is noted, this window goes.
    o.p.intoPane(false);
    host.panes = [{ pane: "p8", mod: "pip", parked: false }];
    o.send(JSON.stringify({ event: "pip.moved" }));
    yield* until(() => host.closed.length > 0);
    expect(host.store.get("pip.pane")).toEqual({ of: "1:web", pane: "p8", park: false });
    expect(host.closed).toEqual(["o7"]);
  }));
});

test("key commands: pip.toggle reaches the view, focus takes the keyboard; a refused action is said in the bar's title", () => {
  fresh();
  host.props = { of: "1:web", overlay: "o7" };
  host.answer = (action) => {
    if (action === "pip.mute") throw new Error("no such view: pip");

    return null;
  };

  const o = open(host.props, { width: 480 });

  return Effect.runPromise(Effect.gen(function* () {
    o.say("pip.toggle");
    o.say("focus");
    yield* until(() => o.seen.focused > 0);
    expect(host.calls).toContainEqual(["pip", "pip.toggle", {}]);
    o.say("pip.mute");
    yield* until(() => o.p.error !== null);
    expect(texts(plain(o.p.bar(theme)))[0]).toBe("no such view: pip");
  }));
});

test("timers on the copy's clock: the view is asked how it plays at 0.5 s; a pane that gets no video by 1.5 s closes", () => {
  fresh();
  host.props = { of: "1:web", pane: true };
  host.panes = [{ pane: "p4", mod: "pip", parked: false }];
  host.answer = (action) => (action === "state" ? { content: null } : null);

  const o = open(host.props, { width: 480 });

  return Effect.runPromise(Effect.gen(function* () {
    o.advance(500);
    yield* until(() => host.calls.some(([, a]) => a === "pip.sync"));
    expect(host.calls.map(([, a]) => a)).toContain("pip.sync");
    yield* turns;
    expect(host.runs).toEqual([]);
    o.advance(1000);
    yield* until(() => host.runs.length > 0);
    expect(host.runs).toEqual([["pane.close", { pane: "p4" }]]);
  }));
});

test("a chip parks once it shows the video; unparked by hand, the window comes back", () => {
  fresh();
  host.props = { of: "1:web", pane: true, park: true };
  host.panes = [{ pane: "p4", mod: "pip", parked: false }];
  host.answer = (action) => (action === "state" ? { content: { session: { showing: true } } } : null);

  const o = open(host.props, { width: 480 });

  return Effect.runPromise(Effect.gen(function* () {
    o.advance(250);
    yield* until(() => host.runs.length > 0);
    expect(host.runs).toEqual([["pane.park", { pane: "p4" }]]);
    host.panes = [{ pane: "p4", mod: "pip", parked: true }];
    o.advance(250);
    yield* until(() => o.p.wasParked);
    host.panes = [{ pane: "p4", mod: "pip", parked: false }];
    o.advance(250);
    yield* until(() => host.opened.length > 0);
    expect(host.opened).toMatchObject([{ mod: "pip", kind: "window", props: { of: "1:web" } }]);
  }));
});

test("close: the window's video no longer the shown one, every loop ended", () => {
  fresh();
  host.props = { of: "1:web", overlay: "o7" };

  const o = open(host.props, { width: 480 });

  expect(host.store.get("pip.player")).toBe("1:web");
  expect(o.p.fx?.running()).toBeGreaterThan(0);

  return Effect.runPromise(Effect.gen(function* () {
    yield* Effect.tryPromise({ try: () => o.p.close() ?? Promise.reject(new Error("no runtime")), catch: (cause) => new Error(String(cause)) });
    expect(host.store.get("pip.player")).toBeNull();
    expect(o.p.fx?.running()).toBe(0);
  }));
});

test("without native views (stock Herdr): a line instead of the video, no loop started", () => {
  fresh();
  host.native = false;

  const o = open(host.props, { width: 480 });

  expect(texts(plain(o.p.render()))).toContain("Picture in picture needs native views (macOS).");
  expect(o.p.fx?.running()).toBe(0);
  expect(host.store.has("pip.player")).toBe(false);
});
