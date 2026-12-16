// The window's "Pair a phone" card (defaults/mods/phone-pair): its model
// (pairing.ts) and its drawing and handlers (main.ts) with herdr and gpui
// stand-ins. The QR is drawn from the same known vector the crate's test
// pins (crates/iroh-link/src/pairing.rs KNOWN: `01234567` at level L, read
// back by Apple's CIDetector). Its own process: mock.module is process-wide.
import { test, expect, mock, beforeEach } from "bun:test";

const KNOWN = [
  "111111101100101111111", "100000100100101000001", "101110101010101011101", "101110101001001011101", "101110101110001011101",
  "100000100000001000001", "111111101010101111111", "000000000110000000000", "111100101010010011101", "111100011000100101100",
  "000011111100111110010", "110010011010110001010", "100100110011010010000", "000000001100010100001", "111111100110011010110",
  "100000100001111000101", "101110100101001000001", "101110101000010010110", "101110101001010010100", "100000101101101011011",
  "111111101101100100010",
];

const NOW = 1_800_000_000;

const notStarted = () => JSON.stringify({ state: "not-started", why: "it ended at once (exit status: 2)", log: "/app/iroh/serve.log", tail: ["herdr-app: unknown argument \"iroh\""] });

const open = (over: Record<string, unknown> = {}) => JSON.stringify({
  state: "open", ticket: "firefliesabc", qr: { width: 21, rows: KNOWN }, code: "c0ffee12", expires: NOW + 600, id: "4d1c2b6f0a9e8d7c",
  started: true, serving: true, lan: { port: 22, host: "studio.local", addrs: ["192.168.1.20"], host_key: true }, user: "dev",
  authorized_keys: "/home/dev/.ssh/authorized_keys", ...over,
});

// ---- herdr stand-ins -------------------------------------------------------------

let execs: string[][] = [];
let answers: (() => { code: number; stdout: string; stderr: string })[] = [];
let pairedText: string | null = null;
let closed: string[] = [];
let isChecking = false;

mock.module("herdr", () => ({
  exec: async (cmd: string, args: string[]) => {
    execs.push([cmd, ...args]);
    if (args[1] === "pair") return (answers.shift() ?? (() => ({ code: 0, stdout: open(), stderr: "" })))();
    return { code: 0, stdout: "", stderr: "" };
  },
  readTextFile: async (path: string) => (path === "/app/iroh/paired.json" ? pairedText : null),
  appHome: () => "/app",
  props: () => ({ overlay: "o7" }),
  closeOverlay: (id: string) => { closed.push(id); return null; },
  theme: () => theme,
  checking: () => isChecking,
  settings: () => ({ font_family: "" }),
}));

const theme: any = new Proxy({}, { get: (_o, k) => `#${String(k)}` });

/** An element stand-in that records its calls, its children and its text. */
interface Rec { calls: [string, unknown[]][]; kids: Rec[]; texts: string[] }
const make = (): any => {
  const rec: Rec = { calls: [], kids: [], texts: [] };
  const el: any = new Proxy(rec, {
    get: (o, k) => {
      if (k === "calls" || k === "kids" || k === "texts") return (o as any)[k];
      if (k === "then") return undefined;
      return (...a: any[]) => {
        rec.calls.push([String(k), a]);
        if (k === "child" && a[0] && typeof a[0] === "object") rec.kids.push(a[0]);
        if (k === "child" && typeof a[0] === "string") rec.texts.push(a[0]);
        if (k === "children") for (const c of a[0]) if (c && typeof c === "object") rec.kids.push(c);
        return el;
      };
    },
  });
  return el;
};

mock.module("gpui-kit", () => ({ View: class {}, div: make, svg: make }));
mock.module("gpui-base", () => ({ h_flex: make, v_flex: make }));
mock.module("@fireflies/look", () => ({
  button: (_t: unknown, el: any) => el, frameBox: (_t: unknown, el: any) => el,
  heading: (_t: unknown, text: string) => make().child(text), titleBar: (_t: unknown, bar: { title: string }) => make().child(bar.title),
  dot: () => make(), hairline: () => make(),
}));

const pairing = await import("../defaults/mods/phone-pair/pairing.ts");
const { default: PhonePair, qrPlate } = await import("../defaults/mods/phone-pair/main.ts");

// ---- helpers ---------------------------------------------------------------------

