// The processes and ports manager's corner of the tab strip (the deck itself
// is the procs mod): a tree mark beside the script runner's ▶ and,
// when the processes in this app's terminals listen on TCP ports, how many
// in teal (":2"). A click opens the deck hanging under the mark (kit.ts
// dropBelow), a second closes it (tabs.ts tool, as ▶); the mark is lit while
// it's open. nocturne.procs (no key by default) opens it centered or closes
// it; nocturne.ports the same, on its ports tab.
//
// The count is the strip's own light read every 10 s (PORTS_PROBE: pids and
// parents, and lsof's listening ports), walking each port's process up to a
// terminal's pid. While the deck is open it writes the count it sees to
// shared(COUNT) with each refresh, and the strip shows that.

import { div, svg } from "gpui-kit";
import type { Element, MouseButtonEvent } from "gpui-kit";
import { openOverlay, closeOverlay } from "herdr";
import type { Theme } from "herdr";
import { ART, dropBelow, keyedSpec } from "./kit.ts";
import type { DropAt, ToolButton } from "./kit.ts";
import { Array as Arr, String as Str, Schema, Effect, Semaphore } from "effect";
import { sharedKey } from "@fireflies/kit";
import type { Terminal } from "./schemas.ts";
import { readNow, writeNow, terminalsNow } from "./draw.ts";
import { act, nowMs } from "./fx.ts";
import { Exec } from "@fireflies/kit";

/** The deck's two tabs. */
const DeckTabSchema = Schema.Literals(["procs", "ports"]);

export type DeckTab = typeof DeckTabSchema.Type;

export const DECK = "procs.deck";

/** The open deck: { id, tab, beat }, and `want`: a tab the strip asks it to show (the procs mod reads it). */
const DECK_KEY = sharedKey(DECK, Schema.NullOr(Schema.Struct({ id: Schema.String, tab: Schema.optionalKey(DeckTabSchema), beat: Schema.optionalKey(Schema.Finite), want: Schema.optionalKey(DeckTabSchema) })));

// { at, n }: listening ports in this app's terminals, from the deck or the strip.
export const COUNT = "procs.count";
const COUNT_KEY = sharedKey(COUNT, Schema.NullOr(Schema.Struct({ at: Schema.optionalKey(Schema.Finite), n: Schema.optionalKey(Schema.Finite) })));
export const DECK_W = 480;
export const DECK_H = 560;
const SEP = "@@procs@@";
export const PORTS_PROBE = `LC_ALL=C ps -axo pid=,ppid=; echo '${SEP}'; lsof -nP -iTCP -sTCP:LISTEN -F pn 2>/dev/null; true`;

/** How the deck is opened (toggleProcs). */
export interface ProcsOpening {
  readonly centered?: boolean;
  readonly at?: DropAt | null;
  readonly wasOpen?: boolean;
  readonly tab?: DeckTab | null;
}

/** Opens the deck (`tab`: "procs" or "ports"), or closes it when open
 *  (`tab` given to an open deck: it switches to it instead). `wasOpen`: the
 *  mark was lit when pressed (tabs.ts tool): the press closed the deck
 *  already, or closes it now; either way it stays closed. */
export function toggleProcs({ centered = false, at = null, wasOpen = false, tab = null }: ProcsOpening = {}): void {
  const open = procsOpen();

  if (open != null && open !== "") {
    const d = readNow(DECK_KEY, null);

    if (tab != null && d != null && d.tab !== tab) {
      writeNow(DECK_KEY, { ...d, want: tab, beat: nowMs() });

      return;
    }

    writeNow(DECK_KEY, null);
    closeOverlay(open);

    return;
  }

  if (wasOpen) return;

  const props = { tab: tab ?? "procs" };
  const kind = centered ? "dialog" : "popup";

  const id = openOverlay(keyedSpec(at != null && !centered
    ? { mod: "procs", kind, frame: "none", width: DECK_W, height: DECK_H, at, props }
    : { mod: "procs", kind, frame: "none", width: DECK_W, height: DECK_H, props }));

  writeNow(DECK_KEY, { id, tab: tab ?? "procs", beat: nowMs() });
}

