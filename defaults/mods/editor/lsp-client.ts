// The editor pane's language server (main.ts): starting one for a tab's
// language, listening to it (diagnostics, progress), sending changes, asking
// it (requests, go to definition).

import type { EnvNote, ServerCandidate, ServerCaps } from "./logic.ts";
import type { EnvVars, ProjectEnv } from "@fireflies/envrc";
import type EditorPane from "./main.ts";
import { editorPaths, filesOf } from "@fireflies/editor-route";
import { cacheName, keptEnvsIn, lookupIn, projectEnvIn, wrap } from "@fireflies/envrc";
import { basename, changeBetween, dirname, incremental, isJsonObject, readServerCaps, languageId, pickRoot, ROOTS, rootScript, serverCandidates, uri } from "./logic.ts";
import type { Problem, ProgressParams } from "./lsp-replies.ts";
import { busy, diagnostics, firstLocation, LocationsSchema, ProgressParamsSchema, PublishedDiagnosticsSchema, lineNotes, progressWord } from "./lsp-replies.ts";
import type { EditorState as EditorStateT } from "gpui-base";
import type { Context } from "gpui-kit";
import { appHome, panes, shared, theme } from "herdr";
import type { Doc, LspExtra } from "./pane-kit.ts";
import { MOD, paneProps, serverId, serverName } from "./pane-kit.ts";
import { Array as Arr, Clock, Effect, Option, Predicate, Result, Schema, String as Str } from "effect";
import { Exec, redraw } from "@fireflies/kit";
import { Lsp } from "./lsp.ts";
import type { LspCancelled, LspFailed, LspParams } from "./lsp.ts";
import { runtime } from "./fx.ts";
import type { EditorServices } from "./fx.ts";
import type { Codec } from "@fireflies/kit";

export const CHANGE_DELAY = 40; // ms: edits typed together go to the server as one change (and before any question)

/** Reports come by the hundred while a server indexes: one redraw per this long. */
const PROGRESS_REDRAW = "50 millis";

// How long a server runs on once its last editor closes (s): coming back to
// the project within it is instant. Fireflies keeps at most a few unused servers
// (least recently used stop first), so this is a ceiling, not a promise.
export const SERVER_IDLE = 15 * 60;

// The project environments kept on disk (envrc.ts): a second app start runs no nix.
export const envFile = (dir: string): string => `${appHome()}/cache/editor/${cacheName(dir)}`;

/** Those kept environments, on the kit's Files (a failed read loads with direnv, a failed write costs the next start a load). */
export const envCache = keptEnvsIn(envFile);

/** `$/exit`'s params: the server's last lines. */
export const ExitParamsSchema = Schema.Struct({ stderr: Schema.optionalKey(Schema.Array(Schema.Unknown)) });

/** What a server says of its own, per method (one in another shape is heard as nothing). */
const readDiagnostics = Schema.decodeUnknownOption(PublishedDiagnosticsSchema);
const readProgress = Schema.decodeUnknownOption(ProgressParamsSchema);
const readExit = Schema.decodeUnknownOption(ExitParamsSchema);

/** A problem as the code editor underlines it. */
export function editorProblem(p: Problem): Parameters<EditorStateT["set_diagnostics"]>[0][number] {
  const at = { line: p.line, col: p.col, end_line: p.end_line, end_col: p.end_col, severity: p.severity, message: p.message };

  if (p.code !== null && p.source !== null) return { ...at, code: p.code, source: p.source };

  if (p.code !== null) return { ...at, code: p.code };

  if (p.source !== null) return { ...at, source: p.source };

  return at;
}

/** A step of the way to the server's answers, for a look at where the time
 *  goes: a debug line on the runtime's logger. */
export function logStep(ed: EditorPane, what: string, d: Doc | null = ed.cur): void {
  runtime.now(Effect.flatMap(Clock.currentTimeMillis, (now) => Effect.logDebug(`lsp ${basename(d?.path ?? "")} +${now - (d?.openedAt ?? now)}ms ${what}`)));
}

