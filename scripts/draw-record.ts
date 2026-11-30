// Recorders for gpui's elements in a mod's draw tests: every call kept,
// children as their own records, so a test compares what a render asks for
// (and a fixture recorded from integrate's version proves nocturne's look
// unchanged). Used by the stand-ins (scripts/<mod>-host.ts) of fx-wave2's mods.

import { readFileSync } from "node:fs";

const ROOT = `${import.meta.dir}/..`;

/** One element: its kind (div, svg("…")) and every call made on it. */
export interface Rec {
  readonly kind: string;
  readonly calls: [string, unknown[]][];
}

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && "calls" in v && "kind" in v;

/** A function's argument as recorded: functions as "fn", elements by kind. */
const arg = (x: unknown): unknown => (typeof x === "function" ? "fn" : x);

/** An element maker that records (`when` runs its branch, as gpui's). */
export const make = (kind: string) => (...a: unknown[]): any => {
  const rec: Rec = { kind: a.length > 0 ? `${kind}(${JSON.stringify(a.map((x) => (isRec(x) ? x.kind : arg(x))))})` : kind, calls: [] };
  const el: any = new Proxy(rec, {
    get: (o, k) => (k === "calls" || k === "kind" ? (o as any)[k] : k === "then" ? undefined : (...args: unknown[]) => {
      o.calls.push([String(k), args]);

      if (String(k) === "when" && args[0] === true && typeof args[1] === "function") return args[1](el);

      return el;
    }),
  });

  return el;
};

/** A recorded element as plain data (for toEqual and a fixture). */
export const tree = (v: unknown): unknown => (isRec(v) ? { kind: v.kind, calls: v.calls.map(([k, a]) => [k, a.map((x) => tree(arg(x)))]) } : Array.isArray(v) ? v.map(tree) : arg(v));

/** The function handed to the first `name` call on `el` (on_key_down, on_click): a test calls it as gpui would. */
export function handler(el: unknown, name: string): (...args: any[]) => unknown {
  if (!isRec(el)) throw new Error("handler: not a recorded element");

  const found = el.calls.find(([k, a]) => k === name && typeof a[0] === "function");

  if (found === undefined) throw new Error(`handler: no ${name} on ${el.kind}`);

  return found[1][0] as (...args: any[]) => unknown;
}

/** The arguments of every `name` call on `el`. */
export const callOf = (el: unknown, name: string): unknown[][] => (isRec(el) ? el.calls.filter(([k]) => k === name).map(([, a]) => a) : []);

/** `el`'s children, in order (child and children calls). */
export const kids = (el: unknown): Rec[] => (isRec(el) ? el.calls.flatMap(([k, a]) => (k === "child" ? [a[0]] : k === "children" ? (a[0] as unknown[]) : [])).filter(isRec) : []);

/** The id `el` was given, or null. */
export const idOf = (el: unknown): string | null => {
  const first = callOf(el, "id")[0]?.[0];

  return typeof first === "string" ? first : null;
};

/** The first element in a recorded tree that was given `id`. */
export function byId(v: unknown, id: string): Rec | undefined {
  if (Array.isArray(v)) {
    for (const x of v) {
      const hit = byId(x, id);

      if (hit !== undefined) return hit;
    }

    return undefined;
  }

  if (!isRec(v)) return undefined;

  if (v.calls.some(([k, a]) => k === "id" && a[0] === id)) return v;

  for (const [, a] of v.calls) {
    const hit = byId(a, id);

    if (hit !== undefined) return hit;
  }

  return undefined;
}

/** Every text child in a recorded tree, in order. */
export const texts = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) {
    for (const x of v) texts(x, out);

    return out;
  }

  if (!isRec(v)) return out;

  for (const [k, a] of v.calls) {
    if (k === "child" && typeof a[0] === "string") out.push(a[0]);

    texts(a, out);
  }

  return out;
};

// ---- the looks

/** The two layouts: nocturne (dithered, square) and main (plain). */
export const layouts: Record<string, unknown> = {
  nocturne: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/nocturne.json`, "utf8")),
  main: JSON.parse(readFileSync(`${ROOT}/defaults/layouts/main.json`, "utf8")),
};

export const theme: Record<string, string> = new Proxy({ background: "#080808", foreground: "#c6c6c6", accent: "#80a0ff", muted: "#949494", dim: "#5F6D6D", border: "#323437", input: "#323437", canvas: "#080808", popover: "#101010", raised: "#181818", selected: "#1c1c1c", hover: "#1c1c1c" }, { get: (o: any, k) => o[k] ?? "#808080" });
