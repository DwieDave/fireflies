// fff's search (the engine behind fff.nvim, herdr's findFiles and grep) as
// the picker's own service: what it asks the app, typed, a refusal (a missing
// folder, home as a whole) a `SearchFailed` with the app's words. The live
// layer is herdr's; a test gives its own.

import { Context, Effect, Layer, Schema } from "effect";
import * as herdr from "herdr";
import { causeMessage } from "@fireflies/kit";
import type { FoundFile, GrepMatch } from "./logic.ts";

/** fff refused the search (a folder that isn't there, home or / as a whole): its words. */
export class SearchFailed extends Schema.TaggedError<SearchFailed, { readonly brand: unique symbol }>()("SearchFailed", {
  root: Schema.String,
  message: Schema.String,
}) {}

/** The files fff found for a query, the most it knows of, and whether its first index is still growing. */
export interface FilesAnswer {
  readonly files: readonly FoundFile[];
  readonly total: number;
  readonly scanning: boolean;
}

/** grep's way of reading the query. */
export type GrepMode = "plain" | "regex" | "fuzzy";

/** The lines grep found, in how many files, whether it stopped early, a regex that didn't compile. */
export interface GrepAnswer {
  readonly matches: readonly GrepMatch[];
  readonly files: number;
  readonly truncated: boolean;
  readonly error: string | null;
  readonly scanning: boolean;
}

const failed = (root: string) => (cause: unknown) => SearchFailed.make({ root, message: causeMessage(cause) });

export class Search extends Context.Service<Search, {
  readonly files: (root: string, query: string, limit: number) => Effect.Effect<FilesAnswer, SearchFailed>;
  readonly grep: (root: string, query: string, limit: number, mode: GrepMode) => Effect.Effect<GrepAnswer, SearchFailed>;
}>()("finder/Search") {
  /** herdr's findFiles and grep (looked up when called: a test's partial herdr still loads this). */
  static readonly layer = Layer.succeed(Search, Search.of({
    files: (root, query, limit) => Effect.tryPromise({
      try: () => Promise.resolve().then(() => herdr.findFiles(root, query, { limit })),
      catch: failed(root),
    }),
    grep: (root, query, limit, mode) => Effect.tryPromise({
      try: () => Promise.resolve().then(() => herdr.grep(root, query, { limit, mode })),
      catch: failed(root),
    }),
  }));
}
