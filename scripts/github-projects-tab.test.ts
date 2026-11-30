// The Projects tab (projects.ts) driven by its keys, as the window drives it.
// On the one stand-in (github-host.ts): herdr and gpui are stand-ins, gh
// answers from the fixtures and records the mutations, so moves, edits, adds,
// archives and their rollbacks run through the tab's real code down to the gh
// call.
import { test, expect, beforeEach } from "bun:test";
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { standIn } from "./github-host.ts";

const { h, theme, call, drawing, forget, services, run, tabHost, settled } = standIn({ appHome: "/home/me/.config/herdr-app" });

const dir = `${import.meta.dir}/fixtures/github-projects`;
const FIX: Record<string, any> = {};
for (const f of ["list.json", "board-1.json", "board-2.json", "detail.json", "choices.json"]) FIX[f] = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));

// ---- gh, faked

const gh = { mutations: [] as string[], fail: false, noScope: false, reads: 0 };
const answer = (v: unknown, code = 0) => ({ code, stdout: JSON.stringify(v), stderr: "" });
h.reply = (_cmd, args) => {
    const q = (args.find((a) => a.startsWith("query=")) ?? "").slice(6);
    if (gh.noScope) return answer({ errors: [{ type: "INSUFFICIENT_SCOPES", message: "The 'title' field requires one of the following scopes: ['read:project']" }] }, 1);
    if (q.startsWith("mutation")) {
      gh.mutations.push(q);
      if (gh.fail) return answer({ errors: [{ message: "Something went wrong" }] }, 1);
      if (q.includes("addProjectV2DraftIssue")) return answer({ data: { addProjectV2DraftIssue: { projectItem: { id: "PVTI_real", databaseId: 5, content: { id: "DI_real" } } } } });
      return answer({ data: { ok: true } });
    }
    gh.reads++;
    if (q.includes("assignableUsers")) return answer(FIX["choices.json"]);
    if (q.includes("comments(last")) return answer(FIX["detail.json"]);
    if (q.includes("projectsV2(first")) return answer(FIX["list.json"]);
    if (q.includes("views(first")) return answer(FIX["board-1.json"]);
    if (q.includes("items(first")) return answer(FIX["board-2.json"]);
    return answer({ errors: [{ message: "no fixture" }] }, 1);
};

const fx = await import("../defaults/mods/github/fx.ts");
fx.useServices(services);
const { default: Projects } = await import("../defaults/mods/github/projects.ts");
const { merge, parse, entryFor } = await import("../defaults/mods/github/cache.ts");
const { cardMenu } = await import("../defaults/mods/github/card-menu.ts");
const { cardH } = await import("../defaults/mods/github/projects-draw.ts");
const { placeMenu } = await import("@fireflies/menu-place");

/** The window as the tab sees it, on a fork of herdr-app. */
const makeApp = () => tabHost(fx.runtime, {
  repo: { owner: "DwieDave", name: "fireflies", full: "DwieDave/fireflies", host: "github.com", root: "/src", on: null, parent: "herdrdev/herdr-app" },
});

/** The tab, opened and read to its end. */
const open = () => Effect.gen(function* () {
  const app = makeApp();
  const tab = new Projects(app, {});
  app.run(tab.read({ all: true }));
  yield* settled(app);
  return { app, tab };
});
const press = (tab: any, ...keys: string[]) => { for (const k of keys) call((c) => tab.key(k, { modifiers: {} }, c)); };
const column = (tab: any, name: string) => tab.lay().columns.find((c: any) => c.name === name).items.map((i: any) => i.content.number ?? i.content.title);
const drawn = (tab: any) => drawing(() => tab.render(theme, { width: 1400, height: 800 }));

beforeEach(() => { forget(); h.shared = {}; gh.mutations = []; gh.fail = false; gh.noScope = false; gh.reads = 0; });

test("opening reads the projects, picks the repo's, reads every page and draws", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  expect(tab.pick).toBe("PVT_kwHOAAAAAc4A0001");
  expect(tab.board().items.length).toBe(15);
  expect(tab.view().name).toBe("Board");
  expect(() => drawn(tab)).not.toThrow();
  // The selection starts on the first card of the first column.
  expect(tab.current().content.title).toBe("Untriaged idea");
})));