/** Tells server `id` something now (a document opened, changed, saved, closed). */
export const lspNotify = (id: number, method: string, params: LspParams): void => runtime.now(Lsp.use((l) => l.notify(id, method, params)));

/** This pane lets go of server `id`. */
export const lspRelease = (id: number): void => runtime.now(Lsp.use((l) => l.release(id)));

/** Starts (or joins) tab `d`'s language server as it opens, so it is warm
 *  by the time anything is asked: the project's environment from disk when
 *  nothing it depends on changed (envrc.ts), the lookups side by side, then
 *  herdr's session for this server and workspace (one per project: every
 *  tab and editor of it shares it). `fresh`: the kept environment's server
 *  is gone (garbage-collected): load it anew. A run of the pane (keyed by the
 *  tab: a newer start for it takes over). */
export function startServer(ed: EditorPane, _cx: Context | null, fresh = false, d: Doc = ed.shown()): void {
  ed.fx?.run(startServerFx(ed, fresh, d), { key: `server-${docKey(d)}` });
}

/** The tab's own number, for the keys of its runs. */
const keys = new WeakMap<Doc, number>();
let nextKey = 0;

export function docKey(d: Doc): number {
  const known = keys.get(d);

  if (known !== undefined) return known;

  nextKey += 1;
  keys.set(d, nextKey);

  return nextKey;
}

const startServerFx = (ed: EditorPane, fresh: boolean, d: Doc): Effect.Effect<void, never, EditorServices> => Effect.gen(function* () {
  const settled = Effect.andThen(Effect.sync(() => {
    if (d === ed.cur && ed.acx !== null) ed.cardState(ed.acx);
  }), redraw);

  if (ed.on !== null && ed.on !== "") {
    d.server = { status: "none", why: "remote" };

    return;
  }

  const candidates = serverCandidates(d.lang, d.opts);

  if (candidates.length === 0) {
    d.server = { status: "none", why: d.opts.server === false ? "off" : "unknown" };

    return;
  }

  const names = Arr.map(candidates, (c) => basename(c.argv[0] ?? ""));
  const dir = dirname(d.path);

  // The workspace's own environment first (envrc.ts): its .envrc, through direnv.
  logStep(ed, "start", d);

  const env = yield* projectEnvIn(dir, {
    cache: envCache,
    fresh,
    loading: (at) => {
      d.server = { status: "env", envrc: at, names };
      logStep(ed, "environment: loading with direnv", d);
      ed.acx?.notify();
    },
  });

  if (d.gone) return;

  logStep(ed, `environment: ${env.kind}${env.kind === "ready" && env.cached ? " (kept on disk; refreshing behind)" : ""}`, d);

  const inEnv = env.kind === "ready" ? env.env : null;
  const [paths, r] = yield* lookups(candidates, d.lang, dir, inEnv);

  if (d.gone) return;

  const at = Option.getOrElse(Arr.findFirstIndex(paths, Option.isSome), () => -1);
  const pick = at >= 0 ? candidates[at] : undefined;
  const path = Option.getOrNull(paths[at] ?? Option.none());

  if (pick === undefined && env.kind === "ready" && env.cached && !fresh) return yield* startServerFx(ed, true, d);

  // Not there: why, for the bar and the hover card (logic.ts serverNote).
  const envNote = envNoteOf(env);

  if (pick === undefined || path === null) {
    d.server = { status: "none", why: "missing", names, ...envNote };

    return yield* settled;
  }

  logStep(ed, `lookup: ${path}`, d);

  const root = pickRoot(d.lang, Option.getOrNull(r), dir);
  const argv = wrap(pick.argv, path, inEnv);
  const name = basename(pick.argv[0] ?? "");

  d.server = { status: "starting", argv, root, name, ...envNote };
  yield* redraw;
  logStep(ed, "lspStart", d);

  // The settings go out as the server's own (an object; another JSON value isn't sent).
  const settingsOut = isJsonObject(pick.settings) ? pick.settings : null;
  const lsp = yield* Lsp;
  const started = yield* Effect.result(lsp.start({ argv, root, settings: settingsOut, idle: SERVER_IDLE }));

  if (Result.isFailure(started)) {
    d.server = { status: "exited", name, note: started.failure.message, ...envNote };

    return yield* settled;
  }

  const id = started.success.id;

  if (d.gone) {
    // Closed while it started: let go unless another tab holds it.
    if (!Arr.some(ed.allDocs(), (x) => serverId(x.server) === id)) yield* lsp.release(id);

    return;
  }

  yield* serverReady(ed, d, { argv, root, name, id, caps: Option.getOrElse(readServerCaps(started.success.capabilities), () => ({})) }, envNote);
  yield* settled;
});

