// Markdown commands, each a function from the text and a selection to the
// new text and selection: bold, italic, inline code, link, heading level up
// and down (and 0-6 straight), bullet list, numbered list, task box, tick,
// quote, code block, rule; and the enter that continues a list. Running one
// where it's already on takes it off again. The editor runs them (main.ts:
// cmd-. and a letter, vim's space .; the palette), in every Markdown view.
// The inline ones (bold, italic, code, link) are md-inline.ts's; the
// selection and the text's lines, md-text.ts's.
//
// A selection is { start, end } of { line, col } (zero-based, columns in
// JavaScript string units, as the editor's), start before end; a caret is a
// selection whose ends meet. Only the lines a command is about change: the
// rest of the text comes back as it was, byte for byte (CRLF files keep
// their line ends).

import type { Done, Pos, Sel } from "./md-text.ts";
import { caret, ordered, pos, split } from "./md-text.ts";
import { inline, link, links, spanCovering } from "./md-inline.ts";
import { Array as Arr, Record as Rec, String as Str } from "effect";

/** A command's title, its menu key and the mark it writes. */
export type CommandInfo = readonly [title: string, key: string, mark: string];

/** Every command: name -> [title, menu key, the mark it writes]. The order is the menu's. */
export const COMMANDS = {
  bold: ["Bold", "b", "**"],
  italic: ["Italic", "i", "_"],
  code: ["Inline code", "`", "`"],
  link: ["Link", "k", "[](…)"],
  "heading-up": ["Heading level up", "h", "## → #"],
  "heading-down": ["Heading level down", "H", "# → ##"],
  bullets: ["Bullet list", "l", "-"],
  numbers: ["Numbered list", "n", "1."],
  task: ["Task box", "t", "- [ ]"],
  tick: ["Tick or untick", "x", "[x]"],
  quote: ["Quote", "q", ">"],
  fence: ["Code block", "c", "```"],
  rule: ["Rule", "r", "---"],
} as const satisfies { readonly [name: string]: CommandInfo };

/** A command's name (and heading-0 to heading-6). */
export type CommandName = keyof typeof COMMANDS;

/** The commands by name (a name from a key or the palette is data). */
const BY_NAME: ReadonlyMap<string, CommandInfo> = new Map<string, CommandInfo>(Rec.toEntries(COMMANDS));

/** A command's [title, key, mark], or undefined for a name that isn't one. */
export const commandInfo = (name: string): CommandInfo | undefined => BY_NAME.get(name);

// The menu's digits: a heading of that level (0: back to text).
export const LEVELS = ["0", "1", "2", "3", "4", "5", "6"];

const HEADING = /^( {0,3})(#{1,6})(?:[ \t]+|$)/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const BULLET = /^(\s*)([-*+])(\s+)(?!\[[ xX]\](?:\s|$))/;
const ORDERED = /^(\s*)(\d{1,9})([.)])(\s+)(?!\[[ xX]\](?:\s|$))/;
const TASK = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)\[([ xX])\](\s|$)/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)/;
const QUOTE = /^( {0,3})>( ?)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Runs a command: -> { text, sel } (sel ordered), or null when it changes nothing. */
export function run(name: string, text: string, sel: Sel): Done | null {
  const s = ordered(sel);
  const f: Action | undefined = Str.startsWith("heading-")(name) && /^heading-[0-6]$/.test(name) ? (t, x) => headingTo(t, x, Number(Str.slice(8)(name))) : ACTIONS.get(name);

  if (f === undefined) return null;

  const r = f(text, s);

  if (r === null || (r.text === text && same(r.sel, s))) return null;

  return r;
}

const same = (a: Sel, b: Sel): boolean => a.start.line === b.start.line && a.start.col === b.start.col && a.end.line === b.end.line && a.end.col === b.end.col;

/** A command: the text and the ordered selection to what it makes (null: nothing). */
type Action = (text: string, s: Sel) => Done | null;