test("h j k l walk the board", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l"); // Ready
  expect(tab.current().content.number).toBe(240);
  press(tab, "j");
  expect(tab.current().content.number).toBe(212);
  press(tab, "right");
  expect(tab.current().content.number).toBe(219); // In progress keeps the height: its second card
  press(tab, "k", "h");
  expect(tab.current().content.number).toBe(240);
})));

test("m carries a card across and drops it: shown at once, sent, kept", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l", "j"); // #212 in Ready
  press(tab, "space", "l", "k"); // carry it to the top of In progress
  expect(column(tab, "In progress")).toEqual([226, 219]); // not moved until dropped (the read)
  expect(tab.grid(tab.lay())[3].map((i: any) => i.content.number)).toEqual([212, 226, 219]); // but drawn there while carried
  expect(() => drawn(tab)).not.toThrow();
  press(tab, "enter");
  expect(column(tab, "In progress")).toEqual([212, 226, 219]);
  expect(column(tab, "Ready")).not.toContain(212);
  yield* settled(app);
  expect(gh.mutations.length).toBe(2);
  expect(gh.mutations[0]).toContain('singleSelectOptionId: "o_prog"');
  expect(gh.mutations[1]).toContain("updateProjectV2ItemPosition");
  expect(gh.mutations[1]).not.toContain("afterId");
  expect(app.note.text).toBe("Moved #212 to In progress");
  expect(tab.current().content.number).toBe(212);
})));

test("a refused move rolls back and says why", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  gh.fail = true;
  press(tab, "l", "l", "j", "space", "l", "enter");
  expect(column(tab, "In progress")).toContain(212);
  yield* settled(app);
  expect(column(tab, "In progress")).toEqual([226, 219]);
  expect(column(tab, "Ready")).toContain(212);
  expect(app.note.tone).toBe("failed");
  expect(app.note.text).toContain("Something went wrong");
})));

test("esc puts a carried card back; nothing is sent", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l", "space", "l", "l", "escape");
  expect(tab.carrying).toBeNull();
  expect(column(tab, "Ready")[0]).toBe(240);
  yield* settled(app);
  expect(gh.mutations).toEqual([]);
})));

test("reordering inside a column sends only the position", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l", "space", "j", "enter"); // #240 below #212
  expect(column(tab, "Ready").slice(0, 2)).toEqual([212, 240]);
  yield* settled(app);
  expect(gh.mutations.length).toBe(1);
  expect(gh.mutations[0]).toContain('afterId: "PVTI_005"');
})));

test("e edits a field through the menu", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l"); // #240
  press(tab, "e");
  expect(tab.menu.kind).toBe("fields");
  expect(() => drawn(tab)).not.toThrow();
  const names = tab.menu.fields.map((id: string) => tab.board().fields.find((f: any) => f.id === id).name);
  for (let i = 0; i < names.indexOf("Priority"); i++) press(tab, "j");
  press(tab, "l"); // its values, on the current one (P2)
  press(tab, "k", "enter"); // P1
  expect(tab.board().items.find((i: any) => i.content.number === 240).values.get("F_prio").name).toBe("P1");
  yield* settled(app);
  expect(gh.mutations[0]).toContain('singleSelectOptionId: "p1"');
  expect(app.note.text).toBe("Priority: P1");
  press(tab, "escape");
  expect(tab.menu).toBeNull();
})));

test("e: tab and shift-tab walk the item's fields, wrapping, from either side; nothing is sent", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l"); // #240
  press(tab, "e");
  const n = tab.menu.fields.length;
  expect(n).toBeGreaterThan(2);
  expect(tab.menu.at).toBe(0); // opens on the first field
  press(tab, "tab");
  expect(tab.menu.at).toBe(1);
  call((c) => tab.key("tab", { modifiers: { shift: true } }, c));
  call((c) => tab.key("tab", { modifiers: { shift: true } }, c));
  expect(tab.menu.at).toBe(n - 1); // wraps back past the first
  press(tab, "tab");
  expect(tab.menu.at).toBe(0); // and forward past the last
  press(tab, "l"); // into the values
  expect(tab.menu.side).toBe("opts");
  press(tab, "tab");
  expect([tab.menu.at, tab.menu.side]).toEqual([1, "fields"]);
  expect(tab.hints().map((h: any) => h[0])).toContain("tab ⇧tab");
  press(tab, "escape");
  expect(tab.menu).toBeNull();
  yield* settled(app);
  expect(gh.mutations).toEqual([]);
})));