/** Every candidate's path and the rootScript's output at once: each is a process. A lookup that
 *  couldn't run finds nothing; a root script that couldn't, the file's folder. */
const lookups = (candidates: readonly ServerCandidate[], lang: string, dir: string, inEnv: EnvVars | null) => {
  const markers = ROOTS.get(lang)?.markers ?? [];

  const found = Effect.all(Arr.map(candidates, (c) => {
    const program = c.argv[0] ?? "";

    return Str.startsWith("/")(program) ? Effect.succeedSome(program) : lookupIn(program, inEnv);
  }), { concurrency: "unbounded" });

  const root = Effect.map(Effect.option(Exec.use((e) => e.run("sh", ["-c", rootScript(markers), "root", dir]))), Option.map((x) => x.stdout));

  return Effect.all([found, root], { concurrency: "unbounded" });
};

/** What the bar and the card say of the project's environment when there's no server (logic.ts serverNote). */
function envNoteOf(env: ProjectEnv): EnvNote {
  switch (env.kind) {
    case "none":
      return {};
    case "blocked":
      return { envrc: env.dir, envKind: env.kind, envNote: null, denied: env.denied };
    case "failed":
      return { envrc: env.dir, envKind: env.kind, envNote: env.note, denied: false };
    default:
      return { envrc: env.dir, envKind: env.kind, envNote: null, denied: false };
  }
}

/** A started server, ready for tab `d`: its work shared with the tabs on it, the document opened, listened to. */
const serverReady = (ed: EditorPane, d: Doc, s: { readonly argv: readonly string[]; readonly root: string; readonly name: string; readonly id: number; readonly caps: ServerCaps }, envNote: EnvNote) => Effect.gen(function* () {
  const { argv, root, name, id, caps } = s;

  d.server = { status: "ready", argv, root, name, id, caps, ...envNote };
  logStep(ed, "initialized", d);

  // The server's work is the server's: tabs sharing it share what's under way.
  const sibling = Option.getOrUndefined(Arr.findFirst(ed.allDocs(), (x) => x !== d && serverId(x.server) === id));

  if (sibling !== undefined) {
    d.progress = sibling.progress;
    d.lastWork = sibling.lastWork;
  } else {
    d.progress.clear();
    d.lastWork = yield* Clock.currentTimeMillis;
  }

  d.version = 1;
  d.sent = d.editor.value();
  yield* Lsp.use((l) => l.notify(id, "textDocument/didOpen", { textDocument: { uri: uri(d.path), languageId: languageId(d.lang, d.path), version: d.version, text: d.sent } }));
  listen(ed, id);
});

/** The server's messages, once per server however many tabs use it
 *  (herdr keeps one queue per copy): diagnostics go to the tab of their
 *  file, work and an exit to every tab on it. A run of the pane, ended when
 *  no tab is on the server any more, the server's gone, or the pane closes. */