const ACTIONS: ReadonlyMap<string, Action> = new Map<string, Action>([
  ["bold", (t, s) => inline(t, s, "**", "bold")],
  ["italic", (t, s) => inline(t, s, "_", "italic")],
  ["code", (t, s) => inline(t, s, "`", "code")],
  ["link", link],
  ["heading-up", (t, s) => heading(t, s, (l) => (l === 0 ? 1 : Math.max(1, l - 1)))],
  ["heading-down", (t, s) => heading(t, s, (l) => (l === 0 || l === 6 ? 0 : l + 1))],
  ["bullets", bullets],
  ["numbers", numbers],
  ["task", task],
  ["tick", tick],
  ["quote", quote],
  ["fence", fence],
  ["rule", rule],
]);

// ---- line-wise commands

/** The lines a selection is about: a selection ending at column 0 of a later line leaves that line out. */
function lineRange(s: Sel): [number, number] {
  const last = s.end.line > s.start.line && s.end.col === 0 ? s.end.line - 1 : s.end.line;

  return [s.start.line, last];
}

/** Applies per-line changes ({ at, del, ins } at column `at`: delete `del`, insert `ins`) and moves the selection with them. */
/** A change to one line: at column `at`, delete `del` characters and insert `ins`. */
interface LineEdit {
  readonly at: number;
  readonly del: number;
  readonly ins: string;
}

function edits(text: string, s: Sel, change: (line: string, l: number) => LineEdit | null): Done | null {
  const { lines, eol } = split(text);
  const [from, to] = lineRange(s);
  const done = new Map<number, LineEdit>();

  for (let l = from; l <= to; l++) {
    const line = lines[l] ?? "";
    const c = change(line, l);

    if (c === null) continue;

    lines[l] = Str.slice(0, c.at)(line) + c.ins + Str.slice(c.at + c.del)(line);
    done.set(l, c);
  }

  if (done.size === 0) return null;

  const move = (p: Pos): Pos => {
    const c = done.get(p.line);

    if (c === undefined || p.col < c.at) return p;

    if (p.col < c.at + c.del) return pos(p.line, c.at + c.ins.length);

    return pos(p.line, p.col - c.del + c.ins.length);
  };

  return { text: Arr.join(lines, eol), sel: { start: move(s.start), end: move(s.end) } };
}

/** A line's heading level (0: none; setext's are 1 and 2 by the line under them). */
export function headingLevel(lines: readonly string[], l: number): number {
  const line = lines[l] ?? "";
  const h = HEADING.exec(line);

  if (h !== null) return (h[2] ?? "").length;

  const next = lines[l + 1];

  if (next !== undefined && Str.trim(line) !== "" && SETEXT.test(next) && !ITEM.test(line) && !QUOTE.test(line) && !FENCE.test(line)) return Str.trim(next)[0] === "=" ? 1 : 2;

  return 0;
}

function heading(text: string, s: Sel, step: (level: number) => number): Done | null {
  return setLevels(text, s, (l, lines) => step(headingLevel(lines, l)));
}

function headingTo(text: string, s: Sel, n: number): Done | null {
  return setLevels(text, s, () => n);
}