test("e on a text field asks for the value; labels toggle", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l", "l"); // In progress, #226
  press(tab, "e");
  const ids = tab.menu.fields;
  const at = (n: string) => ids.findIndex((id: string) => tab.board().fields.find((f: any) => f.id === id).name === n);
  for (let i = 0; i < at("Estimate"); i++) press(tab, "j");
  press(tab, "l", "enter");
  expect(tab.typing).toBe("value");
  tab.valueInput.set_value("8");
  tab.valueInput.fire("submit");
  expect(tab.board().items.find((i: any) => i.content.number === 226).values.get("F_est")).toEqual({ number: 8 });
  yield* settled(app);
  expect(gh.mutations.at(-1)).toContain("{ number: 8 }");
  // Labels: the repo's labels, bug is on; enter takes it off.
  press(tab, "h");
  while (tab.menu.at > at("Labels")) press(tab, "k");
  while (tab.menu.at < at("Labels")) press(tab, "j");
  yield* settled(app); // the repo's labels were read
  press(tab, "l");
  const opts = tab.options(tab.board(), tab.current(), tab.board().fields.find((f: any) => f.name === "Labels"));
  tab.menu.opt = opts.findIndex((o: any) => o.label === "bug");
  press(tab, "enter");
  expect(tab.current().content.labels.map((l: any) => l.name)).toEqual(["sidebar"]);
  yield* settled(app);
  expect(gh.mutations.at(-1)).toContain('removeLabelsFromLabelable(input: { labelableId: "I_226", labelIds: ["L_bug"] })');
})));

test("a adds a draft to the column, then it becomes the real item", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l", "a");
  expect(tab.typing).toBe("draft");
  tab.draft.set_value("Write the docs");
  tab.draft.fire("submit");
  expect(column(tab, "Ready")).toContain("Write the docs");
  expect(String(tab.sel)).toStartWith("temp-");
  yield* settled(app);
  expect(gh.mutations[0]).toContain('addProjectV2DraftIssue(input: { projectId: "PVT_kwHOAAAAAc4A0001", title: "Write the docs" })');
  expect(gh.mutations[1]).toContain('itemId: "PVTI_real"');
  expect(gh.mutations[1]).toContain("o_ready");
  expect(tab.sel).toBe("PVTI_real");
})));

test("x asks, then archives", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l", "x");
  expect(app.asked.text).toContain("Archive #240");
  expect(column(tab, "Ready")).toContain(240);
  call((c) => app.asked.go(c)); // y: its own cx
  expect(column(tab, "Ready")).not.toContain(240);
  expect(tab.current().content.number).toBe(212);
  yield* settled(app);
  expect(gh.mutations[0]).toContain("archiveProjectV2Item");
})));

test("i makes a draft an issue in a repo picked from the menu", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "i"); // the No Status draft
  expect(tab.menu.title).toContain("Untriaged idea");
  expect(tab.menu.rows.map((r: any) => r.label)).toEqual(["DwieDave/fireflies", "herdrdev/herdr-core"]);
  press(tab, "enter");
  yield* settled(app);
  expect(gh.mutations[0]).toContain('convertProjectV2DraftIssueItemToIssue(input: { itemId: "PVTI_015", repositoryId: "R_fireflies" })');
})));

test("the filter narrows the board; esc clears it", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "/");
  expect(tab.typing).toBe("filter");
  tab.filter.set_value("label:bug");
  tab.filter.fire("change");
  expect(tab.lay().shown).toBe(4);
  tab.filter.fire("submit");
  expect(tab.typing).toBeNull();
  expect(() => drawn(tab)).not.toThrow();
  press(tab, "escape");
  expect(tab.lay().shown).toBe(15);
})));

