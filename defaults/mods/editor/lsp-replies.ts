// What a language server answers, decoded where it comes in (its replies
// arrive as `unknown`: the schemas here read them, per method, where the
// editor asks or hears them)
// and what the editor makes of them: diagnostics as line notes and the
// problems list, a hover's parts, a definition's place, the work under way
// (`$/progress`) as the bar's word. Plain functions: scripts/editor.test.ts
// checks them.

import type { Color } from "gpui-kit";
import { pathOf } from "./logic.ts";
import { Array as Arr, Option, Predicate, Schema, String as Str } from "effect";
import { listOf } from "@fireflies/kit";

/** A place in a server's text: zero-based line, UTF-16 character. */
export const LspPositionSchema = Schema.Struct({ line: Schema.Finite, character: Schema.Finite });

/** A range; servers send both ends, the start is what's read first. */
const LspRangeSchema = Schema.Struct({ start: LspPositionSchema, end: Schema.optionalKey(LspPositionSchema) });

const RelatedSchema = Schema.Struct({ location: Schema.Struct({ uri: Schema.String, range: LspRangeSchema }), message: Schema.String });

/** A diagnostic's code: a string or number; some servers send { value }. */
const CodeSchema = Schema.Union([Schema.String, Schema.Finite, Schema.Struct({ value: Schema.optionalKey(Schema.Union([Schema.String, Schema.Finite])) })]);

/** One of a server's diagnostics (textDocument/publishDiagnostics). */
export const LspDiagnosticSchema = Schema.Struct({
  range: LspRangeSchema,
  message: Schema.String,
  severity: Schema.optionalKey(Schema.Finite),
  code: Schema.optionalKey(CodeSchema),
  source: Schema.optionalKey(Schema.String),
  relatedInformation: Schema.optionalKey(Schema.Array(RelatedSchema)),
});

export type LspDiagnostic = typeof LspDiagnosticSchema.Type;

/** publishDiagnostics' params: the file and its list, read entry by entry (one in another shape left out, not the list). */
export const PublishedDiagnosticsSchema = Schema.Struct({ uri: Schema.String, diagnostics: listOf(LspDiagnosticSchema) });

export type Severity = "error" | "warning" | "info" | "hint";

const SEVERITY: ReadonlyMap<number, Severity> = new Map<number, Severity>([
  [1, "error"],
  [2, "warning"],
  [3, "info"],
  [4, "hint"],
]);

const RANK = { error: 0, warning: 1, info: 2, hint: 3 } as const;

/** A color for each severity. */
export interface SeverityColors {
  readonly error: Color;
  readonly warning: Color;
  readonly info: Color;
  readonly hint: Color;
}

/** How many problems of each severity. */
export interface Counts {
  error: number;
  warning: number;
  info: number;
  hint: number;
}

/** A problem as the editor keeps it (zero-based places). */
export interface Problem {
  readonly line: number;
  readonly col: number;
  readonly end_line: number;
  readonly end_col: number;
  readonly severity: Severity;
  readonly message: string;
  readonly code: string | null;
  readonly source: string | null;
  readonly related: readonly { readonly path: string | null; readonly line: number; readonly message: string }[];
}

const codeText = (code: LspDiagnostic["code"]): string | null => {
  if (code === undefined) return null;

  if (Predicate.isString(code) || Predicate.isNumber(code)) return String(code);

  return String(code.value ?? "");
};

/** A server's diagnostics for the editor: `{ line, col, end_line, end_col,
 *  severity, message, code, source }`, most severe and earliest first. */
export function diagnostics(list: readonly LspDiagnostic[] | null | undefined): Problem[] {
  return Arr.map((list ?? []), (d): Problem => ({
        line: d.range.start.line,
        col: d.range.start.character,
        end_line: d.range.end?.line ?? d.range.start.line,
        end_col: d.range.end?.character ?? d.range.start.character + 1,
        severity: (d.severity === undefined ? undefined : SEVERITY.get(d.severity)) ?? "error",
        message: d.message,
        code: codeText(d.code),
        source: d.source ?? null,
        related: Arr.map((d.relatedInformation ?? []), (r) => ({ path: pathOf(r.location.uri), line: r.location.range.start.line, message: r.message })),
      }),)
    .sort((a, b) => a.line - b.line || a.col - b.col || RANK[a.severity] - RANK[b.severity]);
}

/** A line's note: drawn after the line's end and in its gutter. */
export interface LineNote {
  readonly line: number;
  readonly text: string;
  readonly color: Color;
  readonly mark: Color;
}

/** The worst severity on each line, with the first line of its first message:
 *  what the editor draws after the line and in its gutter. */
export function lineNotes(list: readonly Problem[], colors: SeverityColors): LineNote[] {
  const byLine = new Map<number, Problem>();

  for (const d of list) {
    const was = byLine.get(d.line);

    if (was === undefined || RANK[d.severity] < RANK[was.severity]) byLine.set(d.line, d);
  }

  return Arr.map([...byLine.values()], (d) => ({
    line: d.line,
    text: firstLine(d.message, 120),
    color: colors[d.severity],
    mark: colors[d.severity],
  }));
}

