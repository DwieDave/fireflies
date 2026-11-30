// What @fireflies/kit doesn't give yet, each behind one small function named
// as guard.ts named it, so the swap to the kit's is one import line (the
// orchestrator has them with the kit's owner): shared keys whose value is a
// list or a map read entry by entry, herdr-core's `hc`, a folder's listing.

import { Array as Arr, Effect, Option, Record as Rec, Schema } from "effect";
import * as fs from "fs/promises";
import * as herdr from "herdr";
import type { ExecResult, setShared, shared } from "herdr";
import { ExecError, FileError, causeMessage } from "@fireflies/kit";
import type { Codec } from "@fireflies/kit";

// ---- lists: a list another mod appends to, read entry by entry

/** A shared() key whose value is a list, each entry of `item`'s shape. */
export interface SharedListKey<A, I = A> {
  readonly name: string;
  readonly item: Codec<A, I>;
}

export const sharedListKey = <A, I>(name: string, item: Codec<A, I>): SharedListKey<A, I> => ({ name, item });

const readList = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

/** The entries under `key` of its shape, in order (one in another shape is left out,
 *  not the whole list); empty when there is none or it isn't a list. */
export function readSharedList<A, I>(read: typeof shared, key: SharedListKey<A, I>): readonly A[] {
  const decode = Schema.decodeUnknownOption(key.item);

  return Arr.getSomes(Arr.map(Option.getOrElse(readList(read(key.name)), () => []), (x) => decode(x)));
}

// ---- maps: an object whose keys are data (slots, paths), read as a Map

/** A shared() key whose value is an object keyed by data, each value of `entry`'s shape. */
export interface SharedMapKey<A, I = A> {
  readonly name: string;
  readonly entry: Codec<A, I>;
}

export const sharedMapKey = <A, I>(name: string, entry: Codec<A, I>): SharedMapKey<A, I> => ({ name, entry });

const readRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

/** The entries of a decoded object whose values are of `entry`'s shape. */
function entries<A, I>(value: unknown, entry: Codec<A, I>): Option.Option<ReadonlyMap<string, A>> {
  const decode = Schema.decodeUnknownOption(entry);

  return Option.map(readRecord(value), (r) => new Map(Arr.flatMap(Rec.toEntries(r), ([k, v]) => Option.match(decode(v), { onNone: () => [], onSome: (a): [string, A][] => [[k, a]] }))));
}

/** The entries under `key` whose values are of its shape (the others are left out);
 *  empty when there is none or it isn't an object. */
export function readSharedMap<A, I>(read: typeof shared, key: SharedMapKey<A, I>): ReadonlyMap<string, A> {
  return Option.getOrElse(entries(read(key.name), key.entry), () => new Map<string, A>());
}

/** Sets `map` under `key`, as an object (each value encoded through its schema). */
export function writeSharedMap<A, I>(write: typeof setShared, key: SharedMapKey<A, I>, map: ReadonlyMap<string, A>): void {
  const encode = Schema.encodeOption(key.entry);

  write(key.name, Rec.fromEntries(Arr.flatMap(Arr.fromIterable(map), ([k, a]) => Option.match(encode(a), { onNone: () => [], onSome: (i): [string, I][] => [[k, i]] }))));
}

const parseJson = Schema.decodeUnknownOption(Schema.UnknownFromJsonString);

/** `text` as a JSON object keyed by data, each value of `entry`'s shape (the others
 *  left out): undefined when it isn't JSON or not an object. */
export function parseJsonMap<A, I>(text: string, entry: Codec<A, I>): ReadonlyMap<string, A> | undefined {
  return Option.getOrUndefined(Option.flatMap(parseJson(text), (v) => entries(v, entry)));
}

// ---- herdr-core and the disk

/** Runs `hc` (herdr-core) with `args`: its exit and output, whatever the code; `ExecError` when it couldn't run. */
export const hc = (args: readonly string[]): Effect.Effect<ExecResult, ExecError> =>
  Effect.tryPromise({ try: () => herdr.hc([...args]), catch: (cause) => ExecError.make({ command: "hc", message: causeMessage(cause) }) });

/** The names in folder `dir`; none when it isn't there; `FileError` when it can't be read. */
export const readDir = (dir: string): Effect.Effect<Option.Option<readonly string[]>, FileError> =>
  Effect.tryPromise({ try: () => fs.readdir(dir), catch: (cause) => FileError.make({ path: dir, message: causeMessage(cause) }) }).pipe(
    Effect.map(Option.some<readonly string[]>),
    Effect.catchIf((e) => /ENOENT|not found|no such/i.test(e.message), () => Effect.succeed(Option.none())),
  );