test("v switches views (swimlanes) and p projects; both are remembered", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "v");
  expect(tab.menu.rows.map((r: any) => r.label)).toEqual(["Board", "By sprint", "Bugs", "Everything"]);
  press(tab, "j", "enter");
  expect(tab.view().name).toBe("By sprint");
  expect(tab.lay().lane.name).toBe("Sprint");
  expect(() => drawn(tab)).not.toThrow();
  expect((h.shared["github.boards"] as any).projects.PVT_kwHOAAAAAc4A0001.view).toBe("V_sprint");
  press(tab, "p");
  expect(tab.menu.rows.map((r: any) => r.label)).toEqual(["Fireflies roadmap", "Herdr 2", "Reading list", "Old ideas"]);
  press(tab, "j", "enter");
  expect(tab.pick).toBe("PVT_kwDOBBBBBc4B0001");
  expect((h.shared["github.boards"] as any).repos["|DwieDave/fireflies"]).toBe("PVT_kwDOBBBBBc4B0001");
})));

test("- folds a column, w sets its limit, z folds a lane", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l", "-");
  expect(tab.lay().columns.find((c: any) => c.name === "Ready").folded).toBe(true);
  expect(tab.current().content.number).toBe(226); // moved off the folded column
  press(tab, "w");
  tab.valueInput.set_value("1");
  tab.valueInput.fire("submit");
  expect(tab.lay().columns.find((c: any) => c.name === "In progress").limit).toBe(1);
  expect(() => drawn(tab)).not.toThrow();
  tab.setView("V_sprint");
  const lanes = () => tab.lay().lanes.filter((l: any) => l.folded).map((l: any) => l.name);
  press(tab, "z");
  expect(lanes()).toEqual(["Sprint 4"]);
})));

test("enter docks the detail, reads its body; o opens on GitHub", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  press(tab, "l", "l", "l", "enter");
  expect(tab.detailOpen).toBe(true);
  yield* settled(app);
  expect(tab.details.get("I_226").d.comments.length).toBe(2);
  expect(() => drawn(tab)).not.toThrow();
  press(tab, "enter");
  expect(tab.focus).toBe("detail");
  press(tab, "o");
  expect(app.opened).toBe("https://github.com/DwieDave/fireflies/issues/226");
  press(tab, "escape");
  expect(tab.detailOpen).toBe(false);
  press(tab, "h", "h", "h", "o"); // the draft: the project's item pane
  expect(app.opened).toBe("https://github.com/users/DwieDave/projects/3/views/1?pane=issue&itemId=9015");
})));

test("a token without the project scope gets the command that fixes it", () => run(Effect.gen(function* () {
  gh.noScope = true;
  const app = makeApp();
  const tab = new Projects(app, {});
  app.run(tab.read({ all: true }));
  yield* settled(app);
  expect(tab.scope.command).toBe("gh auth refresh -s read:project");
  expect(() => drawn(tab)).not.toThrow();
})));

test("a mutation refused for scope says to grant project", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  gh.noScope = true;
  press(tab, "x");
  call((c) => app.asked.go(c)); // y: its own cx
  yield* settled(app);
  expect(app.note.text).toContain("gh auth refresh -s project");
  expect(tab.board().items.length).toBe(15);
})));

test("what's cached comes back on the next opening, edits on their way don't", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  gh.fail = false;
  press(tab, "a"); tab.draft.set_value("temp one"); tab.draft.fire("submit");
  // Through the cache file and back, as the next opening reads it.
  const repo = { owner: "o", name: "r", full: "o/r", root: "/r", on: null };
  const snap = parse(merge("", "/r", { ...entryFor(repo), projects: tab.snapshot() })).repos.get("|o/r")?.projects;
  yield* settled(app);
  const again = new Projects(makeApp(), {});
  again.hydrate(snap);
  expect(again.pick).toBe(null); // nothing remembered yet: the list's first is picked
  again.pick = "PVT_kwHOAAAAAc4A0001";
  expect(again.board().items.length).toBe(15);
  expect(again.list.projects.length).toBe(4);
  expect(() => drawn(again)).not.toThrow();
})));

