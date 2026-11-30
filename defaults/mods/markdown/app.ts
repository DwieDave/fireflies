// What the viewer asks of the app that the kit doesn't give yet (asked of
// the kit's owner): another machine's file, a folder's changes, and the slot
// maps in shared() read entry by entry. Each is one function, named as the
// kit or guard.ts names it, so the swap is one import.

import { Array as Arr, Effect, Option, Record as Rec, Schema } from "effect";
import * as herdr from "herdr";
import type { setShared, shared } from "herdr";
import { causeMessage, fileError } from "@fireflies/kit";
import type { Codec, FileError } from "@fireflies/kit";

/** The folder couldn't be watched (it's gone, or the app refused). */
export class WatchEnded extends Schema.TaggedError<WatchEnded, { readonly brand: unique symbol }>()("WatchEnded", {
  path: Schema.String,
  message: Schema.String,
}) {}

/** The file's text on this machine or on `on`; none when it isn't there. */
export const readTextOn = (path: string, on: string | null): Effect.Effect<Option.Option<string>, FileError> =>
  Effect.map(Effect.tryPromise({ try: () => herdr.readTextFile(path, { on }), catch: fileError(path) }), Option.fromNullOr);

/** Waits for `dir` to change: the paths that did. */
export const watchFolder = (dir: string): Effect.Effect<readonly string[], WatchEnded> =>
  Effect.tryPromise({ try: () => herdr.watchFolder(dir), catch: (cause) => WatchEnded.make({ path: dir, message: causeMessage(cause) }) });

/** A shared() key holding a map by slot, each value of `entry`'s shape. */
export interface SharedMapKey<A, I> {
  readonly name: string;
  readonly entry: Codec<A, I>;
}

export const sharedMapKey = <A, I>(name: string, entry: Codec<A, I>): SharedMapKey<A, I> => ({ name, entry });

const readRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

/** The entries whose values are of the key's shape (the others left out, not the map); empty when it isn't an object. */
export function readSharedMap<A, I>(read: typeof shared, key: SharedMapKey<A, I>): ReadonlyMap<string, A> {
  const decodeEntry = Schema.decodeUnknownOption(key.entry);
  const entries = Option.match(readRecord(read(key.name)), { onNone: () => [], onSome: Rec.toEntries });

  return new Map(Arr.getSomes(Arr.map(entries, ([k, v]) => Option.map(decodeEntry(v), (a): [string, A] => [k, a]))));
}

/** Writes `map` under the key, an object keyed by its keys. */
export function writeSharedMap<A, I>(write: typeof setShared, key: SharedMapKey<A, I>, map: ReadonlyMap<string, A>): void {
  write(key.name, Rec.fromEntries(map));
}
