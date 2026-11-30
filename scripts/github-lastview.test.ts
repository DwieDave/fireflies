// Item 32: the GitHub window comes back where it was last left in its space (github/lastview.ts):
// its tab and each tab's selection and filter, kept in shared "github.spaces" (persisted) under the
// space's id, written by the window's tick when it changed; another space keeps its own, a space
// with nothing kept opens as before. On the one stand-in (github-host.ts), as github-pane.test.ts.
// Its own process: it stands in for "herdr".
import { test, expect } from "bun:test";
import { Effect } from "effect";
import { standIn } from "./github-host.ts";

const { h, cx, call, forget, services, run, closing } = standIn();

(await import("../defaults/mods/github/fx.ts")).useServices(services);
const { default: GitHub } = await import("../defaults/mods/github/main.ts");
const { SPACES_KEY } = await import("../defaults/mods/github/lastview.ts");

const inSpace = (id: string) => { h.spaces = [{ id, active: true, tabs: [] }, { id: id === "sA" ? "sB" : "sA", active: false, tabs: [] }]; };
function open(p: any) {
  h.props = p;
  const g: any = new GitHub();
  g.init(p, cx);
  return g;
}
const windowIn = (space: string, folder = "/a") => { inSpace(space); return open({ folder, overlay: `w-${space}` }); };
const spacesWritten = () => h.writes.filter((k) => k === SPACES_KEY.name).length;
const fresh = () => { forget(); h.shared = {}; h.writes.length = 0; h.stores.clear(); h.panes = []; h.focused = null; };

test("written on change under the space's id; it comes back in the same space, not in another", () => run(Effect.gen(function* () {
  fresh();
  const a = windowIn("sA");
  expect(a.tab).toBe("prs");
  call((c) => a.setTab("actions", c));
  call((c) => a.tick(c));
  expect((h.shared[SPACES_KEY.name] as any).sA).toMatchObject({ folder: "/a", tab: "actions" });
  // Nothing changed: not written again.
  const n = spacesWritten();
  call((c) => a.tick(c));
  call((c) => a.tick(c));
  expect(spacesWritten()).toBe(n);
  yield* closing(a);

  const b = windowIn("sB");
  expect(b.tab).toBe("actions"); // nothing kept in sB: as before, what the window kept last
  call((c) => b.setTab("projects", c));
  call((c) => b.tick(c));
  yield* closing(b);

  // A new window (also after a restart: shared() is what's persisted) in each space.
  expect(windowIn("sA").tab).toBe("actions");
  expect(windowIn("sB").tab).toBe("projects");
  // Another folder in the same space: its record isn't used.
  expect(windowIn("sA", "/elsewhere").tab).toBe("prs");
})));

test("a pane's own place still wins in its space; the pane's tick doesn't write the space's record", () => {
  fresh();
  inSpace("sA");
  const p = open({ folder: "/a", slot: "s1" });
  call((c) => p.setTab("projects", c));
  call((c) => p.tick(c));
  expect(h.shared[SPACES_KEY.name]).toBeUndefined();
  const w = windowIn("sA");
  call((c) => w.setTab("actions", c));
  call((c) => w.tick(c));
  inSpace("sA");
  expect(open({ folder: "/a", slot: "s1" }).tab).toBe("projects");
});
