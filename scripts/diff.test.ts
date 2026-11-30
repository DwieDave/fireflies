// The diff stub (defaults/mods/diff): it hands every old way in over to
// git's Review tab: an overlay reopens as the git window (the GitHub window's
// way back kept), a pane of its own is replaced by a git pane, anywhere else
// it says where the diff went and opens it on enter. Its nocturne look is
// the one integrate drew (scripts/fixtures/diff/nocturne.json, recorded from
// it); in main's plain look, upstream's button and no moon.
// Its own process: it stands in for herdr, gpui-kit and gpui-base.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { context, diffServices, newHost, settled, standIn, texts, tree, use } from "./diff-host.ts";

const host = newHost();

standIn(host);

const diff: typeof import("../defaults/mods/diff/main.ts") = require("../defaults/mods/diff/main.ts");

/** The copy's close() (View.close), awaited as the app does. */
const closed = (v: InstanceType<typeof diff.default>) => Effect.suspend(() => {
  const fx = v.fx;

  return fx === null ? Effect.void : Effect.tryPromise({ try: () => fx.close(), catch: (cause) => new Error(String(cause)) });
});

const BEFORE = JSON.parse(readFileSync(`${import.meta.dir}/fixtures/diff/nocturne.json`, "utf8"));

/** A fresh copy opened with `props` over fresh services; its context's counts. */
function open(props: unknown, queue: string[] = []) {
  host.props = props;
  host.opened.length = 0;
  host.closed.length = 0;
  host.ran.length = 0;

  const services = diffServices(() => host.panes, queue);

  diff.useServices(services.layer);

  const { cx, seen } = context();
  const v = new diff.default();

  v.init(undefined, cx);

  return { v, seen, services, running: () => v.fx?.running() ?? 0 };
}

test("nocturne draws what integrate drew, call for call", () => {
  use(host, "nocturne");
  host.panes = [];

  const { v } = open({});

  expect(JSON.parse(JSON.stringify(tree(v.render())))).toEqual(BEFORE);
});

test("main's plain look: upstream's button with the key as a chip, no moon, no accent frame", () => {
  use(host, "main");
  host.panes = [];

  const drawn = tree(open({}).v.render());
  const text = JSON.stringify(drawn);

  expect(texts(drawn)).toEqual(["The diff lives in Git now", "Git's Files panel, Review tab: cmd-g, then 2 and ]", "enter", "Open the review"]);
  expect(text).not.toContain("moon-8");
  expect(text).not.toContain("#80a0ff");
  expect(text).toContain('"rounded",[6]');
  use(host, "nocturne");
});

test("an overlay reopens as the git window on Review, git's props handed on, the window noted, the overlay closed", () => {
  const { running, services } = open({ overlay: "w3", folder: "/w/app", scope: "branch", pr: 7 });

  return Effect.runPromise(Effect.gen(function* () {
    yield* settled(running);

    expect(host.opened).toEqual([{ mod: "git", kind: "window", key: "git", frame: "none", scrim: true, width: 0.85, height: 0.85, props: { folder: "/w/app", scope: "branch", pr: 7, review: true } }]);
    expect(services.shared.store.get("git.window")).toMatchObject({ id: "o1", folder: "/w/app" });
    expect(host.closed).toEqual(["w3"]);
  }));
});

test("from the GitHub window: its way back kept, the github window noted", () => {
  const back = { mod: "github", props: { tab: "prs", pr: 7 } };
  const { running, services } = open({ overlay: "w4", repo: "a/b", pr: 7, back });

  return Effect.runPromise(Effect.gen(function* () {
    yield* settled(running);

    expect(host.opened).toMatchObject([{ mod: "git", key: "github", props: { repo: "a/b", pr: 7, back, review: true } }]);
    expect(services.shared.store.get("github.window")).toMatchObject({ id: "o1" });
    expect(services.shared.store.has("git.window")).toBe(false);
    expect(host.closed).toEqual(["w4"]);
  }));
});

test("a pane of its own is replaced by a git pane, its props matched whatever their keys' order", () => {
  host.panes = [{ pane: "p2", mod: "diff", props: { scope: "all", folder: "/w" } }, { pane: "p1", mod: "git", props: { folder: "/w", scope: "all" } }];

  const { running } = open({ folder: "/w", scope: "all" });

  return Effect.runPromise(Effect.gen(function* () {
    yield* settled(running);

    expect(host.ran).toEqual([
      ["pane.split", { direction: "right", pane: "p2", mod: "git", props: { folder: "/w", scope: "all", review: true } }],
      ["pane.close", { pane: "p2" }],
    ]);
  }));
});

test("two diff panes with the same props: neither is replaced; open (enter, a click) puts the review beside", () => {
  host.panes = [{ pane: "p2", mod: "diff", props: { folder: "/w" } }, { pane: "p3", mod: "diff", props: { folder: "/w" } }];

  const { v, running } = open({ folder: "/w" });

  return Effect.runPromise(Effect.gen(function* () {
    yield* settled(running);
    expect(host.ran).toEqual([]);
    v.open();
    yield* settled(running);
    expect(host.ran).toEqual([["pane.split", { direction: "auto", mod: "git", props: { folder: "/w", review: true } }]]);
  }));
});

test("props of another shape hand over nothing (a folder that isn't text)", () => {
  host.panes = [{ pane: "p2", mod: "diff", props: {} }];

  const { v, running } = open({ overlay: "w5", folder: 3 });

  return Effect.runPromise(Effect.gen(function* () {
    yield* settled(running);
    expect(v.p).toEqual({});
    // {} matches the pane opened with none: replaced, as before.
    expect(host.opened).toEqual([]);
    expect(host.ran.map(([name]) => name)).toEqual(["pane.split", "pane.close"]);
  }));
});

test("focus takes the keyboard; close ends the command loop", () => {
  host.panes = [];

  const { v, seen, running } = open({}, ["focus"]);

  return Effect.runPromise(Effect.gen(function* () {
    yield* settled(running);
    expect(seen.focused).toBe(1);
    expect(running()).toBe(1);
    yield* closed(v);
    expect(running()).toBe(0);
  }));
});
