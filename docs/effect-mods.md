# The mods on Effect

Developer's words:

> Effectify the mods with some cleanly abstracted helpers using the latest
> Effect stack, enable all Effect lsp/tsgo diagnostics preferably through
> oxlint, enable the effect rules from dillonmulroy antislop

> The last item is an Effect v4 Refactor of all Typescript mods. But this
> needs developing common tools to e.g. run effects, common abstracted
> context services to make a clean codebase. Everything that needs
> decoding/parsing should run through Schema. Everything HTTP should use
> Effects client with sane retry rules etc. The goal is not only a
> mechanical refactor but improving the code, finding weaknesses and
> improving on them using a more typesafe solution that allows us to have
> common patterns too.

This page is the foundation (how Effect reaches a mod, the kit, the lint),
the pilot (the usage mod, converted), and the plan for the rest. A firefly
converting a mod reads all of it; docs/mods-typescript.md stays the bar
every line meets.

## How Effect reaches a mod

A mod is `.ts` run with its types blanked out, in the window's one QuickJS
runtime (gpui-shell; 256 MB heap for every mod together, 50 ms per render,
5 s to evaluate a module). A mod may import only its own folder. So a
library reaches it one of three ways, measured with effect@4.1.4 (`effect`
and `effect/http`, 1.1 MB minified, 338 KB gzipped), in the real engine
(a cargo test, debug build, the machine under load: absolute times are
high, the ratios hold):

