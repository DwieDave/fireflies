// Recorders for gpui's elements in the agents' mods' draw tests
// (notifications, agent-graph): draw-record.ts' shape, every call kept, but
// `map` runs its function and `when` its branch on anything truthy, as
// those views use them. The finders are draw-record.ts'.

export { byId, callOf, idOf, kids, texts, tree } from "./draw-record.ts";
export type { Rec } from "./draw-record.ts";


type Recorded = { kind: string; calls: [string, unknown[]][] };

const isRecorded = (v: unknown): v is Recorded => typeof v === "object" && v !== null && "calls" in v && "kind" in v;

/** An element maker that records every call. */
export const make = (kind: string) => (...a: unknown[]): any => {
  const rec: Recorded = { kind: a.length > 0 ? `${kind}(${JSON.stringify(a.map((x) => (isRecorded(x) ? x.kind : typeof x === "function" ? "fn" : x)))})` : kind, calls: [] };
  const el: any = new Proxy(rec, {
    get: (o, k) => (k === "calls" || k === "kind" ? (o as any)[k] : k === "then" ? undefined : (...args: unknown[]) => {
      o.calls.push([String(k), args]);

      if (k === "map") return (args[0] as (e: unknown) => unknown)(el);

      if (k === "when" && args[0]) return (args[1] as (e: unknown) => unknown)(el);

      return el;
    }),
  });

  return el;
};

/** Every element and call of a drawn tree, as "kind" and "method(args)" strings (functions and elements left out of the args). */
export const flat = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) {
    for (const x of v) flat(x, out);

    return out;
  }

  if (!isRecorded(v)) return out;

  out.push(v.kind);

  for (const [k, a] of v.calls) {
    out.push(`${k}(${JSON.stringify(a.filter((x) => typeof x !== "object" && typeof x !== "function"))})`);
    flat(a, out);
  }

  return out;
};

/** A text field's state, as gpui-base's InputState answers. */
export class InputStandIn {
  v = "";
  on() { return true; }
  value() { return this.v; }
  set_value(v: string) { this.v = v; }
  focus() {}
}

/** The function handed to the first `name` call on `el`, whatever comes before it (on_mouse_down("left", f)): a test calls it as gpui would. */
export function handler(el: unknown, name: string): (...args: any[]) => unknown {
  if (!isRecorded(el)) throw new Error(`handler: not a recorded element (${name})`);

  for (const [k, a] of el.calls) {
    const f = k === name ? a.find((x) => typeof x === "function") : undefined;

    if (f !== undefined) return f as (...args: any[]) => unknown;
  }

  throw new Error(`handler: no ${name} on ${el.kind}`);
}