export function listen(ed: EditorPane, id: number, _cx: Context | null = null): void {
  if (ed.listening.has(id)) return;

  ed.listening.add(id);

  const on = (): Doc[] => Arr.filter(ed.allDocs(), (d) => serverId(d.server) === id);
  const stop = Effect.sync(() => { ed.listening.delete(id); });

  const heard = (m: { readonly method: string; readonly params: unknown }): Effect.Effect<boolean, never, EditorServices> => Effect.gen(function* () {
    if (!ed.listening.has(id) || on().length === 0) return false;

    if (m.method === "textDocument/publishDiagnostics") {
      const decoded = readDiagnostics(m.params);

      if (Option.isNone(decoded)) return true;

      const params = decoded.value;
      const d = Option.getOrUndefined(Arr.findFirst(on(), (x) => uri(x.path) === params.uri));

      if (d !== undefined) {
        // Each diagnostic as LSP has it (listOf left out one in another shape).
        ed.setProblems(diagnostics(params.diagnostics), d);
        yield* redraw;
      }

      return true;
    }

    if (m.method === "$/progress") {
      Option.map(readProgress(m.params), (p) => onProgress(ed, p, null, id));

      return true;
    }

    if (m.method !== "$/exit") return true;

    const stderr = Option.match(readExit(m.params), { onNone: () => [], onSome: (p) => p.stderr ?? [] });
    const lastLine = stderr.at(-1);
    const note = Predicate.isString(lastLine) ? lastLine : "it stopped";

    for (const d of on()) {
      const s = d.server;

      d.server = { status: "exited", name: s !== null && "name" in s ? s.name : "server", note };
      d.progress.clear();
    }

    if (ed.acx !== null) ed.cardState(ed.acx);

    return false;
  });

  const loop: Effect.Effect<void, never, EditorServices> = Effect.flatMap(Effect.result(Lsp.use((l) => l.next(id))), (m) =>
    Result.isFailure(m) ? Effect.void : Effect.flatMap(heard(m.success), (more) => (more ? loop : Effect.void)));

  ed.fx?.run(Effect.ensuring(loop, stop), { key: `listen-${id}` });
}

/** The server's work under way, for the bar ("indexing 120/340") and a
 *  waiting card, which asks again once the work answers wait on is done.
 *  `id`: the server (default: the shown tab's). */
export function onProgress(ed: EditorPane, params: ProgressParams, _cx: Context | null, id: number | null = serverId(ed.cur?.server)): void {
  const docs = Arr.filter(ed.allDocs(), (d) => serverId(d.server) === id);
  const d0 = Option.getOrUndefined(Arr.findFirst(docs, (d) => d === ed.cur)) ?? docs[0] ?? ed.cur;

  if (d0 === null) return;

  const progress = d0.progress;
  const token = String(params.token);
  const v = params.value;
  const wasBusy = busy(progress);

  if (!/\b(cargo check|check|clippy|flycheck)\b/i.test(v.title ?? progress.get(token)?.title ?? "")) {
    const now = runtime.now(Clock.currentTimeMillis);

    for (const d of docs.length > 0 ? docs : [d0]) d.lastWork = now;
  }

  if (v.kind === "begin") {
    progress.set(token, v.percentage === undefined ? { title: v.title ?? "", message: v.message ?? "" } : { title: v.title ?? "", message: v.message ?? "", percentage: v.percentage });
    logStep(ed, `begin ${v.title ?? ""}`, d0);
  } else if (v.kind === "report") {
    const work = progress.get(token);

    if (work === undefined) return;

    if (v.message !== undefined) work.message = v.message;

    if (v.percentage !== undefined) work.percentage = v.percentage;
  } else {
    logStep(ed, `end ${progress.get(token)?.title ?? token}`, d0);
    progress.delete(token);
  }

  if (v.kind === "end" && !busy(progress)) {
    for (const d of docs.length > 0 ? docs : [d0]) d.hovers.clear();

    if (wasBusy && d0 === ed.cur && ed.acx !== null) ed.cardState(ed.acx);
  }

  // Reports come by the hundred while it indexes: one redraw per frame or so (when the run ends).
  if (ed.redrawSoon) return;

  ed.redrawSoon = true;
  ed.fx?.run(Effect.andThen(Effect.sleep(PROGRESS_REDRAW), Effect.sync(() => { ed.redrawSoon = false; })));
}

export function setProblems(ed: EditorPane, list: Problem[], d: Doc = ed.shown()): void {
  d.problems = list;

  const t = theme();
  const colors = { error: t.ansi1, warning: t.ansi3, info: t.ansi4, hint: t.dim };

  d.editor.set_diagnostics(Arr.map(list, (p) => editorProblem(p)));
  d.editor.set_line_notes(Arr.map(lineNotes(list, colors), (n) => ({ ...n, color: n.color + "bb" })));
}

