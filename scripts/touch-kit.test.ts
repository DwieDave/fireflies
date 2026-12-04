// The foundation of the mods on a phone (docs/touch-mods.md): the kit's
// Device (herdr's device(), a desktop when the app has none) and its test
// layer, the manifest's forms, the look's density, the touch parts drawn in
// both looks at both densities, and menu-place's hold menu and press
// recognizer. Stand-ins for gpui and herdr (mock.module is process-wide:
// this file runs alone).
import { test, expect, mock } from "bun:test";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { Effect } from "effect";
import { DESKTOP, Device, device, formsOf, readDevice, FORMS } from "@fireflies/kit";
import { PHONE, PHONE_SIZE, TABLET, deviceTest } from "@fireflies/kit/testing";
import { make, tree, byId, callOf, texts, layouts, theme } from "./draw-record.ts";

const dev = deviceTest(DESKTOP);
let LAYOUT: unknown = layouts.nocturne;
let NAME = "nocturne-0";
let looks = 0;
mock.module("gpui-kit", () => ({ div: make("div"), svg: make("svg"), img: make("img"), PathBuilder: { fill: () => make("path")() }, Background: { checkerboard: (...a: unknown[]) => ({ checker: a }) }, View: class {} }));
mock.module("gpui-base", () => ({ h_flex: make("h_flex"), v_flex: make("v_flex") }));
mock.module("herdr", () => ({
  settings: () => ({ zoom: 1, ui_font_family: "Departure Mono" }), window: () => ({ platform: "macos" }), theme: () => theme,
  layout: () => LAYOUT, shared: (k: string) => (k === "layout" ? NAME : null), device: () => dev.device(),
}));
(globalThis as any).window = { paint_path: (...a: unknown[]) => make("paint_path")(...a) };

const look = await import("@fireflies/look");
const mp = await import("@fireflies/menu-place");
const t: any = theme;

/** Draws from the next turn in `name`'s look on `d`. */
const on = (name: "nocturne" | "main", d = PHONE) => Effect.runPromise(Effect.gen(function* () {
  LAYOUT = layouts[name];
  looks += 1;
  NAME = `${name}-${looks}`;
  dev.set(d);
  yield* Effect.yieldNow;
}));
const json = (v: unknown) => JSON.stringify(tree(v));
const has = (v: unknown, call: string, ...args: unknown[]) => json(v).includes(JSON.stringify([call, args]));

// ---- the device

test("readDevice: the app's device() decoded; no device(), a wrong shape or a throw is the desktop", () => {
  expect(readDevice({})).toEqual(DESKTOP);
  expect(readDevice({ device: () => PHONE })).toEqual(PHONE);
  expect(readDevice({ device: () => ({ form: "watch", pointer: "coarse", insets: PHONE.insets }) })).toEqual(DESKTOP);
  expect(readDevice({ device: () => { throw new Error("gone"); } })).toEqual(DESKTOP);
  expect(readDevice({ device: "phone" })).toEqual(DESKTOP);
  expect(DESKTOP).toEqual({ form: "desktop", pointer: "fine", insets: { top: 0, right: 0, bottom: 0, left: 0 } });
});

test("the Device service: the test layer says the phone, and changes when told", () => Effect.runPromise(Effect.gen(function* () {
  const d = deviceTest();
  const first = yield* device.pipe(Effect.provide(d.layer));
  d.set(TABLET);
  const second = yield* Device.use((x) => x.current).pipe(Effect.provide(d.layer));
  expect([first.form, first.pointer, first.insets.bottom]).toEqual(["phone", "coarse", 34]);
  expect(second.form).toBe("tablet");
  expect(PHONE_SIZE).toEqual({ width: 393, height: 852 });
})));

test("formsOf: a mod.json's forms, the desktop only when left out or wrong", () => {
  expect(formsOf('{"place":"none","forms":["desktop","phone"]}')).toEqual(["desktop", "phone"]);
  expect(formsOf('{"place":"none"}')).toEqual(["desktop"]);
  expect(formsOf('{"forms":["desktop","watch"]}')).toEqual(["desktop"]);
  expect(formsOf("not json")).toEqual(["desktop"]);
  expect(FORMS).toEqual(["desktop", "phone", "tablet"]);
});

test("every shipped mod.json says its forms or none (the desktop): none in another shape", () => {
  const root = `${import.meta.dir}/../defaults/mods`;
  for (const m of readdirSync(root)) {
    const path = `${root}/${m}/mod.json`;
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    const raw = JSON.parse(text).forms;
    expect([m, raw === undefined || (Array.isArray(raw) && raw.every((f: string) => FORMS.includes(f as any)))]).toEqual([m, true]);
    expect(formsOf(text)).toContain("desktop");
  }
});

// ---- the density

