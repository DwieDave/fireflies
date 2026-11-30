import { Array as Arr, Option, String as Str } from "effect";
import { lastIndexAt } from "./strings.ts";
import { replaceWith } from "@fireflies/kit";
// The rendered view's model (main.ts "rendered"): a Markdown text cut into
// units, each a run of source lines drawn as one thing; the unit the caret is
// in is edited as its own Markdown (a second code editor holding just those
// lines), the rest stay drawn. The file's own editor keeps the whole text, so
// what isn't edited stays byte for byte.
//
// A unit: { kind, from, to } (0-based lines, `to` included) and per kind:
//   heading  { level }               an ATX line, or setext's two
//   para                             lines of text (HTML, images, anything else)
//   item     { indent, marker, task, checked, number }  one list item and its continuation
//   quote    { callout }              > lines (callout: [!NOTE] and the like)
//   fence    { lang }                 ``` or ~~~ block (math: $$ … $$, lang "math")
//   table                            | lines under a header and its |---| row
//   rule                             --- *** ___
//   ref                              [x]: url and [^note]: text definitions
//   front                            front matter (--- yaml --- at the top)
//   image    { images: [{ alt, src }] }  a line holding only images (![alt](src),
//                                    <img src>), drawn as the pictures
// Blank lines between units belong to none; a caret on one gets a one-line
// "blank" unit of its own (unitFor), so there's always somewhere to type.

/** A run of source lines, 0-based, `to` included. */
export interface Range {
  readonly from: number;
  readonly to: number;
}

/** An image an image line shows. */
export interface LineImage {
  readonly alt: string;
  readonly src: string;
}

/** A unit: a run of lines drawn as one thing, by kind (above). */
export type Unit = Range &
  (
    | { readonly kind: "heading"; readonly level: number }
    | { readonly kind: "para" | "table" | "rule" | "ref" | "front" | "blank" }
    | { readonly kind: "item"; readonly indent: number; readonly marker: string; readonly task: boolean; readonly checked: boolean; readonly number?: number }
    | { readonly kind: "quote"; readonly callout?: string }
    | { readonly kind: "fence"; readonly lang: string }
    | { readonly kind: "image"; readonly images: readonly LineImage[] }
  );

/** A unit's kind. */
export type UnitKind = Unit["kind"];

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const MATH = /^ {0,3}\$\$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]|$)/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?:(\s+)|$)/;
const TASK = /^(\s*)([-*+]|\d{1,9}[.)])\s+\[([ xX])\](?:\s|$)/;
const QUOTE = /^ {0,3}>/;
const CALLOUT = /^ {0,3}>\s?\[!([A-Za-z-]+)\]/;
const REF = /^ {0,3}\[[^\]]+\]:/;

// The same image line as markdown.ts's imageLine (a module this one can't import: it draws).
const MD_IMAGE = /\[?!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'(][^)]*["')])?\s*\)(?:\]\([^)]*\))?/g;
const HTML_IMAGE = /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

const blank = (l: string | undefined): boolean => l === undefined || Str.trim(l) === "";

const width = (s: string): number => Str.replace(/\t/g, "    ")(s).length;

/** The leading white space of a line, as wide as it's drawn. */
const indentOf = (l: string): number => width(/^\s*/.exec(l)?.[0] ?? "");

/** A text's lines and its line end. */
export interface Lines {
  readonly lines: string[];
  readonly eol: "\r\n" | "\n";
}

/** The text's lines (a CRLF file's \r dropped: `eol` puts it back). */
export function lines(text: string | null | undefined): Lines {
  const t = text ?? "";

  return { lines: Arr.map(Str.split(t, "\n"), (l) => Str.replace(/\r$/, "")(l)), eol: /\r\n/.test(t) ? "\r\n" : "\n" };
}

