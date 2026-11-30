// The GitHub window's look by layout (docs/plain-look.md): in nocturne
// exactly what integrate drew (the element tree of every state below, pinned
// by its SHA-256 and length in scripts/fixtures/github/nocturne.json, recorded
// before the plain look was added: GITHUB_LOOK_RECORD=1 writes it again; on a
// difference the trees drawn now are written to the temp folder to compare), in herdr-app's default layout
// (main) cards, upstream's popovers and line icons, no checker, no nocturne
// art, no text glyphs. The elements are recorders (every call kept, children
// as their own records); herdr and the services are github-host.ts'.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.
import { test, expect } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Effect } from "effect";
import { layouts, theme } from "./draw-record.ts";
import { standIn } from "./github-host.ts";
import { fakeGithub, githubStates, recordGpui, tree, walk } from "./github-states.ts";

const NOW = Date.parse("2026-11-22T12:00:00Z");
const { h, cx, call, services, run, tabHost, settled } = standIn({ start: NOW, appHome: "/home/me/.config/herdr-app" });

recordGpui(cx);

let looks = 0;
/** Draws from here on in `name`'s look (a new layout name: the look library reads it again). */
const use = (name: string) => { h.layout = layouts[name]; looks += 1; h.shared.layout = `${name}-${looks}`; };
h.zoom = 0.9;
h.platform = "macos";

fakeGithub(h);

const fx = await import("../defaults/mods/github/fx.ts");
fx.useServices(services);
const { default: GitHub } = await import("../defaults/mods/github/main.ts");
const { default: Prs } = await import("../defaults/mods/github/prs.ts");
const { default: Actions } = await import("../defaults/mods/github/actions.ts");
const { default: Projects } = await import("../defaults/mods/github/projects.ts");
const { splitLog } = await import("../defaults/mods/github/model.ts");

const { states } = githubStates({ h, cx, call, tabHost, settled, runtime: fx.runtime, GitHub, Prs, Actions, Projects, splitLog, theme, tree });

const FIXTURE = `${import.meta.dir}/fixtures/github/nocturne.json`;

/** What a plain layout must not draw, by state: a fine checker (a coarse one, a picture's transparency, stays), nocturne's art, a text glyph, a caps name. */
function nocturneLeft(v: unknown): string[] {
  const out: string[] = [];
  walk(v, (r) => {
    if (r.kind.startsWith("svg(") && r.kind.includes("mods/nocturne/art/")) out.push(r.kind);
    for (const [k, a] of r.calls) {
      for (const x of a) {
        if (typeof x === "object" && x !== null && "checker" in x) {
          const px = (x as { checker: unknown[] }).checker[1];
          if (typeof px !== "number" || px <= 2) out.push(`checker ${JSON.stringify(x)}`);
        }
      }
      if (k === "child" && typeof a[0] === "string" && /^[✕↻◧⧉]$|^GITHUB$/.test(a[0])) out.push(`text ${a[0]}`);
    }
    // A whole border is a box: upstream's are rounded (boxed, frameBox, menuBox, button, a card).
    const ids = r.calls.filter(([k]) => k === "id").map(([, a]) => String(a[0]));
    if (r.calls.some(([k]) => k === "border") && !r.calls.some(([k]) => k === "rounded")) out.push(`square box ${ids[0] ?? r.kind}`);
  });
  return [...new Set(out)];
}

/** A drawn tree's pin: its JSON's SHA-256 and length. */
const pin = (v: unknown) => {
  const json = JSON.stringify(v);
  return { sha256: createHash("sha256").update(json).digest("hex"), length: json.length };
};

test("nocturne: every state draws what integrate drew", () => run(Effect.gen(function* () {
  use("nocturne");
  const now = yield* states();
  const pins = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, pin(v)]));
  if (process.env.GITHUB_LOOK_RECORD === "1") writeFileSync(FIXTURE, `${JSON.stringify(pins, null, 1)}\n`);
  const before = JSON.parse(readFileSync(FIXTURE, "utf8"));
  const changed = Object.keys(before).filter((k) => pins[k]?.sha256 !== before[k].sha256);
  if (changed.length > 0) writeFileSync(`${tmpdir()}/github-look-now.json`, JSON.stringify(now, null, 1));
  expect(Object.keys(pins)).toEqual(Object.keys(before));
  expect(changed).toEqual([]);
})));

test("plain (main): cards, line icons, upstream's popovers; no checker, no nocturne art, no text glyphs", () => run(Effect.gen(function* () {
  use("main");
  const now = yield* states();
  const left = Object.fromEntries(Object.entries(now).map(([k, v]) => [k, nocturneLeft(v)]).filter(([, l]) => l.length > 0));
  expect(left).toEqual({});
  // The window: the shared title bar (GitHub, its line icon); a pane: the tabs row, no title.
  const texts = (v: unknown) => { const o: string[] = []; walk(v, (r) => { for (const [k, a] of r.calls) if (k === "child" && typeof a[0] === "string") o.push(a[0]); }); return o; };
  expect(texts(now.window)).toContain("GitHub");
  expect(texts(now.pane)).not.toContain("GitHub");
  expect(texts(now.pane)).toContain("Pull requests");
  use("nocturne");
})));
