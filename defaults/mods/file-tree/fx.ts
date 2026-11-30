// The files pane's runtime (docs/effect-mods.md): the app's services, built
// once; each copy attaches in its init and runs its reads, file operations,
// watch, timers and command loop through it, and `close()` interrupts them
// all. The app calls the kit has no service for (the folder watch, the file
// index, whether Databases is installed) are `TreeApp`, wrapped here at the
// edge; a test gives the pane its own (useServices).

import { Clock, Context, Effect, Layer, Random } from "effect";
import * as herdr from "herdr";
import { fileError, modRuntime } from "@fireflies/kit";
import type { Commands, Exec, FileError, Files, ModRuntime, Shared, ViewFx, ViewServices, Workspace } from "@fireflies/kit";
import { Live, toast } from "@fireflies/kit/live";
import { hasDatabases } from "@fireflies/viewer";
import type { AsyncContext } from "gpui-kit";

/** What the app's file index answers: the files matching a query, and whether it is still indexing. */
export type Found = Awaited<ReturnType<typeof herdr.findFiles>>;

/** The app's calls the kit has no service for. */
export class TreeApp extends Context.Service<TreeApp, {
  /** The paths that changed under `root`, the next time some do (interrupted: no longer waited for). */
  readonly changed: (root: string) => Effect.Effect<readonly string[], FileError>;
  /** The app's file index under `root` (fff): up to `limit` files matching `query`. */
  readonly find: (root: string, query: string, limit: number) => Effect.Effect<Found, FileError>;
  /** Whether the Databases mod is installed (a database file's menu offers it). */
  readonly databases: Effect.Effect<boolean>;
}>()("file-tree/fx/TreeApp") {}

/** The app's watch, index and mods, over `herdr`. */
export const TreeAppLive = Layer.succeed(TreeApp, TreeApp.of({
  changed: (root) => Effect.tryPromise({ try: () => herdr.watchFolder(root), catch: fileError(root) }),
  find: (root, query, limit) => Effect.tryPromise({ try: () => herdr.findFiles(root, query, { limit }), catch: fileError(root) }),
  // hasDatabases answers false for any failure of its own; one of the promise itself is a no too.
  databases: Effect.tryPromise({ try: hasDatabases, catch: fileError("mods/databases/mod.json") }).pipe(Effect.orElseSucceed(() => false)),
}));

/** What this mod's effects use of the app. */
export type FilesApp = Exec | Files | Shared | Commands | Workspace | TreeApp;

/** What its effects may use: the app's services and the copy's own (redraw). */
export type FilesServices = FilesApp | ViewServices;

/** A copy's handle on the runtime. */
export type FilesFx = ViewFx<FilesApp>;

/** The app's services. */
export const FilesLive: Layer.Layer<FilesApp> = Layer.merge(Live, TreeAppLive);

let current: ModRuntime<FilesApp> = modRuntime(FilesLive);

/** Copies attached from now on run on `layer`'s services (a test's: the kit's test layers). */
export function useServices(layer: Layer.Layer<FilesApp>): void {
  current = modRuntime(layer);
}

/** Attaches a copy (its init): its failures as a toast titled Files. */
export const attach = (cx: AsyncContext): FilesFx => current.attach(cx, toast("Files"));

/** The time now (ms), for a render or a handler. */
export const nowMs = (): number => current.now(Clock.currentTimeMillis);

/** A new pane's slot: the time and a random part, base 36. */
export const newSlot = (): string => current.now(Effect.map(Random.nextIntBetween(0, 36 ** 4), (n) => `${nowMs().toString(36)}${n.toString(36)}`));