test("m opens the selected card's menu beside it (under it, at its left edge); scrolled out of sight or not drawn: the middle", () => run(Effect.gen(function* () {
  // Developer's window: zoom 0.9, the body drawn at (40, 70) in the window (main.ts pressAt).
  h.zoom = 0.9;
  const { tab, app } = yield* open();
  app.pressAt = (e: any) => ({ x: (e.position.x - 40) / 0.9, y: (e.position.y - 70) / 0.9 });
  press(tab, "l", "l"); // Ready: #240, then #212
  // The columns as laid out: each reports where it's drawn (window px); Ready at (100, 30) in the body, 300 x 600.
  const d = drawn(tab);
  const bounds = new Map<number, Function>();
  for (let i = 0, col = -1; i < d.length; i++) {
    const [m, a] = d[i] ?? ["", []];
    if (m === "id" && /^pcolumn-\d+$/.test(a[0])) col = Number(a[0].slice(8));
    if (m === "on_bounds_change" && col >= 0) bounds.set(col, a[0]);
  }
  expect([...bounds.keys()]).toContain(2);
  bounds.get(2)?.({ x: 40 + 0.9 * 100, y: 70 + 0.9 * 30, width: 0.9 * 300, height: 0.9 * 600 });
  const h240 = cardH(tab, tab.current(), tab.chars, tab.fields);
  press(tab, "m");
  expect(app.picker.title).toContain("#240");
  // Inside the column's border, under its head (22) and the list's padding (2).
  const near = app.picker.near;
  expect(near.x).toBeCloseTo(101);
  expect(near.y).toBeCloseTo(30 + 1 + 22 + 2);
  expect(near.w).toBeCloseTo(298);
  expect(near.h).toBeCloseTo(h240);
  // menu-place puts it under the card, at its left edge, in the body.
  expect(placeMenu({ width: 380, height: 200 }, { width: 1200, height: 700 }, near)).toEqual({ x: 101, y: Math.round(55 + h240) });
  expect(app.picker.rows.map((r: any) => r.sub)).toEqual(["enter", "e", "space", "o", "x"]);
  // Its rows do what their keys do.
  app.picker = null;
  // The next card: below the first.
  press(tab, "j");
  expect(tab.current().content.number).toBe(212);
  press(tab, "m");
  expect(app.picker.near.y).toBeCloseTo(55 + h240);
  // m opens the menu, it doesn't pick the card up (space does).
  expect(tab.carrying).toBeNull();
  // Scrolled far down: the card isn't in sight, the menu stands in the middle.
  app.picker = null;
  tab.handles[2].y = -0.9 * 2000;
  press(tab, "m");
  expect(app.picker.near).toBeNull();
  tab.handles[2].y = 0;
  // A column not drawn yet: the middle.
  app.picker = null;
  tab.colBox.clear();
  press(tab, "m");
  expect(app.picker.near).toBeNull();
  // A right-click still opens it at the press.
  app.picker = null;
  call((c) => cardMenu(tab, tab.lay(), 2, tab.current().id, { position: { x: 400, y: 300 } }, c));
  expect(app.picker.near).toEqual({ x: 400 / 0.9 - 40 / 0.9, y: 300 / 0.9 - 70 / 0.9 });
  h.zoom = 1;
})));

test("a right-click on a card selects it and opens its actions at the press; a row does what its key does", () => run(Effect.gen(function* () {
  const { tab, app } = yield* open();
  const lay = tab.lay();
  const item = lay.columns.flatMap((c: any) => c.items)[0];
  call((c) => cardMenu(tab, lay, 0, item.id, { position: { x: 40, y: 60 } }, c));
  expect(tab.sel).toBe(item.id);
  expect(app.picker.near).toEqual({ x: 40, y: 60 });
  const subs = app.picker.rows.map((r: any) => r.sub);
  expect(subs).toEqual(item.content.kind === "draft" ? ["enter", "e", "space", "i", "o", "x"] : ["enter", "e", "space", "o", "x"]);
  call((c) => app.picker.rows.find((r: any) => r.sub === "x").go(c));
  expect(app.asked.text).toContain("Archive");
  // A right-click on a lane's title or a pad opens nothing.
  app.picker = null;
  call((c) => cardMenu(tab, lay, 0, "pad-x", { position: { x: 1, y: 1 } }, c));
  expect(app.picker).toBeNull();
})));