/** Tells the server about an edit: what changed since it last heard, as one
 *  ranged change (the whole text for servers that want it, or when another
 *  editor has the file open too: their buffers differ), a moment after the
 *  typing, or at once (`now`; before every question). */
export function didChange(ed: EditorPane, _cx: Context | null, now: boolean, d: Doc = ed.shown()): void {
  if (serverId(d.server) === null) return;

  if (now) return flush(ed, d);

  if (d.flushDue) return;

  d.flushDue = true;
  ed.fx?.run(Effect.andThen(Effect.sleep(`${CHANGE_DELAY} millis`), Effect.sync(() => flush(ed, d))), { redraw: false });
}

export function flush(ed: EditorPane, d: Doc = ed.shown()): void {
  d.flushDue = false;

  const s = d.server;

  if (s?.status !== "ready") return;

  const text = d.editor.value();

  if (text === d.sent) return;

  // Another editor pane holding the file (any of its tabs): their buffers differ.
  const paths = editorPaths(shared);
  const alone = !Arr.some(panes(), (p) => p.mod === MOD && paneProps(p).slot !== ed.slot && filesOf(p, paths).includes(d.path));
  const change = (d.sent !== null && alone && incremental(s.caps) ? changeBetween(d.sent, text) : null) ?? { text };

  d.sent = text;
  d.version += 1;
  lspNotify(s.id, "textDocument/didChange", { textDocument: { uri: uri(d.path), version: d.version }, contentChanges: [change] });
}

/** A question about a place (the caret by default). `key`: a newer question
 *  with the same key cancels this one at the server (herdr's lspRequest).
 *  None without a server, or for an answer in another shape. */
export const request = <T, I>(ed: EditorPane, method: string, schema: Codec<T, I>, extra: LspExtra = {}, line: number | null = null, col: number | null = null, key: string | null = null): Effect.Effect<T | null, LspFailed | LspCancelled, Lsp> => Effect.suspend(() => {
  const id = serverId(ed.server);

  if (id === null) return Effect.succeed(null);

  flush(ed);

  const at = line === null ? ed.editor.cursor() : { line, col: col ?? 0 };
  const params = { textDocument: { uri: uri(ed.path) }, position: { line: at.line, character: at.col }, ...extra };

  const read = Schema.decodeUnknownOption(schema);

  return Effect.map(Lsp.use((l) => l.request(id, method, params, key)), (answer) => Option.getOrNull(read(answer)));
});

/** Go to the definition (cmd-k d, cmd+click): a run of the pane. */
export function definition(ed: EditorPane, _cx: Context | null = null): void {
  ed.fx?.run(definitionNow(ed), { key: "definition" });
}

export const definitionNow = (ed: EditorPane): Effect.Effect<void, never, EditorServices> => Effect.gen(function* () {
  const loc = yield* request(ed, "textDocument/definition", LocationsSchema, {}, null, null, "definition").pipe(
    Effect.map(firstLocation),
    Effect.catchTags({
      // A newer question took its place: that one answers.
      LspCancelled: () => Effect.succeed(null),
      LspFailed: (e) => Effect.sync(() => {
        ed.say(e.message, true);

        return null;
      }),
    }),
  );

  if (loc === null) {
    // Still loading the workspace: say so, rather than "not found".
    const work = busy(ed.progress) ? progressWord(ed.progress) : null;

    if (work !== null && work !== "") ed.say(`${serverName(ed.server) ?? "the server"} is busy: ${work}`);
    else if (serverId(ed.server) !== null) ed.say("no definition found");
    else ed.say(noteShort(ed));

    return;
  }

  const cx = ed.acx;

  if (cx === null) return;

  ed.closeCard(cx);

  // Another file: a tab of this editor (the one showing it, if open).
  if (loc.path === ed.path) ed.goto(loc.line, loc.col, cx);
  else ed.openFile(loc.path, cx, { line: loc.line + 1, col: loc.col + 1 });
});

/** What the bar says when there's no server. */
const noteShort = (ed: EditorPane): string => {
  const short = ed.serverNote()?.short ?? "";

  return short === "" ? "no language server" : short;
};
