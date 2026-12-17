// The orchestra desk's reading and folding (defaults/mods/orchestra/read.ts,
// batch.ts, events.ts), on this session's batch at the concept's four moments
// and with no convention at all (tier 0): herdr-core, git, df, files and the
// notifications mod's items are the kit's test layers, answering what the real
// ones answered (scripts/fixtures/orchestra.ts).
import { expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { execTest, filesTest, sharedTest, workspaceTest } from "@fireflies/kit/testing";
import { fold, STAGES } from "../defaults/mods/orchestra/batch.ts";
import type { Batch } from "../defaults/mods/orchestra/batch.ts";
import { clock, parseLog, timeOf, waitFor } from "../defaults/mods/orchestra/events.ts";
import { DEFAULTS, GIT_PROBE, REPO_PROBE, disksOf, placeOf, progressOf, readSeen, settingsOf } from "../defaults/mods/orchestra/read.ts";
import * as F from "./fixtures/orchestra.ts";

type Status = "working" | "blocked" | "done" | "idle";

interface Moment {
  readonly events: Record<string, unknown>[];
  readonly status: Readonly<Record<string, Status>>;
  readonly labelled?: boolean | "by";
  readonly notes?: unknown[];
  readonly now: string;
  readonly files?: Record<string, string>;
}

/** The services as the machine answered at that moment. */
export function services(m: Moment) {
  const terms = F.terminals({ ...m.status }, m.labelled ?? true, { iroh: F.ms("10:05") });
  const exec = execTest((command, args) => {
    if (command === "sh" && args[1] === GIT_PROBE) {
      const out = F.GIT[args[3] ?? ""];

      return out === undefined ? { code: 4, stdout: "", stderr: "not a git repository" } : { code: 0, stdout: out, stderr: "" };
    }

    if (command === "sh" && args[1] === REPO_PROBE) return { code: 0, stdout: F.REPOS[args[3] ?? ""] ?? "", stderr: "" };

    if (command === "df") return { code: 0, stdout: F.DF, stderr: "" };

    return { code: 1, stdout: "", stderr: `${command}: not faked` };
  });
  const files = filesTest(new Map(Object.entries({ [F.LOG]: F.logText(m.events), [`${F.APP_HOME}/settings.json`]: F.SETTINGS, ...m.files })));
  const shared = sharedTest(new Map(Object.entries({ "notifications.items": (m.notes ?? []) as any })));
  const ws = workspaceTest({ terminals: () => terms, agents: () => F.agentsOf(terms) as any });

  return { layer: Layer.mergeAll(exec.layer, files.layer, shared.layer, ws.layer), exec, files };
}

/** The batch of t2d4 at that moment, read and folded. */
export async function batchAt(m: Moment, want: string | null = "t2d4"): Promise<Batch> {
  const s = services(m);
  const settings = settingsOf(F.SETTINGS);
  const seen = await Effect.runPromise(Effect.provide(readSeen(want, { home: F.HOME, now: F.ms(m.now), settings }), s.layer));

  return fold(seen, want);
}

const MAIN: Moment = { events: F.MAIN, status: F.AT_MAIN, now: "09:58", files: { [F.BAR_LOG]: F.BAR_RUNNING } };
const BLOCKED: Moment = { events: F.BLOCKED, status: F.AT_BLOCKED, now: "10:07", notes: [F.IROH_NOTE] };
const RED: Moment = { events: F.RED, status: F.AT_RED, now: "10:31" };
const IDLE: Moment = { events: F.IDLE, status: F.AT_IDLE, now: "12:40" };

const row = (b: Batch, name: string) => {
  const f = b.fireflies.find((x) => x.name === name);

  if (f === undefined) throw new Error(`no ${name}`);

  return f;
};

test("the log: one event a line, a line of another shape counted, times as the desk shows them", () => {
  const log = parseLog(F.logText(F.MAIN.slice(0, 3), ["", "not json", '{"no":"ev"}']));

  expect(log.events.map((e) => e.ev)).toEqual(["spawn", "report", "wait"]);
  expect(log.unread).toBe(2);
  expect(clock("2026-12-17T09:23:41+0100")).toBe("09:23");
  expect(clock("09:23")).toBe("09:23");
  expect(timeOf(F.at("09:44"))).toBe(F.ms("09:44"));
  expect(timeOf("09:44")).toBeNull();
  expect(waitFor("slot:simulator")).toEqual({ who: "slot", what: "simulator" });
  expect(waitFor("firefly:ios-look")).toEqual({ who: "firefly", what: "ios-look" });
  expect(waitFor("you")).toEqual({ who: "you", what: "" });
});

test("git's lines: a linked worktree, its repository, branch, ahead and behind; the main checkout isn't linked", () => {
  expect(placeOf(F.GIT["/Volumes/data/coding/fireflies-ios-wt/herdr-host"] ?? "")).toEqual({
    linked: true, top: "/Volumes/data/coding/fireflies-ios-wt/herdr-host", repo: F.IOS_ROOT, branch: "feat/herdr-host", base: "integrate", ahead: 0, behind: 42,
  });
  expect(placeOf(F.GIT[F.FF_ROOT] ?? "")?.linked).toBe(false);
  expect(placeOf("")).toBeNull();
});

test("df's lines: each volume once, its floor and name from settings, the boot disk named", () => {
  const disks = disksOf(F.DF + F.DF.split("\n")[1] + "\n", settingsOf(F.SETTINGS));

  expect(disks).toEqual([
    { mount: "/", name: "boot", size: 482797652 * 1024, free: 12582912 * 1024, floor: 8 },
    { mount: "/Volumes/data", name: "data", size: 1953514584 * 1024, free: 373293056 * 1024, floor: 50 },
  ]);
  expect(disksOf(F.DF, DEFAULTS).map((d) => [d.name, d.floor])).toEqual([["boot", null], ["data", null]]);
});

test("settings: the orchestra section over the defaults; a team without a bar names fewer stages", () => {
  expect(settingsOf("{}")).toEqual(DEFAULTS);
  expect(settingsOf("not json")).toEqual(DEFAULTS);
  expect(settingsOf(JSON.stringify({ orchestra: { base: "develop", stages: ["merge", "brief", "work", "nope", "report"] } }))).toMatchObject({ base: "develop", stages: ["brief", "work", "report", "merge"] });
  expect(STAGES).toEqual(["brief", "work", "report", "merge", "bar", "ship"]);
});

test("a running bar counts its log's ok and FAILED lines", () => {
  expect(progressOf(F.BAR_RUNNING)).toEqual({ passed: 118, failed: 0 });
  expect(progressOf("(pass) a\n(fail) b\ntest x ... FAILED\n")).toEqual({ passed: 1, failed: 2 });
});

test("09:58: six fireflies in two repositories, their tracks and what each waits for", async () => {
  const b = await batchAt(MAIN);

  expect(b.tier).toBe(2);
  expect(b.orchestrator).toEqual({ address: "t2d4", name: "orchestrator" });
  expect(b.repos.map((r) => [r.name, r.facts?.head, r.facts?.toPush, r.folder])).toEqual([
    ["fireflies", "40f78a5", 0, "/Volumes/data/coding/fireflies-wt"],
    ["fireflies-ios", "cc81cd8", 14, "/Volumes/data/coding/fireflies-ios-wt"],
  ]);
  expect(b.fireflies.map((f) => [f.name, f.state, f.now, f.mark, f.wait.who])).toEqual([
    ["brew", "idle", 2, null, "you"],
    ["herdr-host", "idle", 5, null, "none"],
    ["ios-look", "working", 1, null, "slot"],
    ["iroh", "working", 1, null, "slot"],
    ["ios-connect", "working", 1, null, "slot"],
    ["orch-concept", "working", 1, null, "none"],
  ]);
  expect(row(b, "ios-look").wait.text).toBe("holds the simulator build · 14 min");
  expect(row(b, "iroh").wait.text).toBe("next for the simulator");
  expect(row(b, "ios-connect").wait.text).toBe("second in line for the simulator");
  expect(row(b, "herdr-host").wait.text).toBe("shipped · worktree can go");
  expect(row(b, "brew").wait.text).toBe("Apple signing secrets in the release workflow");
  expect(row(b, "ios-look")).toMatchObject({ branch: "feat/ios-look", ahead: 1, behind: 0, item: "4", terminal: "t2dx", worktree: "/Volumes/data/coding/fireflies-ios-wt/ios-look" });
  expect(row(b, "ios-look").report?.line).toBe("3b done: the Nerd Font fallback, look-proof l14");
  expect(row(b, "herdr-host").behind).toBe(42);
  // The bar runs: its log's count so far, the merge in it.
  const ios = b.repos[1];
  expect(ios?.bar).toMatchObject({ state: "run", passed: 118, commit: "7e1a0c2", total: null });
  expect(ios?.merges).toEqual([{ name: "ios-look", item: "3b", commit: "7e1a0c2", held: false }]);
  expect(b.asks.map((a) => [a.id, a.kind, a.yes, a.since])).toEqual([["brew-secrets", "yours", null, "16:42"], ["push-ios", "push", "push", "11:02"]]);
  expect(b.slots).toEqual([{ slot: "simulator", holder: "ios-look", queue: ["iroh", "ios-connect"], why: "boot disk 12 GB free, floor 8", since: F.ms("09:44") }]);
  expect(b.ship).toEqual({ state: "wait", text: "after the last working firefly (4 working) · fireflies-ios the host module, on main 15:46" });
  expect(b.disks.map((d) => d.name)).toEqual(["boot", "data"]);
});

test("10:07: iroh blocked tops what needs you, with the notifications mod's words; its row is held", async () => {
  const b = await batchAt(BLOCKED);

  expect(b.asks[0]).toMatchObject({ id: "blocked:t2j6", kind: "blocked", terminal: "t2j6", title: "iroh asks: Bash: security find-identity -v -p codesigning", since: "2 min" });
  expect(row(b, "iroh")).toMatchObject({ state: "blocked", mark: "hold", wait: { who: "you", text: "Bash: security find-identity -v -p codesigning" } });
  expect(b.repos[1]?.bar).toMatchObject({ state: "green", passed: 212, total: 212 });
  expect(b.repos[1]?.merges).toEqual([]);
  // Without the notifications mod: the prompt is still there, in the desk's own words.
  const bare = await batchAt({ ...BLOCKED, notes: [] });
  expect(bare.asks[0]?.title).toBe("iroh waits on a prompt");
  expect(row(bare, "iroh").wait.text).toBe("a prompt on its screen · 2 min");
});

test("10:31: the red bar holds integrate and the ship gate; the follow-up is ios-look's move", async () => {
  const b = await batchAt(RED);
  const ios = b.repos[1];

  expect(ios?.bar).toMatchObject({ state: "red", passed: 217, failed: ["pane_map::three_way_split_keeps_proportions"], total: 218 });
  expect(ios?.merges).toEqual([{ name: "ios-look", item: "4", commit: "5d02e9a", held: true }]);
  expect(b.ship).toEqual({ state: "held", text: "held: fireflies-ios integrate is red at 5d02e9a" });
  expect(row(b, "ios-look")).toMatchObject({ now: 1, mark: null, item: "4a", wait: { who: "firefly", text: "4a: fix the three-way split's rounding" } });
  expect(row(b, "iroh").wait.text).toMatch(/^holds the simulator build/);
  // Had it stopped, the red mark would be on its track.
  const stopped = await batchAt({ ...RED, status: { ...F.AT_RED, "ios-look": "idle" }, events: F.RED.slice(0, -1) });
  expect(row(stopped, "ios-look")).toMatchObject({ now: 3, mark: "fail", wait: { who: "orchestrator", text: "its merge turned the bar red" } });
});

test("12:40: nothing works; what is left is his, the shipped rows say their worktree can go", async () => {
  const b = await batchAt(IDLE);

  expect(b.fireflies.filter((f) => f.state === "working")).toEqual([]);
  expect(b.asks.map((a) => a.id)).toEqual(["brew-secrets", "push-ios", "pick-orch", "switch"]);
  expect(b.asks[3]?.cmd).toBe("sudo darwin-rebuild switch --flake /private/etc/nix-darwin");
  expect(row(b, "orch-concept").wait).toEqual({ who: "you", text: "your pick: concept A or B" });
  expect(row(b, "ios-look")).toMatchObject({ now: 4, wait: { who: "orchestrator", text: "green · ships with the batch" } });
  expect(b.repos[1]?.bar).toMatchObject({ state: "green", passed: 236 });
  expect(b.ship).toEqual({ state: "wait", text: "fireflies-ios: ready, the orchestrator ships · fireflies main → origin 12:36" });
});

test("an answer in the log marks the ask sent; done closes it", async () => {
  const answered = [...F.MAIN, { t: F.at("10:00"), ev: "answer", id: "push-ios", by: "Developer", yes: true }];
  const b = await batchAt({ ...MAIN, events: answered });

  expect(b.asks.find((a) => a.id === "push-ios")?.answered).toEqual({ t: "10:00", yes: true, choice: null });
  const closed = await batchAt({ ...MAIN, events: [...answered, { t: F.at("10:01"), ev: "done", id: "push-ios" }] });
  expect(closed.asks.map((a) => a.id)).toEqual(["brew-secrets"]);
});

test("tier 0: no labels, no log: every agent in a linked worktree, by repository, from herdr-core and git alone", async () => {
  const b = await batchAt({ events: [], status: F.AT_BLOCKED, labelled: false, now: "10:07" }, null);

  expect(b.tier).toBe(0);
  expect(b.orchestrator).toBeNull();
  // The orchestrator's own terminal sits in the main checkout: not a firefly; the plain shell isn't an agent.
  expect(b.fireflies.map((f) => [f.name, f.state, f.now, f.mark, f.branch, f.ahead])).toEqual([
    ["ios-look", "working", 1, null, "feat/ios-look", 1],
    ["iroh", "blocked", 1, "hold", "feat/iroh", 3],
    ["ios-connect", "working", 1, null, "feat/ios-connect", 0],
    ["herdr-host", "idle", 2, null, "feat/herdr-host", 0],
    ["orch-concept", "working", 1, null, "feat/orch-concept", 0],
    ["brew", "idle", 2, null, "feat/brew", 0],
  ]);
  expect(b.repos.map((r) => r.name)).toEqual(["fireflies-ios", "fireflies"]);
  expect(b.asks.map((a) => a.id)).toEqual(["blocked:t2j6"]);
  expect(b.events).toEqual([]);
  expect(b.ship.state).toBe("none");
  expect(b.disks.map((d) => d.free)).toEqual([12582912 * 1024, 373293056 * 1024]);
});

test("tier 1: labels without a log: the orchestrator's fireflies, their briefs, no log", async () => {
  const s = await batchAt({ events: F.MAIN, status: F.AT_MAIN, labelled: "by", now: "09:58" });

  expect(s.tier).toBe(1);
  expect(s.events).toEqual([]);
  expect(s.fireflies.map((f) => f.name)).toEqual(["ios-look", "iroh", "ios-connect", "herdr-host", "orch-concept", "brew"]);
  expect(s.fireflies[0]?.brief).toBe("/Volumes/data/coding/fireflies-ios-wt/briefs/ios-look.md");
});