| how | heap | load | |
|---|---|---|---|
| a copy in every mod (a shared copy, like guard.ts) | +12 MB per mod | 0.4–0.6 s per mod | 20 mods: 240 MB of the 256 MB |
| a git dependency per mod (gpui-shell's manifest `dependencies`) | the same per mod | the same, plus a network fetch | |
| **library modules: served by name, evaluated once per window** | +13.3 MB once, +29 KB per further mod | 0.4 s for the first, 5–10 ms for each after | |

A render reading through the runtime (`runtime.now(effect)`) costs under
5 µs a call.

Effect did not load in the engine at all before: it builds a `TextEncoder`
at module load (Random.ts, HttpBody.ts) and the engine had none. Missing
still, and met by the kit: `setTimeout` (the kit's clock runs on
`cx.timer`), `Intl` (Effect's `DateTime` can't name the local zone: the
kit's `localTime`), `AbortController` (Effect makes one only for a
`tryPromise` whose `try` takes the signal: don't take it).

### The core changes (Developer's review)

Two, in vendor/gpui-kit, and their wiring in src/:

1. **UTF-8 `TextEncoder` and `TextDecoder`** as engine globals
   (vendor/gpui-kit/crates/shell/src/engine/quickjs/standard/encoding.rs,
   JavaScript over the engine's Buffer; another encoding throws a
   RangeError). Typed in typings.rs; `crypto` is declared a `var` there now,
   as lib.dom has it, so `globalThis.crypto` types.
2. **Library modules** (vendor/gpui-kit/crates/shell/src/library_modules.rs,
   and `LibraryModules` in the engine's loader chain, after the host
   modules, before the mod's own files): files the host registers under
   virtual paths, imported by a bare name (`effect` is `effect/index.js`,
   `@fireflies/kit/live` is `@fireflies/kit/live.ts`), their relative
   imports kept inside their own library, `.ts` stripped as a mod's are.
   build.rs embeds `defaults/lib`; `mods::install_policy` registers it
   (`mods::export_libraries`). A folder under defaults/lib is its import
   name.

The three questions (AGENTS.md):

1. *Does the app itself act on it?* No: the app only serves the files.
2. *Can only the app see it?* No.
3. *Can mods not do it correctly, even with care?* Yes, measured: a mod can
   only carry its own copy, and a copy per mod costs 12 MB of the shared
   256 MB heap and half a second of load each (the table above). And
   without TextEncoder the library doesn't load whatever a mod does.

The alternatives: a copy per mod (above); git `dependencies` (the same cost,
and a fetch); an import map in the resolver pointing at a shared folder on
disk (the same as library modules but the files could drift from the
binary); a build step bundling each mod (no shared instance, and mods stop
being "the .ts you read is what runs"). Library modules also end shared
copies (below).

Optional mods in their own repositories (fireflies-k8s) import the same
names; their type check finds `effect` in their own `node_modules` (the
version Fireflies ships: `effect@4.1.4` in its devDependencies) and the kit
through the types the editor setup provides.

## The kit: @fireflies/kit

`defaults/lib/@fireflies/kit` (a bun workspace in the repo, so tsc, oxlint
and bun find it in `node_modules/@fireflies/kit`; the app serves it by
name). Three entries:

- `@fireflies/kit`: services, schema helpers, the runtime, HTTP, errors.
  Imports nothing from the app at run time: a test loads it as it is.
- `@fireflies/kit/live`: the services over `herdr` (`Live`), `toast(title)`.
- `@fireflies/kit/testing`: in-memory test layers.

| file | what |
|---|---|
| `errors.ts` | `ExecError`, `ExitError`, `FileError`, `StaleFile`, `DecodeError`, `HeaderScriptExit`, `CurlFailed`: branded `Schema.TaggedError`s with a `message`; `lastLine`, `causeMessage` |
| `schema.ts` | `decode(schema, what)`, `decodeJson`, `decodeJsonOption`, `encodeJson`; `listOf(item)`, `mapOf(entry)`; `sharedKey(name, schema)`, `readShared`, `readSharedOption`, `writeShared` (render-side, over herdr's `shared`) |
| `services.ts` | `Exec` (+ `execOk`, `execJson`), `Hc` (+ `hcOk`, `hcJson`), `Files` (`read`, `write`, `list`, `watch`), `Shared` (+ `sharedOr`), `Commands`, `Workspace` (+ `agents`, `focused`; `here` / `hereOf`), `Notify` |
| `runtime.ts` | `modRuntime(layer)` (its effects' logs in the app's log: `appLogger` / `AppLog`, each level through the engine's console to `tracing`, `Effect.logDebug` shown with `HERDR_APP_LOG=gpui_shell::script=debug`), `ViewFx` (`run`, `now`, `close`, `running`), `Redraw` / `redraw`, `hostClock`, `describe`, `localTime`, `localStamp` |
| `http.ts` | `fetchClient(fetch)`, `curlClient(run, { headersFrom, seconds })`, `policy({ timeout, retries, base, longest, statuses })`, `retryAfter` |
| `live.ts` | `ExecLive`, `HcLive`, `FilesLive`, `SharedLive`, `CommandsLive`, `WorkspaceLive`, `NotifyLive`, `HttpLive`, `Live`, `toast` |
| `testing.ts` | `execTest(handler)`, `hcTest(handler)`, `sharedTest()`, `filesTest(files, folders)`, `workspaceTest(look)`, `commandsTest(queue)`, `notifyTest()`, `httpTest(answer)` |
| `engine-globals.d.ts` | the web types Effect's declarations name (types only; the engine has none of them) |

### Running effects from a view

One runtime per mod, built once; each copy attaches in `init`. Before (the
usage pane):

```ts
override init(_props: Props | undefined, cx: AsyncContext) {
  cx.spawn(async (cx) => {
    for (;;) {
      const c = String(await nextCommand()).replace(/^usage\./, "");
      if (c === "refresh") this.read(cx, "force");
      // …
      cx.notify();
    }
  });
  cx.spawn(async (cx) => { await cx.sleep(FIRST); await refreshUsage("open"); cx.notify(); });
  cx.timer.every(TICK, (cx) => { this.read(cx); cx.notify(); });
}
```

After:

```ts
const runtime = modRuntime(Layer.provideMerge(UsageEndpoint.layer, Live));

override init(_props: Props | undefined, cx: AsyncContext) {
  const fx = runtime.attach(cx, toast("Usage"));
  this.fx = fx;
  fx.run(Effect.forever(Commands.use((x) => x.next).pipe(
    Effect.tap((c) => Effect.sync(() => this.command(Str.replace(/^usage\./, "")(c), handle))),
    Effect.andThen(redraw),
  )));
  fx.run(Effect.andThen(Effect.sleep(FIRST), refreshUsage("open")).pipe(
    Effect.andThen(Effect.forever(Effect.sleep(TICK).pipe(Effect.andThen(refreshUsage("tick")), Effect.andThen(redraw)))),
  ));
}

override close() { return this.fx?.close(); }   // every fiber, its timers with it

read(why: Why | boolean = "tick") { this.fx?.run(refreshUsage(why), { key: "read" }); }  // latest wins
```

- `runtime.attach(cx, report)` keeps `init`'s `AsyncContext` (gpui-kit's
  context made to be held: valid across awaits, refusing once the copy is
  closed or reloaded), never a callback's `cx`.
- Every effect it runs gets the copy's clock (`hostClock`: `Effect.sleep`,
  `Schedule.spaced`, timeouts on `cx.timer.after(ms, …, { owner: null })`,
  cancelled when the fiber is interrupted) and its `Redraw`.
- `fx.run(effect, { key })`: a run under a key interrupts the one before
  (search as you type, a refresh pressed twice). Failures (not
  interruptions) go to `report` as one line; the copy redraws when a run
  ends (`{ redraw: false }` to skip).
- `fx.close()` from `View.close` interrupts everything, within its 250 ms.
- A render reads with `runtime.now(effect)` (sync; no copy needed, so a
  helper class that isn't a View reads too). One clock read per render
  (`this.now = runtime.now(Clock.currentTimeMillis)`) so every countdown
  agrees.
- A part of a mod that isn't a View (nocturne's `UsageSection`) attaches
  with the `AsyncContext` its owner's `init` gives it.

### Services instead of `herdr`, test layers instead of mocks

Code asks for what it touches (`yield* Exec`, `Shared.use((s) => s.get(KEY))`),
and its type lists it (`Effect<Reading, never, Exec | Shared | UsageEndpoint>`).
Before, limits.ts carried a hand-made seam (`setHost({ exec, shared, … })`)
and its tests replaced the `herdr` module (`mock.module`, which anti-slop's
no-module-mocking rejects, the reason scripts/ is outside the lint); a
second "app" was a second module instance (`import("…/limits.ts?app=b")`).
After:

```ts
const shared = sharedTest();
const exec = execTest(async (command, args) => /* a real spawn, or a fake machine */);
const layer = Layer.provideMerge(UsageEndpoint.layer, Layer.mergeAll(exec.layer, shared.layer, workspaceTest().layer));
await Effect.runPromise(Effect.provide(refreshUsage("force"), layer));
expect(shared.store.get("usage.note")).toMatchObject({ state: "off" });
```

A second app is a second `sharedTest()` over the same machine. A mod's own
service (the usage endpoints) is a `Context.Service` with a static `layer`,
and its test gives a fake (usage-poll's `UsageEndpoint` over `httpTest`).
View tests that draw still stand in for `gpui-kit`; `@fireflies/kit/live`
imports `herdr` as a namespace and looks each function up when called, so a
test's partial `herdr` stand-in still loads a converted mod.

### Schema for everything decoded

Before (guard.ts):

```ts
const isWindow = object({ used: isNumber, resets: nullable(isNumber), length: nullable(isNumber) });
export type UsageWindow = Guarded<typeof isWindow>;
const d = parseJson(body, isClaudeAnswer);          // undefined: "wasn't in a shape" and nothing more
```

After:

```ts
const UsageWindowSchema = Schema.Struct({ used: Schema.Finite, resets: Schema.NullOr(Schema.Finite), length: Schema.NullOr(Schema.Finite) });
export type UsageWindow = typeof UsageWindowSchema.Type;
const maybe = <A, I>(s: Schema.Codec<A, I>) => Schema.optionalKey(Schema.NullOr(s));   // left out or null
HttpClientResponse.schemaBodyJson(ClaudeAnswer)(response)  // a SchemaError saying where it differed
```

| guard.ts | Schema |
|---|---|
| `object(required, optional)` | `Schema.Struct({ …, k: Schema.optionalKey(x) })` |
| `nullable(g)` | `Schema.NullOr(x)` |
| `maybe(g)` (left out, null or undefined) | `Schema.optionalKey(Schema.NullOr(x))` |
| `literal("a", "b")` | `Schema.Literals(["a", "b"])` |
| `arrayOf(g)` | `Schema.Array(x)` |
| `isNumber` (finite) | `Schema.Finite` (not `Schema.Number`: the lint refuses NaN-accepting numbers) |
| `oneOf(a, b)` | `Schema.Union([a, b])` (first match wins: a member with more fields first) |
| `parseJson(text, g)` | `decodeJson(schema, what)` (an Effect), `decodeJsonOption(schema)` (a render) |
| `sharedKey(name, g)` / `readShared` | `sharedKey(name, schema)` / `readShared`, or `Shared.get(key)` in an effect |
| `sharedListKey(name, g)` / `readSharedList` | `sharedKey(name, listOf(x))` / `readShared(shared, key, [])` |
| `sharedMapKey(name, g)` / `readSharedMap` / `writeSharedMap` | `sharedKey(name, mapOf(x))` / `readShared(shared, key, new Map())` / `writeShared` |
| `parseJsonMap(text, g)` | `decodeJsonOption(mapOf(x))(text)` |

A `Schema.Struct` keeps only its fields (others are dropped, where a guard
kept the object as it was): a value written back whole must carry every
field its schema names. A key's value encodes through its schema on write.

**Lists and maps other mods write to** (pinned panes, a folder's last
state, slots' titles): `listOf(item)` and `mapOf(entry)` are schemas that
read such a value entry by entry, leaving out an entry of another shape
instead of the whole value. `mapOf` reads an object keyed by data as a
`ReadonlyMap` and writes it as an object again. Being schemas, they work
wherever one does: a plain `sharedKey`, `Shared.get` in an effect,
`decodeJson` for a file. A value that isn't a list or an object at all, or
an entry its own schema can't encode on write, fails as any schema does.

### The app beyond programs and files

- **The core**: `Hc` runs the one in use, `hc` or `ffc` (herdr's `hc(args)`: the app finds the
  binary, which isn't on every PATH), its own service so an effect's type
  says it talks to the core. `hcOk(args)` asks exit 0 (an `ExitError`
  names the subcommand: `hc read`, `ffc read`; `hcName(hc, args)` for a
  message of your own), `hcJson(schema, what)(args)` decodes
  (pass `--json`). Tests: `hcTest((args) => result)`, `calls` records each
  (`hcTest(handler, "ffc")`: on fireflies-core).
- **Folders**: `Files.list(dir)`, a folder's names sorted, `Option.none()`
  when it isn't there, a `FileError` for a file or a path the mod may not
  read (the engine's fs/promises behind it, so a mod imports no node
  builtin). `filesTest(files, folders)` answers from its paths.
- **Another machine's files**: `Files.read(path, { on })` reads a file on
  a space's `machine` (`null` or left out: this one). Writes, lists and
  watches stay on this machine (the app does no other). In a test:
  `filesTest(files, folders, { machines: new Map([["box", new Map([[path, text]])]]) })`.
- **A folder's changes**: `Files.watch(dir)`, a `Stream` of batches of
  absolute paths (herdr's `watchFolder`, called again for each next batch);
  a batch holding `dir` itself means "read everything again". Run it with
  `fx.run(Stream.runForEach(files.watch(dir), …))`: closing the copy ends
  it. A `FileError` when the folder can't be watched (Linux, a tree too
  big): fall back to a timer. In a test: `changed(dir, paths)` from
  `filesTest` hands it one batch; `{ unwatchable: new Set([dir]) }` makes
  it fail; a folder nobody changes stays still.
- **What has the keyboard**: `Workspace.focused` (none before the window
  has a space) and `Workspace.agents`, each in `workspaceTest(look)`.
- **The folder for a pane opened without one** (`mod.open`, `pane.split
  {mod}`): `here` (an effect over `Workspace`) and `hereOf({ spaces, panes,
  focused })` (a render) give `{ folder: Option<string>, on }` by one rule:
  the shown space's own folder (one chosen for it), else the focused
  terminal's, else a terminal's in the shown tab, else the space's folder.
  scripts/here.ts was its first copy; scripts, finder, file-tree, git,
  github and databases use this one.
- **Local dates**: `localTime(ms)` gives year, month (1 to 12), day, hours,
  minutes, seconds, weekday and the zone's offset; `localStamp(ms, {
  seconds, zone })` prints "2026-11-16 14:05" (`… 14:05:09 +0100`). The
  engine has no `Intl`, so no mod prints with `Date` itself.

### HTTP

`HttpClient` from `effect/http`, over either transport, wrapped in `policy`:

- `fetchClient(fetch)` (`Live`'s `HttpLive`): the engine's fetch. It gives no
  response headers (so no Retry-After), one fixed timeout and no
  cancellation; a candidate for a core change when a mod needs them.
- `curlClient(exec.run, { headersFrom, seconds })`: curl through `Exec`, for
  a request whose secret a shell reads (a login in the keychain): the
  fragment's header lines go to curl's stdin, never an argument and never
  the mod's memory. Status, Retry-After and Content-Type come back; a
  header script that exits non-zero sends nothing (`HeaderScriptExit`).
- `policy({ timeout, retries, base, longest, statuses })`: non-2xx fails
  (`StatusCodeError`, the response attached); each attempt gets `timeout`;
  only idempotent requests (GET, HEAD, OPTIONS, PUT, DELETE) retry, on a
  transport error or 408/429/500/502/503/504, `base` doubled with jitter,
  never sooner than Retry-After; a Retry-After over `longest` (30 s) isn't
  waited for (the caller's own back-off is the place); a POST or PATCH never
  retries (it may have landed). Leave 429 out of `statuses` where the caller
  keeps a back-off between reads (usage does).

### Errors

Tagged, branded, with a message: `yield* ExitError.make({ … })`, handled by
tag (`Effect.catchTags({ HttpClientError: …, SchemaError: …, ExecError: … })`),
reported by `fx.run` as their message. No `catch(() => null)`: a failure
that should become a value says which (`Effect.orElseSucceed(() => null)`
next to its reason), one that should be shown becomes the mod's note.

## The lint

`just lint` runs two passes (and `cargo test` the same, tests/mods_typescript.rs):

1. `oxlint` with anti-slop (oxlint.config.ts) on defaults/mods, frame and lib,
   as before.
2. **The Effect pass**: `effect-tsgo oxlint --type-aware -c
   oxlint.effect.config.ts` on the justfile's `effect_sources` (the kit, and
   each mod converted to it; a converted mod joins the list in its
   conversion's commit):
   - every one of @effect/tsgo's 149 language-service diagnostics as an
     Oxlint type-aware rule, an error each. The config reads the list from
     the installed package's schema, so an update brings new rules in on.
     `effect-tsgo` runs Oxlint with its patched binding (and
     oxlint-tsgolint) without touching node_modules. Through Oxlint, as
     Developer preferred: it runs in the lint everyone already runs, and the
     type check stays plain tsc.
   - anti-slop's five Effect rules (tools/oxlint/anti-slop/effect, vendored
     from upstream's head 13909c9).
   - Off, with the reason in the config: `missing-pipeable-signature`
     (asks every exported function for a data-last overload: Effect's
     convention for its own library, meaningless for `due(rec, why, now,
     every)`), `prefer-namespace-import` (contradicts `prefer-barrel-import`;
     the app serves the barrels). Scoped: `unstable-api-usage` and
     `api-stability-leak` (all of `effect/http` is marked unstable) are
     allowed in the kit's HTTP files, `@fireflies/usage-limits` and a mod's
     `fx.ts`; `deterministic-keys` (a key derived from the file's path)
     holds in defaults/lib but not in mods, whose files were byte-for-byte
     copies in several folders (wave 0 made them libraries).
   - Allowed by a comment on the line, with its reason: the kit's clock
     reading `Date.now()`, `localTime` reading `new Date`, `HttpLive` calling
     `fetch` (they are the Clock, the local time, the HttpClient).

**Every finding is fixed.** Run over the mods not yet converted (`bun
scripts/effect-survey.ts`), every diagnostic on finds about 16,800 things
in the mods' own files:
70 % `strict-boolean-expressions` (`if (x)` on a non-boolean), 25 %
`prefer-effect-array` / `prefer-effect-string` (`xs.map(f)` → `Arr.map(xs, f)`,
`s.trim()` → `Str.trim(s)`), and the shared copies about 1,240 more. Asked
whether the conversions should skip the style part, Developer (2026-11-16):

> yes youre expected to fix all findings too

So every rule stays on as an error for every converted file, the style
ones included, and a mod isn't done while one finding is left (below).

### In the editor

mod-types (t12w) found: a mod's `import "effect"` resolves through the
nearest node_modules above the file; and the Effect diagnostics in the
Fireflies editor can't come from a typescript-language-server plugin
(TypeScript 7 is tsgo; plugins load from the editor's settings). The
contract for the editor mod: for a mod's files, run **@effect/tsgo's patched
tsgo language server**, `effect-tsgo tsc@7.0.2 --lsp --stdio` (it runs the
diagnostics, quick fixes included, without patching anything), with the
mod's tsconfig naming the plugin for its options:

```jsonc
{ "compilerOptions": { "plugins": [{ "name": "@effect/language-service", "diagnostics": true }] } }
```

Its severities in the editor follow the plugin options; the lint is the
gate. For an installed mod (no node_modules), `fireflies types` would have
to write `effect`'s .d.ts and the kit beside gpui-kit.d.ts: mod-types' to
settle with this contract.

## Mods outside this repository

An optional mod in a repository of its own (fireflies-k8s is the first)
runs in the same engine: the app serves it `effect`, `effect/http` and the
`@fireflies/*` libraries by name, as it serves the shipped mods. What the
repository needs around that:

- **Typings and test code for the libraries.** `fireflies types <dir>` (what
  such a repository already runs after each Fireflies update) also writes
  every `@fireflies/*` library, as that build serves it, into
  `<dir>/node_modules/@fireflies/<name>/` (sources, package.json, .d.ts; src/mods.rs
  `write_library_types`). They are TypeScript, so the same files are the
  types tsc and oxlint read and the code bun tests run. fireflies-k8s runs
  `fireflies types types`, so its tsconfig maps them:

  ```jsonc
  "paths": { "@fireflies/*": ["./types/node_modules/@fireflies/*"] },
  "include": ["mod/**/*.ts", "types/gpui-kit.d.ts", "types/runtime.d.ts", "types/node_modules/@fireflies/kit/engine-globals.d.ts"]
  ```

  (bun reads the same `paths`; a mod whose `types` dir is its own folder
  needs no mapping: node_modules beside it is found as it is.)
- **Effect from npm**, the version the app serves: the kit's package.json
  names it as its peer (`"peerDependencies": { "effect": "4.1.4" }`), and the
  repository pins it exactly (`bun add -d --exact effect@4.1.4`). A Fireflies
  update that moves Effect moves that peer; `just types` then shows the
  mismatch, and the repository bumps its pin with it.
- **The lint.** Its own copy of oxlint.effect.config.ts (this repository's,
  with its `files` patterns: `mod/**`), `@effect/tsgo` and `oxlint-tsgolint`
  at the versions here, anti-slop's `effect/` beside its vendored anti-slop,
  and a second pass in its justfile: `effect-tsgo oxlint --type-aware
  --deny-warnings -c oxlint.effect.config.ts mod` (the whole mod, once
  converted). Its `deterministic-keys` may stay on (its files aren't copies
  in other mods once the copies are libraries).
- **An app older than the libraries.** An app without library modules
  can't resolve `effect` and refuses the whole module graph at load, and the
  person sees at best an error in `status`. So the mod's entry imports
  nothing the app may lack, and brings its code in with `import()` in
  `init`; a refusal becomes a sentence in the pane:

  ```ts
  // main.ts: gpui-kit only; the mod is app.ts, imported when the copy starts.
  export default class K8s extends View {
    app: Entity | null = null;
    missing = "";
    override init(props: Props | undefined, cx: AsyncContext) {
      import("./app.ts").then((m: AppModule) => { this.app = cx.new(m.default, props); cx.notify(); }, (cause: unknown) => {
        this.missing = `Kubernetes needs a newer Fireflies (one that serves effect and @fireflies/kit): ${causeLine(cause)}`;
        cx.notify();
      });
    }
    override render() { return this.app ?? div().p(16).child(this.missing); }
  }
  ```

  Not a top-level `await import(…)`: `fireflies check` hangs on one. Seen:
  with this entry `fireflies check` passes on an app from before the
  libraries (integrate's build of 2026-11-16 18:15) and on this branch's;
  the sentence itself wasn't seen in a window. The engine allows `import()`
  on purpose (gpui-shell's sandbox, §18.2).

## The pilot: the usage mod

`defaults/mods/usage` (the pane), `nocturne/usage.ts` (the sidebar's
section), `limits.ts` (in both, byte for byte), `nocturne/fx.ts` (nocturne's
runtime). Behavior and look unchanged; usage/guard.ts is gone (Schema
decodes everything). What a read of it showed, and what closed each:

| weakness | where | now |
|---|---|---|
| A scratch check that failed to run counted as "not a scratch app": a scratch app would then ask with the real login | `scratchApp`: `.catch(() => ({ code: 0 }))` | a check that can't run counts as a scratch app: nothing is asked (test: "a scratch check that can't run…") |
| The record's file ops swallowed every failure: an exec that couldn't run read as "the lock is taken" or "no record", silently, for ever | `fileStep`/`readRecord`: `.catch(() => ({ code: 1 }))` | an `ExecError` becomes the reading's note ("couldn't read · …"), shown, and the next tick tries again |
| Retry-After as an HTTP date was ignored (`Number("Wed, …")` is NaN → 0 → a 5 min back-off instead of the date) | `readUsage` | `Headers.parseRetryAfter`: seconds or a date |
| A body line starting with `@` was taken for curl's trailer and dropped | `lines.filter((l) => !l.startsWith("@"))` | the trailer is cut at the last `\n@code\t` |
| No retry of a transport failure inside a reading: one dropped connection meant a 5-minute back-off | `readUsage` | `policy`: two more attempts after a transport error or a 5xx (1 s, 2 s, jittered); a 429 still goes to the machine's back-off, never retried in place |
| The token sat in a shell script that also printed the plan and the trailer; a parse slip would surface curl's output | `CLAUDE`/`CODEX` scripts | the login check (no token printed) and the headers (to curl's stdin) are separate fragments; the token is never in a process's arguments (test) |
| Reads continued after the pane closed (a `cx.spawn` isn't cancelled by anything) | the views | `fx.close()` interrupts them: the lock's unlock runs as their finalizer |
| `Date.now()` read many times in one render: two countdowns could disagree by a second | the views | one clock read per render |
| An unexpected throw in a read became a rejected promise nobody saw (`cx.spawn` logs it) | the views | `fx.run` reports it as a toast |
| "wasn't in a shape this build reads", with no detail | `READERS` | the same words for the person; a `SchemaError` says where (in a test, or a log) |

Tests: usage-limits (20, three new), usage-poll (8, unchanged
expectations: the requests per simulated hour, the back-off steps, Retry-After)
on the kit's test layers, no `mock.module`. The views' draw tests
(nocturne-usage, and every nocturne test that draws the sidebar) pass as
they were; nocturne-fireglow counted every `cx.timer.after` and now counts
the glow's own.

## The plan for the rest

Refreshed against integrate on 2026-11-16 after the first batch merged
(`bun scripts/effect-survey.ts`, merge a3c57ff). Still out then: chrome-panes
(the browser mod and its native side) and themes' item 3 (a look.ts per mod,
the dither turning flat in plain layouts): the browser conversion waits for
chrome-panes, and every conversion merges integrate once themes' item 3 is in
(a look.ts that lands as a shared copy joins wave 0a).

### Each mod: what it decodes, runs, fetches and times

`bun scripts/effect-survey.ts`: a mod's own .ts files (a file with the same
name and text in two mods or more is a shared copy: counted once, in the
second table), its lines, its guard.ts calls (what it decodes
today), `JSON.parse` outside guards, `exec`/`hc` calls, `fetch`, timers and
sleeps, `cx.spawn`, `catch(() => null)`-like swallows, and what the Effect
lint says of it now (all rules, the five most frequent).

| mod | files | lines | guards | JSON.parse | exec | fetch | timers | spawns | swallowed | Effect lint (top rules) |
|---|---|---|---|---|---|---|---|---|---|---|
| agent-graph | 11 | 2296 | 66 | 0 | 5 | 0 | 3 | 2 | 7 | 408: strict-boolean-expressions 256, prefer-effect-array 89, prefer-effect-string 34, global-date 13, async-function 8 |
| browser | 15 | 2960 | 86 | 0 | 7 | 0 | 10 | 6 | 7 | 475: strict-boolean-expressions 341, prefer-effect-array 86, prefer-effect-string 30, async-function 8, prefer-effect-record 4 |
| databases | 57 | 12481 | 82 | 1 | 44 | 1 | 5 | 2 | 31 | 2639: strict-boolean-expressions 1895, prefer-effect-array 317, prefer-effect-string 283, async-function 65, global-date 36 |
| diff | 1 | 117 | 4 | 0 | 0 | 0 | 1 | 1 | 0 | 15: strict-boolean-expressions 9, global-date 2, global-json 2, async-function 1, prefer-effect-array 1 |
| editor | 44 | 16103 | 57 | 0 | 72 | 0 | 25 | 11 | 26 | 2250: strict-boolean-expressions 1543, prefer-effect-string 392, prefer-effect-array 220, global-date 32, async-function 26 |
| equalize-panes | 2 | 225 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 21: strict-boolean-expressions 11, prefer-effect-array 9, anti-slop-effect(prefer-effect-match) 1 |
| file-tree | 18 | 4789 | 39 | 0 | 9 | 0 | 10 | 13 | 6 | 1000: strict-boolean-expressions 784, prefer-effect-array 102, prefer-effect-string 84, async-function 19, global-date 8 |
| finder | 2 | 1059 | 9 | 0 | 2 | 0 | 3 | 4 | 1 | 129: strict-boolean-expressions 77, prefer-effect-string 27, prefer-effect-array 17, async-function 6, global-date 2 |
| git | 36 | 9190 | 64 | 0 | 23 | 0 | 5 | 7 | 4 | 2187: strict-boolean-expressions 1519, prefer-effect-array 279, prefer-effect-string 267, async-function 83, anti-slop-effect(prefer-effect-match) 15 |
| github | 38 | 12269 | 255 | 0 | 26 | 0 | 9 | 20 | 19 | 2806: strict-boolean-expressions 2044, prefer-effect-array 401, prefer-effect-string 230, async-function 52, global-date 45 |
| markdown | 3 | 954 | 5 | 0 | 3 | 0 | 2 | 4 | 1 | 143: strict-boolean-expressions 98, prefer-effect-array 20, prefer-effect-string 18, async-function 4, global-date 2 |
| nocturne | 59 | 14947 | 235 | 0 | 25 | 0 | 37 | 12 | 29 | 2809: strict-boolean-expressions 1933, prefer-effect-array 495, prefer-effect-string 254, global-date 66, async-function 27 |
| notifications | 13 | 3393 | 101 | 0 | 4 | 0 | 7 | 6 | 3 | 646: strict-boolean-expressions 427, prefer-effect-array 104, prefer-effect-string 87, async-function 11, global-json 7 |
| pip | 3 | 840 | 21 | 0 | 0 | 0 | 4 | 2 | 1 | 133: strict-boolean-expressions 103, prefer-effect-array 18, prefer-effect-string 9, async-function 3 |
| preview | 1 | 108 | 5 | 0 | 0 | 0 | 2 | 0 | 0 | 19: strict-boolean-expressions 19 |
| procs | 19 | 4318 | 39 | 0 | 13 | 0 | 6 | 5 | 3 | 736: strict-boolean-expressions 531, prefer-effect-array 92, prefer-effect-string 82, global-date 12, async-function 8 |
| scripts | 14 | 2776 | 56 | 1 | 13 | 0 | 5 | 4 | 5 | 388: strict-boolean-expressions 196, prefer-effect-string 85, prefer-effect-array 77, global-date 15, prefer-effect-record 8 |
| usage | 2 | 562 | 0 | 0 | 0 | 0 | 2 | 0 | 0 | 0:  |

| shared file | copies | lines | findings (one copy) |
|---|---|---|---|
| diff.ts | preview, file-tree, editor | 223 | 44 |
| editor-route.ts | markdown, finder, file-tree, editor | 195 | 46 |
| envrc.ts | databases, editor | 298 | 49 |
| file-icons.ts | nocturne, preview, file-tree, editor | 86 | 5 |
| follow.ts | markdown, editor | 100 | 9 |
| form-keys.ts | machine-add, databases, nocturne, github, notifications, editor, git | 255 | 22 |
| guard.ts | databases, markdown, nocturne, agent-graph, diff, procs, pip, browser, equalize-panes, github, finder, scripts, preview, file-tree, notifications, editor, git | 189 | 12 |
| image.ts | preview, file-tree, editor | 515 | 70 |
| keyhelp.ts | databases, markdown, nocturne, agent-graph, usage, procs, pip, browser, github, scripts, preview, file-tree, notifications, editor, git | 265 | 33 |
| keys.ts | preview, file-tree, editor | 87 | 13 |
| kinds.ts | nocturne, preview, file-tree, editor | 436 | 50 |
| limits.ts | nocturne, usage | 692 | 0 |
| markdown-parse.ts | markdown, github, editor | 463 | 150 |
| markdown.ts | markdown, github, editor | 488 | 81 |
| menu-place.ts | databases, nocturne, procs, browser, github, scripts, file-tree, editor, git | 127 | 8 |
| paths.ts | markdown, editor | 85 | 30 |
| scratch.ts | nocturne, editor | 287 | 54 |
| table.ts | databases, preview, file-tree, editor | 274 | 29 |
| tones.ts | databases, markdown, nocturne, agent-graph, diff, usage, procs, pip, browser, equalize-panes, github, finder, scripts, preview, file-tree, notifications, editor, git | 65 | 12 |
| toolground.ts | nocturne, notifications | 77 | 8 |
| viewer-bars.ts | preview, file-tree, editor | 273 | 58 |
| viewer-keys.ts | preview, file-tree, editor | 228 | 28 |
| viewer-load.ts | preview, file-tree, editor | 556 | 120 |
| viewer-native.ts | preview, file-tree, editor | 110 | 10 |
| viewer-pan.ts | preview, file-tree, editor | 190 | 46 |
| viewer-state.ts | preview, file-tree, editor | 251 | 15 |
| viewer-table.ts | preview, file-tree, editor | 342 | 62 |
| viewer-text.ts | preview, file-tree, editor | 244 | 35 |
| viewer-views.ts | preview, file-tree, editor | 203 | 81 |
| viewer.ts | preview, file-tree, editor | 429 | 73 |

In all: about 16,800 findings in the mods' own files, about 1,240 in the
shared copies (one copy each), guard.ts (12) aside, which goes away rather
than being fixed.

What each runs, fetches and keeps, and what a read of it shows to fix in the
conversion (the swallowed errors are each a place to name the failure: a
note, a toast, or a typed fallback with its reason):

| mod | runs | outside data | to fix in the conversion |
|---|---|---|---|
| agent-graph | `sh` (transcript heads/tails, a usage script) | Claude's session JSON and transcripts (JSONL) | 7 swallows in claude.ts: a transcript that can't be read looks like an agent with no history; JSONL decoded line by line with Schema, a bad line skipped and counted |
| browser | `sh`, `ls` | the native web view's answers and events, favicons (`fetch`) | favicons over `fetchClient` + `policy` (GET, idempotent); the native view's events through `decode` |
| databases | `sh` (psql/mysql/sqlite CSV), `security` (secrets), `direnv`, `rm` | connections.json, history files, a `.envrc`, the drivers' CSV, a session over `fetch` | store.ts writes with `.catch(() => null)`: a stale-snapshot refusal (`StaleFile`) silently loses the edit, keep it and say so; `security` failures look like "no password"; CSV decoding into Schema rows; session.ts's `fetch` through `fetchClient` + `policy` (a write is never retried) |
| diff | none | its props | small: props through `decode`; a pilot for a view without IO |
| editor | `sh`, `git`, `sqlite3`, `direnv`, `mkdir`, `rm`; the language servers (JSON-RPC) | editor.open requests, LSP messages, `.envrc`, kept state | lsp-client.ts swallows its root script and its kept env; LSP messages decoded per method (`request(method, schema)`); 2 data timers and 18 spawns become `fx.run` with keys |
| equalize-panes | none | panes | small |
| file-tree | `sh`, `git` (status), `sqlite3` | git status lines, the viewer's loads | tree.ts swallows 4 reads: a folder that can't be listed shows as empty; 20 spawns, 2 data timers |
| finder | `git`, `test` | the folder, the query | small; its picker's search as a keyed `fx.run` (latest wins) |
| git | `git`, `gh`, `sh`, `env`, `powershell.exe` | porcelain output, logs, the graph | 3 data timers and 22 `close` paths: one runtime per copy with `fx.close`; porcelain parsers into Schema-typed rows |
| github | `gh` (REST, GraphQL), `git` | gh's JSON (`gh.ts` `api`/`graphql`/`ghJson` with guards), its cache file | prForm.ts swallows 7 (a failed `gh api` reads as "no branches", "no template"); `gh.ts`'s guards become Schemas one for one (`Read<R, T>` → a decode and a slim function); the cache's re-proof becomes `decode`; its tests already feed fixtures through the guards, keep that against the schemas |
| markdown | `sh` | the file, links | small; shares markdown*.ts and paths/follow with editor |
| nocturne | `sh`, `git`, `test`, `gsettings`, `defaults` | shared keys of every mod, props, the sidebar's records, launchers' mod.json | 8 data timers, 37 timer calls, 28 swallows (kit.ts 3, scripts.ts 3, launchers 2); a mod.json in another shape drops the launcher silently; the sky's `cx.timer.every` loops into `fx.run`; already has `fx.ts` (its runtime) from the pilot |
| notifications | `sh` | agent reports, permission requests (shared) | engine.ts swallows 2; the requests decoded with Schema |
| pip | none | its props, the native player's events | small; events through `decode` |
| preview | `sqlite3`, `sh` | files, sqlite tables, the native views' answers | viewer-load.ts swallows 2 (shared with editor, file-tree) |
| procs | `ps`, `lsof`, `kill`, `sh` | ps/lsof/iostat/vm_stat/netstat text | the text parsers into Schema-typed rows; `kill` through `execOk` with its exit as an error |
| scripts | `sh`, `nix` | package.json scripts, justfiles, `nix flake show` JSON | its `fields` (getOwnPropertyDescriptor walks) become `Schema.Record`; 1 `JSON.parse` outside a guard |

### In waves

A firefly converts its files whole and adds them to `effect_sources`; the
Effect pass on them is the measure of done. Sizes are the mods' own lines
and today's Effect findings (the survey); the shared copies are wave 0's.

**Wave 0: the shared copies become libraries (two fireflies, first).** A
mod can't import another's files, so files two mods need are copied into
each, byte for byte, with a test per file that the copies agree. Library
modules end that: the file moves to `defaults/lib/@fireflies/<name>/`, every
mod imports it by name, the app serves one copy. Each moved library is in
the Effect pass at once (`effect_sources` names `defaults/lib`), so wave 0
converts what it moves: its findings fixed (about 1,240), its IO on the kit's services,
its parsing through Schema. After wave 0 no mod carries a copy, and no later
wave touches another's file.

| firefly | libraries (from → to) | importers | lines | findings |
|---|---|---|---|---|
| 0a | `keyhelp.ts` → `@fireflies/keyhelp`; `form-keys.ts` → `@fireflies/form-keys`; `menu-place.ts` → `@fireflies/menu-place`; `tones.ts` → `@fireflies/tones`; `toolground.ts` → `@fireflies/toolground`; `editor-route.ts` → `@fireflies/editor-route`; `scratch.ts` → `@fireflies/scratch`; `envrc.ts` → `@fireflies/envrc`; `limits.ts` → `@fireflies/usage-limits`; `dividers.ts` (databases', which fireflies-k8s copies) → `@fireflies/dividers`; `layout-look.ts` → `@fireflies/layout-look` (merged after this plan was written) | keyhelp: 15 mods; form-keys: 7 mods and frame/settings, frame/feedback; menu-place: 9 mods; tones: 18 mods; toolground: nocturne, notifications; editor-route: editor, file-tree, finder, markdown; scratch: nocturne, editor; envrc: editor, databases; limits: usage, nocturne; dividers: databases (and fireflies-k8s); layout-look: nocturne and 17 mods, keyhelp, toolground | 2.7k | 241 |
| 0b | `viewer.ts` and `viewer-*.ts`, `kinds.ts`, `image.ts`, `table.ts`, `diff.ts`, `keys.ts`, `file-icons.ts` → `@fireflies/viewer`; `markdown.ts`, `markdown-parse.ts`, `paths.ts`, `follow.ts` → `@fireflies/markdown` | viewer: preview, editor, file-tree (`kinds.ts` and `file-icons.ts` also nocturne, `table.ts` also databases); markdown: editor, github, markdown | 5.6k | 1,009 |

How, for each library:

1. `git mv` the source copy (the one its drift test names as the source) to
   `defaults/lib/@fireflies/<name>/`, `git rm` the other copies. Its own
   imports of sibling files stay relative (`./kinds.ts`) inside one library;
   an import of another library is by name.
2. Beside it a `package.json`: `{"name": "@fireflies/<name>", "private":
   true, "type": "module", "exports": {".": "./index.ts"}}` (more entries for
   more files a mod imports, as the kit's `./live`, `./testing`); `bun
   install` links it (the root package.json's workspaces take
   `defaults/lib/@fireflies/*`). tsc, oxlint, bun and the app then resolve
   the same name.
3. Every importer: `from "./keyhelp.ts"` → `from "@fireflies/keyhelp"`
   (type imports too). Nothing else in the importer changes in wave 0.
4. The tests: a drift test ("every copy is the source byte for byte":
   keyhelp.test.ts, form-keys.test.ts' copies, menu-place.test.ts,
   themes.test.ts (tones.ts), preview-shared.test.ts,
   editor-tabs.test.ts, markdown.test.ts, databases-data.test.ts,
   nocturne-scratchpad.test.ts, nocturne-tab-seam.test.ts,
   usage-limits.test.ts, mods-typescript.test.ts) becomes "no mod carries
   a copy of it"; a test that reads a file's text (form-keys.test.ts,
   nocturne-floatfocus.test.ts) takes the new path; `load()`-style loaders
   that evaluate a file's text with its imports dropped get the library from
   node_modules (`importMod` already loads `@fireflies/*` for real).
5. Assets stay where they are: `file-icons.ts`'s `iconSvg(icon, mod)` keeps
   naming a mod's `icons/` folder (an app path, `mods/<mod>/icons/x.svg`,
   which any mod may name).
6. Convert it: its findings fixed, a `*Schema` for what it decodes
   (viewer-load's native answers, envrc's `direnv export json`, scratch's
   index.json), its `exec`/file reads through the kit's `Exec`/`Files`
   (scratch, envrc, viewer-load), no `catch(() => null)` (viewer-load has 2,
   envrc 3). A library that is UI only (keyhelp, form-keys, toolground) has
   findings to fix and nothing to convert.
7. docs/mods-typescript.md's "Shared copies" table becomes a table of
   libraries.

0a and 0b move different files; some importers import from both (nocturne,
editor), so the two touch different import lines of the same files: the
second to merge merges integrate first. guard.ts doesn't move: each
conversion drops its mod's copy (Schema replaces it), and it is gone with
the last one. Both must merge before wave 1 starts.

**Wave 0a, done (2026-11-16).** Eleven libraries: `@fireflies/tones`,
`layout-look`, `keyhelp`, `form-keys`, `menu-place`, `toolground`,
`dividers`, `editor-route`, `scratch`, `envrc`, `usage-limits`; 82 files
gone from the mods and the frame. Each keeps its exports and the importers
changed only their import lines. Where an unconverted mod still reads a key
with guard.ts (the editor's `OPEN_KEY`, `LAST_KEY`, `PATHS_KEY`), the
library's key carries both its Schema (`schema`, for the kit) and a guard
made from it (`guard`, `entry`), so both read the same shape; wave 1 drops
the guard side. A library whose callers hand it herdr's functions
(`owner(exec, …)`, `locate(io, …)`, envrc's `projectEnv(exec, …)`, all gone on 2026-11-30 once nothing called them) ran its Effect
over them with the kit's `execService(exec)` / `filesService(read, write)`;
a mod on the kit calls the Effect entries (`ownerOf`, `locateIn`,
`probeIn`, `projectEnvIn`, `lookupIn`) with its own `Exec` and `Files`.
What a read of them showed, and what closed each:

| weakness | where | now |
|---|---|---|
| The shared files had drifted between repositories (fireflies-k8s carries older keyhelp, menu-place, dividers) and would again: a copy per mod, a byte-for-byte test per file | every shared copy | one copy, served by name; each test checks no mod carries one again |
| A failed write of the kept direnv environment was an unhandled promise rejection (`env.then((e) => cache.write(…), …)` and `void cache.write(…)` in the refresh) | envrc `projectEnv` | `keep`: a failed write is ignored on purpose (it only costs the next start a load), inside the load's fiber |
| direnv's JSON and the disk's copy were walked by hand (`getOwnPropertyDescriptor`), with a guard from the importing mod's own `guards.ts` (`isList`) | envrc | `Schema.Record(String, NullOr(String))`, `KeptJsonSchema`; no import from a mod |
| A load's failure was a thrown `Error` carried through a shared promise | envrc | a typed `ExitError` (direnv's last words) / `DecodeError` / `ExecError` through a `Deferred` every waiting editor shares; the refresh is a detached fiber, not a promise nobody holds |
| The kept environments were a promise object each caller built over `readTextFile` with `.catch(() => null)` | envrc `EnvCache` | `KeptEnvs` effects (2026-11-30): `keptEnvsIn(path)` on the kit's `Files`, a file of another shape or folder read as none, a write against a file changed since its read a `StaleFile`; `projectEnvIn`'s requirements follow the cache's (the promise `EnvCache`, `projectEnv`, `lookup`, `probe` and `envrcDir` went once the editor moved, 2026-11-30) |
| The scratchpad's autosave was promises over a timer the caller made from a cx | scratch `Autosave` | `AutosaveFx` (2026-11-30): `write` an effect, `touch` / `flush` effects on the caller's runtime, the wait a fiber sleeping on its clock that the next change interrupts (the promise `Autosave` went once the editor moved, 2026-11-30) |
| Two windows recording notes at once: the second's index write was refused as stale and swallowed with everything else (`catch {}`), so its note went missing from index.json | scratch `locate` | the write is retried against a fresh read (twice) on `StaleFile` only; any other failure is still a nicety the note opens without (test: "another window writing the index meanwhile") |
| index.json and the `editor.open` record decoded by guards; the open record written unchecked | scratch, editor-route | Schemas (`IndexEntrySchema`, `OpenRequestSchema`, `EditorPropsSchema`); the kit's `writeShared` encodes through the key's schema, so a record its readers would refuse (a `NaN` count) isn't written |
| A negative `line` reached `editor.open` (`if (line)`) | editor-route `openInEditor` | only a positive line is sent (none: the file's top) |
| The layout's root and `shared("layout")` read by hand-written type guards, both inside one `try` | layout-look | `LookRootSchema`, `sharedKey("layout", NonEmptyString)`; each app call guarded on its own |
| `settings().zoom \|\| 1` let a negative zoom size the checker | keyhelp, toolground | a zoom that isn't positive is 1 |
| The usage endpoints' service key (`usage/UsageEndpoint`) named no file: two copies, one key | usage-limits | `@fireflies/usage-limits/UsageEndpoint` (deterministic-keys holds) |
| What a dividers owner read back (sizes kept in shared state) was each owner's to prove | dividers | `SizesSchema` exported beside `Sizes` (databases' layout.ts adopts it in its conversion) |
| Six test files each carried a loader that evaluated keyhelp's text with its imports dropped | scripts | `keyhelpFor` / `importLibrary` (scripts/mod-source.ts): the library loaded with the test's stand-ins |
| The render tests (cargo) registered the libraries only when another test happened to first | src/mods/render_tests.rs | `Staged::new()` registers them; `every_fireflies_library_resolves_from_a_mod_by_its_name` |

**Wave 0b, done (2026-11-16).** Two libraries: `@fireflies/viewer` (the
viewer and its parts, `kinds`, `image`, `table`, `diff`, `keys`,
`file-icons`) and `@fireflies/markdown` (`markdown`, `markdown-parse`,
`paths`, `follow`); 61 files gone from preview, editor, file-tree, nocturne,
databases, github and markdown. Importers changed only their import lines.
The viewer is a View on Effect: one runtime for the library
(viewer-fx.ts: `Exec`, `Files`, `Commands`), each viewer attaching in `init`
(`attach(cx)`), its reads (`runRead`), its folder watch, the remote poll, its
commands and its native views' events as runs, `close()` interrupting them.
A read still checks the view's `gen` after each wait (a newer file took its
place), as before: keyed runs alone wouldn't cover a page drawn for the file
before. Two entries stayed promises for the mods not on Effect yet, each over
its Effect and the kit's live layer: `cacheImage` (`imageCopy`) and
`hasDatabases` (`databasesInstalled`); both went on 2026-11-30, once every
caller ran the Effect. The kit gained `replaceWith(pattern,
f)` (a replace with a function, which `Str.replace` doesn't take).
What a read of them showed, and what closed each:

| weakness | where | now |
|---|---|---|
| Sixty-one copies of twenty files in seven mods, a drift test per family | viewer, markdown families | two libraries; `preview-shared.test.ts`, `markdown.test.ts`, `editor-follow.test.ts`, `editor-tabs.test.ts`, `databases-data.test.ts` check no mod carries one |
| `sh` turned a program that couldn't run into a fake exit `-1` whose message then read as the file's own error | viewer-state `sh` / `failure` | `Exec`'s `ExecError`, handled by tag in `runRead`: "Can't show it: …", only while that file is still the one shown |
| A fetched copy's write (`writeTextFile` in `try {} catch {}`) passed any failure as "left over, same bytes": a full disk showed as "Not a picture, or a damaged one" | viewer-load `fetchCopy` | only `StaleFile` (the file is there: same name, same bytes) passes; a `FileError` is the reason shown |
| A turned picture's wrapper SVG, the same: a failed write left `src` naming a file that isn't there (a blank picture) | viewer-load `drawCopy` | as above (`writeOnce`) |
| A program's answer in another form (no size and count lines) surfaced only as a thrown `TypeError` | viewer-text `loadText` / `loadLook` | `headLines` fails with a `DecodeError` naming what came back (test: "a file whose reading breaks says so") |
| A bug's throw in a read was reported whatever file it was for | viewer-load | `runRead` catches defects with the same `gen` check |
| A picture's head (256 KB, 800 KB of `od` text) was joined, split and parsed in one turn: under load the engine's turn budget (500 ms a task) cut it off, uncatchably, and the pane said "Reading…" for ever (seen by wave 1's panes firefly) | viewer-load `loadCopy` | a kind reads only the first bytes it needs (a PDF or a font 16, a PNG, ICO or SVG 4 KB, a BMP or WebP 64; a JPEG, GIF, TIFF or HEIF the most: image.ts `headBytes`); the text is parsed 64 KB a turn (`hexBytesIn`, a timer between slices); each read has a watchdog that knows its waits on the app (`ReadProgress`), and a read neither waiting nor moving for three seconds says it was cut off (tests: preview-turns.test.ts) |
| The native views' answers and events, the props a host passes, the titles and paths in `shared()`: guards from each mod's own guard.ts | viewer-state | `PdfFactsSchema`, `MediaFactsSchema`, `NativeEventSchema`, `ViewerPropsSchema`; the slot maps read entry by entry (`readSharedMap`), one in another shape left out, not the map |
| The commands loop, the native events loop, the remote file's 4 s poll and the folder watch were `cx.spawn` / `cx.timer.every`: nothing stopped them when the preview pane closed | viewer.ts `init` | runs on the view's runtime; `close()` interrupts them (the poll's sleeps are cancelled with it) |
| The PDF view's re-ask counted its own asks (`pdfAsk`); the player's length polled itself through 20 nested timers | viewer-native | a keyed run (`pdf-later`, latest wins) and one fiber that asks, then every 250 ms, 21 times at most |
| A converter or a page renderer that couldn't run was `catch(() => null)` beside a separate file check | viewer-load `convertCopy`, `rasterPageOf` | `runTool`: whether it ran (`Effect.option`), the file it should have written the measure, said in one place |
| The images cache copy swallowed every failure (`.catch(() => null)`) | markdown `cacheImage` | `imageCopy`: `ExecError` / `ExitError` (exit 3 not there, 4 not copied) (the promise `cacheImage` for unconverted mods went once none called it) |
| The Databases hand-off built its command's JSON by hand (`JSON.stringify`) | viewer-table `openInDatabases` | `DatabasesConnect`, the contract as a Schema, encoded |
| "Is Databases installed" swallowed any failure in a `try` | viewer-table `hasDatabases` | `databasesInstalled` on `Files`; a `FileError` counts as not installed, said beside it |
| The files pane's moves read with the importing mod's guard.ts | markdown `follow` | `FileChangeSchema`, entry by entry |
| The "copied" flash's token was `Date.now()` (two copies within a millisecond shared one) | viewer-pan `copyPath` | a counter |
| Tests loaded the viewer's pure files by evaluating their text with imports dropped, and `@fireflies/kit/live` (it imports `herdr`) couldn't load beside a test's stand-ins | scripts | the library files imported for real; `importMod` / `importLibrary` copy `kit/live` with the stand-ins (the rest of the kit loads as it is) |

Not closed, for wave 1 (they need the app or a mod's own design):
several viewers in one mod copy (the editor's drawn tabs) each read that
copy's `nextNativeViewEvent()`, so an event one takes for another is dropped
(the `id` check), as before; a nested viewer (the files pane's split, a drawn
tab) gets no `close()` from the app (only an application root does), so its
loops end when its context refuses, as its tasks did.

**Wave 1 (six fireflies, in parallel, once wave 0 has merged).**

| firefly | mods | lines | findings |
|---|---|---|---|
| nocturne | nocturne | 14.9k | 2,809 |
| github | github | 12.3k | 2,806 |
| databases | databases | 12.5k | 2,639 |
| editor | editor, markdown, finder | 18.1k | 2,522 |
| panes | preview, file-tree, agent-graph, notifications, browser | 13.5k | 2,548 |
| git | git | 9.2k | 2,187 |

(preview is almost all shared code, wave 0b's: 108 lines of its own.
browser waits for chrome-panes; until then the panes firefly does the
other four.)

**Wave 1: git, done (2026-11-22).** The whole mod in the Effect pass
(`effect_sources` names `defaults/mods/git`): its 2,187 findings fixed, its
guard.ts gone, git and gh through `Exec` (git.ts: a read git refuses is an
`ExitError` with git's last words), settings.json through `Files`, the
folder watch a service of its own (`git/watch.ts` `FolderWatch`: the kit
has no watch), every read, action, timer, watch and the command loop a run
on the copy's runtime, ordered on two lanes (`git/queue.ts`: actions,
reads). Its tests run on the kit's test layers (`scripts/git-host.ts`
`gitServices`, given with `useServices`); herdr stays a stand-in (one, sync)
for what the view still reads directly: the theme, layout and settings in a
render, shared state and props, spaces, panes and focus, `run` and the
overlays. What a read of it showed, and what closed each:

| weakness | where | now |
|---|---|---|
| A read git refused (a corrupt repo, a ref that isn't one) read as an empty list | git.ts reads | an `ExitError` with git's last words; the window says it on the options bar (main.ts `read`) |
| Each read, action, timer and watch a `cx.spawn` or `cx.timer`: nothing stopped them when the window closed | main.ts, reads.ts, content.ts, staging.ts, checkouts.ts | runs on the copy's runtime, two lanes (`Lane`: one action at a time, one read at a time); `fx.close()` ends them all |
| git that couldn't run at all showed "Not a git repository" and nothing more | main.ts, reads.ts | the card says why (`openError`) |
| The kept window state (`git.state`) and the review marks decoded whole: one entry in another shape dropped the rest | state.ts, review.ts | the kit's `mapOf`, entry by entry |
| Its own copy of "the folder for a window opened without one" | state.ts | the kit's `hereOf` |
| Commit dates printed with `Date.toLocaleString` (no `Intl` in the engine) | content.ts | `localStamp` (seconds and zone, as git prints them) |
| An age read the clock per row | rows.ts | one clock read per render (`nowS`) |
| A ctrl-p pane's id from `Date.now()` and `Math.random()` | panes.ts | `randomId` on the runtime's Clock and Random |
| An upstream set after a new worktree that git refused was ignored | checkouts.ts | said as a note |
| A prune after removing worktrees that failed was ignored | checkouts.ts | listed with the removals that failed |
| Prompt answers trimmed by hand, three times per prompt | act-*.ts | `answered()` (acting.ts) |
| An upstream's remote and branch split by hand twice | act-branches.ts | `upstreamParts()` |
| A folder row's working files picked by casts | acting.ts, rows.ts | `workFiles()` (items.ts), a refinement |
| `subOfKind` walked `Object.values().flat().reverse()` untyped | main.ts | `Arr.findLast` over `Rec.values`, typed |
| Branches sorted by boolean arithmetic | items.ts | an `Order` (the checked-out one first, then by name) |
| Tests waited with wall-clock sleeps, polled the lanes and faked herdr's waits with promises that never end | scripts/git-*.test.ts | git-host.ts: a context whose clock the test moves, `drained(v)` on the lanes, the kit's test layers, `Deferred`s for operations held open |

**Wave 1: github, done (2026-11-22).** The whole mod in the Effect pass
(`effect_sources` names `defaults/mods/github`): its 2,806 findings fixed,
its guard.ts and guards.ts gone, gh and git through `Exec` (gh.ts: a read is
an effect failing with `GhError` in a person's words, `GhStatus` with
GitHub's status, or `Misread` with where the answer differed from its
Schema), the cache file through `Files` (store.ts), the shared state through
the kit's `sharedKey` and `mapOf` (kept.ts, lastview.ts, place.ts, the
Projects settings). Each copy attaches to the mod's runtime in `init`
(fx.ts); its opening, fork switch, command loop, tick, kick, every tab's
read (actions-reads.ts, prs-reads.ts, projects-reads.ts, window-reads.ts,
one read per tab at a time on a Semaphore), a job's log, a card's detail,
the forms' reads and sends (pr-form-reads.ts, dispatch-form-reads.ts,
`FormSpec.send` an effect), the Projects edits and every gh action
(`Host.act`) are runs on it, ended by `close`. The cache write runs on the
mod's runtime so a close still waits for it. The tests run the window's
effects through one shared stand-in, scripts/github-host.ts (`standIn`: the
herdr and gpui stand-ins, the kit's services given with `useServices`, the
view's context on a clock the test moves; `tabHost` for a tab made on its
own; `until`, `flush`, `advance` and `settled` are effects a test returns
through `run`). What a read of it showed, and what closed each:

| weakness | where | now |
|---|---|---|
| An answer of another shape was `undefined`, then an Error with no detail | gh.ts (guards) | Schema decode; `Misread` says where it differed |
| A file at a ref: every failure read as "no file" | gh.ts fileAt | none only for a 404; another failure is the caller's |
| A git that couldn't run read as "no repo here" | gh.ts repoOf | a `GhError` saying git couldn't run |
| The cache write retried on any failure, and one that failed was dropped | store.ts, window-reads.ts | retried on `StaleFile` alone; a failed write leaves the window dirty, tried again |
| Reads, timers, the command loop, logs, details and gh actions were `cx.spawn` / `cx.timer` work that ran on after close | main.ts, window-reads.ts, the tabs | runs on the copy's runtime, interrupted by `close` |
| The shown tab awaited the other tab's "warming" promise | window-reads.ts | a Semaphore per tab |
| The dispatched run was looked for with `new Promise` over `cx.timer.after` | dispatchForm.ts | `Effect.sleep` on the window's clock (dispatch-form-reads.ts) |
| The PR form's reads swallowed seven failures | prForm.ts | each fallback named where it is; a branch GitHub says isn't there (404) told from one that couldn't be asked |
| A run opened from a check: any failure of its read swallowed | actions.ts | a 404 lets the run go; another failure is the read's |
| Ages and durations read `Date.now` per row; a filter's `@current` read the wall clock inside | model.ts, the draws, board-filter.ts | one `now()` per window (the runtime's Clock), passed in |
| GraphQL literals built by `JSON.stringify` | board.ts, board-edits.ts | one escaper (`lit`), the same text |
| A pane's slot from `Date.now` and `Math.random` | place.ts | `randomId` on the runtime's Clock and Random (as git's) |
| Kept state compared and written as JSON text | lastview.ts, place.ts | Schema equivalence and encode |
| Its own copy of "the folder for a window opened without one" | main.ts | the kit's `hereOf` |
| The new pull request's push toggle was added only when GitHub's answer came after the clone's branches: with git second, the form offered no push for a branch GitHub didn't have | pr-form-reads.ts readLocal, prForm.ts syncPush | both answers sync the toggle; one already shown keeps its value (github-forms.test.ts, both orders) |
| Eight test files each carried their own herdr, gpui and cx copies, async exec stand-ins, `setTimeout` / `setImmediate` waits and promise queues; an exec stand-in that answered at once let a key finish a whole gh write before it returned | scripts/github-*.test.ts | github-host.ts (2026-11-30): one stand-in, the kit's services, an exec that answers on a later turn as the app's does, the test's clock; no async, await or promise in a test |

**Wave 1: notifications, done (2026-11-23).** The whole mod in the Effect
pass (`effect_sources` names `defaults/mods/notifications`): its findings
fixed, its guard.ts gone, every shape a Schema (model.ts `ItemSchema`,
request.ts, the hook's payload), the items and put-away errors through the
kit's `listOf` / `mapOf` (`notifications.items`, `notifications.dismissed`),
screens and answers through `Hc` (engine.ts `readScreen`, drive.ts), the hook
records through `Exec` on the agent's machine, terminals and agents through
`Workspace`. Each role (bell, overview, ask) attaches to the mod's runtime in
`init` (fx.ts): the bell's poll (a `Queue` pokes it on a status change), the
command loop, the overview's beat and late focus, the answers (one at a time
under a key) are runs on it, ended by `closing`. Its tests run on
scripts/notifications-host.ts (the kit's test layers, one herdr stand-in;
`settled` on a `TestClock`, a held read on a `Deferred`). What a read of it
showed, and what closed each:

| weakness | where | now |
|---|---|---|
| A screen or a machine's hook records that couldn't be read were `catch(() => null)`, the reason gone | engine.ts | `ExecError` caught by tag and named: "no records this time, the next poll asks again", "the generic item" |
| A failed `hc keys` / `hc send` became `String(cause)` | drive.ts, overview.ts, ask-dialog.ts | the outcome's reason in words (hc's last line, else what was sent) |
| The poll, the command loop, the beat and each refresh were `cx.timer.every` / `cx.spawn`, running on after the copy closed | bell.ts, overview.ts, open.ts, ask-dialog.ts | runs on the copy's runtime; `closing()` ends them |
| A refresh failure went to `console.log` | bell.ts | a refresh can't fail (`Effect<boolean, never>`): each read that can is handled where it happens; anything else is the runtime's report (a toast titled Notifications) |
| `Date.now()` per age, per beat, per toast request | model.ts, open.ts, bell.ts | the runtime's Clock: one read per render (`nowMs`) |
| The items and the put-away list decoded whole: one entry of another shape dropped all | engine.ts | `listOf` / `mapOf`, entry by entry |
| The terminals list cast to its shape | engine.ts | `listOf(TerminalSchema)`; a value that isn't a list reads as none this time |
| Tests mocked herdr's `hc` and `exec` with promises and slept on the wall clock | scripts/notifications-*.test.ts | `hcTest`, `execTest` (a real shell for the hook), `TestClock`, `Deferred` |
| No menu on a request: its actions only by key or the buttons | overview.ts | entry-menu.ts: at the press on a right-click, under the selected request on `m` (@fireflies/menu-place), the same actions with their keys |

Left: the tests still load the mod after `mock.module("herdr")` and
`await import` at the top (as git's do): the views read the theme, props and
shared state from herdr directly in a render.

**Wave 1: preview, done (2026-11-23).** Its 108 lines (main.ts) in the
Effect pass (`effect_sources` names `defaults/mods/preview`) with no findings
left: what it decodes (`preview.show`, `preview.last`) are `sharedKey`s on
Schemas, read with `readSharedOption` / `readShared`; no guard.ts. Everything
it draws, reads and watches is @fireflies/viewer's (defaults/lib, already in
the pass), as are the tests named preview-*.test.ts: they test the library,
and their async bodies go with it. Preview's own routing (a `preview.show`
for its slot, `preview.last` while it has the keyboard) is tested in
scripts/file-tree-open.test.ts.

| weakness | where | now |
|---|---|---|
| none of its own: wave 0's library move left it a subclass of the viewer that reads two shared keys through Schemas | main.ts | |

**Wave 1: agent-graph, done (2026-11-23).** The whole mod in the Effect pass
(`effect_sources` names `defaults/mods/agent-graph`): its findings fixed (422
before), its guard.ts gone, every shape a Schema (claude.ts: a session file,
an agent's meta, a journal line, a transcript line and its blocks, an agent,
a run, the packed snapshot; state.ts: the terminals, its props, the session,
the cache entry, what a copy remembers), the cache through `mapOf`
(`agent-graph.cache`, entry by entry). Its reads through `Exec` (the
snapshot, a feed, the tokens, a session file, the parents of nested agents)
and `Files` (the workflow scripts), the ask through `Hc`, focusing the
terminal through `Commands`, the shown space through `Workspace`. A copy
attaches in `init` (fx.ts): the poll (a read, a redraw, a pause; a read that
hangs given up after 15 s) and the command loop are runs on it, the poll
under one key (picking a node or a session reads at once, the read under way
gives way). Its tests run on scripts/agent-graph-host.ts (the kit's test
layers, one herdr stand-in; the snapshot script on a real shell over a
scratch ~/.claude). What a read of it showed, and what closed each:

| weakness | where | now |
|---|---|---|
| The snapshot script read times with BSD `stat -f %m`: on Linux GNU stat printed file-system status there, so every agent's times were wrong | claude.ts | GNU `stat -c %Y` first, then BSD's, then 0 (as notifications' records); scripts/agent-graph.test.ts runs the script for real |
| A read that couldn't run (`exec`, `readTextFile`, `hc`) was `catch(() => null)`: an ask that never arrived said nothing | claude.ts, navigate.ts | `ExecError` / `FileError` caught by tag where a smaller read can leave something out (named: "the next poll asks again"); the snapshot's said on the pane ("The session can't be read: …", the last read stays); a failed ask is a toast |
| The poll was `cx.timer.every` and `cx.spawn` with its own generation counter and busy stamp, and the command loop `cx.spawn` over `nextCommand()`, running on after the pane closed | main.ts, reading.ts | runs on the copy's runtime under one key, ended by `close()` |
| `Date.now()` in every age, run time, the folder's last-drawn stamp and gg's timing | claude.ts, state.ts, graph.ts, feed-view.ts, stats-view.ts | the runtime's Clock: one read per render (`v.now`), `Clock.currentTimeMillis` in the reads |
| The cache and what a copy remembers through `JSON.stringify` / `JSON.parse` and guards | reading.ts, state.ts | Schemas (`fromJsonString`), `encodeOption` for the "did it change" compare |
| h j k l moved the selection but let the key go on to the window | main.ts | taken like every other key of the graph |
| No menu on a node: its actions only by key or the details' chips | graph.ts, viewport.ts | node-menu.ts: at the press on a right-click, beside the selected node on `m`, the session's in the middle with nothing selected (@fireflies/menu-place); the same actions with their keys |

Left: its tests load the mod after `mock.module("herdr")` and `await import` at
the top (as git's and notifications' do): the views read the theme, props,
settings and the shown space from herdr directly in a render.

**Wave 1: databases, done (2026-11-23).** The whole mod in the Effect pass
(`effect_sources` names `defaults/mods/databases`): its 2,639 findings fixed,
its guard.ts and guards.ts gone. The clients (psql, mysql, sqlite3 through
`sh`), `security`, `direnv`, kubectl's forward through `Hc` and `mktemp` /
`rm` run through `Exec`; connections.json, the history, the query tabs and
the exports through `Files`; libSQL's HTTP through `fetchClient` and
`policy` with no retry (fx.ts `Libsql`: a statement may have landed). Each
copy attaches to the mod's runtime (app.ts) in `init`; its opening, command
loop, tick, every read (reads.ts: one per panel, stoppable, a late one left
unheard), every run of SQL, the connection checks, the forward's start and
the folder's environment are runs on it, ended by `close`. The query tabs'
save and the private folder's removal run on the mod's runtime after the
copy's runs are interrupted (as github's cache write). The pickers stay
`Effect.promise` over herdr's `pickFile` / `pickFolder` at the edge (they
don't reject; Developer, 2026-11-23). Its tests run the window's effects
through scripts/databases-host.ts (`viewRun` on the mod's runtime over the
herdr stand-in, `runReal` / `realServices` for real programs and files on
the kit's test layers). What a read of it showed, and what closed each:

| weakness | where | now |
|---|---|---|
| A write another window beat, a file it couldn't read and one it couldn't write all looked alike: any failure retried five times and dropped | store.ts | retried on `StaleFile` alone; a `FileError` or a file of another shape (`DecodeError`, "left as it is") is said |
| A keychain that couldn't run read as "no password" | secrets.ts | `KeychainError` / `ExecError`, said where the password was wanted |
| Every read, run, check and timer a `cx.spawn` or `cx.timer`: nothing stopped them when the window closed | main.ts, reads.ts, session.ts, connstate.ts, forward.ts | runs on the copy's runtime; `fx.close()` ends them |
| A run the stop killed stayed "running…" in the Log | session.ts | settled as stopped (`ok: false`) when interrupted |
| The folder's environment, interrupted while loading, left the runs waiting on it waiting for ever | folderenv.ts | its `Deferred` is released whatever ends the load |
| Closing a query tab, closing the others, or disconnecting built the tabs' save and dropped it: the tabs were kept only at the next tick, and a disconnect's not at all | act-grid.ts, menus.ts, actions.ts | run on the window, with the tabs as they were when asked (databases-view.test.ts) |
| The kept column arrangements decoded whole: one entry of another shape dropped every table's | columns.ts | the kit's `mapOf`, entry by entry |
| The dragged sizes a hand-made guard | layout.ts | `@fireflies/dividers`' `SizesSchema` |
| A pane's slot from `Date.now()` and `Math.random()`; a history entry's age read the clock itself | opening.ts, menus.ts | the runtime's Clock and Random; one clock read per menu |
| JSON written with `JSON.stringify` (a label, a request body, the tabs, an export) | kube.ts, hrana.ts, queries.ts, export.ts, grid.ts | through Schema (`encodeEffect` where it runs in an effect) |

**Wave 1: file-tree, done (2026-11-30).** The whole mod in the Effect pass
(`effect_sources` names `defaults/mods/file-tree`): its 1,000 findings fixed,
its guard.ts gone, every shape a Schema (props, filters, the cut, the
preview split's shares, the changes record, the titles and paths through the
kit's `mapOf` / `listOf`). Its listings, git's marks, the file operations,
the trash probe and nvim's `--remote` run through `Exec`; the folder watch
is the kit's `Files.watch` stream; the app's file index is the mod's own
`TreeApp` (fx.ts, `Effect.tryPromise` at the edge); "is Databases installed"
is @fireflies/viewer's `databasesInstalled` on the mod's `Files`. Each copy
attaches in `init`: the reads, the watch (one key: rooted elsewhere, the new
watch replaces the old), the search (one key: latest wins), the poll, the
command loop and every UI wait (focus's retries, the selection's rest, a
line's 8 s, the copied note, a drag's unfold and edge scroll) are runs on it,
ended by `close`. Opened without a folder it lists the shown space's (the
kit's `hereOf`). Its tests run on scripts/file-tree-host.ts (the mod copied
and loaded synchronously, its services through fx.ts `useServices`, timers on
the test's clock, commands on a Queue; no async bodies). What a read of it
showed, and what closed each:

| weakness | where | now |
| --- | --- | --- |
| Nothing ended with the pane: the 15 / 30 s poll (`cx.timer.every`), the folder watch, the command loop and every read went on after it closed (it had no `close`) | main.ts, tree.ts | runs on the copy's runtime; `close()` interrupts them all (file-tree.test.ts: after close, a change and a minute of the clock run nothing) |
| Rerooted, the old folder's watch went on until its next change, then read the tree again for nothing | tree.ts | the watch is one keyed run: the new root's replaces it at once |
| git that couldn't run (`.catch(() => null)` on four reads) looked the same as "not a repository" | tree.ts | `ExecError` caught by tag where git is optional (no marks, the tree as listed); a folder that can't be listed says its own line ("Cannot list this folder", or sh's) |
| A trash probe that couldn't run was kept as "no trash" for the pane's life: every later delete said permanently | file-ops.ts | not kept: the next delete asks again (file-tree.test.ts "a trash probe that couldn't run…") |
| The search's index calls were counted by hand (`seq`) and its re-ask while indexing was a timer that could outlive the query | search.ts | one keyed run (latest wins, the earlier one interrupted), the re-ask a sleep inside it |
| Each line said, each copy and each focus try queued a timer of its own, checked by a stamp when it fired | main.ts, opening.ts, search.ts, look.ts, drag.ts | keyed runs: the next replaces the one before (the selection's rest, the line's clear, the copied note, the unfold, the edge scroll) |
| "Is Databases installed" was a promise over the app's own Files, outside the mod's services | main.ts | `databasesInstalled` on the mod's `Files` (a test gives the file) |
| `Date.now()` (clicks, gg, a line's stamp, the changes record, the preview pane's ask), `Math.random()` (a web pane's slot), `JSON.stringify` (nocturne.reveal's and browser.open's argument) | input.ts, main.ts, routing.ts, file-ops.ts, search.ts, opening.ts, logic.ts | the runtime's Clock and Random (fx.ts `nowMs`, `newSlot`); the arguments through Schema |
| Opened with no folder (`mod.open`, `pane.split {mod}`) it listed home | main.ts | the shown space's folder and machine (`hereOf`), else home |
**Wave 1: finder, done (2026-11-30).** The whole mod in the Effect pass
(`effect_sources` names `defaults/mods/finder`): its 129 findings fixed, its
guard.ts gone. `test` and git run through `Exec`, the preview's reads
through `Files`, fff's `findFiles` / `grep` through the mod's own `Search`
service (search.ts), the folder for a picker opened without one through the
kit's `here`. Each copy attaches to the mod's runtime (fx.ts, `useServices`
for tests) in `init`; its command loop, folder, searches, previews and the
box's first focus are runs on it, ended by `close`. Its tests run on
scripts/finder-host.ts (fff's answers as values or effects, a Deferred for a
slow one; the key commands nocturne's opener sends reach the picker's loop
through a queue; a clock the test moves). What a read of it showed, and what
closed each:

| weakness | where | now |
|---|---|---|
| Opened outside nocturne (`mod.open {name: "finder"}`) it said "No folder" | main.ts `init` | the shown space's folder by the kit's `here` (test: "opened without a folder…") |
| Its searches were `cx.spawn` promises with a `seq` counter: an older answer was dropped but its work ran on, and nothing stopped them when the picker closed | `query` | keyed runs (`query`, latest wins): typing interrupts the wait and an older search; `close()` interrupts all (test: "closing the picker ends its runs") |
| The scanning re-ask was a `cx.timer.after` that re-entered `query` from outside | `query` | the same run sleeps and asks again, so a key typed meanwhile takes it over |
| Typing's pause was a `typed` counter over `cx.timer.after` | `typing` | a keyed run that sleeps first (the next key restarts it) |
| The preview's read swallowed every failure as "can't show this file" (a missing file and a refusal alike), and a `want` field guarded against late loads | `loadPreview` | `Files.read`: none says "this file isn't there any more", a `FileError` says the app's reason; a keyed run (`preview`) instead of `want` (test) |
| `git rev-parse` failure was `.catch(() => null)` | `findRoot` | `Effect.option`, the reason beside it (not a repository, or no git: the folder itself) |
| `test -d` that couldn't run was a try/catch returning null | `findRoot` | `Effect.match` on `ExecError`: can't tell counts as there, said beside it |
| Props and the opener's note read with guard.ts; `settings().zoom \|\| 1` let a negative zoom through | main.ts, parts.ts | `PickerPropsSchema`, `OPEN` as a kit `sharedKey`; a zoom that isn't positive is 1 |
| The commands loop (`cx.spawn` + `for (;;)` + try/catch on `nextCommand`) never ended | `init` | a run on `Commands.next`, interrupted in `close()` |
| The box's first focus was a `cx.timer.after` that outlived a picker closed within 200 ms | `init` | a run that sleeps, ended by `close()` |
| `findFiles` / `grep` called from the view (no seam: each test file replaced the herdr module its own way, and waited with `setTimeout`) | main.ts, the tests | `Search`, its refusal a tagged `SearchFailed` handled by tag (the note); one stand-in (finder-host.ts) and no promise in the tests |
| `Date.now()` twice per search | `searchNow` | `Clock` |

**Wave 1: markdown, done (2026-11-30).** The whole mod in the Effect pass
(`effect_sources` names `defaults/mods/markdown`): its 143 findings fixed,
its guard.ts gone. The file is read through `Files.read(path, { on })`, its
folder followed with `Files.watch` (a poll every 4 s on another machine, or
where the folder can't be watched), a ticked task written with `Files.write`
over what was read, the pictures copied with @fireflies/markdown's
`imageCopy` and the system's opener run through `Exec`. Each copy attaches
to the mod's runtime (fx.ts, `useServices` for tests) in `init`; its reads
(keyed: a newer one takes over), the watch or poll (keyed: a newer file's
takes over), writes, copies and command loop are runs on it, ended by
`close`. Failures with no line of their own (a refused write, an opener that
can't open the file) are toasts. Its tests run on scripts/markdown-host.ts
(the kit's `filesTest` with other machines and unwatchable folders, its
`changed` for a folder's changes; a clock the test moves). What a read of it
showed, and what closed each:

| weakness | where | now |
|---|---|---|
| A ticked task's write that failed for any reason (another program wrote the file, a full disk) reloaded silently | `tick` | `StaleFile`: the file as it is now, the tick not made; a `FileError`: the same, and the reason as a toast (test: the stale write) |
| The system's opener for a link was `exec(…).catch(() => null)`: a file nothing opens did nothing, silently | `link` | `execOk` as a run: its last words as a toast (test) |
| A folder that couldn't be watched (`watchFolder` refused) ended the watch: the page went stale for good | `watch` | `Files.watch`'s `FileError` falls back to the 4 s poll another machine's file has (test) |
| The poll of another machine's file was a `cx.timer.every` set in `init`: nothing stopped it while the copy lived, and a local file opened from there by a link was polled and watched both | `init` | a keyed run per open (`watch`), interrupted by the next open and by `close` (test: "closing the viewer ends its runs") |
| The watch loop and every read were `cx.spawn` promises guarded by a `gen` counter: an older read's work ran on | `load`, `watch` | keyed runs (`load`, `watch`): a newer one interrupts the older |
| A read's failure (too big, not allowed) was a caught `Error` whatever it was | `load` | `Files.read`: none says "it isn't there", a `FileError` gives the app's reason on the page |
| Pictures' copies through `cacheImage`, a promise per picture nobody held | `loadImages` | `imageCopy` runs on the copy (a picture that can't be copied shows as its link, said beside it) |
| The commands loop (`cx.spawn` + `for (;;)`) never ended | `init` | a run on `Commands.next`, interrupted in `close()` |
| A rename's follow-up was a `cx.timer.after(0)` from the render | `render` | a keyed run (`follow`) |
| Props and the slot maps (`markdown.titles`, `markdown.paths`) read with guard.ts; `settings().zoom \|\| 1` let a negative zoom through | main.ts | `MarkdownPropsSchema`, the kit's `sharedKey` over `mapOf(Schema.String)` (entry by entry); a zoom that isn't positive is 1 |
| gg's second press timed with `Date.now()` | `key` | the runtime's `Clock` |
| The viewer's test evaluated its files' text with the imports dropped, with stand-ins for every import | scripts/markdown.test.ts | markdown-view.test.ts imports it for real on one stand-in |

**Wave 1: editor, done (2026-11-30).** The whole mod in the Effect pass
(`effect_sources` names `defaults/mods/editor`): its 2,286 findings fixed
(by hand and by codemods over the lint's own spans: Effect's `String` and
`Array` for the native calls, ≈550 sites; explicit tests where a condition
wasn't a boolean, ≈520 sites, each by the operand's type), its guard.ts and
guards.ts gone. Its IO is on its runtime (fx.ts): files through the kit's
`Files` (`read` with `on`, `write` over what was read, `watch`),
programs through `Exec`, its commands through `Commands`, and the language
servers as the mod's own `Lsp` service (lsp.ts: `start`, `request`,
`notify`, `next`, `release`; herdr's promise calls wrapped at the edge with
`Effect.tryPromise`). Each pane attaches in `init`; its reads (keyed per
file: a newer one takes over), watches and polls, saves, formats, hover asks,
the servers' starts and messages, its waits and the command loop are runs on
it, ended by `close()` (a scratchpad's waiting write flushed first). The
kept direnv environments are envrc's `keptEnvsIn`, the scratchpad's save
scratch's `AutosaveFx`. Its tests run on scripts/editor-host.ts (the kit's
`filesTest` with other machines and unwatchable folders and a write held on
a `Deferred`; `Exec`, `Commands` and `Lsp` whose answers are values or
effects; the pane's timers on a clock the test moves), with no async bodies,
promises or sleeps; scripts/editor-look.test.ts holds its look. What a read of
it showed, and what closed each:

| weakness | where | now |
|---|---|---|
| Every server answer (hover, definition, diagnostics, progress, capabilities) was read by hand through guards.ts: a reply of another shape could throw inside a draw or a key | lsp-client, lsp-replies, logic | `request(method, schema)` decodes each answer per method (`HoverSchema`, `LocationsSchema`, `PublishedDiagnosticsSchema` entry by entry through `listOf`, `ProgressParamsSchema`, `ServerCapsSchema`); another shape is "nothing here" |
| A question a newer one replaced was told from a failure by matching the error's words in each caller | card, lsp-client | lsp.ts makes it a tagged `LspCancelled` once, at the edge; a refusal is `LspFailed` with the server's words |
| The server's message loop and the command loop were `cx.spawn` promises that never ended | lsp-client, pane-start | runs on the pane's runtime (one listener per server for every tab), interrupted by `close()` (test: one listener, the server released when the pane goes) |
| Waits (the card's leave and focus checks, a goto laid out, the kept scroll, a change sent after typing, the progress redraw) were `cx.timer.after` callbacks guarded by counters | card, card-view, find, file-io, lsp-client | keyed runs: a newer one interrupts the older, all end with the pane |
| A folder that couldn't be watched ended the watch: the tab went stale for good | file-io `watch` | `Files.watch`'s `FileError` falls back to the poll another machine's file has |
| A save that failed was told apart by the error's words ("changed outside") | file-io `save` | `StaleFile` (the conflict line: reload theirs or keep mine) and `FileError` (its reason in the bar) are tags, told by `Predicate.isTagged` |
| The kept environments and the scratchpad's autosave were promise objects over the app's calls and a cx's timer | lsp-client, pane-tabs | envrc's `keptEnvsIn`, scratch's `AutosaveFx`; a scratchpad's waiting write flushed in `close()` before its runs end |
| The clipboard's picture was `exec(osascript…).catch(() => null)` | images | `readClipboardImage` over `Exec`: a tool that fails or can't run is "no picture" (test per system) |
| Props, the shared slot maps (`editor.titles`, `editor.paths`), the kept tabs, a moved file's note and the hand-over between panes were read with guards and written unchecked | pane-kit, tabs, pane-tabs | `PanePropsSchema`, the kit's `sharedKey` over `mapOf`, `KeptTabsNoteSchema`, `MovedNoteSchema`, `HandoverSchema` (written through `encodeOption`) |
| Times and new slots from `Date.now()` and `Math.random()` | pane-tabs, images, lsp-client | the runtime's `Clock` and `Random` (`nowMs`, the kit's `localTime` for a picture's name) |
| The rendered view copied the rest of the text for every search from a place | rendered-*, strings.ts | `indexFrom` searches on from the place (a cached global regex's `lastIndex`) |
| Thirteen test files each built their own herdr, waited on counted microtasks and real `setTimeout` sleeps | scripts/editor-*.test.ts | one stand-in (editor-host.ts), `Deferred`s for a late answer or a slow write, the host's clock |

**Wave 1: browser, done (2026-11-30).** The whole mod in the Effect pass
(`effect_sources` names `defaults/mods/browser`): its 523 findings fixed (by
hand and by a codemod over the lint's own spans, its boolean rewrites checked
one by one), its guard.ts gone: props, the tab menu, the saved tabs (read entry
by entry, `listOf`), the commands' JSON (`open:`, `show:`, `tab_act:`,
`reopen:`) and every web view event (one `Schema.Union` on the event's name)
are Schemas; the shared records are the kit's `sharedKey`s (`mapOf` for the
titles, icons, shown tabs and inspectors; the shelf's pins `listOf` a
`StructWithRest`, so a record keeps the fields of its own nocturne or another
mod gave it). The web views' event stream is the mod's `WebViews` service
(fx.ts, `Effect.tryPromise` at the edge); the favicon cache is read with the
kit's `Files.list` and a favicon fetched by curl through `Exec` (the engine's
fetch gives text, and the icon is a binary written into the cache folder: not
`fetchClient`). Each copy (a web pane, its inspector pane, a tab's menu)
attaches in `init`: the events loop, the command loop, the shown tabs' poll,
the favicons and every wait (the bar's focus retries, a new page taking the
keyboard, the player's move, the inspector's pane being found) are runs on it,
ended by `close`. Its tests run on scripts/browser-host.ts (a copy of the mod
per web pane, each with its own services through its fx.ts; one clock;
commands on a Queue; no async bodies). What a read of it showed, and what
closed each:

| weakness | where | now |
| --- | --- | --- |
| Nothing ended with the pane: its events loop, command loop and the 500 ms poll of the shown tabs (`cx.spawn`, `cx.timer.every`) went on after `close` (which only dropped its records); an inspector's loops too | startup.ts, inspector.ts, main.ts | runs on the copy's runtime; `close()` interrupts them all (browser.test.ts: a command after close reaches nothing) |
| The favicon cache was listed by running `ls` with `.catch(() => null)`: a folder it couldn't read looked empty, said nothing | publish.ts | `Files.list` (no program); a `FileError` is said once (the toast), and the fetches still go: they wait on a `Deferred` released whatever ends the listing (test) |
| A fetch that couldn't run (`.catch(() => null)`) and one that failed looked alike | publish.ts | `ExecError` caught by tag where the web mark is the answer, named beside it |
| pip.popIn's `then` read through a property descriptor so the guard's object wasn't a thenable | page-events.ts | decoded as `after` (`Schema.encodeKeys`), the event union proven where it comes in |
| A pinned tab wrote the shelf's records back through a guard; a Schema struct would drop another mod's own fields | tabs.ts | `StructWithRest` over JSON: a record's own fields kept (test) |
| Commands' arguments and the saved tabs built with `JSON.stringify`; the slot from `Math.random()`, a pin's time from `Date.now()` | tab-menu.ts, media.ts, tabs.ts, main.ts | encoded through their Schemas; the runtime's Random and Clock (fx.ts `newSlot`, `nowMs`) |
| Every wait a `cx.timer.after` that could fire into a closed pane | address.ts, page-events.ts, tab-menu.ts, startup.ts, inspector.ts | `view.later`: a run on the copy's clock, ended by `close` |

**fireflies-k8s (its own firefly, wave 2 timing: after wave 0's libraries
exist, in its own repository).** Developer: "k8s too!". 33.9k lines in 79
files under mod/; the Effect pass over it today: 2,049 findings
(strict-boolean-expressions 1,337, prefer-effect-array 432,
prefer-effect-string 186, async-function 28, prefer-effect-record 23,
global-date 19, prefer-effect-match 12, global-json 9, node-builtin-import 2,
global-random 1), 79 of them in its copies.

| what | where | to fix in the conversion |
|---|---|---|
| runs | `kubectl` (kubectl.ts: every call with `--context`, `-n`; `Exec` its seam, 15 s reads), `argocd` (`app diff`, 60 s), `sh` (finding database clients, `command -v argocd`), `hc` (port-forwards as terminals in panes) | `Exec` from the kit replaces its own seam one for one; a kubectl failure is a tagged error with kubectl's last stderr line |
| decodes | kubectl JSON lists and objects (objects.ts `isKList`, guards.ts), the secrets template's tab lines and one secret's base64 values (secrets.ts, its own base64: the engine had no atob then), Argo's Application objects (argo.ts), metrics-server answers, its settings (settings-keep.ts), kept state and handovers in `shared()` (host.ts), edits being tracked (edit.ts) | 143 guard calls become Schemas; base64 through `Buffer` or Effect's `Encoding`; the edits and handovers as `sharedKey`s |
| timers and watches | `cx.timer.every` 500 ms (feeds' tick), 4 s (window beat), 2 s (edited files); feed.ts's own back-off (doubling to 30 s, a slow read waits twice its time) | one `fx.run` per loop with `Schedule.spaced`; feed.ts's back-off as a `Schedule` (`exponential` capped, `modifyDelay` for the slow read); `fx.close()` ends them with the window |
| HTTP | none (kubectl and argocd speak to the clusters) | |
| swallowed | 7 `catch(() => null)` (readTextFile of its settings and of the databases mod, `hc` starting a forward, the clients script, `argocd app diff`): a forward that didn't start, or a settings file it couldn't read, says nothing | each a tagged error shown on its row or the window's note |
| finds other mods | reads `<app home>/mods/databases/…` to know whether Databases is installed | its `mod.json` read through the kit's `Files` (`<appHome()>/mods/databases/mod.json`, as @fireflies/viewer's `databasesInstalled` does; a `FileError` counts as not installed). Not by its command: `commands()` lists the app's commands only, never a mod's own (herdr.d.ts), so `databases.connect` can't be looked up; the hand-off itself still runs the command |

Its copies of shared files, and what replaces each (all from wave 0):

| its copy | state | replaced by |
|---|---|---|
| `guard.ts` | same as Fireflies' | Schema (gone) |
| `form-keys.ts` | same as Fireflies' | `@fireflies/form-keys` |
| `keyhelp.ts` | older (before themes: `t.ansi0` where Fireflies' has `edge(t)`) | `@fireflies/keyhelp` |
| `menu-place.ts` | older (before the menus firefly's `overlayOf`) | `@fireflies/menu-place` |
| `dividers.ts` | older copy of databases' (before themes) | `@fireflies/dividers`: wave 0a moves databases' `dividers.ts` too, since k8s carries it |
| `tones.ts` | none yet (it predates themes) | `@fireflies/tones` |

The copies have already drifted across the two repositories (three of
five): libraries end that, the mod gets what the app serves.

The firefly, in fireflies-k8s: set the repository up as "Mods outside this
repository" says, entry by `import()` as there, then convert as any mod,
done meaning the same (its whole `mod/` in its Effect pass, green).

**Wave 2 (one firefly, as soon as one of wave 1 reports).**

| firefly | mods | lines | findings |
|---|---|---|---|
| small | procs, scripts, pip, diff, equalize-panes | 8.3k | 1,293 |

About 2,500 findings is a firefly's share: wave 1's six are near it.

**Wave 2: diff, done (2026-11-30).** The stub (main.ts) in the Effect
pass (`effect_sources` names `defaults/mods/diff`): its 15 findings fixed,
its guard.ts gone. Its props through a Schema that keeps git's own fields to
hand on (`StructWithRest`), the windows it notes (`git.window`,
`github.window`) through `Shared` and the readers' shapes, the panes through
`Workspace`. The hand-over and the command loop are runs on the mod's
runtime, ended by `close()`; the overlays and `pane.split` (its `props` is an
object, which `Commands.run` doesn't take) are herdr's calls inside
`Effect.sync`. Its tests run on scripts/diff-host.ts (the kit's test layers,
one herdr stand-in, recorders); nocturne's tree is the one integrate drew
(scripts/fixtures/diff/nocturne.json). What a read of it showed, and what
closed each:

| weakness | where | now |
|---|---|---|
| Its pane was found by comparing props as JSON text: the same props with their keys in another order (a saved tab) didn't match, and the stub stayed in place of git | `handOver` | compared as values (`Equal.equals`, key order aside; test) |
| The command loop was a `cx.spawn` that never ended, and the stub had no `close()` | `init` | a run on the copy's runtime; `close()` ends it (test) |
| The windows it notes for the toggles were written unchecked, the beat from `Date.now()` | `handOver` | `sharedKey`s on the readers' shapes, the beat from the runtime's Clock |
| The hand-over waited on a `cx.timer.after(0)` | `init` | a run that yields once first (after `init`, as before) |

**Wave 2: equalize-panes, done (2026-11-30).** The popup (main.ts,
scopes.ts) in the Effect pass: its 21 findings fixed, its guard.ts gone. Its
props through a Schema, the panes through `Workspace`, the command a row runs
through `Commands`; nothing in it waits, so it has a runtime and no copy's
handle: a render reads and a pick runs through `runtime.now`. Its tests
(scripts/equalize-panes-view.test.ts on scripts/equalize-panes-host.ts) press
its keys and point at its rows through the handlers its render hands gpui;
nocturne's trees are the ones integrate drew (three panes, the cursor moved,
a lone pane: scripts/fixtures/equalize-panes/nocturne.json).

| weakness | where | now |
|---|---|---|
| Its own copy of nocturne's `dither()` (zoom and Retina factor read again) beside `flat()` for the plain look | main.ts | the look library's `fill`, `rule` and `lit` |
| What a row ran went straight to herdr's `run`: no test saw which command left, only the scopes' table | main.ts `pick` | `Commands.run`; the tests check the command and its arguments per key, enter and click |
| The key handler was one closure inside the render, out of reach of a test | main.ts | `key()` and `step()`, called by the render's handler (tests press through it) |
| A plain layout drew nocturne's square edge-toned frame and bare key letters | main.ts | upstream's popover (`frameBox`), the selected fill, keys as `kbd` chips |

**Wave 1: nocturne, done (2026-11-30).** The whole mod in the Effect pass
(`effect_sources` names `defaults/mods/nocturne`): its 2,822 findings fixed,
guard.ts and guards.ts gone (schemas.ts holds its shapes: the terminal
listing, labels, stored commands, a mod's titles), every shared key through
the kit's `sharedKey`, `listOf` and `mapOf`, no async code left. Each copy
attaches to the mod's runtime in main.ts (fx.ts `attach`) and hands its
role the handle (`init(props, cx, fx)`): the sidebar's command loop
(sky-commands.ts), its settle tick and clock, the strip's git poll, script
jobs, run tracking and sudo prompt watch, the header's poll, the spaces'
repo scan, the welcome's machines and the keys screen's commands are runs on
it, ended by `close()`. An act that must finish after the copy that asked
closes (a label written from a menu, the jar's order, a toast's action, the
launchers' read) runs on the mod's runtime (`act`). Every render is one
draw (draw.ts `freshDraw` in main.ts): the terminal listing read and
decoded once, each shared key decoded at most once, so no decode sits in a
per-row path; scripts/nocturne-draw-cost.test.ts counts one draw's reads and
decodes with 14 agents and with 28 and holds them equal. Nocturne's look is
unchanged: its element tree, recorded in 24 states (sidebar, rail, strip,
headers, every menu, toasts, the palette and its full entry list, the
dialogs and screens), is byte-identical to integrate's. What a read of it
showed, and what closed each:

| weakness | where | now |
|---|---|---|
| The sidebar's command loop, settle tick and clock, the strip's five timers, the header's poll, the spaces' repo scan and the screens' loops were `cx.spawn` / `cx.timer.every`, running on after the copy closed | sky.ts, tabs.ts, header.ts, spaces.ts, screens.ts | runs on the copy's runtime (main.ts attaches one per copy), ended by `close()` |
| Every read of outside data a hand-made guard (guard.ts, guards.ts) | every file | Schema (schemas.ts; the kit's `sharedKey`, `listOf`, `mapOf`, `decodeJsonOption`) |
| Decoding every read through Schema would have put a decode in every row and sort comparison (the 2026-11-16 budget failure) | the sky, the strip, headers | draw.ts: the listing decoded in one call, each shared key once per draw; a test counts them |
| A launcher's mod.json in another shape dropped the launcher without a word; a mods folder that couldn't be listed emptied the list | launchers.ts | said once per mod (a toast saying where it differed); an unreadable folder leaves the list as it was |
| Label writes (pin, name, jar order, stamps), `hc read` / `hc get`, git status, `machine ls`, the reveal and the reduced-motion ask swallowed every failure (`.catch(() => {})`) | kit.ts, meadow.ts, scripts.ts, prompt.ts, screens.ts, files.ts, flight.ts | a user's act says its failure in a toast (`act`); a poll that asks again catches `ExecError` by tag, its reason beside it |
| Jobs, run tracking, the sudo watch, the port count and gridify kept "busy" booleans that stayed true if a promise never settled | jobs.ts, scripts.ts, prompt.ts, procs.ts, gridify.ts | a `Semaphore` (`withPermitsIfAvailable`), released however the run ends |
| An app call that throws (`editor.open`, the clipboard, the app's folder, the folder picker, the agents a machine knows) inside `try {} catch {}` | scratchpad.ts, newspace.ts, newmenu.ts | `HostError` (fx.ts `host`, `pickFolder`, `knownAgents`), caught by tag and said |
| `Date.now()`, `Math.random()` and `new Date` in about 70 places | every file | `nowMs` and `randomId` on the runtime's Clock and Random; the sky's clock through `localTime` |
| Values compared and quoted as `JSON.stringify` text (the strip's cursor, the launchers, the space rows, a key's label, `browser.show`, `databases.connect`) | tabs.ts, launchers.ts, spaces.ts, keymap.ts, kit.ts, databases.ts | Schema equivalence and encode |
| The 2026-11-16 mechanical rewrite turned `naming && input` into `naming != null && …` (a boolean is never null): the name field would have shown under every firefly | meadow.ts | fixed before it shipped; every comparison of a boolean or non-nullable value with null checked (type-aware, none else) |

Left: most of nocturne's tests keep their own herdr stand-ins (the draw-cost
test is on scripts/nocturne-host.ts, the one to move them to); the plain look
(docs/plain-look.md, nocturne's rows) is its own step.

**Wave 2: win98, left as it is (2026-11-30).** Fireflies 98 is a stock
JavaScript mod (about 3.7k lines of .js run in the engine: the taskbar, the
dialogs, Mines, Solitaire, Clippy), and docs/mods-typescript.md keeps the stock
JavaScript mods as they are; Developer's ask was the TypeScript mods. Its only
.ts files are art/generate.ts, sheet.ts and sounds.ts: Bun scripts that draw
its icons and synthesize its sounds with ImageMagick and FFmpeg, run by hand,
never in the engine, and left out of tsconfig and both lints on purpose (the
kit's services, over herdr, don't reach them). Not in `effect_sources`. What
the Effect pass would say of the folder today: about 470 findings, 430 of
them in the .js (strict-boolean-expressions 328, prefer-effect-array 47); its
async work is the taskbar's (`exec` for the app's age and the programs found,
the command loop), the Run dialog's `hc machine ls` (`JSON.parse`) and the
games' clocks. Converting it to TypeScript and Effect is its own job, for
Developer to ask for.

**Wave 2: pip, done (2026-11-30).** The player in the Effect pass: its 133
findings fixed, its guard.ts gone, split by concern (main.ts the view, its
⋯ menu and keys popup; controls.ts the bar's controls and fitting; state.ts
the Schemas and shared keys; player.ts and fx.ts the native view as a
service and the runtime; acts.ts what a copy does). Its props, the shared
keys it shares with browser (`pip.snap`, `pip.pane`, `pip.player`), the
view's events and its `state` answer through Schemas; the panes and focus
through `Workspace`, flat commands through `Commands`; the native view through
`Player` (`next` over `nextNativeViewEvent`, a `PlayerGone` when it can't be
heard; `call` over `nativeViewCall`, a `PlayerRefused` with the app's words).
Each copy attaches in `init`: the event loop, the command loop, the first
sync, the pane's give-up and the chip's watch are runs on it, ended by
`close()`. Its tests (scripts/pip.test.ts on scripts/pip-host.ts) send the
view's events and the key commands through queues, move the copy's clock,
and compare nocturne's draws to the ones integrate drew (eight states:
scripts/fixtures/pip/nocturne.json). What a read of it showed, and what closed each:

| weakness | where | now |
|---|---|---|
| The event loop and the command loop were `cx.spawn`s nothing ended; `close()` only cleared `pip.player` | main.ts `init`, `close` | runs on the copy's runtime; `close()` ends them (test) |
| A chip's watch was a `cx.timer.every(250)` running for as long as the app did | main.ts | a run on the copy's clock, ended with it |
| `close()` was `async` for no wait | main.ts | returns the runtime's close |
| The view's `state` answer was read with a guard over `unknown` inside a `try` that swallowed every failure as "no session" | main.ts `state` | `PipStateSchema`; a refusal (`PlayerRefused`) is "no session" by its tag |
| A rejected wait for the view's events ended the loop in a bare `catch {}` | main.ts | `PlayerGone`, handled by tag |
| Its own copy of nocturne's `dither()` | main.ts | the look library's `fill` and `lit` |
| Nothing tested the events, the key commands, the timers or close: the tests built players with `Object.create` and called methods | scripts/pip.test.ts | copies made through `init` on the stand-in: events and commands through queues, the clock moved by the test, close checked (21 tests, the old ones kept) |

**Wave 2: scripts, done (2026-11-30).** The script runner in the Effect
pass: its 388 findings fixed, its guard.ts, guards.ts and here.ts gone. What
it decodes is Schema: its props, its shared keys (`scripts.deck`,
`scripts.prompts`, `scripts.recent`, `scripts.found` entry by entry,
`scripts.flake`, `scripts.handover`), the terminals and the strip's records
(`TerminalSchema`, which keeps every field and label the strip wrote), the job
queue (`listOf`), the manifests' JSON (`looseJson(schema)`) and `nix flake
show`'s two shapes. The probe and `nix flake show` run through `Exec`, `hc
read` and the password bar's ctrl-c through `Hc`, the App Management opener
through `Exec`, the folder for a deck opened without one is the kit's
`here`. Each copy attaches in `init` (fx.ts): the folder's read, the command
loop, the beat, the focus retries, an ask's expiry and the step-aside after a
move are runs on it, ended by `close()`. The job queue is still written at once
(not as an effect of the deck's): a job has to be there before the deck closes.
Its tests (scripts-*.test.ts) run on scripts/scripts-host.ts with no async
code (nocturne's jobs.ts and prompt.ts, which the runs tests drive, are
waited on with `Effect.tryPromise` at that edge); nocturne's draws are
integrate's in eight states (scripts/fixtures/scripts/nocturne.json). What a
read of it showed, and what closed each:

| weakness | where | now |
|---|---|---|
| An ended run's output that hc couldn't read showed "(its output is gone)", the reason dropped (`.catch(() => null)`) | actions.ts `showOutput` | "(its output can't be read: …)" with hc's words; a run the core no longer has is still "gone" (test) |
| The App Management opener and the password bar's ctrl-c swallowed a failure (`.catch(() => null)`) | bars.ts | runs on the copy's runtime: a failure is a toast titled Scripts (test) |
| The command loop, the 1 s beat and the focus retries were `cx.spawn` / `cx.timer`, and `close()` (async) ended none of them | main.ts | runs on the copy's runtime; `close()` ends them (test) |
| One script kept in another shape dropped the folder's whole remembered list | state.ts `FOUND` | `listOf`: that script alone is left out |
| Manifests' JSON and `nix flake show` walked by hand (`getOwnPropertyDescriptor`), `JSON.parse` in a `try` that swallowed everything | guards.ts, detect.ts, nix.ts | Schemas (`Record(String, Json)`, `looseJson(schema)` giving an `Option`) |
| Its own copy of "the folder for a pane opened without one" | here.ts | the kit's `here` |
| A pane's slot from `Date.now()` and `Math.random()`; the beat, the handover and an ask read the wall clock | place.ts, main.ts, actions.ts | the runtime's Clock and Random (`nowMs`, `randomId`) |
| A zoom that isn't positive could size the deck by it (`settings().zoom \|\| 1`) | place.ts `unzoom` | a zoom that isn't positive is 1 |
| Terminal escapes stripped character by character | state.ts `plain` | one pattern |

**Wave 2: procs, done (2026-11-30).** The process deck in the Effect pass:
its 736 findings fixed, its guard.ts gone. Its props, the shared keys
(`procs.deck`, `procs.count`, `procs.sort`, `procs.handover`), the terminals
(`listOf`, entry by entry), what a pane keeps in localStorage and the
Databases hand-off through Schemas; ps, lsof, kill and the system reading
through `Exec` (fx.ts); `alive`, `signal` and `endGently` effects, the grace
on the copy's clock. Each copy attaches in `init`: both readings, the 2 s
refresh, the quarter-second tick, the focus retries, the kill flow, a folder
asked for, the step-aside after a move and the command loop are runs on it,
ended by `close()`. Its tests (scripts/procs*.test.ts) run on
scripts/procs-host.ts (a fake machine behind the kit's `Exec`, a slow system
reading on a `Deferred`) with no async code; nocturne's draws are integrate's
in nine states (scripts/fixtures/procs/nocturne.json). What a read of it
showed, and what closed each:

| weakness | where | now |
|---|---|---|
| A kill that couldn't run was swallowed (`.catch(() => null)`) and the deck said "killed …" all the same | actions.ts `confirm`, `killHard` | "couldn't end / kill …" with the reason, the question gone (test) |
| A `ps -p` that couldn't run read as "every process ended" | logic.ts `alive` | they count as still there: the deck offers KILL instead of claiming they ended (test) |
| A folder lsof couldn't read said "can't be read" with the reason dropped | menu.ts `cwdOf` | the reason said (test) |
| The readings, the refresh, the tick, the focus retries and the command loop were `cx.spawn` / `cx.timer.every`; `close()` ended none of them | main.ts | runs on the copy's runtime; `close()` ends them (test) |
| The kill flow's grace was the caller's promise over `cx.timer.after` (`new Promise`), checked at run time for JavaScript callers | logic.ts `endGently` | `Effect.sleep` on the copy's clock (tested on a `TestClock`) |
| The tree's and rows' caches were signed with `JSON.stringify` of every terminal's fields each frame | listing.ts | compared as values (`Equal`) |
| What a pane kept and the Databases hand-off through `JSON.parse` / `JSON.stringify` | place.ts, menu.ts | Schemas (`fromJsonString`) |
| A pane's slot from `Date.now()` and `Math.random()`; the beat, notes and the handover read the wall clock | place.ts, actions.ts, main.ts | the runtime's Clock and Random |
| Its own copy of nocturne's `dither()`; `settings().zoom \|\| 1` let a negative zoom through | paint.ts | the look library's `fill`; a zoom that isn't positive is 1 |

## What "done" means for a converted mod

- **The full Effect pass is green on it**: its files are in the justfile's
  `effect_sources`, `just lint` (both passes) passes, with every rule on as
  documented here (the two off: `missing-pipeable-signature`,
  `prefer-namespace-import`; the two scoped: `unstable-api-usage` and
  `api-stability-leak` in HTTP boundary files, `deterministic-keys` in
  mods). No per-file or per-line disable in a mod; the only disables in the
  repo are the kit's: the Clock reading `Date.now()`, `localTime` reading
  `new Date`, `HttpLive` calling `fetch`, and http.ts's `pipe` handing
  `arguments` to Effect's own helper, each with its reason. A
  rule that seems wrong for a case goes to the orchestrator, not into a
  comment.
- Its own copy of guard.ts is gone; everything it decodes goes through Schema
  (a `*Schema` per shape, types from `typeof X.Type`).
- It talks to the app through the kit's services; its tests use
  `@fireflies/kit/testing`, no `mock.module` for anything but `gpui-kit`
  and `gpui-base` in draw tests.
- Its views attach in `init`, run through `fx.run`, close with `fx.close()`;
  no `cx.spawn`, no `cx.timer.every` left for data (`.loop`/`.frames` stay
  for animation).
- Its HTTP goes through `policy`.
- No `catch(() => null)`; each failure is a tagged error, handled by tag or
  shown.
- Its weaknesses table, like the pilot's, in its commit message's body or
  this page.
- Its bun tests pass unchanged or stronger; a screenshot matches before.

## Sources

Read in Effect-TS/effect at 3d13d1e (effect 4.1.4), packages/effect/src:
`Effect.ts` (`callback`, `tryPromise`, `retry`, `Retry.Options`), `Scheduler.ts`
(`MixedScheduler`'s setTimeout fallback), `internal/effect.ts`
(`ClockImpl.sleep`, `callbackOptions`' AbortController), `Clock.ts`,
`ManagedRuntime.ts`, `Context.ts`, `Layer.ts`, `Schema.ts` (`TaggedError`,
`fromJsonString`, `decodeUnknownEffect`, `encodeOption`), `Schedule.ts`
(`exponential`, `jittered`, `modifyDelay`), `Random.ts` (the module-level
`TextEncoder`), `http/HttpClient.ts` (`make`, `makeWith`, `retryTransient`,
`timeout`, `isTransientResponse`), `http/HttpClientResponse.ts`,
`http/HttpClientError.ts`, `http/Headers.ts` (`parseRetryAfter`),
`http/HttpBody.ts`, `testing/TestClock.ts`; LLMS.md. Effect-TS/tsgo at
9ada5da: README.md (supported versions, `effect-tsgo oxlint`), docs/README.md
(Oxlint setup), docs/rules/*.md, oxlint-presets/. Effect-TS/language-service
at cb91d70: README.md (TypeScript 7 → @effect/tsgo). dmmulroy/anti-slop at
13909c9: README.md, src/effect/.