/** A message's first line, shortened to `max` characters. */
export function firstLine(message: string, max = 120): string {
  const line = Option.getOrElse(Arr.findFirst(Str.split(message, "\n"), (l) => Str.trim(l) !== ""), () => "");

  return line.length > max ? Str.slice(0, max - 1)(line) + "…" : line;
}

/** How many of each severity. */
export function counts(list: readonly Problem[]): Counts {
  const out = { error: 0, warning: 0, info: 0, hint: 0 };

  for (const d of list) out[d.severity] += 1;

  return out;
}

/** The diagnostics covering a place (zero-based line and column). */
export function diagnosticsAt(list: readonly Problem[], line: number, col: number): Problem[] {
  return Arr.filter(list, (d) => {
    if (line < d.line || line > d.end_line) return false;

    if (line === d.line && col < d.col) return false;

    return !(line === d.end_line && col > Math.max(d.end_col, d.col + 1));
  });
}

/** What nextProblem steps by: a place and how bad it is. */
type Placed = Pick<Problem, "line" | "col" | "severity">;

/** The next (dir 1) or previous (-1) problem from a place, wrapping around.
 *  Hints (rustc's "expected due to this" beside its error) are stepped over
 *  while there are real problems. */
export function nextProblem<P extends Placed>(all: readonly P[], line: number, col: number, dir = 1): P | null {
  const list = Arr.some(all, (d) => d.severity !== "hint") ? Arr.filter(all, (d) => d.severity !== "hint") : all;

  if (list.length === 0) return null;

  const key = (d: P): number => d.line * 1e6 + d.col;
  const at = line * 1e6 + col;
  const sorted = [...list].sort((a, b) => key(a) - key(b));

  if (dir > 0) return Option.getOrElse(Arr.findFirst(sorted, (d) => key(d) > at), () => sorted[0] ?? null);

  return Option.getOrElse(Arr.findLast(sorted, (d) => key(d) < at), () => sorted[sorted.length - 1] ?? null);
}

/** An answer's list form, its items' type kept (Effect's Array.isArray narrows them to unknown). */
const isListOf = <A, B>(x: A | ReadonlyArray<B>): x is ReadonlyArray<B> => Arr.isArray(x);

/** A hover's marked text: MarkupContent ({ kind, value }) or a MarkedString's
 *  code ({ language, value }); a bare { value } reads as Markdown. */
const MarkedSchema = Schema.Struct({ value: Schema.String, kind: Schema.optionalKey(Schema.String), language: Schema.optionalKey(Schema.String) });

const HoverItemSchema = Schema.Union([Schema.String, MarkedSchema]);

type HoverItem = typeof HoverItemSchema.Type;

/** A hover's contents: one item or a list of them. */
export const HoverContentsSchema = Schema.Union([Schema.String, MarkedSchema, Schema.Array(HoverItemSchema)]);

export type HoverContents = typeof HoverContentsSchema.Type;

/** textDocument/hover's answer (null: nothing there). */
export const HoverSchema = Schema.NullOr(Schema.Struct({ contents: HoverContentsSchema, canIncreaseVerbosityLevel: Schema.optionalKey(Schema.Boolean) }));

/** A hover card's part: a fenced code block, or a paragraph of Markdown. */
export type HoverPart = { readonly code: string; readonly lang: string | null } | { readonly text: string };

/** The text of a part, code or paragraph. */
export const partText = (p: HoverPart): string => ("code" in p ? p.code : p.text);

/** A hover's contents as parts: `{ code, lang }` blocks and `{ text }`
 *  paragraphs (markdown), in order. */
export function hoverParts(contents: HoverContents | null | undefined): HoverPart[] {
  const pieces: HoverPart[] = [];

  const add = (c: HoverItem): void => {
    if (Predicate.isString(c)) pieces.push(...splitMarkdown(c));
    else if (c.kind === "markdown") pieces.push(...splitMarkdown(c.value));
    else if (c.kind === "plaintext") pieces.push({ text: c.value });
    else if (c.language !== undefined) pieces.push({ code: c.value, lang: c.language });
    else pieces.push(...splitMarkdown(c.value));
  };

  if (contents === null || contents === undefined) return [];

  if (isListOf(contents)) for (const c of contents) add(c);
  else add(contents);

  return Arr.filter(pieces, (p) => Str.trim(partText(p)) !== "");
}