/** The images a line holds when it holds nothing else, or null. */
export function imageLine(line: string | null | undefined): LineImage[] | null {
  if ((line === null || line === undefined || line === "") || !/!\[|<img\b/i.test(line)) return null;

  const images: LineImage[] = [];

  let rest = replaceWith(MD_IMAGE, (m) => {
    images.push({ alt: m[1] ?? "", src: m[2] ?? "" });

    return "";
  })(line);

  rest = replaceWith(HTML_IMAGE, (m) => {
    const alt = /\balt\s*=\s*["']([^"']*)["']/i.exec(m[0])?.[1] ?? "";

    images.push({ alt, src: m[1] ?? "" });

    return "";
  })(rest);
  rest = Str.replace(/<\/?(p|div|a|picture|source|br|center)\b[^>]*>/gi, "")(rest);

  return images.length > 0 && Str.trim(rest) === "" ? images : null;
}

/** Whether a line starts something of its own (ends a paragraph or an item's lazy text). */
function starts(line: string): boolean {
  return HEADING.test(line) || FENCE.test(line) || MATH.test(line) || QUOTE.test(line) || ITEM.test(line) || RULE.test(line) || REF.test(line) || Boolean(imageLine(line));
}

/** The text's units, in order, not overlapping. */
export function units(text: string | null | undefined): Unit[] {
  const { lines: ls } = lines(text);
  const out: Unit[] = [];
  let i = 0;

  // Front matter.
  if (/^---\s*$/.test(ls[0] ?? "")) {
    const end = Option.getOrElse(Arr.findFirstIndex(ls, (l, j) => j > 0 && /^(---|\.\.\.)\s*$/.test(l)), () => -1);

    if (end > 0) {
      out.push({ kind: "front", from: 0, to: end });
      i = end + 1;
    }
  }

  while (i < ls.length) {
    if (blank(lineAt(ls, i))) {
      i++;
      continue;
    }

    const u = unitFrom(ls, i);

    out.push(u);
    i = u.to + 1;
  }

  return out;
}

/** The line at `n`, "" past the end. */
const lineAt = (ls: readonly string[], n: number): string => ls[n] ?? "";

/** The unit starting at line `i` (not blank): which kind it is, and that kind's reading of it. */
function unitFrom(ls: readonly string[], i: number): Unit {
  const line = lineAt(ls, i);
  const f = FENCE.exec(line);

  if (f !== null) return fenceFrom(ls, i, f[1] ?? "", f[2] ?? "");

  if (MATH.test(line) && !/^\s*\$\$.+\$\$\s*$/.test(line)) return mathFrom(ls, i);

  const h = HEADING.exec(line);

  if (h !== null) return { kind: "heading", from: i, to: i, level: (h[1] ?? "").length };

  if (RULE.test(line)) return { kind: "rule", from: i, to: i };

  if (REF.test(line)) return refFrom(ls, i);

  if (QUOTE.test(line)) return quoteFrom(ls, i);

  const it = ITEM.exec(line);

  if (it !== null) return itemFrom(ls, i, it[0], it[1] ?? "", it[2] ?? "");

  // A line of images only: a block of its own, drawn as the pictures.
  const img = imageLine(line);

  if (img !== null) return { kind: "image", from: i, to: i, images: img };

  // A table: a | line with its |---| rule under it, and the | lines after.
  if (Str.includes("|")(line) && TABLE_RULE.test(lineAt(ls, i + 1)) && Str.includes("-")(lineAt(ls, i + 1))) return tableFrom(ls, i);

  return paraFrom(ls, i);
}

/** A fenced code block from its opening line (`mark` its fence, `info` after it) to the closing one (or the end). */
function fenceFrom(ls: readonly string[], i: number, mark: string, info: string): Unit {
  let j = i + 1;

  while (j < ls.length) {
    const g = FENCE.exec(lineAt(ls, j));
    const close = g?.[1] ?? "";

    if (g !== null && close[0] === mark[0] && close.length >= mark.length && Str.trim((g[2] ?? "")) === "") break;

    j++;
  }

  const to = Math.min(j, ls.length - 1);

  return { kind: "fence", from: i, to, lang: Str.split(Str.trim(info), /\s+/)[0] || "" };
}

/** A $$ math block, to the line ending in $$ (or the end). */
function mathFrom(ls: readonly string[], i: number): Unit {
  let j = i + 1;

  while (j < ls.length && !/\$\$\s*$/.test(lineAt(ls, j))) j++;

  return { kind: "fence", from: i, to: Math.min(j, ls.length - 1), lang: "math" };
}

/** A reference definition; a footnote's indented continuation goes with it. */
function refFrom(ls: readonly string[], i: number): Unit {
  let j = i;

  while (j + 1 < ls.length && /^(\s{2,}|\t)\S/.test(lineAt(ls, j + 1))) j++;

  return { kind: "ref", from: i, to: j };
}

/** A quote, its > lines; a callout when its first line names one ([!note]). */
function quoteFrom(ls: readonly string[], i: number): Unit {
  let j = i;

  while (j + 1 < ls.length && QUOTE.test(lineAt(ls, j + 1))) j++;

  const callout = CALLOUT.exec(lineAt(ls, i))?.[1];

  return callout === undefined ? { kind: "quote", from: i, to: j } : { kind: "quote", from: i, to: j, callout: Str.toLowerCase(callout) };
}

/** A list item (`head`: its marker with the space after, `lead` the indent before it). */
function itemFrom(ls: readonly string[], i: number, head: string, lead: string, marker: string): Unit {
  const j = itemEnd(ls, i, width(head));
  const t = TASK.exec(lineAt(ls, i));
  const task = Boolean(t);
  const checked = t !== null ? t[3] !== " " : false;
  const indent = width(lead);

  return /^\d/.test(marker) ? { kind: "item", from: i, to: j, indent, marker, number: Number(Str.slice(0, -1)(marker)), task, checked } : { kind: "item", from: i, to: j, indent, marker, task, checked };
}

/** An item's last line: lines indented past its marker (`content` columns), lazy text lines,
 *  blank lines followed by more of it. */
function itemEnd(ls: readonly string[], i: number, content: number): number {
  let j = i;

  for (;;) {
    const next = ls[j + 1];

    if (next === undefined) break;

    if (blank(next)) {
      let k = j + 1;

      while (k < ls.length && blank(ls[k])) k++;

      if (k < ls.length && indentOf(lineAt(ls, k)) >= content && !ITEM.test(lineAt(ls, k))) {
        j = k;
        continue;
      }

      break;
    }

    if (ITEM.test(next)) break;

    if (indentOf(next) >= content) {
      j++;
      continue;
    }

    if (starts(next)) break;

    j++; // lazy continuation
  }

  return j;
}

/** A table: its | lines from the head down. */
function tableFrom(ls: readonly string[], i: number): Unit {
  let j = i + 1;

  while (j + 1 < ls.length && !blank(ls[j + 1]) && Str.includes("|")(lineAt(ls, j + 1))) j++;

  return { kind: "table", from: i, to: j };
}

/** A paragraph, up to a blank line or a line that starts something else; a setext underline
 *  makes it a heading. */
function paraFrom(ls: readonly string[], i: number): Unit {
  let j = i;
  let setext = 0;

  while (j + 1 < ls.length && !blank(ls[j + 1])) {
    const next = lineAt(ls, j + 1);

    if (SETEXT.test(next) && j === i) {
      setext = Str.trim(next)[0] === "=" ? 1 : 2;
      j++;
      break;
    }

    if (starts(next) && !SETEXT.test(next)) break;

    if (SETEXT.test(next)) break;

    j++;
  }

  return setext !== 0 ? { kind: "heading", from: i, to: j, level: setext } : { kind: "para", from: i, to: j };
}

/** The unit holding `line` (index), or -1 when it's a blank line between them. */
export function unitAt(list: readonly Range[], line: number): number {
  let lo = 0;
  let hi = list.length - 1;

  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    const u = list[m];

    if (u === undefined) return -1;

    if (line < u.from) hi = m - 1;
    else if (line > u.to) lo = m + 1;
    else return m;
  }

  return -1;
}

