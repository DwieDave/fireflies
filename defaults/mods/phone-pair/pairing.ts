// The card's model, apart from drawing (scripts/phone-pair.test.ts): what
// `fireflies iroh pair --start --json` and the paired list say, which state
// the card is in, and the QR's dark runs to draw.

import { Option, Schema } from "effect";

/** A QR code's modules: `rows` of `width` characters, `1` dark. */
const MatrixSchema = Schema.Struct({ width: Schema.Finite, rows: Schema.Array(Schema.String) });

export type Matrix = typeof MatrixSchema.Type;

/** The LAN route the QR carries. */
const LanSchema = Schema.Struct({ port: Schema.Finite, host: Schema.NullOr(Schema.String), addrs: Schema.Array(Schema.String), host_key: Schema.Boolean });

export type Lan = typeof LanSchema.Type;

const OpenSchema = Schema.Struct({
  state: Schema.Literal("open"), ticket: Schema.String, qr: MatrixSchema, code: Schema.String, expires: Schema.Finite, id: Schema.String,
  lan: Schema.NullOr(LanSchema), authorized_keys: Schema.NullOr(Schema.String), started: Schema.Boolean,
});

const SshdOffSchema = Schema.Struct({ state: Schema.Literal("sshd-off"), ssh: Schema.String, hint: Schema.String, why: Schema.String });

const OffSchema = Schema.Struct({ state: Schema.Literal("off"), why: Schema.String });

/** The endpoint did not start: why, its log file and the lines it gained. */
const NotStartedSchema = Schema.Struct({ state: Schema.Literal("not-started"), why: Schema.String, log: Schema.String, tail: Schema.Array(Schema.String) });

/** `fireflies iroh pair --start --json`'s last line. */
const AnswerLine = Schema.fromJsonString(Schema.Union([OpenSchema, SshdOffSchema, OffSchema, NotStartedSchema]));

/** `fireflies iroh pair --start --json`'s answer, or why it is not usable. */
export type Answer = typeof OpenSchema.Type | typeof SshdOffSchema.Type | typeof OffSchema.Type | typeof NotStartedSchema.Type | { readonly state: "failed"; readonly why: string };

/** A phone on the machine's paired list (`<app home>/iroh/paired.json`). */
const PhoneSchema = Schema.Struct({ id: Schema.String, name: Schema.String, added: Schema.Finite, via: Schema.String, code: Schema.optionalKey(Schema.String) });

export type Phone = typeof PhoneSchema.Type;

const PairedFile = Schema.fromJsonString(Schema.Struct({ paired: Schema.Array(PhoneSchema) }));

/** Whether the matrix is square: `width` rows of `width` 0s and 1s. */
export const square = (m: Matrix): boolean => m.width > 0 && m.rows.length === m.width && m.rows.every((r) => r.length === m.width && /^[01]+$/.test(r));

/** What the pairing command printed (`code`, its output), or why it is not usable. */
export function answerOf(code: number, stdout: string, stderr: string): Answer {
  const why = stderr.trim() || stdout.trim() || `exit ${code}`;
  const last = stdout.trim().split("\n").at(-1) ?? "";
  const parsed = Option.getOrNull(Schema.decodeUnknownOption(AnswerLine)(last));

  if (parsed === null) return { state: "failed", why };

  if (parsed.state === "open" && !square(parsed.qr)) return { state: "failed", why: "the QR code came back unreadable" };

  return parsed;
}

/** The paired list from paired.json's text (none when absent or unreadable). */
export function phonesOf(text: string | null): readonly Phone[] {
  if (text === null) return [];

  return Option.match(Schema.decodeUnknownOption(PairedFile)(text), { onNone: () => [], onSome: (f) => f.paired });
}

/** Where the card is. */
export type Stage =
  | { readonly kind: "starting" }
  | { readonly kind: "off"; readonly why: string }
  | { readonly kind: "sshd-off"; readonly ssh: string; readonly hint: string }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "not-started"; readonly why: string; readonly log: string; readonly tail: readonly string[] }
  | { readonly kind: "waiting"; readonly left: number }
  | { readonly kind: "paired"; readonly phone: Phone }
  | { readonly kind: "expired" };

/** The card's state from the answer (null: still starting), the paired list and the time (seconds). */
export function stageOf(answer: Answer | null, phones: readonly Phone[], now: number): Stage {
  if (answer === null) return { kind: "starting" };

  switch (answer.state) {
    case "off":
      return { kind: "off", why: answer.why };

    case "sshd-off":
      return { kind: "sshd-off", ssh: answer.ssh, hint: answer.hint };

    case "failed":
      return { kind: "failed", why: answer.why };

    case "not-started":
      return { kind: "not-started", why: answer.why, log: answer.log, tail: answer.tail };

    case "open": {
      const phone = phones.find((p) => p.code === answer.code);


      if (phone !== undefined) return { kind: "paired", phone };

      const left = answer.expires - now;

      return left > 0 ? { kind: "waiting", left } : { kind: "expired" };
    }
  }
}

/** `9:05` for 545 seconds. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));

  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** One dark run of a QR row: from column `x`, `w` modules wide, on row `y`. */
export interface Run {
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

/** The matrix's dark modules as runs along each row (fewer boxes to draw than modules). */
export function runsOf(m: Matrix): Run[] {
  const out: Run[] = [];

  m.rows.forEach((row, y) => {
    let x = 0;

    while (x < row.length) {
      if (row[x] !== "1") {
        x += 1;
        continue;
      }

      const start = x;

      while (row[x] === "1") x += 1;

      out.push({ x: start, y, w: x - start });
    }
  });

  return out;
}

/** The module size (px) that fits `m` with its 4-module quiet zone in `space` px, at least 2. */
export function moduleSize(m: Matrix, space: number): number {
  return Math.max(2, Math.floor(space / (m.width + 8)));
}

/** A short id for the screen: its first 10 characters. */
export const short = (id: string): string => id.slice(0, 10);

/** What the LAN route line says. */
export function lanLine(lan: Lan | null): string {
  if (lan === null) return "iroh only (no LAN route)";

  const where = lan.host ?? lan.addrs[0] ?? "this machine";
  const more = lan.host !== null && lan.addrs.length > 0 ? ` (${lan.addrs.join(", ")})` : "";

  return `ssh ${where}${more} port ${lan.port}${lan.host_key ? ", host key included" : ""}, then iroh`;
}