const idOf = (r: Rec): string | undefined => r.calls.find(([k]) => k === "id")?.[1][0] as string | undefined;
const find = (r: Rec, id: string): Rec | undefined => (idOf(r) === id ? r : r.kids.map((k) => find(k, id)).find(Boolean));
const allText = (r: Rec): string[] => [...r.texts, ...r.kids.flatMap(allText)];
const clickOf = (r: Rec): (() => void) => r.calls.find(([k]) => k === "on_click")?.[1][0] as () => void;
const arg = (r: Rec, name: string): unknown => r.calls.find(([k]) => k === name)?.[1][0];

function harness() {
  const tasks: Promise<unknown>[] = [];
  const timers: ((cx: any) => void)[] = [];
  const cx: any = {
    notify() {}, stop_propagation() {}, focus_handle: () => ({ focus() {} }),
    spawn(fn: (cx: any) => unknown) { tasks.push(Promise.resolve(fn(cx))); },
    timer: { every(_ms: number, fn: (cx: any) => void) { timers.push(fn); } },
  };
  const view: any = new PhonePair();
  return {
    view, cx,
    async settle() { while (tasks.length) await tasks.shift(); },
    async tick() { timers.forEach((fn) => fn(cx)); while (tasks.length) await tasks.shift(); },
    render: () => view.render(cx) as Rec,
  };
}

beforeEach(() => {
  execs = []; answers = []; pairedText = null; closed = []; isChecking = false;
  Date.now = () => NOW * 1000;
});

// ---- the model -------------------------------------------------------------------

test("the QR's runs redraw the known vector module for module", () => {
  const m = { width: 21, rows: KNOWN };
  expect(pairing.square(m)).toBe(true);
  const runs = pairing.runsOf(m);
  const grid = KNOWN.map(() => Array(21).fill("0"));
  for (const r of runs) for (let x = r.x; x < r.x + r.w; x++) grid[r.y]![x] = "1";
  expect(grid.map((row) => row.join(""))).toEqual(KNOWN);
  // Fewer boxes than dark modules: a finder pattern's top row is one run.
  const dark = KNOWN.join("").split("").filter((c) => c === "1").length;
  expect(runs.length).toBeLessThan(dark);
  expect(runs.filter((r) => r.y === 0)).toEqual([{ x: 0, y: 0, w: 7 }, { x: 8, y: 0, w: 2 }, { x: 12, y: 0, w: 1 }, { x: 14, y: 0, w: 7 }]);
  // 21 modules and the quiet zone in 280 px: 9 px each; a 57-module ticket: 4 px.
  expect(pairing.moduleSize(m, 280)).toBe(9);
  expect(pairing.moduleSize({ width: 57, rows: [] }, 280)).toBe(4);
});

test("the CLI's answers: open, sshd off, off, and anything else as failed", () => {
  const a = pairing.answerOf(0, `note\n${open()}\n`, "");
  expect(a.state).toBe("open");
  expect(pairing.answerOf(0, JSON.stringify({ state: "sshd-off", ssh: "127.0.0.1:22", hint: "turn on Remote Login", why: "refused" }), "")).toEqual({ state: "sshd-off", ssh: "127.0.0.1:22", hint: "turn on Remote Login", why: "refused" });
  expect(pairing.answerOf(0, JSON.stringify({ state: "off", why: "off in settings" }), "").state).toBe("off");
  expect(pairing.answerOf(1, "", "fireflies iroh: boom")).toEqual({ state: "failed", why: "fireflies iroh: boom" });
  expect(pairing.answerOf(1, notStarted(), "")).toEqual({ state: "not-started", why: "it ended at once (exit status: 2)", log: "/app/iroh/serve.log", tail: ["herdr-app: unknown argument \"iroh\""] });
  expect(pairing.answerOf(0, open({ qr: { width: 21, rows: KNOWN.slice(1) } }), "")).toEqual({ state: "failed", why: "the QR code came back unreadable" });
});