/** Markdown split into fenced code blocks and the text between them. */
export function splitMarkdown(md: string): HoverPart[] {
  const out: HoverPart[] = [];
  const re = /```([^\n`]*)\n([\s\S]*?)```/g;
  let at = 0;

  for (let m = re.exec(md); m; m = re.exec(md)) {
    const before = Str.trim(Str.slice(at, m.index)(md));

    if (before !== "") out.push({ text: before });

    out.push({ code: Str.replace(/\n$/, "")((m[2] ?? "")), lang: Str.trim((m[1] ?? "")) || null });
    at = re.lastIndex;
  }

  const rest = Str.trim(Str.slice(at)(md));

  if (rest !== "") out.push({ text: Str.trim(Str.replace(/^---+$/gm, "")(rest)) });

  return Arr.filter(out, (p) => Str.trim(partText(p)) !== "");
}

/** "42", "42:7", ":42", "42,7": one-based line and column; null otherwise. */
export function parseGoto(s: string | null | undefined): { line: number; col: number } | null {
  const m = Option.getOrNull(Str.match(/^:?(\d+)(?:[:,.](\d+))?$/)(Str.trim(s ?? "")));

  if (m === null) return null;

  return { line: Math.max(1, Number(m[1])), col: Math.max(1, Number(m[2] ?? 1)) };
}

/** A Location ({ uri, range }) or a LocationLink ({ targetUri, targetRange,
 *  targetSelectionRange }): only where it starts is read. */
const LocationLikeSchema = Schema.Struct({
  uri: Schema.optionalKey(Schema.String),
  targetUri: Schema.optionalKey(Schema.String),
  range: Schema.optionalKey(LspRangeSchema),
  targetRange: Schema.optionalKey(LspRangeSchema),
  targetSelectionRange: Schema.optionalKey(LspRangeSchema),
});

export type LocationLike = typeof LocationLikeSchema.Type;

/** A definition or references answer: none, a list, or one location (a list tried first: a struct of optional fields would take one). */
export const LocationsSchema = Schema.Union([Schema.Null, Schema.Array(LocationLikeSchema), LocationLikeSchema]);

export type Locations = typeof LocationsSchema.Type;

/** Where a definition is, zero-based. */
export interface Place {
  readonly path: string;
  readonly line: number;
  readonly col: number;
}

/** A location from a definition answer (Location, LocationLink, or a list):
 *  `{ path, line, col }`, zero-based. */
export function firstLocation(result: Locations | undefined): Place | null {
  const l = result === undefined || result === null ? null : isListOf(result) ? result[0] : result;

  if (l === null || l === undefined) return null;

  const u = l.targetUri ?? l.uri;
  const r = l.targetSelectionRange ?? l.targetRange ?? l.range;
  const path = u === undefined ? null : pathOf(u);

  return (path !== null && path !== "") ? { path, line: r?.start.line ?? 0, col: r?.start.character ?? 0 } : null;
}

// Work a server reports that its answers wait on (rust-analyzer: the
// workspace's loading and indexing); a `cargo check` running doesn't hold
// hovers back.
const BACKGROUND_WORK = /\b(cargo check|check|clippy|flycheck)\b/i;

// The most telling of several at once, first.
const WORK_ORDER = [/index/i, /proc-?macro/i, /build/i, /load/i, /fetch/i, /roots/i];

/** A server's work under way (`$/progress` begun and not ended). */
export interface Work {
  title?: string;
  message?: string;
  percentage?: number;
}

/** `$/progress` params: a token and its begin, report or end. */
export const ProgressParamsSchema = Schema.Struct({
  token: Schema.Union([Schema.String, Schema.Finite]),
  value: Schema.Struct({
    kind: Schema.Literals(["begin", "report", "end"]),
    title: Schema.optionalKey(Schema.String),
    message: Schema.optionalKey(Schema.String),
    percentage: Schema.optionalKey(Schema.Finite),
  }),
});

export type ProgressParams = typeof ProgressParamsSchema.Type;

/** Open `$/progress` work ({ title, message, percentage } by token) that
 *  answers wait on: true while the server isn't ready to say much. */
export function busy(progress: ReadonlyMap<string, Work> | null | undefined): boolean {
  return Arr.some([...(progress?.values() ?? [])], (p) => !BACKGROUND_WORK.test(p.title ?? ""));
}

/** The bar's words for a server's work under way: "indexing 120/340",
 *  "building compile-time-deps 40%"; null with nothing under way. The work
 *  answers wait on first, then the rest (cargo check). */
export function progressWord(progress: ReadonlyMap<string, Work> | null | undefined): string | null {
  const rank = (p: Work): number => {
    if (BACKGROUND_WORK.test(p.title ?? "")) return WORK_ORDER.length + 1;

    return Option.getOrElse(Arr.findFirstIndex(WORK_ORDER, (re) => re.test(p.title ?? "")), () => WORK_ORDER.length);
  };

  const p = [...(progress?.values() ?? [])].sort((a, b) => rank(a) - rank(b))[0];

  if (p === undefined) return null;

  const title = Str.trim(Str.replace(/\s+/g, " ")(Str.toLowerCase((p.title ?? "working"))));
  const count = Option.getOrUndefined(Option.flatMap(Str.match(/\b(\d+\/\d+)\b/)(p.message ?? ""), (m) => Option.fromUndefinedOr(m[1])));
  const tail = count ?? (p.percentage !== undefined && Number.isFinite(p.percentage) ? `${Math.round(p.percentage)}%` : "");
  const word = tail !== "" ? `${title} ${tail}` : `${title}…`;

  return word.length > 34 ? Str.slice(0, 33)(word) + "…" : word;
}
