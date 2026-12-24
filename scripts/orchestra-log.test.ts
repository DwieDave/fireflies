// bin/orchestra, the batch log's writer (defaults/mods/orchestra/bin): run for
// real under sh with a fake `fireflies` on PATH that records the labels it was
// asked for. What it appends is what the desk reads (events.ts parseLog).
import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { parseLog } from "../defaults/mods/orchestra/events.ts";

const BIN = join(import.meta.dir, "../defaults/mods/orchestra/bin/orchestra");
const dir = realpathSync(mkdtempSync(join(tmpdir(), "orchestra-log-")));
const fakeBin = join(dir, "bin");
const labels = join(dir, "labels");

mkdirSync(fakeBin);
writeFileSync(join(fakeBin, "fireflies"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${labels}"\n`);
chmodSync(join(fakeBin, "fireflies"), 0o755);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ENV = { PATH: `${fakeBin}:/usr/bin:/bin`, HOME: dir, XDG_STATE_HOME: join(dir, "state"), HC_TERMINAL_ID: "t2d4" };

const run = (args: string[], env: Record<string, string> = {}, cwd = dir) => spawnSync("sh", [BIN, ...args], { cwd, env: { ...ENV, ...env }, encoding: "utf8" });

test("start makes the log, labels the terminal with it and remembers it; each event is one line the desk reads", () => {
  const started = run(["start", "batch.jsonl"]);

  expect(started.status).toBe(0);
  expect(started.stdout.trim()).toBe(join(dir, "batch.jsonl"));
  expect(readFileSync(labels, "utf8")).toBe(`label t2d4 orchestra.log=${join(dir, "batch.jsonl")}\n`);
  expect(run(["where"]).stdout.trim()).toBe(join(dir, "batch.jsonl"));

  expect(run(["spawn", "name=ios-look", "terminal=t2dx", "repo=~/Documents/personal/coding/fireflies-ios", "brief=/w/briefs/ios-look.md", "item=3b"]).status).toBe(0);
  expect(run(["slot", "slot=simulator", "holder=ios-look", 'queue:=["iroh","ios-connect"]', "why=boot disk 12 GB free, floor 8"]).status).toBe(0);
  expect(run(["bar", "repo=~/x", "commit=5d02e9a", "state=red", "passed:=217", 'failed:=["pane_map::three_way_split_keeps_proportions"]']).status).toBe(0);
  // Quotes, backslashes, a tab and a newline survive as JSON; other control characters are left out.
  expect(run(["report", "name=ios-look", 'line=said "hi"\\there\tand\nmore\u0007', "ok:=true"]).status).toBe(0);

  const log = parseLog(readFileSync(join(dir, "batch.jsonl"), "utf8"));

  expect(log.unread).toBe(0);
  expect(log.events.map((e) => e.ev)).toEqual(["spawn", "slot", "bar", "report"]);
  expect(log.events[0]).toMatchObject({ name: "ios-look", terminal: "t2dx", from: "t2d4", item: "3b", repo: "~/Documents/personal/coding/fireflies-ios" });
  expect(log.events[0]?.t).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d{4}$/);
  expect(log.events[1]).toMatchObject({ queue: ["iroh", "ios-connect"], holder: "ios-look" });
  expect(log.events[2]).toMatchObject({ passed: 217, failed: ["pane_map::three_way_split_keeps_proportions"], state: "red" });
  expect(log.events[3]).toMatchObject({ line: 'said "hi"\\there\tand\nmore', ok: true });
  // spawn labelled the firefly for tier 1: whose batch, and its brief.
  expect(readFileSync(labels, "utf8").split("\n").slice(1, 3)).toEqual(["label t2dx orchestra.by=t2d4", "label t2dx orchestra.brief=/w/briefs/ios-look.md"]);
});

test("--log writes to that file without a terminal (the desk's answers); from is left out then", () => {
  const file = join(dir, "other.jsonl");

  expect(run(["--log", file, "answer", "id=push-ios", "by=Developer", "yes:=true"], { HC_TERMINAL_ID: "" }).status).toBe(0);
  expect(parseLog(readFileSync(file, "utf8")).events).toEqual([expect.objectContaining({ ev: "answer", id: "push-ios", by: "Developer", yes: true })]);
  expect(readFileSync(file, "utf8")).not.toContain('"from"');
});

test("refuses what it can't write: no log yet, a bad event or field, a bare word", () => {
  const fresh = { XDG_STATE_HOME: join(dir, "fresh"), HC_TERMINAL_ID: "t9" };

  expect(run(["report", "name=x"], fresh)).toMatchObject({ status: 2, stderr: expect.stringContaining("run 'orchestra start'") });
  expect(run(["Report", "name=x"])).toMatchObject({ status: 2, stderr: expect.stringContaining("lowercase word") });
  expect(run(["report", "na-me=x"])).toMatchObject({ status: 2, stderr: expect.stringContaining("isn't a field name") });
  expect(run(["report", "name"])).toMatchObject({ status: 2, stderr: expect.stringContaining("isn't key=value") });
  expect(run(["report", "n:="])).toMatchObject({ status: 2, stderr: expect.stringContaining("needs a JSON value") });
  expect(run([]).status).toBe(2);
  expect(run(["--help"]).stderr).toContain("orchestra start [<log>]");
});

// A machine added over ssh has the core, not Fireflies: the label goes to this terminal's own core, never to the other one.
test("on fireflies-core FF_TERMINAL_ID is this terminal; without fireflies the label goes through its own core only", () => {
  const cores = join(dir, "cores");

  mkdirSync(cores);

  for (const name of ["hc", "ffc"]) {
    writeFileSync(join(cores, name), `#!/bin/sh\nprintf '${name} %s\\n' "$*" >> "${labels}"\n`);
    chmodSync(join(cores, name), 0o755);
  }

  const last = () => readFileSync(labels, "utf8").trim().split("\n").at(-1);
  const file = join(dir, "ff.jsonl");
  const ffc = { HC_TERMINAL_ID: "", FF_TERMINAL_ID: "t31", XDG_STATE_HOME: join(dir, "ff") };

  expect(run(["start", file], ffc).status).toBe(0);
  expect(last()).toBe(`label t31 orchestra.log=${file}`);
  expect(run(["done", "name=x"], { ...ffc, HC_TERMINAL_ID: "t2d4" }).status).toBe(0);
  expect(parseLog(readFileSync(file, "utf8")).events[0]).toMatchObject({ ev: "done", from: "t31" });

  const remote = { PATH: `${cores}:/usr/bin:/bin` };

  expect(run(["start", file], { ...ffc, ...remote }).status).toBe(0);
  expect(last()).toBe(`ffc label t31 orchestra.log=${file}`);
  expect(run(["start", file], { ...remote, XDG_STATE_HOME: join(dir, "hc") }).status).toBe(0);
  expect(last()).toBe(`hc label t2d4 orchestra.log=${file}`);

  // Only the other core there: no label, and it says so.
  rmSync(join(cores, "ffc"));
  const alone = run(["start", file], { ...ffc, ...remote });

  expect(alone.stderr).toContain("couldn't label t31 orchestra.log (no fireflies or ffc here)");
  expect(last()).toBe(`hc label t2d4 orchestra.log=${file}`);
});

test("without fireflies or hc on the machine it still writes, and says the label is missing", () => {
  const bare = { PATH: "/usr/bin:/bin", XDG_STATE_HOME: join(dir, "bare"), HC_TERMINAL_ID: "t5" };
  const started = run(["start", join(dir, "bare.jsonl")], bare);

  expect(started.status).toBe(0);
  expect(started.stderr).toContain("couldn't label t5 orchestra.log");
  expect(existsSync(join(dir, "bare.jsonl"))).toBe(true);
  expect(run(["done", "name=brew"], bare).status).toBe(0);
  expect(parseLog(readFileSync(join(dir, "bare.jsonl"), "utf8")).events[0]).toMatchObject({ ev: "done", name: "brew", from: "t5" });
});