test("the state: waiting with the time left, paired by its own code, expired", () => {
  const a = pairing.answerOf(0, open(), "");
  expect(pairing.stageOf(null, [], NOW)).toEqual({ kind: "starting" });
  expect(pairing.stageOf(a, [], NOW + 61)).toEqual({ kind: "waiting", left: 539 });
  expect(pairing.clock(539)).toBe("8:59");
  const other = { id: "aa", name: "iPad", added: 1, via: "code", code: "deadbeef" };
  const mine = { id: "bb", name: "iPhone", added: 2, via: "code", code: "c0ffee12" };
  expect(pairing.stageOf(a, [other], NOW).kind).toBe("waiting");
  expect(pairing.stageOf(a, [other, mine], NOW)).toEqual({ kind: "paired", phone: mine });
  expect(pairing.stageOf(a, [other], NOW + 600)).toEqual({ kind: "expired" });
  expect(pairing.phonesOf(JSON.stringify({ version: 1, paired: [mine, { id: "cc", name: "old", added: 3, via: "cli" }] })).map((p) => p.name)).toEqual(["iPhone", "old"]);
  expect(pairing.phonesOf("{broken")).toEqual([]);
  expect(pairing.lanLine({ port: 22, host: "studio.local", addrs: ["192.168.1.20"], host_key: true })).toBe("ssh studio.local (192.168.1.20) port 22, host key included, then iroh");
  expect(pairing.lanLine(null)).toBe("iroh only (no LAN route)");
});

// ---- the card --------------------------------------------------------------------

test("the QR plate: white with its quiet zone, one black box per run", () => {
  const plate = qrPlate({ width: 21, rows: KNOWN }, true) as unknown as Rec;
  expect(arg(plate, "bg")).toBe("#ffffff");
  expect(arg(plate, "size")).toBe((21 + 8) * 9);
  expect(plate.kids.length).toBe(pairing.runsOf({ width: 21, rows: KNOWN }).length);
  const first = plate.kids[0]!;
  expect([arg(first, "left"), arg(first, "top"), arg(first, "w"), arg(first, "h"), arg(first, "bg")]).toEqual([36, 36, 63, 9, "#000000"]);
  expect(arg(qrPlate({ width: 21, rows: KNOWN }, false) as unknown as Rec, "opacity")).toBe(0.25);
});

test("opened: it runs this app's fireflies, says where the key goes before the QR, then waits", async () => {
  const h = harness();
  h.view.init({}, h.cx);
  expect(allText(h.render())).toContain("Checking sshd and starting this machine's endpoint…");
  await h.settle();
  expect(execs).toEqual([["fireflies", "iroh", "pair", "--start", "--json"]]);
  const root = h.render();
  const texts = allText(root);
  const note = texts.findIndex((t) => t.includes("/home/dev/.ssh/authorized_keys as one line marked fireflies-phone"));
  expect(note).toBeGreaterThanOrEqual(0);
  expect(find(root, "pp-qr")).toBeDefined();
  expect(allText(find(root, "pp-state")!)).toEqual(["Waiting for the phone · 10:00 left · the code works once"]);
  expect(texts.some((t) => t.includes("ssh studio.local (192.168.1.20) port 22, host key included, then iroh"))).toBe(true);
  expect(texts).toContain("None yet.");
});

test("the phone arrives on the paired list: paired with its name, listed with unpair", async () => {
  const h = harness();
  h.view.init({}, h.cx);
  await h.settle();
  pairedText = JSON.stringify({ version: 1, paired: [{ id: "4d1c2b6f0a9e8d7c6b5a", name: "iPhone", added: NOW, via: "code", code: "c0ffee12" }] });
  await h.tick();
  const root = h.render();
  expect(allText(find(root, "pp-state")!)).toEqual(["Paired with iPhone (4d1c2b6f0a)."]);
  expect(allText(find(root, "pp-phone-4d1c2b6f0a9e8d7c6b5a")!)).toContain("iPhone · 4d1c2b6f0a");
  // Closing now leaves nothing to cancel.
  h.view.close(h.cx);
  expect(execs.filter((e) => e[2] === "cancel")).toEqual([]);
});

test("unpair asks once more, then runs fireflies iroh unpair", async () => {
  pairedText = JSON.stringify({ version: 1, paired: [{ id: "abcdef123456", name: "iPhone", added: NOW, via: "code" }] });
  const h = harness();
  h.view.init({}, h.cx);
  await h.settle();
  clickOf(find(h.render(), "pp-unpair-abcdef123456")!)();
  expect(allText(find(h.render(), "pp-unpair-abcdef123456")!)).toEqual(["unpair? click again"]);
  expect(execs.some((e) => e[2] === "unpair")).toBe(false);
  clickOf(find(h.render(), "pp-unpair-abcdef123456")!)();
  pairedText = JSON.stringify({ version: 1, paired: [] });
  await h.settle();
  expect(execs).toContainEqual(["fireflies", "iroh", "unpair", "abcdef123456"]);
  expect(allText(h.render())).toContain("unpaired iPhone: its line left authorized_keys");
});

