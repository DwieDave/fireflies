// The dialog mods' desktop states, drawn before their phone forms existed
// and pinned by hash ever after (scripts/<mod>-touch.test.ts, in both looks):
// each state is the props a dialog opens with and what it did before the
// draw (a row picked, a filter typed, the login copied).

import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DESKTOP } from "@fireflies/kit";
import type { DeviceInfo } from "@fireflies/kit";
import { PHONE } from "@fireflies/kit/testing";
import { callOf, context, seat, texts, tree, use } from "./dialogs-host.ts";
import type { Host, InputState } from "./dialogs-host.ts";

/** A dialog as the stand-in sees it: made, then init, then render. */
export interface Dialog {
  init?: (props: unknown, cx: unknown) => void;
  render: (cx?: unknown) => unknown;
}

/** One state: its props, and what happened before the draw. */
export interface State {
  readonly props: unknown;
  readonly before?: (d: any, cx: unknown) => void;
}

const typed = (text: string) => (d: { input: InputState }, cx: unknown) => d.input.type(text, cx);

export const STATES: Record<string, Record<string, State>> = {
  menu: {
    global: { props: { tab: "global", overlay: "ov1" } },
    "global-at-2": { props: { tab: "global", overlay: "ov1" }, before: (d) => { d.at = 2; } },
    tab: { props: { tab: "tab", target: { id: "t1", space: "s1" }, overlay: "ov1" } },
    space: { props: { tab: "space", target: { id: "s1" }, overlay: "ov1" } },
    "space-linked": { props: { tab: "space", target: { id: "s1" }, overlay: "ov1" }, before: (d) => { d.git = "linked"; } },
    "space-main": { props: { tab: "space", target: { id: "s1" }, overlay: "ov1" }, before: (d) => { d.git = "main"; } },
    "space-machine": { props: { tab: "space", target: { id: "s2" }, overlay: "ov1" } },
    "pane-first": { props: { tab: "pane", target: { pane: "p1", terminal: "w1:p1" }, overlay: "ov1" } },
    "pane-sub-agent": { props: { tab: "pane", target: { pane: "p2", terminal: "w1:p2" }, overlay: "ov1" } },
    "pane-alone": { props: { tab: "pane", target: { pane: "p3" }, overlay: "ov1" } },
    "pane-block": { props: { tab: "pane", target: { pane: "block-1", terminal: "w1:p1" }, overlay: "ov1" } },
  },
  confirm: {
    full: { props: { title: "Close space?", detail: "fireflies has 3 terminals; they end.", command: { name: "space.close", args: { id: "s1" } }, overlay: "ov2" } },
    bare: { props: { command: { name: "pane.close" }, overlay: "ov2" } },
  },
  prompt: {
    rename: { props: { title: "rename tab", value: "code", hint: "empty: its number", command: { name: "tab.rename", args: { id: "t1" } }, overlay: "rename" } },
    empty: { props: { title: "", command: { name: "space.rename", args: { id: "s1" } }, overlay: "rename" } },
    typed: { props: { title: "rename pane", value: "", command: { name: "pane.rename", args: { pane: "p1" } }, overlay: "rename" }, before: typed("logs") },
  },
  toast: {
    info: { props: { title: "Saved", body: "notes.md", level: "info", overlay: "t1" } },
    error: { props: { title: "Build failed", body: "cargo test: 3 failed\nsee the log", level: "error", overlay: "t1" } },
    icon: { props: { title: "claude is done", body: "fireflies / code", level: "success", icon: "mods/nocturne/art/moon-6.svg", action: { name: "terminal.focus", args: { terminal: "w1:p1" } }, overlay: "t1" } },
    login: { props: { title: "box", body: "box needs login; run hc machine login box", level: "warning", overlay: "t1" } },
    "login-copied": { props: { title: "box", body: "box needs login; run hc machine login box", level: "warning", overlay: "t1" }, before: (d) => { d.copied = true; } },
    fit: { props: { title: "A long agent message that goes past one line", body: "first line\nsecond line", level: "info", fitHeight: true, overlay: "t1" } },
  },
  help: {
    all: { props: { overlay: "help" } },
    filtered: { props: { overlay: "help" }, before: typed("split") },
    none: { props: { overlay: "help" }, before: typed("zzz") },
  },
};

/** `Mod` drawn in `state` on the desktop, as plain data (what the pins hash). */
export function drawState(host: Host, look: string, Mod: new () => Dialog, state: State): unknown {
  use(host, look, DESKTOP);
  seat(host);
  host.props = state.props;

  const { cx } = context();
  const d = new Mod();

  d.init?.({}, cx);
  state.before?.(d, cx);

  return tree(d.render(cx));
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

/**
 * `name`'s desktop states drawn in both looks, by "look:state": their hashes
 * now, and the ones pinned in scripts/<name>-touch.desktop.json. With
 * DT_RECORD=<file> set, writes the trees to <file> and their hashes to
 * <file>.hashes instead (record twice and cmp the two).
 */
export async function desktopPins(host: Host, name: string, Mod: new () => Dialog): Promise<{ readonly now: Record<string, string>; readonly pinned: Record<string, string> }> {
  const trees: Record<string, string> = {};

  for (const look of ["nocturne", "main"]) {
    for (const [k, state] of Object.entries(STATES[name] ?? {})) {
      // The look and the device are read once a turn: each state draws in a fresh one.
      await Promise.resolve();
      trees[`${look}:${k}`] = JSON.stringify(drawState(host, look, Mod, state));
    }
  }

  const now = Object.fromEntries(Object.entries(trees).map(([k, v]) => [k, hash(v)]));
  const out = process.env.DT_RECORD;

  if (out !== undefined) {
    writeFileSync(out, JSON.stringify(trees, null, 1));
    writeFileSync(`${out}.hashes`, JSON.stringify(now, null, 1));

    return { now, pinned: now };
  }

  return { now, pinned: JSON.parse(readFileSync(`${import.meta.dir}/${name}-touch.desktop.json`, "utf8")) };
}

/** `Mod` opened in `name`'s `state` on `device` in `look` (the phone by default), the host's records emptied: the dialog, its context and what it counted. */
export async function openIn(host: Host, name: string, Mod: new () => Dialog, look: string, state: string, device: DeviceInfo = PHONE) {
  const s = STATES[name]?.[state];

  if (s === undefined) throw new Error(`no state ${name}:${state}`);

  use(host, look, device);
  seat(host);
  host.props = s.props;
  host.ran.length = 0;
  host.closed.length = 0;
  host.opened.length = 0;
  // The look and the device are read once a turn: the dialog draws in a fresh one.
  await Promise.resolve();

  const { cx, seen } = context();
  const d: any = new Mod();

  d.init?.({}, cx);
  s.before?.(d, cx);

  return { d, cx, seen };
}

/** The left button's on_mouse_down handler of `el`. */
export function mouseDown(el: unknown): (...a: unknown[]) => void {
  const found = callOf(el, "on_mouse_down").find((a) => a[0] === "left")?.[1];

  if (typeof found !== "function") throw new Error("no on_mouse_down(\"left\")");

  return found as (...a: unknown[]) => void;
}

/** The words a tree shows. */
export const words = (v: unknown): string[] => texts(v).filter((w) => w !== "");

/** Every key a person might press: the ones a desktop dialog's handler acts on need a place on the phone. */
export const CANDIDATES = ["up", "down", "left", "right", "enter", "escape", "tab", "space", "backspace", "home", "end", "pageup", "pagedown", "?", ..."abcdefghijklmnopqrstuvwxyz0123456789"];
