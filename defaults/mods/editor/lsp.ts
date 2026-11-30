// The language servers herdr runs for the editor (lspStart, lspRequest,
// lspNotify, lspNextMessage, lspRelease) as the editor's own service: what
// it asks of them, typed; a refusal a tagged `LspFailed` with the app's
// words, a question a newer one replaced an `LspCancelled`. The live layer
// is herdr's (each function looked up when called: a test's partial herdr
// still loads this); a test gives its own.

import { Context, Effect, Layer, Schema } from "effect";
import * as herdr from "herdr";
import { causeMessage } from "@fireflies/kit";

/** The server couldn't start, or refused a question: its words. */
export class LspFailed extends Schema.TaggedError<LspFailed, { readonly brand: unique symbol }>()("LspFailed", {
  method: Schema.String,
  message: Schema.String,
}) {}

/** A newer question with the same key took this one's place at the server. */
export class LspCancelled extends Schema.TaggedError<LspCancelled, { readonly brand: unique symbol }>()("LspCancelled", {
  method: Schema.String,
  message: Schema.String,
}) {}

/** A started server: herdr's session for it, and what it says it can do. */
export interface LspStarted {
  readonly id: number;
  readonly capabilities: unknown;
}

/** A message the server sent on its own (diagnostics, progress, its exit). */
export interface LspMessage {
  readonly method: string;
  readonly params: unknown;
}

/** A message's params: a JSON object, as JSON-RPC sends them (a position, a document, a change). */
export type LspParams = Schema.JsonObject;

/** How a server is started: its argv, the workspace root, its settings, how long it runs on unused (s). */
export interface LspSpec {
  readonly argv: readonly string[];
  readonly root: string;
  readonly settings: object | null;
  readonly idle: number;
}

const failed = (method: string) => (cause: unknown): LspFailed | LspCancelled => {
  const message = causeMessage(cause);

  return /cancelled/i.test(message) ? LspCancelled.make({ method, message }) : LspFailed.make({ method, message });
};

const startFailed = (cause: unknown): LspFailed => LspFailed.make({ method: "initialize", message: causeMessage(cause) });

export class Lsp extends Context.Service<Lsp, {
  readonly start: (spec: LspSpec) => Effect.Effect<LspStarted, LspFailed>;
  /** A question; `key`: a newer one with the same key cancels this one at the server. */
  readonly request: (id: number, method: string, params: LspParams, key: string | null) => Effect.Effect<unknown, LspFailed | LspCancelled>;
  readonly notify: (id: number, method: string, params: LspParams) => Effect.Effect<void>;
  /** The server's next message of its own; `LspFailed` once it's gone. */
  readonly next: (id: number) => Effect.Effect<LspMessage, LspFailed>;
  /** This copy lets go of the server (it runs on for its idle time if nothing else holds it). */
  readonly release: (id: number) => Effect.Effect<void>;
}>()("editor/Lsp") {
  /** herdr's servers. */
  static readonly layer = Layer.succeed(Lsp, Lsp.of({
    start: (spec) => Effect.tryPromise({ try: () => herdr.lspStart({ argv: [...spec.argv], root: spec.root, settings: spec.settings, idle: spec.idle }), catch: startFailed }),
    request: (id, method, params, key) => Effect.tryPromise({
      try: () => herdr.lspRequest(id, method, params, key === null || key === "" ? undefined : { key }),
      catch: failed(method),
    }),
    notify: (id, method, params) => Effect.sync(() => { herdr.lspNotify(id, method, params); }),
    next: (id) => Effect.tryPromise({ try: () => herdr.lspNextMessage(id), catch: (cause) => LspFailed.make({ method: "next", message: causeMessage(cause) }) }),
    release: (id) => Effect.sync(() => { herdr.lspRelease(id); }),
  }));
}