test("closed while waiting: the code is closed too; esc closes the dialog", async () => {
  const h = harness();
  h.view.init({}, h.cx);
  await h.settle();
  h.view.key({ key: "escape" }, h.cx);
  expect(closed).toEqual(["o7"]);
  h.view.close(h.cx);
  expect(execs).toContainEqual(["fireflies", "iroh", "cancel", "c0ffee12"]);
});

test("sshd off: where to turn it on, checked again every 2 s, the QR once it answers", async () => {
  answers = [() => ({ code: 0, stdout: JSON.stringify({ state: "sshd-off", ssh: "127.0.0.1:22", hint: "turn on Remote Login: System Settings › General › Sharing › Remote Login", why: "refused" }), stderr: "" })];
  const h = harness();
  h.view.init({}, h.cx);
  await h.settle();
  let root = h.render();
  expect(find(root, "pp-qr")).toBeUndefined();
  expect(allText(find(root, "pp-sshd")!)).toContain("The phone signs in over SSH: turn on Remote Login: System Settings › General › Sharing › Remote Login.");
  await h.tick();
  expect(execs.length).toBe(1);
  Date.now = () => (NOW + 2) * 1000;
  await h.tick();
  expect(execs.length).toBe(2);
  root = h.render();
  expect(find(root, "pp-qr")).toBeDefined();
});

test("an endpoint that did not start: its own state with serve.log's lines, then try again", async () => {
  answers = [() => ({ code: 1, stdout: notStarted(), stderr: "" })];
  const h = harness();
  h.view.init({}, h.cx);
  await h.settle();
  expect(h.view.stage().kind).toBe("not-started");
  let root = h.render();
  expect(find(root, "pp-qr")).toBeUndefined();
  const text = allText(find(root, "pp-not-started")!);
  expect(text).toContain("This machine's endpoint did not start.");
  expect(text).toContain("It ended at once (exit status: 2). The last lines of /app/iroh/serve.log:");
  expect(allText(find(root, "pp-log")!)).toEqual(["herdr-app: unknown argument \"iroh\""]);
  // Not waiting on its own: nothing runs again until asked.
  await h.tick();
  expect(execs.filter((e) => e[2] === "pair").length).toBe(1);
  // Try again (the button, or r): the QR once it starts.
  clickOf(find(root, "pp-again")!)();
  await h.settle();
  expect(execs.filter((e) => e[2] === "pair").length).toBe(2);
  root = h.render();
  expect(find(root, "pp-qr")).toBeDefined();
  answers = [() => ({ code: 1, stdout: JSON.stringify({ state: "not-started", why: "it did not come up within 20 s", log: "/app/iroh/serve.log", tail: [] }), stderr: "" })];
  h.view.answer = null;
  h.view.open(h.cx);
  await h.settle();
  expect(allText(find(h.render(), "pp-log")!)).toEqual(["(nothing new in serve.log)"]);
  h.view.key({ key: "r" }, h.cx);
  await h.settle();
  expect(execs.filter((e) => e[2] === "pair").length).toBe(4);
});

test("expired: the QR dims and a new code is one key away", async () => {
  const h = harness();
  h.view.init({}, h.cx);
  await h.settle();
  Date.now = () => (NOW + 601) * 1000;
  await h.tick();
  const root = h.render();
  expect(allText(find(root, "pp-state")!)).toEqual(["The code expired."]);
  expect(arg(find(root, "pp-qr")!, "opacity")).toBe(0.25);
  expect(find(root, "pp-new")).toBeDefined();
  h.view.key({ key: "n" }, h.cx);
  await h.settle();
  expect(execs.filter((e) => e[2] === "pair").length).toBe(2);
});

test("the off setting says how to turn it on; the mod checker starts nothing", async () => {
  answers = [() => ({ code: 0, stdout: JSON.stringify({ state: "off", why: "off" }), stderr: "" })];
  const h = harness();
  h.view.init({}, h.cx);
  await h.settle();
  expect(allText(h.render())).toContain("settings.json: \"iroh\": true turns it on (r checks again).");
  isChecking = true;
  execs = [];
  const c = harness();
  c.view.init({}, c.cx);
  await c.settle();
  expect(execs).toEqual([]);
});
