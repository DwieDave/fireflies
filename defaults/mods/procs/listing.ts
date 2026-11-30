// What the process deck lists: this app's terminals and their processes as a
// tree (cached while the reading and the folds stay), the rows it shows, the
// ports, the row under the cursor.

import { Array as Arr, Equal, Option, Order, Schema, String as Str } from "effect";
import { listOf } from "@fireflies/kit";
import { panes, spaces, terminals } from "herdr";
import type { Index, Proc, Row, Terminal, TreeNode } from "./logic.ts";
import { TerminalSchema, buildTree, filled, flatten, place, guardOf, terminalOf, whereIs, count, isLocal } from "./logic.ts";
import type { PortItem, Item } from "./state.ts";
import { flatTree, numeric, sortPorts, sortTree } from "./sort.ts";
import { NO_PIDS } from "./state.ts";
import type { default as ProcsDeck } from "./main.ts";

/** terminals() read entry by entry: one in another shape is left out, not the list. */
const readTerminals = Schema.decodeUnknownOption(listOf(TerminalSchema));

/** The app's terminals, those herdr-core lists in a form the deck reads. */
export function ownTerminals(): readonly Terminal[] {
  return Option.getOrElse(readTerminals(terminals()), () => []);
}

/** Live local terminals' pids: pid -> address. */
export function termPids(): Map<number, string> {
  return new Map(Arr.flatMap(ownTerminals(), (t): [number, string][] => (t.pid !== undefined && t.pid !== null && t.pid !== 0 && isLocal(t) ? [[t.pid, t.address]] : [])));
}

export function byPid(v: ProcsDeck): Index["byPid"] {
  return v.ix?.byPid ?? NO_PIDS;
}

/** The tree, built again only when a refresh, a or the app's spaces, tabs and terminals
 *  change it: a frame has 50 ms, and building it over every process of a Mac's takes more. */
export function procTree(v: ProcsDeck): readonly TreeNode[] {
  const snap = v.snap;

  if (snap === null) return [];

  const ctx = { terminals: ownTerminals(), panes: panes(), spaces: spaces() };

  // What buildTree reads, no more (an agent's terminal carries its whole brief in argv), compared as values.
  const sig = [v.all,
    Arr.map(ctx.terminals, (t) => [t.address, t.pid, t.state, t.labels?.["nocturne.name"], t.name, t.argv?.[0], t.cwd, t.status]),
    Arr.map(ctx.panes, (p) => [p.tab, p.terminal, p.status, p.cwd, p.program?.name, p.title]),
    Arr.map(ctx.spaces, (x) => [x.id, x.name, x.folder, x.machine, Arr.map(x.tabs, (tab) => [tab.id, tab.index, tab.name])])];

  const c = v.treeCache;

  if (c?.snap === snap && Equal.equals(c.sig, sig)) return c.tree;

  const tree = buildTree(v.ix === null ? { procs: snap.procs, me: snap.me, all: v.all, ...ctx } : { procs: snap.procs, me: snap.me, ix: v.ix, all: v.all, ...ctx });
  let n = 0;

  for (const node of tree) n += count(node);

  v.treeCache = { snap, sig, tree, n };

  return tree;
}

/** How many processes the tree holds (the processes tab's count). */
export function procCount(v: ProcsDeck): number {
  if (v.snap === null) return 0;

  procTree(v);

  return v.treeCache?.n ?? 0;
}

/** The processes show as one flat list: flat chosen while a number column sorts. */
export const isFlat = (v: ProcsDeck): boolean => v.sorts.flat && numeric(v.sorts.procs);

/** The rows on screen, made again only when the tree, a fold or the query changes. */
export function listRows(v: ProcsDeck, tree: readonly TreeNode[] = procTree(v)): Row[] {
  if (v.snap === null) return [];

  const sig = [Arr.fromIterable(v.folds), v.query, v.sorts.procs, v.sorts.flat];
  const c = v.rowsCache;

  if (c?.tree === tree && Equal.equals(c.sig, sig)) return c.rows;

  // Sorted: the siblings at each level, or (flat, while a number column sorts) every process at one level.
  const s = v.sorts.procs;
  const shown = isFlat(v) ? flatTree(tree, s, byPid(v)) : sortTree(tree, s, byPid(v));
  const rows = flatten(shown, { folds: v.folds, query: v.query, byPid: byPid(v) });

  v.rowsCache = { tree, sig, rows };

  return rows;
}

/** This app's terminals' ports first, then by port. */
const OWN_FIRST = Order.combine(Order.mapInput(Order.flip(Order.Boolean), (x: PortItem) => x.term !== null), Order.mapInput(Order.Number, (x: PortItem) => x.port));

/** The ports, those in this app's terminals first (or in the sort's order): { key, port, pid, name, hosts, term, where, guard }. */
export function portList(v: ProcsDeck): readonly PortItem[] {
  const snap = v.snap;

  if (snap === null) return [];

  const tp = termPids();
  const ctx = { panes: panes(), spaces: spaces() };
  const q = Str.toLowerCase(Str.trim(v.query));

  const items = Arr.flatMap(snap.ports, (x): PortItem[] => {
    const term = terminalOf(x.pid, byPid(v), tp);
    const p = byPid(v).get(x.pid);
    const name = p?.name ?? x.name;

    if (q !== "" && !Str.includes(q)(Str.toLowerCase(`${x.port} ${name}`))) return [];

    return [{ key: `${x.port}:${x.pid}`, ...x, name, term, where: filled(term) ? whereIs(term, ctx) : null, guard: guardOf(p, snap.me) }];
  });

  return sortPorts(Arr.sort(items, OWN_FIRST), v.sorts.ports);
}

export function tabList(v: ProcsDeck): readonly Item[] {
  return v.tab === "ports" ? portList(v) : v.rows();
}

/** The cursor's index in `items`, kept on its key. */
export function rowAt(v: ProcsDeck, items: readonly Item[]): number {
  const c = v.cur[v.tab];
  const i = place(items, c.key, c.at);

  c.at = Math.max(0, i);
  c.key = items[i]?.key ?? null;

  return i;
}

export function moveTo(v: ProcsDeck, items: readonly Item[], i: number): void {
  if (items.length === 0) return;

  const c = v.cur[v.tab];

  c.at = Math.max(0, Math.min(items.length - 1, i));
  c.key = items[c.at]?.key ?? null;
  v.follow = true;
}

export function procOf(v: ProcsDeck, pid: number): Proc | null {
  return byPid(v).get(pid) ?? null;
}
