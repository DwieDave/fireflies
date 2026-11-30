// What Nocturne reads from outside, as Schemas: JSON values whose keys are
// data (a mod pane's props, a command's arguments), a command as stored, and
// herdr-core's terminal listing. Pure: no herdr at run time, so any test can
// load it.

import { Array as Arr, Option, Order, Record as Rec, Schema } from "effect";
import { mapOf, sharedKey } from "@fireflies/kit";
import type { SharedKey } from "@fireflies/kit";

// ---- JSON values whose keys are data: a mod pane's props, a command's arguments

/** A JSON object as it arrives or is written (shared(), props, a command's arguments): its
 *  keys are data. Only at the boundary: jsonOf reads it into a Json, rawOf writes it back. */
export type RawObject = Schema.JsonObject;

/** A JSON value as it arrives or is written (see RawObject). */
export type RawJson = Schema.Json;

/** A plain object whose every value is JSON. */
export const isRawObject = Schema.is(Schema.JsonObject);

/** A JSON value, at every depth. */
export const isRawJson = Schema.is(Schema.Json);

/** A JSON value inside the mod: its objects are maps (their keys are data). */
export type Json = string | number | boolean | null | readonly Json[] | JsonMap;

/** A JSON object inside the mod. */
export type JsonMap = ReadonlyMap<string, Json>;

/** The value is an object (a map). */
export const isJsonMap = (value: Json): value is JsonMap => value instanceof Map;

/** The value is a list. */
const isJsonList = (value: Json): value is readonly Json[] => Arr.isArray(value);

/** The value is a list (as it arrives). */
const isRawList = (value: RawJson): value is readonly RawJson[] => Arr.isArray(value);

/** A JSON object as read: a map of its entries, at every depth. */
export function jsonMapOf(value: RawObject): JsonMap {
  return new Map(Arr.map(Rec.toEntries(value), ([key, v]) => [key, jsonOf(v)]));
}

/** A JSON value as read: its objects maps, at every depth. */
export function jsonOf(value: RawJson): Json {
  if (isRawList(value)) return Arr.map(value, (v) => jsonOf(v));

  return isRawObject(value) ? jsonMapOf(value) : value;
}

/** A JSON object to write, or to hand a command as its arguments. */
export function objectOf(value: JsonMap): RawObject {
  return Rec.fromEntries(Arr.map(Arr.fromIterable(value), ([key, v]) => [key, rawOf(v)]));
}

/** A JSON value to write: its maps objects again. */
export function rawOf(value: Json): RawJson {
  if (isJsonList(value)) return Arr.map(value, (v) => rawOf(v));

  return isJsonMap(value) ? objectOf(value) : value;
}

/** A JSON value as one string with every object's keys sorted: two values that are
 *  the same, whatever order their keys were written in, give the same text. */
export function canonical(value: Json): string {
  if (isJsonList(value)) return `[${Arr.join(Arr.map(value, (v) => canonical(v)), ",")}]`;

  if (isJsonMap(value)) return `{${Arr.join(Arr.map(Arr.sort(Arr.fromIterable(value.keys()), Order.String), (k) => `${jsonText(k)}:${canonical(value.get(k) ?? null)}`), ",")}}`;

  return jsonText(value);
}

/** A JSON value as JSON text (keys in the order they are). */
const jsonText = (value: Json): string => rawText(rawOf(value));

/** A JSON value as it arrives, as JSON text: a label shows it, a list keys by it. */
export const rawText = (value: RawJson): string => Option.getOrElse(encodeJsonText(value), () => "null");

const encodeJsonText = Schema.encodeOption(Schema.fromJsonString(Schema.Json));

/** A command as stored or handed on (a notification's action, a dialog's command): its name and arguments. */
export const StoredCommandSchema = Schema.Struct({ name: Schema.String, args: Schema.optionalKey(Schema.JsonObject) });

export type StoredCommand = typeof StoredCommandSchema.Type;

/** A command to run: its name, and its arguments (null: none). */
export interface Command {
  readonly name: string;
  readonly args: JsonMap | null;
}

/** A stored command as the mod reads it. */
export const commandOf = (c: StoredCommand): Command => ({ name: c.name, args: c.args === undefined ? null : jsonMapOf(c.args) });

/** A command as stored. */
export const storedCommand = (c: Command): StoredCommand => (c.args === null ? { name: c.name } : { name: c.name, args: objectOf(c.args) });

/** A command's arguments for run(): an object (`more` added). */
export const argsOf = (c: Command, more: JsonMap = new Map()): RawObject => objectOf(new Map([...Option.getOrElse(Option.fromNullOr(c.args), () => new Map<string, Json>()), ...more]));

// ---- terminals(): herdr-core's listing, the fields Nocturne reads

/** The labels Nocturne reads on a terminal (all strings; others may be there). */
export const LabelsSchema = Schema.Struct({
  "herdr.pinned": Schema.optionalKey(Schema.String),
  "herdr.right-click": Schema.optionalKey(Schema.String),
  "nocturne.pinned-at": Schema.optionalKey(Schema.String),
  "nocturne.name": Schema.optionalKey(Schema.String),
  "nocturne.script": Schema.optionalKey(Schema.String),
  "nocturne.script.name": Schema.optionalKey(Schema.String),
  "nocturne.script.admin": Schema.optionalKey(Schema.String),
  "nocturne.script.plan": Schema.optionalKey(Schema.String),
});

export type Labels = typeof LabelsSchema.Type;

/** A terminal as terminals() lists it: its address, and what else Nocturne reads. */
export const TerminalSchema = Schema.Struct({
  address: Schema.String,
  labels: Schema.optionalKey(LabelsSchema),
  state: Schema.optionalKey(Schema.String),
  cwd: Schema.optionalKey(Schema.NullOr(Schema.String)),
  floating: Schema.optionalKey(Schema.Boolean),
  floating_view: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  exit_code: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  reason: Schema.optionalKey(Schema.NullOr(Schema.String)),
  program: Schema.optionalKey(Schema.Struct({ key: Schema.String, name: Schema.optionalKey(Schema.String), agent: Schema.optionalKey(Schema.Boolean), shell: Schema.optionalKey(Schema.Boolean) })),
  status: Schema.optionalKey(Schema.NullOr(Schema.String)), // null: no agent reports one (a plain shell)
  title: Schema.optionalKey(Schema.String),
  pid: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  created_ms: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  finished_ms: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  argv: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
  parent: Schema.optionalKey(Schema.NullOr(Schema.String)),
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

export type Terminal = typeof TerminalSchema.Type;

/** The value is a terminal as listed (the listing is herdr-core's, untyped). */
export const isTerminal = Schema.is(TerminalSchema);

// ---- what other mods note about their panes

/** A mod's panes' titles by slot (`<mod>.titles`: the browser, the viewers, the editor): one schema for every mod's key, so a draw reads each once (draw.ts). */
const TitlesSchema = mapOf(Schema.String);

/** The shared key where `mod` notes its panes' titles by slot. */
export const titlesKey = (mod: string): SharedKey<ReadonlyMap<string, string>, typeof TitlesSchema.Encoded> => sharedKey(`${mod}.titles`, TitlesSchema);