/** Every selected line (with text) to the level `want(line, lines)` gives; setext headings become ATX (their underline goes). */
function setLevels(text: string, s: Sel, want: (l: number, lines: readonly string[]) => number): Done | null {
  const { lines, eol } = split(text);
  const [from, to] = lineRange(s);
  let sel = s;
  const drop: number[] = [];
  let changed = false;

  for (let l = from; l <= to; l++) {
    const line = lines[l] ?? "";

    if (Str.trim(line) === "" && from !== to) continue;
    const was = headingLevel(lines, l);
    const n = want(l, lines);
    const h = HEADING.exec(line);
    const setext = h === null && was > 0;

    if (n === was) continue;
    // The heading's own text, its indent kept, closing #s dropped.
    const indent = h !== null ? (h[1] ?? "") : (/^\s*/.exec(line)?.[0] ?? "");
    const startOld = h !== null ? h[0].length : indent.length;
    const body = (h !== null ? Str.replace(/[ \t]+#+[ \t]*$/, "")(Str.slice(startOld)(line)) : Str.slice(startOld)(line));
    const prefix = n !== 0 ? `${indent}${Str.repeat(n)("#")} ` : indent;
    lines[l] = prefix + body;

    if (setext) drop.push(l + 1);
    changed = true;
    const move = (p: Pos): Pos => (p.line !== l ? p : pos(l, Math.max(prefix.length, Math.min(prefix.length + body.length, p.col - startOld + prefix.length))));
    sel = { start: move(sel.start), end: move(sel.end) };
  }

  if (!changed) return null;

  for (const l of drop.reverse()) {
    lines.splice(l, 1);
    const up = (p: Pos): Pos => (p.line > l ? pos(p.line - 1, p.col) : p.line === l ? pos(l - 1, (lines[l - 1] ?? "").length) : p);
    sel = { start: up(sel.start), end: up(sel.end) };
  }

  return { text: Arr.join(lines, eol), sel };
}

/** The lines with text among the selected ones. */
/** The selected lines that have text, and a line by its number. */
interface Texted {
  readonly lines: readonly string[];
  readonly out: readonly number[];
  readonly at: (l: number) => string;
}

function texted(text: string, s: Sel): Texted {
  const { lines } = split(text);
  const [from, to] = lineRange(s);
  const out: number[] = [];
  const at = (l: number): string => lines[l] ?? "";

  for (let l = from; l <= to; l++) if (Str.trim(at(l)) !== "" || from === to) out.push(l);

  return { lines, out, at };
}

/** The length of a regex group (0 when it didn't take part). */
const len = (g: string | undefined): number => (g ?? "").length;

/** A line's leading white space. */
const indentOf = (line: string): number => len(/^\s*/.exec(line)?.[0]);

function bullets(text: string, s: Sel): Done | null {
  const { out, at } = texted(text, s);
  const all = Arr.every(out, (l) => BULLET.test(at(l)));

  return edits(text, s, (line, l) => {
    if (!out.includes(l)) return null;

    if (all) {
      const m = BULLET.exec(line);

      return m !== null ? { at: len(m[1]), del: m[0].length - len(m[1]), ins: "" } : null;
    }

    const t = TASK.exec(line);

    if (t !== null) return { at: len(t[1]), del: t[0].length - len(t[1]), ins: "- " };

    const o = ORDERED.exec(line);

    if (o !== null) return { at: len(o[1]), del: o[0].length - len(o[1]), ins: "- " };

    if (BULLET.test(line)) return null;

    return { at: indentOf(line), del: 0, ins: "- " };
  });
}

function numbers(text: string, s: Sel): Done | null {
  const { out, at } = texted(text, s);
  const all = Arr.every(out, (l) => ORDERED.test(at(l)));
  // Numbering goes on from an item just above at the same indent.
  const prev = ORDERED.exec(at((out[0] ?? 0) - 1));
  let n = prev !== null ? Number(prev[2]) + 1 : 1;

  return edits(text, s, (line, l) => {
    if (!out.includes(l)) return null;

    if (all) {
      const m = ORDERED.exec(line);

      return m !== null ? { at: len(m[1]), del: m[0].length - len(m[1]), ins: "" } : null;
    }

    const mark = `${n++}. `;
    const t = TASK.exec(line);

    if (t !== null) return { at: len(t[1]), del: len(t[2]) + len(t[3]), ins: Str.trimEnd(mark) + " " };

    const b = BULLET.exec(line) ?? ORDERED.exec(line);

    if (b !== null) return { at: len(b[1]), del: b[0].length - len(b[1]), ins: mark };

    return { at: indentOf(line), del: 0, ins: mark };
  });
}

function task(text: string, s: Sel): Done | null {
  const { out, at } = texted(text, s);
  const all = Arr.every(out, (l) => TASK.test(at(l)));

  return edits(text, s, (line, l) => {
    if (!out.includes(l)) return null;

    const t = TASK.exec(line);

    if (all) return t !== null ? { at: len(t[1]) + len(t[2]) + len(t[3]), del: 3 + ((t[5] !== undefined && t[5] !== "") ? 1 : 0), ins: "" } : null;

    if (t !== null) return null;

    const i = ITEM.exec(line);

    if (i !== null) return { at: len(i[1]) + len(i[2]), del: len(i[3]), ins: " [ ] " };

    return { at: indentOf(line), del: 0, ins: "- [ ] " };
  });
}

function tick(text: string, s: Sel): Done | null {
  const { out, at } = texted(text, s);
  const tasks = Arr.filter(out, (l) => TASK.test(at(l)));

  if (tasks.length === 0) return null;

  const check = Arr.some(tasks, (l) => TASK.exec(at(l))?.[4] === " ");

  return edits(text, s, (line, l) => {
    if (!tasks.includes(l)) return null;

    const t = TASK.exec(line);

    return t !== null ? { at: len(t[1]) + len(t[2]) + len(t[3]) + 1, del: 1, ins: check ? "x" : " " } : null;
  });
}

/** The edit that ticks or unticks the task on one line (a click on its box): -> { text, sel } or null. */
export function tickLine(text: string, line: number): Done | null {
  return tick(text, caret(pos(line, 0)));
}

function quote(text: string, s: Sel): Done | null {
  const { lines } = split(text);
  const [from, to] = lineRange(s);
  const own: number[] = [];

  for (let l = from; l <= to; l++) own.push(l);

  const withText = Arr.filter(own, (l) => Str.trim(lines[l] ?? "") !== "");
  const all = withText.length > 0 && Arr.every(withText, (l) => QUOTE.test(lines[l] ?? ""));

  return edits(text, s, (line) => {
    if (all) {
      const m = QUOTE.exec(line);

      return m !== null ? { at: len(m[1]), del: 1 + len(m[2]), ins: "" } : null;
    }

    if (Str.trim(line) === "") return from === to ? { at: 0, del: line.length, ins: "> " } : { at: 0, del: line.length, ins: ">" };

    return { at: 0, del: 0, ins: "> " };
  });
}

/** The fenced block holding line `l`: { open, close } line numbers, or null. */
export function fenceAround(lines: readonly string[], l: number): { readonly open: number; readonly close: number } | null {
  let open: number | null = null;
  let mark = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const f = FENCE.exec(line);
    const fm = f?.[1] ?? "";

    if (open === null) {
      if (f !== null) {
        open = i;
        mark = fm;
      }
    } else if (f !== null && fm[0] === mark[0] && fm.length >= mark.length && Str.trim(Str.slice(f[0].length)(line)) === "") {
      if (open <= l && l <= i) return { open, close: i };

      open = null;
      mark = "";
    }

    if (i > l && open === null) return null;
  }

  return null;
}

function fence(text: string, s: Sel): Done | null {
  const { lines, eol } = split(text);
  const [from, to] = lineRange(s);
  const around = fenceAround(lines, from);

  if (around !== null && around.close >= to) {
    // In a code block: its fences go.
    lines.splice(around.close, 1);
    lines.splice(around.open, 1);

    const move = (p: Pos): Pos => {
      if (p.line === around.open) return pos(p.line, 0);

      if (p.line === around.close) return pos(around.close - 2, lines[around.close - 2]?.length ?? 0);

      return pos(p.line - (p.line > around.close ? 2 : p.line > around.open ? 1 : 0), p.col);
    };

    return { text: Arr.join(lines, eol), sel: { start: move(s.start), end: move(s.end) } };
  }

  const longest = Math.max(2, ...Arr.map(lines.slice(from, to + 1), (l) => len(/^\s*(`+)/.exec(l)?.[1])));
  const mark = Str.repeat(longest + 1)("`");

  if (from === to && Str.trim((lines[from] ?? "")) === "") {
    lines.splice(from, 1, mark, "", mark);

    return { text: Arr.join(lines, eol), sel: caret(pos(from + 1, 0)) };
  }

  lines.splice(to + 1, 0, mark);
  lines.splice(from, 0, mark);
  const move = (p: Pos): Pos => pos(p.line + 1, p.col);

  return { text: Arr.join(lines, eol), sel: { start: move(s.start), end: move(s.end) } };
}

function rule(text: string, s: Sel): Done {
  const { lines, eol } = split(text);
  const l = s.end.line;

  if (Str.trim((lines[l] ?? "")) === "") {
    // An empty line becomes the rule; a line follows it to type on.
    const needBlankAbove = l > 0 && Str.trim((lines[l - 1] ?? "")) !== "" ? [""] : [];
    lines.splice(l, 1, ...needBlankAbove, "---", "");
    const at = l + needBlankAbove.length + 1;

    return { text: Arr.join(lines, eol), sel: caret(pos(at, 0)) };
  }

  // After the line: a blank line first (or --- under text is a heading).
  lines.splice(l + 1, 0, "", "---", "");

  return { text: Arr.join(lines, eol), sel: caret(pos(l + 3, 0)) };
}

// ---- enter in a list

/** Enter at the caret on a list item, task or quote: the next line starts the
 *  same way (`- `, `2. `, `- [ ] `, `> `); on an empty one the marker goes
 *  instead. -> { text, sel }, or null to let the editor take it. */
export function enter(text: string, s: Sel): Done | null {
  if (s.start.line !== s.end.line || s.start.col !== s.end.col) return null;

  const { lines, eol } = split(text);
  const l = s.start.line;
  const line = lines[l] ?? "";
  const col = s.start.col;

  if (fenceAround(lines, l) !== null) return null;

  const t = TASK.exec(line);
  const i = ITEM.exec(line);
  const q = QUOTE.exec(line);
  // The next item's marker: a number counts up.
  const next = (m: string): string => (/^\d/.test(m) ? `${Number(Str.slice(0, -1)(m)) + 1}${Str.slice(-1)(m)}` : m);
  let marker: string | null = null;
  let head = 0;

  if (t !== null) {
    head = t[0].length;
    marker = (t[1] ?? "") + next(t[2] ?? "") + (t[3] ?? "") + "[ ] ";
  } else if (i !== null) {
    head = i[0].length;
    marker = (i[1] ?? "") + next(i[2] ?? "") + (i[3] || " ");
  } else if (q !== null) {
    head = q[0].length;
    marker = (q[1] ?? "") + ">" + (q[2] || " ");
  }

  if (marker === null || col < head) return null;

  if (Str.trim(Str.slice(head)(line)) === "") {
    // An empty item: enter ends the list (the marker goes).
    lines[l] = "";

    return { text: Arr.join(lines, eol), sel: caret(pos(l, 0)) };
  }

  lines.splice(l, 1, Str.slice(0, col)(line), marker + Str.slice(col)(line));

  return { text: Arr.join(lines, eol), sel: caret(pos(l + 1, marker.length)) };
}

// ---- what's on at the caret

/** The commands that are on at a selection: inline marks around it, the line's
 *  heading, list, task, quote, code block. -> a Set of command names. */
export function active(text: string, sel: Sel): Set<string> {
  const s = ordered(sel);
  const { lines } = split(text);
  const on = new Set<string>();
  const l = s.start.line;
  const line = lines[l] ?? "";

  if (s.start.line === s.end.line) {
    for (const kind of ["bold", "italic", "code"] as const) if (spanCovering(line, kind, s.start.col, s.end.col) !== null) on.add(kind);

    if (Arr.some(links(line), (k) => k.from < s.start.col && s.end.col < k.to)) on.add("link");
  }

  const lv = headingLevel(lines, l);

  if (lv !== 0) on.add(`heading-${lv}`);
  const t = TASK.exec(line);

  if (t !== null) {
    on.add("task");

    if (t[4] !== " ") on.add("tick");
  }
  else if (BULLET.test(line)) on.add("bullets");
  else if (ORDERED.test(line)) on.add("numbers");

  if (QUOTE.test(line)) on.add("quote");

  if (fenceAround(lines, l) !== null) on.add("fence");

  return on;
}
