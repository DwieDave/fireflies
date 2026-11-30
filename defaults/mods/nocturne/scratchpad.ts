// The scratchpad (nocturne.scratchpad: the palette, the "+ new" menu's tile, a
// key; nocturne.scratchpad-tab: in a tab of its own; nocturne.scratchpad-copy-path:
// its path to the clipboard, for an agent): the shown space's
// repository's note, in the editor beside the focused pane (or the editor
// already open on it there). The note lives under the app's folder, one per
// repository and shared by its worktrees (scratch.ts); the editor knows it by
// its path and saves it as it's typed.
//
// Finding the note awaits git, so it runs in sky.ts's command loop (the
// sidebar, alive as long as the layout): the palette and the "+ new" menu
// close their own overlay on a pick, and a promise whose copy is gone never
// settles (gpui-kit's scheduler leaves it pending). They run the command
// (askScratchpad), never openScratchpad themselves. Whatever goes wrong says
// so in a toast.

// Read off the module when used: test stand-ins for herdr needn't know them all.
import * as herdr from "herdr";
import type { Here } from "./panels.ts";
import { here } from "./panels.ts";
import { locateIn } from "@fireflies/scratch";
import type { Note } from "@fireflies/scratch";
import { Effect, Option, String as Str } from "effect";
import type { Files} from "@fireflies/kit";
import { Exec, Notify } from "@fireflies/kit";
import { host } from "./fx.ts";

/** The folder whose repository the note is for: the focused pane's, else the space's, else home. */
export function scratchFolder(h: Here = here()): string {
  return h.folder ?? h.space?.folder ?? herdr.home();
}

/** From a copy that may go away (a menu, the palette): the long-lived one opens it. */
export function askScratchpad(inTab = false): void {
  herdr.run(inTab ? "nocturne.scratchpad-tab" : "nocturne.scratchpad");
}

/** A toast. */
const say = (level: "error" | "warning" | "success", title: string, body: string): Effect.Effect<void, never, Notify> => Notify.use((n) => n.post({ title, body, level }));

/** editor.open's arguments. */
type EditorOpen = { path: string; in?: "tab"; pane?: string };

/** The note for the shown space's repository, found where opening it finds it; none when it
 *  couldn't be (a toast says why). */
const findNote: Effect.Effect<Option.Option<{ readonly h: Here; readonly note: Note }>, never, Exec | Files | Notify> = Effect.gen(function* () {
  const h = here();
  const exec = yield* Exec;
  // git failing isn't the end: the folder gets a note of its own (scratch.ts ownerOf); a toast says so.
  let gitError: string | null = null;

  const heard = Exec.of({ run: (command, args, options) => Effect.tapError(exec.run(command, args, options), (e) => Effect.sync(() => {
    gitError = e.message;
  })) });

  const appHome = yield* host("the app's folder", () => herdr.appHome());
  const note = yield* Effect.provideService(locateIn(appHome, scratchFolder(h), h.on), Exec, heard);

  if (gitError !== null) yield* say("warning", "scratchpad: git didn't answer", `this folder's own note (${gitError})`);

  return Option.some({ h, note });
}).pipe(Effect.catchTag("HostError", (e) => Effect.as(say("error", "couldn't find the scratchpad", e.message), Option.none())));

/** Opens the note (`inTab`: in a tab of its own): its path, null when it
 *  couldn't (a toast says why). */
export const openScratchpad = (inTab = false): Effect.Effect<string | null, never, Exec | Files | Notify> => Effect.flatMap(findNote, Option.match({
  onNone: () => Effect.succeed(null),
  onSome: ({ h, note }) => {
    // A refusal (no pane to split, no editor mod) comes back as the app's own toast.
    // The note is this machine's (under its app folder), whatever machine the space is on.
    const args: EditorOpen = { path: note.path };

    if (inTab) args.in = "tab";
    else if (h.pane != null && h.pane !== "") args.pane = h.pane;

    return host("editor.open", () => herdr.run("editor.open", args)).pipe(
      Effect.as<string | null>(note.path),
      Effect.catchTag("HostError", (e) => Effect.as(say("error", "couldn't open the scratchpad", e.message), null)),
    );
  },
}));

/** A path under home written ~/…, as the toast shows it. */
const tilde = (path: string): string => {
  const home = herdr.home();

  return home !== "" && Str.startsWith(`${home}/`)(path) ? `~${Str.slice(home.length)(path)}` : path;
};

/** The note's path to the clipboard (nocturne.scratchpad-copy-path), to hand it to an agent; a
 *  toast says what was copied. The note needn't be open, nor exist yet. The path, null when
 *  it couldn't (a toast says why). */
export const copyScratchpadPath = (cx: { write_to_clipboard(text: string): void }): Effect.Effect<string | null, never, Exec | Files | Notify> => Effect.flatMap(findNote, Option.match({
  onNone: () => Effect.succeed(null),
  onSome: ({ note }) => host("the clipboard", () => cx.write_to_clipboard(note.path)).pipe(
    Effect.andThen(say("success", "copied the scratchpad's path", tilde(note.path))),
    Effect.as<string | null>(note.path),
    Effect.catchTag("HostError", (e) => Effect.as(say("error", "couldn't copy the scratchpad's path", e.message), null)),
  ),
}));