/** The unit to edit at `line`: the one holding it, else a blank line of its own. */
export function unitFor(list: readonly Unit[], line: number): Unit {
  return list[unitAt(list, line)] ?? { kind: "blank", from: line, to: line };
}

/** The unit before or after a range (dir -1 / 1), skipping blank lines; null at the ends. */
export function neighbor<U extends Range>(list: readonly U[], range: Range, dir: number): U | null {
  if (dir < 0) {
    for (let i = list.length - 1; i >= 0; i--) {
      const u = list[i];

      if (u !== undefined && u.to < range.from) return u;
    }
  } else {
    for (const u of list) if (u.from > range.to) return u;
  }

  return null;
}

/** The text of lines [from, to] (no line ends but "\n"). */
export function slice(text: string | null | undefined, range: Range): string {
  return Arr.join(lines(text).lines.slice(range.from, range.to + 1), "\n");
}

/** The text after a splice, and the lines the piece covers. */
export interface Spliced {
  readonly text: string;
  readonly range: Range;
}

/** The whole text with lines [from, to] replaced by `piece` ("\n"-separated);
 *  -> { text, range } (the range the piece now covers). Every other line,
 *  and the file's own line ends, stay as they were. */
export function splice(text: string | null | undefined, range: Range, piece: string): Spliced {
  const t = text ?? "";
  const eol = /\r\n/.test(t) ? "\r\n" : "\n";
  const raw = Str.split(t, "\n");
  const add = Arr.map(Str.split(piece, "\n"), (l) => (eol === "\r\n" ? l + "\r" : l));
  // The last line of a CRLF file has no \r after it.
  const lastWas = range.to >= raw.length - 1;
  const last = add.length - 1;

  if (eol === "\r\n" && lastWas) add[last] = Str.replace(/\r$/, "")((add[last] ?? ""));

  const next = [...raw.slice(0, range.from), ...add, ...raw.slice(range.to + 1)];

  return { text: Arr.join(next, "\n"), range: { from: range.from, to: range.from + add.length - 1 } };
}

