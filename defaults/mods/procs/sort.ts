// The process deck's sorting, free of the view (tested in
// scripts/procs-sort.test.ts). Developer: "make the processes sortable by the
// columns too (cpu,mem,etc)". A click on a column's head sorts by it, a
// second click turns the direction; s steps through the columns (and back to
// the tree's own order), S turns the direction.
//
// processes  name, cpu, mem, up, pid. In the tree, the siblings at each level
//            sort: a process by its own number, a terminal, tab or space by
//            what's under it (cpu and memory summed, the longest uptime, the
//            lowest pid, its own name). For cpu and memory a flat list of
//            every process reads better (what's eating the machine, as top
//            shows it, without a busy process hiding under a quiet group):
//            while a number column sorts, v switches tree / flat.
// ports      port, process, where.
//
// The choice is kept in shared "procs.sort": while the deck lives and across
// its opens.

import { Array as Arr, Option, Order, Schema, String as Str } from "effect";
import { sharedKey } from "@fireflies/kit";
import type { Index, ProcNode, TabNode, TermNode, TreeNode } from "./logic.ts";

export const PROC_COLS = ["name", "cpu", "mem", "up", "pid"] as const;
export const PORT_COLS = ["port", "name", "where"] as const;

export type ProcCol = (typeof PROC_COLS)[number];

export type PortCol = (typeof PORT_COLS)[number];

const DirSchema = Schema.Literals(["asc", "desc"]);

export type Dir = typeof DirSchema.Type;

const ProcSortSchema = Schema.NullOr(Schema.Struct({ col: Schema.Literals(PROC_COLS), dir: DirSchema }));
const PortSortSchema = Schema.NullOr(Schema.Struct({ col: Schema.Literals(PORT_COLS), dir: DirSchema }));

/** Each tab's sort (null: the tree's own order, the ports as listed) and the flat view. */
export const SortsSchema = Schema.Struct({ procs: ProcSortSchema, ports: PortSortSchema, flat: Schema.Boolean });

export type Sorts = typeof SortsSchema.Type;

export type ProcSort = typeof ProcSortSchema.Type;

export type PortSort = typeof PortSortSchema.Type;

export const NO_SORT: Sorts = { procs: null, ports: null, flat: false };

/** The sorts, kept across the deck's opens. */
export const SORT = sharedKey("procs.sort", Schema.NullOr(SortsSchema));

/** A column's first direction: the biggest numbers first, names and ports from the start. */
export const firstDir = (col: string): Dir => (col === "cpu" || col === "mem" || col === "up" ? "desc" : "asc");

/** The other direction. */
const other = (dir: Dir): Dir => (dir === "asc" ? "desc" : "asc");

/** A sort on a column. */
interface On<C extends string> {
  readonly col: C;
  readonly dir: Dir;
}

/** A click on a column's head: that column, or the other way when it already sorts. */
export function clickSort<C extends string>(cur: On<C> | null, col: C): On<C> {
  return cur?.col === col ? { col, dir: other(cur.dir) } : { col, dir: firstDir(col) };
}

/** s: the next column, after the last back to no sort. */
export function stepSort<C extends string>(cur: On<C> | null, cols: readonly C[]): On<C> | null {
  const i = cur === null ? -1 : Option.getOrElse(Arr.findFirstIndex(cols, (c) => c === cur.col), () => -1);
  const next = cols[i + 1];

  return next === undefined ? null : { col: next, dir: firstDir(next) };
}

/** S: the other direction (no sort stays none). */
export const turnSort = <C extends string>(cur: On<C> | null): On<C> | null => (cur === null ? null : { col: cur.col, dir: other(cur.dir) });

/** Whether a sort is on a number column (the flat view is offered then). */
export const numeric = (s: ProcSort): boolean => s !== null && s.col !== "name";

/** What a node sorts by: a process's own numbers, a group's from what's under it. */
interface Values {
  readonly name: string;
  readonly cpu: number;
  readonly mem: number;
  readonly up: number;
  readonly pid: number;
}

type ByPid = Index["byPid"];

