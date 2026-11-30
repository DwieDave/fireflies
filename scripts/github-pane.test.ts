// The GitHub window as a normal pane (github/place.ts, docs/mods-in-panes.md):
// drawn without the window's frame and ✕, esc leaves the pane (q closes it),
// narrow widths, moving window -> pane -> window with what it shows, two
// copies (the keyboard's copy acts on commands) and a restart's props. On the
// one stand-in (github-host.ts): herdr and gpui are stand-ins, the elements
// record what they're asked to draw, the old copy steps aside on the test's
// clock. Its own process: it stands in for "herdr".
import { test, expect } from "bun:test";
import { Effect } from "effect";
import { key, standIn, texts, tips } from "./github-host.ts";

const { h, cx, call, drawing, forget, flush, services, run, closing } = standIn();
const { commands, opened, closed, stores } = h;

(await import("../defaults/mods/github/fx.ts")).useServices(services);
const { default: GitHub } = await import("../defaults/mods/github/main.ts");
const { actsOnCommands } = await import("../defaults/mods/github/place.ts");
const { runCommand } = await import("../defaults/mods/github/window-keys.ts");

function open(p: any) {
  h.props = p;
  const g: any = new GitHub();
  g.init(p, cx);
  return g;
}

const render = (g: any) => drawing(() => g.render());
const press = (g: any, k: string, mods: Record<string, boolean> = {}) => call((c) => g.key(key(k, mods), c));

/** The root's own calls: from its id to its focus tracking. */
const framed = (d: [string, any[]][]) => {
  const i = d.findIndex(([m, a]) => m === "id" && a[0] === "github");
  const j = d.findIndex(([m], n) => n > i && m === "track_focus");
  return d.slice(i, j).some(([m]) => m === "border");
};
const fresh = () => { forget(); h.shared = {}; commands.length = 0; opened.length = 0; closed.length = 0; h.panes = []; h.focused = null; stores.clear(); };

test("as a pane: no frame, no ✕, the ⧉ to a window; the window has its frame, ✕ and ◧", () => {
  fresh();
  let d = render(open({ folder: "/src", slot: "s1" }));
  expect(framed(d)).toBe(false);
  expect(texts(d)).not.toContain("✕");
  expect(texts(d)).toContain("⧉");
  expect(tips(d)).toContain("Out to a window · ctrl-t");

  d = render(open({ folder: "/src", overlay: "w1" }));
  expect(framed(d)).toBe(true);
  expect(texts(d)).toContain("✕");
  expect(texts(d)).toContain("◧");
  expect(tips(d)).toContain("Into a pane · ctrl-t");
});

test("esc leaves a pane open, q closes its own pane; esc closes the window", () => run(Effect.gen(function* () {
  fresh();
  h.panes = [{ pane: "p9", mod: "github", props: { folder: "/x", slot: "x" } }, { pane: "p2", mod: "github", props: { folder: "/src", slot: "s1" } }];
  const g = open({ folder: "/src", slot: "s1" });
  press(g, "escape");
  yield* flush;
  expect(commands.filter(([n]) => n === "pane.close")).toEqual([]);
  press(g, "q");
  yield* flush;
  expect(commands.filter(([n]) => n === "pane.close")).toEqual([["pane.close", { pane: "p2" }]]);

  const w = open({ folder: "/src", overlay: "w1" });
  press(w, "escape");
  yield* flush;
  expect(closed).toContain("w1");
})));

test("narrow panes: only the shown tab says its name; every width draws", () => {
  fresh();
  const g = open({ folder: "/src", slot: "s1" });
  for (const width of [320, 500, 900]) {
    g.size = { width, height: 400 };
    expect(() => render(g)).not.toThrow();
  }
  g.size = { width: 500, height: 400 };
  let t = texts(render(g));
  expect(t).toContain("Pull requests");
  expect(t).not.toContain("Actions");
  g.size = { width: 900, height: 400 };
  t = texts(render(g));
  expect(t).toContain("Actions");
});

test("moved window -> pane -> window: tab and folder go along, the old copy steps aside", () => run(Effect.gen(function* () {
  fresh();
  h.focused = { pane: "p1" };
  const w = open({ folder: "/src", on: "vps", overlay: "w1" });
  call((c) => w.setTab("actions", c));
  press(w, "t", { control: true });
  const split = commands.find(([n]) => n === "pane.split");
  expect(split?.[1]).toMatchObject({ direction: "auto", pane: "p1", mod: "github", props: { folder: "/src", on: "vps" } });
  expect(typeof split?.[1].props.slot).toBe("string");
  // The window steps aside once the pane has had its moment.
  yield* flush;
  expect(closed).toContain("w1");

  h.panes = [{ pane: "p3", mod: "github", props: split?.[1].props, focused: true }];
  const p = open(split?.[1].props);
  expect(p.overlay).toBe(null);
  expect(p.tab).toBe("actions");
  expect(p.on).toBe("vps");

  call((c) => p.setTab("projects", c));
  commands.length = 0;
  press(p, "t", { control: true });
  yield* flush;
  const spec = opened.at(-1);
  expect(spec).toMatchObject({ mod: "github", kind: "window", key: "github", props: { folder: "/src", on: "vps" } });
  expect(spec.props.slot).toBeUndefined();
  expect(commands).toContainEqual(["pane.close", { pane: "p3" }]);
  expect((h.shared["github.window"] as any).id).toBe(`o${h.overlayN}`);
  expect(open({ ...spec.props, overlay: "w2" }).tab).toBe("projects");
})));

test("github.to-pane / to-window are commands too, and an open window gives way", () => {
  fresh();
  h.shared["github.window"] = { id: "w7", beat: Date.now() };
  h.panes = [{ pane: "p3", mod: "github", props: { folder: "/src", slot: "s1" }, focused: true }];
  const p = open({ folder: "/src", slot: "s1" });
  call((c) => runCommand(p, "to-window", c));
  // The window is open: the pane leaves commands to it.
  expect(opened.length).toBe(0);
  h.shared["github.window"] = null;
  call((c) => runCommand(p, "to-window", c));
  expect(opened.length).toBe(1);
});

test("two copies: commands go to the window while it's open, else the focused pane", () => {
  fresh();
  h.panes = [
    { pane: "p1", mod: "github", props: { folder: "/a", slot: "a" }, focused: true },
    { pane: "p2", mod: "github", props: { folder: "/b", slot: "b" }, focused: false },
  ];
  const a = open({ folder: "/a", slot: "a" });
  const b = open({ folder: "/b", slot: "b" });
  expect([a.folder, b.folder]).toEqual(["/a", "/b"]);
  expect(actsOnCommands(a)).toBe(true);
  expect(actsOnCommands(b)).toBe(false);
  const w = open({ folder: "/a", overlay: "w1" });
  w.beat();
  expect(actsOnCommands(w)).toBe(true);
  expect(actsOnCommands(a)).toBe(false);
});

test("a restart: the pane's props bring back its own tab, whatever the window kept since", () => run(Effect.gen(function* () {
  fresh();
  const props = { folder: "/b", slot: "keep1" };
  const first = open(props);
  call((c) => first.setTab("projects", c));
  yield* closing(first);
  h.shared = { "github.state": { folder: "/b", tab: "prs" } };
  expect(open({ ...props }).tab).toBe("projects");
})));