test("density: the desktop's sizes on a mouse, a finger's on the phone (rows 56, text 14, targets 44), the insets carried", () => Effect.runPromise(Effect.gen(function* () {
  yield* Effect.promise(() => on("nocturne", DESKTOP));
  const desk = look.density();
  expect([desk.touch, desk.keys, desk.row, desk.text, desk.hit]).toEqual([false, true, 28, 12, 22]);
  expect(look.keysShown()).toBe(true);
  expect(look.dense(1, 2)).toBe(1);
  yield* Effect.promise(() => on("nocturne", PHONE));
  const ph = look.density();
  expect([ph.touch, ph.phone, ph.keys, ph.row, ph.text, ph.hit, ph.button, ph.insets.bottom]).toEqual([true, true, false, 56, 14, 44, 48, 34]);
  expect([look.touch(), look.phone(), look.keysShown(), look.dense(1, 2)]).toEqual([true, true, false, 2]);
  const tab = look.densityOf(TABLET);
  expect([tab.touch, tab.phone, tab.row]).toEqual([true, false, 56]);
})));

test("the device is read from the app once a turn; the next turn reads it again", () => Effect.runPromise(Effect.gen(function* () {
  yield* Effect.promise(() => on("nocturne", PHONE));
  expect(look.phone()).toBe(true);
  dev.set(DESKTOP);
  expect(look.phone()).toBe(true); // this turn's
  yield* Effect.yieldNow;
  expect(look.phone()).toBe(false);
})));

// ---- the parts, both looks, both densities

const go = () => {};
const parts = () => {
  const d = look.density();
  return {
    d,
    head: look.sheetHead(t, d, { id: "h", title: "feat/ios-concept", sub: "studio · fireflies", art: "moon-6", plain: "git-branch", back: go, more: go }),
    chips: look.chipRow(t, d, "tabs", [{ id: "c1", label: "changes 4", on: true, go }, { id: "c2", label: "log", on: false, go }]),
    group: look.groupHead(t, d, "Changes · 3", { id: "g", label: "stage all", go }),
    row: look.touchRow(t, d, { id: "r", mark: "M", markColor: t.working, title: "phone.css", sub: "prototypes/ios-concept", trail: "+9 −2", lit: true }),
    bar: look.actionBar(t, d, "bar", [look.barButton(t, d, { id: "b1", label: "amend", grow: 1, go }), look.barButton(t, d, { id: "b2", label: "commit 1", solid: true, grow: 2, go })]),
    held: look.heldMenu(t, d, { id: "m", title: "phone.css · held", items: [{ id: "m1", label: "Stage", go }, { id: "m2", label: "Discard…", danger: true, go }], close: go }, PHONE_SIZE),
  };
};

for (const name of ["nocturne", "main"] as const) {
  test(`${name} on the phone: rows 56, targets 44, the bar clear of the home indicator, the held menu at the foot`, async () => {
    await on(name, PHONE);
    const p = parts();
    expect(has(p.row, "min_h", 56)).toBe(true);
    expect(has(p.row, "text_size", 14)).toBe(true);
    expect(has(byId(p.head, "h-back"), "size", 44) && has(byId(p.head, "h-more"), "size", 44)).toBe(true);
    expect(has(byId(p.chips, "c1"), "h", 44) && has(p.chips, "h", 32)).toBe(true);
    expect(texts(p.chips)).toEqual(["changes 4", "log"]);
    expect(has(byId(p.group, "g"), "h", 44)).toBe(true);
    expect(has(p.bar, "pb", 12 + 34)).toBe(true);
    expect(has(byId(p.bar, "b2"), "h", 48)).toBe(true);
    // the menu: across the view less 8 each side, its foot 8 above the bottom inset
    const box = byId(p.held, "m-box");
    const height = 40 + 6 + 2 * 56;
    expect([callOf(box, "left")[0], callOf(box, "top")[0], callOf(box, "w")[0], callOf(box, "h")[0]]).toEqual([[8], [852 - 34 - 8 - height], [393 - 16], [height]]);
    expect(texts(p.held)).toEqual(["phone.css · held", "", "Stage", "", "Discard…"]);
    const dithers = json(p).includes("checker");
    const rounded = json(p).includes('"rounded"');
    expect([dithers, rounded]).toEqual(name === "nocturne" ? [true, false] : [false, true]);
  });

  test(`${name} on the desktop: the same parts at the desktop's sizes, nothing past them`, async () => {
    await on(name, DESKTOP);
    const p = parts();
    expect(has(p.row, "min_h", 28)).toBe(true);
    expect(has(byId(p.head, "h-back"), "size", 22)).toBe(true);
    expect(has(p.bar, "pb", 12)).toBe(true);
    expect(json(p).includes("checker")).toBe(name === "nocturne");
  });
}