/** Where a range of lines went when the text changed from `a` to `b`: the
 *  changed lines found by their common start and end; a range the change
 *  touches (or meets) grows to hold it, one after it moves. */
export function follow(a: string, b: string, range: Range): Range {
  if (a === b) return range;

  const x = Str.split(a, "\n");
  const y = Str.split(b, "\n");
  let s = 0;

  while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let e = 0;

  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const oldEnd = x.length - e; // old lines [s, oldEnd) became new lines [s, newEnd)
  const newEnd = y.length - e;
  const d = newEnd - oldEnd;
  const last = Math.max(0, y.length - 1);

  // Wholly above the range (an insertion right at its first line counts as in it).
  if (oldEnd <= range.from && s < range.from) return { from: Math.min(range.from + d, last), to: Math.min(range.to + d, last) };

  // Below it: lines after it changed (an insertion right under it counts as in it).
  if (s > range.to + 1 || (s === range.to + 1 && oldEnd > s)) return range;
  const from = Math.min(range.from, s, last);

  return { from, to: Math.min(Math.max(range.to + d, newEnd - 1, from), last) };
}

/** A list item's parts for drawing: the marker's text and the content lines,
 *  the marker's room and the item's indent taken off. */
export function itemParts(text: string | null | undefined, u: Range): ItemParts {
  const ls = lines(text).lines.slice(u.from, u.to + 1);
  const first = ls[0] ?? "";
  const t = TASK.exec(first);
  const it = ITEM.exec(first);
  const head = t !== null ? t[0] : it !== null ? it[0] : "";
  const pad = width(head);

  const body = [
    Str.slice(head.length)(first),
    ...Arr.map(ls.slice(1), (l) => {
      let n = 0;
      let k = 0;

      while (k < l.length && n < pad && (l[k] === " " || l[k] === "\t")) {
        n += l[k] === "\t" ? 4 : 1;
        k++;
      }

      return Str.slice(k)(l);
    }),
  ];

  return { marker: it?.[2] ?? "-", body: Str.replace(/\s+$/, "")(Arr.join(body, "\n")) };
}

