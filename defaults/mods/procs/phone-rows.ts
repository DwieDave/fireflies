// A row of the process deck as a phone draws it (phone.ts): the same rows
// the desktop lists (listing.ts), as a finger's rows: a space or a tab with
// its count, a terminal with its address and folder, a process with its
// arguments and ports, cpu and memory at the end; a port with its process
// and where it runs. The selected process carries its details under it.

import { div } from "gpui-kit";
import type { Element } from "gpui-kit";
import { v_flex } from "gpui-base";
import type { Theme } from "herdr";
import { Array as Arr } from "effect";
import type { Density, RowSpec } from "@fireflies/look";
import type { Row } from "./logic.ts";
import { count, filled, guardOf, memory, oneLine, uptime } from "./logic.ts";
import type { PortItem } from "./state.ts";
import { short } from "./state.ts";
import { procOf } from "./listing.ts";
import { toneOf } from "./paint.ts";
import type { default as ProcsDeck } from "./main.ts";

/** A row's parts (its id, its press and its lit band are the list's). */
export type PhoneRow = Omit<RowSpec, "id">;

/** A fold's mark: open ▾, folded ▸, a leaf none. */
const foldMark = (r: Row): string | null => (r.open === null ? null : r.open ? "▾" : "▸");

/** A process: its name, its arguments and ports, its cpu and memory; a shielded one says why. */
function procParts(v: ProcsDeck, t: Theme, r: Row, pid: number, ports: ReadonlyMap<number, readonly number[]>): PhoneRow {
  const p = procOf(v, pid);

  if (p === null) return { title: String(pid), mark: foldMark(r), markColor: t.muted };

  const guard = guardOf(p, v.snap?.me);
  const mine = ports.get(pid) ?? [];
  const sub = Arr.join([...(guard === null ? [] : [guard]), ...Arr.map(mine, (x) => `:${x}`), oneLine(p.args)], " · ");

  return {
    title: p.name, titleColor: guard === null ? null : t.muted, sub: sub === "" ? null : sub, mark: foldMark(r), markColor: t.muted,
    trail: `${p.cpu.toFixed(1)}% · ${memory(p.rss)}`, trailColor: p.cpu >= 20 ? t.working : t.muted,
  };
}

/** Any row of the processes tab, for the phone. */
export function treeParts(v: ProcsDeck, t: Theme, r: Row, ports: ReadonlyMap<number, readonly number[]>): PhoneRow {
  const n = r.node;
  const mark = foldMark(r);

  if (n.kind === "space") {
    const away = filled(n.machine);

    return { title: n.name, sub: away ? `on ${n.machine} · this machine only for now` : short(n.folder), mark, markColor: t.accent, trail: away ? null : String(count(n)), titleColor: away ? t.muted : null };
  }

  if (n.kind === "tab") return { title: n.name, sub: `tab ${n.n}`, mark, markColor: t.muted, trail: String(count(n)) };

  if (n.kind === "term") return { title: n.name, sub: Arr.join(Arr.filter([n.address, short(n.cwd)], (x) => x !== ""), " · "), mark, markColor: t.muted, trail: n.status, trailColor: toneOf(t, n.status) ?? t.muted };

  return procParts(v, t, r, n.pid, ports);
}

/** A port: its number, its process and where it runs; a shielded one says why. */
export function portParts(t: Theme, x: PortItem): PhoneRow {
  const where = x.where ?? (x.term === null ? "not in this app's terminals" : x.term);

  return { title: `:${x.port}`, titleColor: x.term === null ? t.muted : t.ansi6, sub: Arr.join([x.name, where, ...(x.guard === null ? [] : [x.guard])], " · "), trail: String(x.pid), trailColor: t.dim };
}

/** Under the selected process: its whole command line, pid, parent and how long it has run. */
export function detailLines(v: ProcsDeck, t: Theme, d: Density, pid: number): Element | null {
  const p = procOf(v, pid);

  if (p === null) return null;

  const up = procOf(v, p.ppid);
  const facts = Arr.join([`pid ${p.pid}`, ...(up === null ? [] : [`parent ${up.name} ${up.pid}`]), ...(p.secs === null ? [] : [`up ${uptime(p.secs)}`])], " · ");

  return v_flex().id(`pp-detail-${pid}`).flex_none().gap(4).px(d.gutter).py(10).border_b(1).border_color(t.border)
    .child(div().text_size(d.small).text_color(t.foreground).child(oneLine(p.cmd)))
    .child(div().text_size(d.small - 1).text_color(t.dim).child(facts));
}
