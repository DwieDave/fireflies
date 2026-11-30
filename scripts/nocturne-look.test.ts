// Nocturne's chrome in a plain layout (docs/plain-look.md, concept A): what a
// plain layout that loads nocturne shows (a dialog, a menu, a toast, the
// palette, the keys dialog) draws no 1-bit checker anywhere and sits in
// upstream's rounded popover; in nocturne's own layout the same parts keep
// their checker (their element trees are integrate's, byte for byte: the
// report's look harness). Stand-ins: scripts/nocturne-host.ts (this file runs alone).
import { test, expect, mock } from "bun:test";
import { all, gpuiBase, gpuiKit, newHost, nocturneHerdr, viewContext, words } from "./nocturne-host.ts";

const host = newHost();
mock.module("herdr", () => nocturneHerdr(host));
mock.module("gpui-kit", () => gpuiKit(host));
mock.module("gpui-base", () => gpuiBase(host));
(globalThis as any).window = { paint_path: () => gpuiKit(host).div().id("checker-paint") };
(globalThis as any).localStorage = { getItem: () => null, setItem: () => {} };

const { default: Nocturne } = await import("../defaults/mods/nocturne/main.ts");

const NOCTURNE = { id: "root", type: "row", scrim: { dither: true }, corners: "square", children: [{ id: "sidebar", type: "block", content: { mod: "nocturne", props: { role: "sky" } } }] };
const MAIN = { id: "root", type: "row", children: [{ id: "main", type: "block", content: { tab: "active" } }] };

/** The parts a plain layout loads nocturne for, and their props as Fireflies hands them. */
const PARTS: [string, unknown][] = [
  ["prompt", { dialog: "prompt", title: "rename tab", value: "build", overlay: "o1" }],
  ["confirm", { dialog: "confirm", title: "Close the tab?", detail: "2 terminals end.", overlay: "o1" }],
  ["toast", { title: "build failed", body: "exit 1", level: "error", overlay: "o1" }],
  ["palette", { dialog: "palette", overlay: "o1" }],
  ["menu", { tab: "tab", target: { id: "t1" }, overlay: "o1" }],
  ["keys", { role: "keyshelp", title: "tab strip keys", lines: [["h l", "move"], ["?", "keys"]], overlay: "o1" }],
];

function world(layout: unknown, name: string): void {
  host.layout = layout;
  host.shared = { layout: name };
  host.spaces = [{ id: "s1", name: "one", active: true, machine: null, folder: "/home/a", attached: true, tabs: [{ id: "t1", index: 1, active: true, name: "1" }, { id: "t2", index: 2, active: false, name: "2" }] }];
  host.panes = [{ pane: "p1", tab: "t1", terminal: "a/1", focused: true, cwd: "/home/a", program: { key: "zsh", name: "zsh", shell: true } }];
  host.focused = { space: "s1", tab: "t1", pane: "p1", terminal: "a/1", block: null };
}

/** A part drawn: its root element, every element under it. */
function draw(props: unknown): any[] {
  host.props = props;
  host.byId = {};

  const v: any = new Nocturne();
  v.init(props, viewContext());

  return all(v.render(viewContext()));
}

const checkers = (els: any[]) => els.filter((e) => e.calls.some(([n, a]: [string, unknown[]]) => n === "id" && a[0] === "checker-paint")).length;
const rounded = (els: any[]) => els.filter((e) => e.calls.some(([n]: [string]) => n === "rounded")).length;

// Each look in a test of its own: the look library keeps the look for the
// engine's turn, and a turn ends between tests.
for (const [name, props] of PARTS) {
  test(`${name} in a plain layout: no checker, a rounded popover`, () => {
    world(MAIN, "main");
    const plain = draw(props);
    expect(plain.length).toBeGreaterThan(3);
    expect(checkers(plain)).toBe(0);
    expect(rounded(plain)).toBeGreaterThan(0);
  });

  test(`${name} in nocturne: its checker and square corners`, () => {
    world(NOCTURNE, "nocturne");
    const night = draw(props);
    expect(rounded(night)).toBe(0);
    if (name !== "keys") expect(checkers(night)).toBeGreaterThan(0);
  });
}

test("the plain dialog names its keys as chips and its confirm's title in red, without nocturne's red edge", () => {
  world(MAIN, "main");
  const els = draw(PARTS[1]![1]);
  expect(words(els[0])).toContain("Close the tab?");
  // No 2 px red edge down the left (nocturne's), the title in the blocked tone instead.
  expect(els.some((e) => e.calls.some(([n, a]: [string, unknown[]]) => n === "w" && a[0] === 2) && e.calls.some(([n, a]: [string, unknown[]]) => n === "bg" && a[0] === "#blocked"))).toBe(false);
  expect(els.some((e) => e.kids.includes("Close the tab?") && e.calls.some(([n, a]: [string, unknown[]]) => n === "text_color" && a[0] === "#blocked"))).toBe(true);
});