/** The open deck's overlay id, or null. The deck renews shared(DECK) every
 *  refresh, so a note left by an app restart doesn't swallow a press. */
export function procsOpen(): string | null {
  const d = readNow(DECK_KEY, null);

  return d?.id != null && d?.id !== "" && nowMs() - (d.beat ?? 0) < 6000 ? d.id : null;
}

/** Listening ports whose process runs in one of `terms` (live local terminals' records). */
export function countPorts(text: string | null | undefined, terms: readonly Terminal[]): number {
  const [ps = "", lsof = ""] = Str.split((text ?? ""), SEP);
  const parent = new Map<number, number>();

  for (const line of Str.split(ps, "\n")) {
    const m = /^\s*(\d+)\s+(\d+)/.exec(line);

    if (m != null) parent.set(Number(m[1]), Number(m[2]));
  }

  const roots = new Set(Arr.flatMap(terms, (t) => (t.pid != null && t.pid !== 0 && !Str.includes("/")(t.address) && t.state !== "finished" ? [t.pid] : [])));

  const ours = (pid: number) => {
    const seen = new Set<number>();

    for (let p: number | undefined = pid; p && !seen.has(p); p = parent.get(p)) {
      if (roots.has(p)) return true;

      seen.add(p);
    }

    return false;
  };

  const ports = new Set<number>();
  let pid: number | null = null;

  for (const line of Str.split(lsof, "\n")) {
    if (line[0] === "p") pid = Number(Str.slice(1)(line));
    else if (line[0] === "n" && pid != null && ours(pid)) {
      const m = /:(\d+)$/.exec(line);

      if (m != null) ports.add(Number(m[1]));
    }
  }

  return ports.size;
}

/** One read of the count at a time. */
const reading = Semaphore.makeUnsafe(1);

/** The strip's read of the count, at most every 10 s, and none while the deck reads it. A probe that
 *  couldn't run leaves the mark alone, without a count (the next read asks again). */
export const readCount = (now = nowMs()): Effect.Effect<void, never, Exec> => Effect.suspend(() => {
  const c = readNow(COUNT_KEY, null);

  if (c !== null && now - (c.at ?? 0) < 10000) return Effect.void;

  return Effect.asVoid(reading.withPermitsIfAvailable(1)(Exec.use((x) => x.run("sh", ["-c", PORTS_PROBE], { timeout: 10000 })).pipe(
    Effect.tap((r) => Effect.sync(() => writeNow(COUNT_KEY, { at: nowMs(), n: countPorts(r.stdout, terminalsNow()) }))),
    Effect.catchTag("ExecError", () => Effect.void),
  )));
});

const dropAt = (e: MouseButtonEvent | undefined) => dropBelow(e, DECK_W);

/** The strip's control: the tree mark and the port count. `tool` is the strip's icon button. */
export function procsControl(t: Theme, tool: ToolButton): Element {
  act(readCount());

  const open = Boolean(procsOpen());
  const n = readNow(COUNT_KEY, null)?.n ?? 0;
  const tip = n !== 0 ? `Processes and ports · ${n} listening` : "Processes and ports";
  const mark = svg(`${ART}/tree.svg`).size(9).text_color(open ? t.accent : t.muted);
  const press = (e: MouseButtonEvent | undefined, wasOpen: boolean) => toggleProcs({ at: dropAt(e), wasOpen });

  return n !== 0
    ? tool(t, "tab-procs", open, open ? null : tip, press, mark, div().text_size(11).text_color(t.ansi6).child(`:${n}`))
    : tool(t, "tab-procs", open, open ? null : tip, press, mark);
}