/** A list item to draw: its marker and its content without the marker's room. */
export interface ItemParts {
  readonly marker: string;
  readonly body: string;
}

/** A quote's lines without their > marks (one level). */
export function quoteBody(text: string | null | undefined, u: Range): string {
  return Arr.join(Arr.map(lines(text).lines.slice(u.from, u.to + 1), (l) => Str.replace(/^ {0,3}>\s?/, "")(l)), "\n");
}

/** The reference definitions of the text, for a unit drawn alone (so [text][ref] resolves). */
export function refs(text: string | null | undefined, list: readonly Unit[]): string {
  const ls = lines(text).lines;

  return Arr.join(Arr.flatMap(list, (u) => {
      const r = u.kind === "ref" ? Arr.join(ls.slice(u.from, u.to + 1), "\n") : null;

      return r === null || /^\s*\[\^/.test(r) ? [] : [r];
    }), "\n");
}

/** Where up / down lands: the unit, its line and column. */
export interface Step {
  readonly unit: Unit;
  readonly line: number;
  readonly col: number;
}

/** Where up / down go from the caret's unit: -> { unit, line, col } or null.
 *  Up lands on the unit's last line, down on its first, at the same column (or the line's end). */
export function step(text: string | null | undefined, list: readonly Unit[], range: Range, dir: number, col: number): Step | null {
  const u = neighbor(list, range, dir);

  if (u === null) return null;
  const ls = lines(text).lines;
  const line = dir < 0 ? u.to : u.from;

  return { unit: u, line, col: Math.min(col, (ls[line] ?? "").length) };
}

/** How many characters of a line its block's mark takes: a heading's #s and the space after,
 *  a list item's marker (a task's box too), a quote's >; 0 for a line without one. */
export function leadOf(line: string | null | undefined): number {
  const l = line ?? "";
  const h = /^ {0,3}#{1,6}(?:[ \t]+|$)/.exec(l);

  if (h !== null) return h[0].length;

  const t = TASK.exec(l);

  if (t !== null) return t[0].length;

  const i = ITEM.exec(l);

  if (i !== null) return i[0].length;

  return /^ {0,3}>[ \t]?/.exec(l)?.[0].length ?? 0;
}

/** The lead of a unit's line (leadOf): a heading's or item's first line, every line of a quote; 0 elsewhere. */
export function leadAt(u: Unit, line: number, text: string | null | undefined): number {
  if (u.kind === "quote") return leadOf(text);

  return line === u.from && (u.kind === "heading" || u.kind === "item") ? leadOf(text) : 0;
}

/** Where a line's drawn rows start when it's wrapped at `cols` characters: words wrap whole
 *  (a space at a row's end hangs there), a word longer than a row is cut. -> [0, …]. */
export function rowStarts(line: string, cols: number): number[] {
  const n = Math.max(1, Math.floor(cols));
  const t = line;
  const out = [0];
  let s = 0;

  while (t.length - s > n) {
    const sp = Option.getOrElse(lastIndexAt(t, " ", s + n), () => -1);

    s = sp > s ? sp + 1 : s + n;

    // Spaces hang at the row's end.
    while (t[s] === " " && s < t.length) s++;

    if (s >= t.length) break;

    out.push(s);
  }

  return out;
}

/** The row of `starts` (rowStarts) a column is drawn on. */
export function rowAt(starts: readonly number[], col: number): number {
  let k = 0;

  while (k + 1 < starts.length && (starts[k + 1] ?? Infinity) <= col) k++;

  return k;
}