/** A node's values (groups summed over every process under them), each node's once. */
function valuesOf(byPid: ByPid): (n: TreeNode) => Values {
  const memo = new Map<TreeNode, Values>();

  const sum = (n: TreeNode): Values => {
    const known = memo.get(n);

    if (known !== undefined) return known;

    let v: Values;

    if (n.kind === "proc") {
      const p = byPid.get(n.pid);

      v = { name: Str.toLowerCase(p?.name ?? ""), cpu: p?.cpu ?? 0, mem: p?.rss ?? 0, up: p?.secs ?? 0, pid: n.pid };
    } else {
      const all = Arr.map(procsUnder(n), sum);

      v = { name: Str.toLowerCase(n.name), cpu: Arr.reduce(all, 0, (a, x) => a + x.cpu), mem: Arr.reduce(all, 0, (a, x) => a + x.mem),
        up: Math.max(0, ...Arr.map(all, (x) => x.up)), pid: Math.min(Number.MAX_SAFE_INTEGER, ...Arr.map(all, (x) => x.pid)) };
    }

    memo.set(n, v);

    return v;
  };

  return sum;
}

/** Every process in a subtree, each once, depth first. */
export function procsUnder(n: TreeNode, seen = new Set<number>()): ProcNode[] {
  const out: ProcNode[] = [];

  if (n.kind === "proc") {
    if (seen.has(n.pid)) return out;

    seen.add(n.pid);
    out.push(n);
  }

  for (const k of n.kids) out.push(...procsUnder(k, seen));

  return out;
}

/** The order a sort puts two nodes in (ties: as they were; the sort is stable). */
function orderOf(s: NonNullable<ProcSort>, byPid: ByPid): Order.Order<TreeNode> {
  const val = valuesOf(byPid);
  const col = s.col;
  const by = col === "name" ? Order.mapInput(Order.String, (n: TreeNode) => val(n).name) : Order.mapInput(Order.Number, (n: TreeNode) => val(n)[col]);

  return s.dir === "asc" ? by : Order.flip(by);
}

/** The tree with the siblings at every level in the sort's order (none: as it was). */
export function sortTree(tree: readonly TreeNode[], s: ProcSort, byPid: ByPid): readonly TreeNode[] {
  if (s === null) return tree;

  const ord = orderOf(s, byPid);
  const order = <T extends TreeNode>(list: readonly T[]): T[] => Arr.sort(list, ord);
  const proc = (n: ProcNode): ProcNode => ({ ...n, kids: order(Arr.map(n.kids, proc)) });
  const term = (n: TermNode): TermNode => ({ ...n, kids: order(Arr.map(n.kids, proc)) });
  const tab = (n: TabNode): TabNode => ({ ...n, kids: order(Arr.map(n.kids, term)) });

  return order(Arr.map(tree, (n): TreeNode => {
    switch (n.kind) {
      case "proc": return proc(n);
      case "term": return term(n);
      case "tab": return tab(n);
      case "space": return { ...n, kids: order(Arr.map(n.kids, (k) => (k.kind === "tab" ? tab(k) : term(k)))) };
    }
  }));
}

/** The flat view: every process in the tree as a row of its own, in the sort's order. */
export function flatTree(tree: readonly TreeNode[], s: ProcSort, byPid: ByPid): readonly ProcNode[] {
  const seen = new Set<number>();
  const all = Arr.map(Arr.flatMap(tree, (n) => procsUnder(n, seen)), (p): ProcNode => ({ ...p, kids: [] }));

  return s === null ? all : Arr.sort(all, orderOf(s, byPid));
}

/** A port as the ports tab sorts it. */
export interface PortRow {
  readonly port: number;
  readonly name: string;
  readonly where: string | null;
}

/** Where a port has no place, it sorts last: after every text. */
const LAST = String.fromCharCode(0xffff);

/** The ports in the sort's order (none: as listed, this app's first); where-less ones last by where. */
export function sortPorts<T extends PortRow>(list: readonly T[], s: PortSort): readonly T[] {
  if (s === null) return list;

  const byPort = Order.mapInput(Order.Number, (x: T) => x.port);
  const text = (v: string | null): string => Str.toLowerCase(v ?? LAST);
  const col = s.col;
  const by = col === "port" ? byPort : Order.mapInput(Order.String, (x: T) => text(col === "name" ? x.name : x.where));

  // The column in its direction; ties by port, upwards.
  return Arr.sort(list, col === "port" ? (s.dir === "asc" ? by : Order.flip(by)) : Order.combine(s.dir === "asc" ? by : Order.flip(by), byPort));
}

/** The arrow a sorted column's head carries. */
export const arrow = (dir: Dir): string => (dir === "asc" ? "↑" : "↓");