test("a swiped row: slid, what it uncovers under it (stage in the done tone), dim until far enough", async () => {
  await on("nocturne", PHONE);
  const d = look.density();
  const under = look.slideUnder(t, d, 96, { label: "stage ✓", color: t.done }, { label: "discard", color: t.blocked }, true);
  const row = look.touchRow(t, d, { id: "r", title: "a", slide: 96, under });
  expect(has(row, "left", 96)).toBe(true);
  expect(texts(row)[0]).toBe("stage ✓");
  expect(has(under, "bg", t.done) && has(under, "opacity", 1)).toBe(true);
  const left = look.slideUnder(t, d, -40, null, { label: "discard", color: t.blocked }, false);
  expect(has(left, "bg", t.blocked) && has(left, "justify_end") && has(left, "opacity", 0.6)).toBe(true);
  expect(look.slideUnder(t, d, 0, null, null, false)).toBe(null);
});

// ---- menu-place: the hold's menu and the press

test("placeHeld: at the foot across the view, over the insets; cut to fit under the top inset", () => {
  expect(mp.placeHeld(200, { width: 393, height: 852 }, PHONE.insets)).toEqual({ x: 8, y: 852 - 34 - 8 - 200, width: 377, height: 200 });
  const tall = mp.placeHeld(5000, { width: 393, height: 852 }, PHONE.insets);
  expect([tall.y, tall.height]).toEqual([59 + 8, 852 - 59 - 34 - 16]);
  expect(mp.placeHeld(100, { width: 800, height: 400 }, { top: 0, right: 44, bottom: 21, left: 44 }).x).toBe(52);
});

test("a press: a tap, a hold (still and down), a swipe past its distance, a scroll lets go", () => {
  const ran: string[] = [];
  const p = new mp.Presses<string>();
  const on = { tap: (cx: string) => ran.push(`tap ${cx}`), hold: (at: { x: number }, cx: string) => ran.push(`hold ${at.x} ${cx}`), swipe: (w: string, cx: string) => ran.push(`swipe ${w} ${cx}`) };
  p.start("a", { x: 10, y: 10 }, on);
  expect(p.end("cx")).toBe("tap");
  p.start("a", { x: 10, y: 10 }, on);
  p.move({ x: 14, y: 12 }); // within the slop
  expect(p.held("a", "cx")).toBe(true);
  expect(p.end("cx")).toBe("hold"); // the release after a hold does nothing more
  p.start("a", { x: 10, y: 10 }, on);
  expect(p.move({ x: 40, y: 12 })).toBe(true);
  expect(p.held("a", "cx")).toBe(false); // moved: no hold
  expect(p.offset("a")).toBe(30);
  expect(p.ready("a")).toBe(false);
  p.move({ x: 400, y: 12 });
  expect(p.offset("a")).toBe(mp.SLIDE_MAX);
  expect(p.end("cx")).toBe("swipe-right");
  p.start("a", { x: 200, y: 10 }, on);
  p.move({ x: 100, y: 14 });
  expect(p.end("cx")).toBe("swipe-left");
  p.start("a", { x: 10, y: 10 }, on);
  p.move({ x: 30, y: 12 });
  expect(p.end("cx")).toBe("none"); // not far enough
  p.start("a", { x: 10, y: 10 }, on);
  expect(p.move({ x: 12, y: 60 })).toBe(false); // a scroll
  expect(p.held("a", "cx")).toBe(false);
  expect(p.end("cx")).toBe("none");
  // a row without a swipe doesn't slide
  p.start("b", { x: 10, y: 10 }, { tap: on.tap });
  expect(p.move({ x: 90, y: 10 })).toBe(false);
  expect(p.end("cx")).toBe("tap");
  expect(ran).toEqual(["tap cx", "hold 10 cx", "swipe right cx", "swipe left cx", "tap cx"]);
});

test("the same press from GPUI's gesture arena: scroll phases slide a row and swipe it; a vertical one is the list's", () => {
  const ran: string[] = [];
  const p = new mp.Presses<string>();
  const on = { tap: () => ran.push("tap"), swipe: (w: string) => ran.push(`swipe ${w}`) };
  const at = { x: 50, y: 10 };
  expect(p.wheel("a", "started", at, { x: 0, y: 0 }, on, "cx")).toBe(false);
  expect(p.wheel("a", "moved", at, { x: 40, y: 2 }, on, "cx")).toBe(true);
  expect(p.offset("a")).toBe(40);
  p.wheel("a", "moved", at, { x: 50, y: 0 }, on, "cx");
  expect(p.wheel("a", "ended", at, { x: 0, y: 0 }, on, "cx")).toBe(true);
  p.wheel("a", "started", at, { x: 0, y: 0 }, on, "cx");
  expect(p.wheel("a", "moved", at, { x: 2, y: 60 }, on, "cx")).toBe(false);
  expect(p.wheel("a", "ended", at, { x: 0, y: 0 }, on, "cx")).toBe(false);
  p.wheel("a", "started", at, { x: 0, y: 0 }, on, "cx");
  p.wheel("a", "ended", at, { x: 0, y: 0 }, on, "cx"); // never moved: let go, no tap
  expect(p.wheel("b", "moved", at, { x: 90, y: 0 }, on, "cx")).toBe(false); // momentum after the end: nobody's
  expect(ran).toEqual(["swipe right"]);
});

