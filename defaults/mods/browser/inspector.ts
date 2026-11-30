// Safari's Web Inspector for a tab's page: the inspector pane itself
// (initInspector), finding and opening it beside the page, its keys.

import { Array as Arr, Effect, Option, Schema, String as Str } from "effect";
import type { AsyncContext, Context, KeyEvent } from "gpui-kit";
import * as herdr from "herdr";
import { shared, setShared, run, panes } from "herdr";
import { Commands, mapOf, readShared, redraw, sharedKey, writeShared } from "@fireflies/kit";
import { WebViews } from "./fx.ts";
import { parseEvent } from "./page-events.ts";
import { keyOf, available } from "./props.ts";
import type Browser from "./main.ts";

// The open inspector panes: { [web view key]: pane id }, one per page.
export const INSPECTORS = sharedKey("browser.inspectors", mapOf(Schema.String));

export const INSPECTOR = "inspector";

/** web.inspect's answer: the key an inspector names the view by. */
export const isInspected = Schema.is(Schema.Struct({ of: Schema.String }));

/** An inspector pane: pane.go gives it the keyboard; enter puts it into the inspector, cmd+esc takes it out. */
export function initInspector(view: Browser, cx: AsyncContext) {
  const handle = cx.focus_handle();

  view.handle = handle;

  // Its view's events: a page it can't inspect says so; cmd-esc out of the inspector gives the pane the keyboard.
  if (available()) {
    view.fx?.run(Effect.forever(WebViews.use((w) => w.next).pipe(
      Effect.tap((text) => Effect.sync(() => {
        const e = parseEvent(text);

        if (e?.event === "load.error") view.lost = e.data.message ?? "Nothing to inspect.";

        if (e?.event === "view.escapeKey") handle.focus();
      })),
      Effect.andThen(redraw),
    )).pipe(Effect.catchTag("EventsEnded", () => Effect.void)));
  }

  view.fx?.run(Effect.forever(Commands.use((x) => x.next).pipe(
    Effect.tap((next) => Effect.sync(() => {
      if (Str.replace(/^browser\./, "")(next) === "focus") handle.focus();
    })),
    Effect.andThen(redraw),
  )));
}

/** The page's inspector pane, if one is open. */
export function inspectorPane(view: Browser, of: string): string | null {
  const pane = readShared(shared, INSPECTORS, new Map()).get(of);

  return (pane !== undefined && pane !== "") && Arr.some(panes(), (x) => x.pane === pane) ? pane : null;
}

/** The page's inspector in a split beside this pane, or closes it (the </> button). */
export function toggleInspector(view: Browser) {
  const of = inspected(view);

  if (of === null) return;

  const pane = inspectorPane(view, of);

  if (pane === null || pane === "") {
    openInspector(view, of);

    return;
  }

  const open = new Map(readShared(shared, INSPECTORS, new Map()));

  open.delete(of);
  writeShared(setShared, INSPECTORS, open);
  run("pane.close", { pane });
}

/** Opens an inspector pane for the web view `of`, beside this pane. */
export function openInspector(view: Browser, of: string) {
  if (inspectorPane(view, of) !== null) return;

  const mine = view.ownPane();
  const before = new Set(Arr.map(panes(), (x) => x.pane));
  const direction = view.barW > 1100 ? "right" : "down";

  run("pane.split", mine !== null ? { direction, pane: mine.pane, mod: "browser", props: { inspect: of } } : { direction, mod: "browser", props: { inspect: of } });

  // Remember the new pane, to close it from here again.
  const note = (tries: number) => {
    const made = Option.getOrUndefined(Arr.findFirst(panes(), (x) => !before.has(x.pane) && x.mod === "browser"));

    if (made !== undefined) writeShared(setShared, INSPECTORS, new Map([...readShared(shared, INSPECTORS, new Map()), [of, made.pane]]));
    else if (tries > 0) view.later(100, () => note(tries - 1));
  };

  note(10);
}

/** web.inspect on the shown tab's view: the key an inspector names the view by, or null
 *  (a failure goes to the error line). */
export function inspected(view: Browser): string | null {
  try {
    const r = herdr.nativeViewCall(view.tab.id, "web.inspect", {});

    return isInspected(r) ? r.of : null;
  } catch (cause: unknown) {
    view.error = cause instanceof Error ? cause.message : String(cause);

    return null;
  }
}

/** The inspector pane's keys: enter puts the keyboard into it. */
export function inspectorKey(view: Browser, e: KeyEvent, cx: Context) {
  if (keyOf(e) !== "enter" || (view.lost !== null && view.lost !== "")) return;

  view.quiet(INSPECTOR, "focus", {});
  cx.stop_propagation();
}
