// The Databases window (databases): a floating window over the tab with the
// shown space's connections, toggled by nocturne.databases (the palette,
// "+ new" > Databases, the git mark's menu). The window says it's open in
// shared(WINDOW) and renews that every few seconds, so a stale note (an app
// restart) doesn't swallow a press.
//
// Another mod hands it a connection (the contract in docs and briefs:
// procs3's ports, the Kubernetes mod's port-forwards, the files pane's *.db):
//   nocturne.databases:{"kind": …, "name"?, "host"?, "port"?, "database"?, "user"?, "path"?, "url"?, "readonly"?, "from"?, "secret"?, "forward"?, "sslmode"?}
// opens the window on it, or gives it to an open window (databases.connect);
// with "as": "pane" | "tab" it opens there instead (inpane.ts). No secret
// travels: the window asks for the password or takes it from the keychain,
// or reads it itself from the cluster's secret that "secret" names
// ({"from": "kubernetes", "context", "namespace", "name", "key", "userKey"?,
// "databaseKey"?, "kubectl"?}: the databases mod's kube.ts checks and reads it), and "forward"
// the port-forward it came from ({"context", "namespace", "target", "remote", "local", "kubectl"?}),
// "sslmode" how it asks for TLS (libpq's names: "disable" … "verify-full"; the databases mod
// refuses another).

import { openOverlay, closeOverlay, run } from "herdr";
import { here } from "./panels.ts";
import { String as Str, Schema, Option } from "effect";
import { sharedKey, decodeJsonOption } from "@fireflies/kit";
import { readNow, writeNow } from "./draw.ts";
import { nowMs } from "./fx.ts";

/** The Databases window's note that it's open (the databases mod writes it). */
const WINDOW = sharedKey("databases.window", Schema.NullOr(Schema.Struct({ id: Schema.String, beat: Schema.optionalKey(Schema.Finite) })));
const FRESH = 10000;

/** Where a cluster keeps the password (the databases mod's kube.ts guard, copied: a place, never a value). */
const KubeSourceSchema = Schema.Struct({ from: Schema.Literal("kubernetes"), context: Schema.String, namespace: Schema.String, name: Schema.String, key: Schema.String, userKey: Schema.optionalKey(Schema.String), databaseKey: Schema.optionalKey(Schema.String), kubectl: Schema.optionalKey(Schema.String) });

/** The port-forward a connection came from (the databases mod's kube.ts guard, copied: nothing secret). */
const KubeForwardSchema = Schema.Struct({ context: Schema.String, namespace: Schema.String, target: Schema.String, remote: Schema.Finite, local: Schema.Finite, kubectl: Schema.optionalKey(Schema.String) });

/** A connection another mod sends (the databases mod's own guard, copied: no secret in it). */
export const ConnectArgsSchema = Schema.Struct({ kind: Schema.Literals(["postgres", "mysql", "sqlite", "libsql"]), name: Schema.optionalKey(Schema.String), host: Schema.optionalKey(Schema.String), port: Schema.optionalKey(Schema.Finite), database: Schema.optionalKey(Schema.String), user: Schema.optionalKey(Schema.String), path: Schema.optionalKey(Schema.String), url: Schema.optionalKey(Schema.String), readonly: Schema.optionalKey(Schema.Boolean), from: Schema.optionalKey(Schema.String), secret: Schema.optionalKey(KubeSourceSchema), forward: Schema.optionalKey(KubeForwardSchema), sslmode: Schema.optionalKey(Schema.String), as: Schema.optionalKey(Schema.Literals(["pane", "tab", "window"])) });

export type ConnectArgs = typeof ConnectArgsSchema.Type;

/** A connection as JSON, for databases.connect. */
const encodeConnect = Schema.encodeOption(Schema.fromJsonString(ConnectArgsSchema));

/** The open window's overlay id, or null. */
export function databasesOpen(): string | null {
  const w = readNow(WINDOW, null);

  return w?.id != null && w?.id !== "" && nowMs() - (w.beat ?? 0) < FRESH ? w.id : null;
}

/** The window's props: the shown space's folder and machine, and a connection to open. */
type DbProps = { folder: string | null; on: string | null; connect?: Omit<ConnectArgs, "as"> };

function openWindow(props: DbProps): void {
  const id = openOverlay({ mod: "databases", kind: "window", key: "databases", frame: "none", scrim: true, width: 0.88, height: 0.88, resizable: { min: [520, 360] }, props });

  writeNow(WINDOW, { id, beat: nowMs() });
}

/** The props a window opens with now (an attached space's folder, else the focused pane's). */
function place(): DbProps {
  const h = here();

  return { folder: (h.space?.attached && h.space.folder) || h.folder, on: h.on };
}

/** Opens the window over the tab, or closes it. */
export function toggleDatabases(): void {
  const open = databasesOpen();

  if (open != null && open !== "") {
    closeOverlay(open);
    writeNow(WINDOW, null);

    return;
  }

  openWindow(place());
}

/** The window, opened (an open one stays). */
export function openDatabases(): void {
  if ((databasesOpen() ?? "") === "") openWindow(place());
}

/** A connection sent to the window: an open one takes it, else one opens on it. */
export function connectDatabases(args: ConnectArgs): void {
  const { as: _as, ...connect } = args;

  if ((databasesOpen() ?? "") !== "") Option.map(encodeConnect(connect), (json) => run(`databases.connect:${json}`));
  else openWindow({ ...place(), connect });
}

/** `nocturne.databases:{…}` with a kind: the connection (where `as` says, else the window); else null. */
export function connectArgsOf(value: string): ConnectArgs | null {
  const v = Str.trim(value);

  return Str.startsWith("{")(v) ? Option.getOrUndefined(decodeJsonOption(ConnectArgsSchema)(v)) ?? null : null;
}