test("the arena's hold (on_long_press): once, with or without a press begun by a down; the mouse path's timer then opens no second", () => {
  const ran: string[] = [];
  const p = new mp.Presses<string>();
  const on = { tap: () => ran.push("tap"), hold: (at: { x: number }) => ran.push(`hold ${at.x}`) };
  // the arena: no down while the finger rests, then the hold
  expect(p.longPress("a", "started", { x: 7, y: 1 }, on, "cx")).toBe(true);
  expect(p.longPress("a", "moved", { x: 9, y: 1 }, on, "cx")).toBe(false);
  expect(p.longPress("a", "ended", { x: 9, y: 1 }, on, "cx")).toBe(false);
  expect(p.end("cx")).toBe("none"); // let go already: the lift is no click
  // a down began the press, the arena's hold first, the timer after it: one menu
  p.start("b", { x: 3, y: 1 }, on);
  expect(p.longPress("b", "started", { x: 3, y: 1 }, on, "cx")).toBe(true);
  expect(p.held("b", "cx")).toBe(false);
  // the timer first, the arena's after it: one menu
  p.start("c", { x: 5, y: 1 }, on);
  expect(p.held("c", "cx")).toBe(true);
  expect(p.longPress("c", "started", { x: 5, y: 1 }, on, "cx")).toBe(false);
  expect(p.end("cx")).toBe("hold");
  expect(ran).toEqual(["hold 7", "hold 3", "hold 5"]);
});

test("pressable wires a row: the press starts, the hold's timer runs it; pressRoot ends it", async () => {
  await on("nocturne", PHONE);
  const presses = new mp.Presses<any>();
  const ran: string[] = [];
  const timers: [number, (cx: unknown) => void][] = [];
  const cx: any = { stop_propagation() {}, notify() { ran.push("notify"); }, timer: { after: (ms: number, f: (cx: unknown) => void) => { timers.push([ms, f]); } } };
  const row = look.pressable(make("div")(), presses, "r", { tap: () => ran.push("tap"), hold: () => ran.push("hold") });
  const down = callOf(row, "on_mouse_down")[0]!;
  expect(down[0]).toBe("left");
  (down[1] as any)({ position: { x: 5, y: 5 } }, cx);
  expect(timers[0]![0]).toBe(mp.HOLD_MS);
  timers[0]![1](cx);
  const root = look.pressRoot(make("div")(), presses);
  (callOf(root, "on_mouse_up")[0]![1] as any)({}, cx);
  expect(ran).toEqual(["hold", "notify", "notify"]);
  (down[1] as any)({ position: { x: 5, y: 5 } }, cx);
  (callOf(root, "on_mouse_up")[0]![1] as any)({}, cx);
  expect(ran.slice(3)).toEqual(["tap", "notify"]);
  // the arena's hold on the same row: one menu, then its lift lets it go
  const long = callOf(row, "on_long_press")[0]![0] as any;
  long({ touch_phase: "started", position: { x: 5, y: 5 } }, cx);
  long({ touch_phase: "ended", position: { x: 5, y: 5 } }, cx);
  expect(ran.slice(5)).toEqual(["hold", "notify"]);
});

test("away from the machine (a phone), a folder is listed on the machine through exec: names, dotfiles, none, a file is no folder", async () => {
  const { mkdtempSync, writeFileSync: write, mkdirSync: mkdir, realpathSync: real } = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const { machineListing } = await import("@fireflies/kit/live");
  const dir = real(mkdtempSync(`${tmpdir()}/kit-listing-`));
  write(`${dir}/a`, "");
  write(`${dir}/.b`, "");
  mkdir(`${dir}/sub`);
  const calls: string[] = [];
  const exec = (command: string, args: string[] = []) => {
    calls.push(command);
    const r = spawnSync(command, args, { encoding: "utf8" });

    return Promise.resolve({ code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" });
  };
  const l = machineListing(exec);
  expect(await l.exists(dir)).toBe(true);
  expect(await l.exists(`${dir}/none`)).toBe(false);
  expect([...(await l.names(dir))].sort()).toEqual([".b", "a", "sub"]);
  await expect(l.names(`${dir}/a`)).rejects.toThrow();
  expect(new Set(calls)).toEqual(new Set(["test", "sh"]));
});
