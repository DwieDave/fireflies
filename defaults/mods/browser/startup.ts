// A web pane starting (main.ts init, after its role): its tabs restored, the
// address field and who has the keyboard, and the loops it lives on: the tabs
// shown lately, its web views' events, its commands.

import { Effect, String as Str } from "effect";
import { Commands, redraw } from "@fireflies/kit";
import { reopenCommand } from "./media.ts";
import type { AsyncContext } from "gpui-kit";
import { InputState } from "gpui-base";
import * as Tabs from "./tabs.ts";
import { available } from "./props.ts";
import { target, openCommand } from "./address.ts";
import { noteShown } from "./away.ts";
import { showCommand } from "./tab-menu.ts";
import type Browser from "./main.ts";
import { WebViews } from "./fx.ts";
import { parseEvent } from "./page-events.ts";

/** The tabs (tabs.ts), each its own web view: the ones saved, else one on
 *  the props' page (`url`), else the page this pane had before it kept tabs. A
 *  tab's view is created on its `start`; later pages go through navigate
 *  calls (new props would rebuild the view). */
export function restoreTabs(view: Browser, url: string | null | undefined): void {
  let saved: string | null = null, savedTabs: string | null = null, zoom = 0.9;

  try {
    saved = localStorage.getItem("url");
    savedTabs = localStorage.getItem("tabs");
    // Page zoom, per tab: a step under the UI's size by default.
    zoom = Number(localStorage.getItem("zoom")) || 0.9;
  } catch {
    /* none kept */
  }

  view.tabs = (savedTabs && Tabs.restore(savedTabs, zoom)) || Tabs.single(url !== undefined && url !== null && url !== "" ? target(url) : saved, zoom, view.engine);
}

/** The address field and the keyboard: a blank pane types into the field; one
 *  opened as the focused pane (a link beside a terminal) gives the bar the keyboard. */
export function addressInput(view: Browser, cx: AsyncContext): void {
  const handle = cx.focus_handle();
  const input = InputState.new({ placeholder: "address or search" });

  view.handle = handle;
  view.input = input;
  input.on("submit", (_e, cx) => {
    view.go(input.value(), cx);
  });
  input.on("blur", (_e, cx) => {
    if (view.start !== null && view.start !== "") {
      view.editing = false;
      cx.notify();
    }
  });
  view.editing = (view.start === null || view.start === "");

  if (view.editing) view.later(150, () => input.focus());
  // Opened as the focused pane (a link beside a terminal): the bar takes the keyboard.
  else {
    for (const ms of [1, 120, 400]) {
      view.later(ms, () => {
        if (view.ownSlot && view.isFocusedPane() && !handle.is_focused() && !view.editing) {
          view.claim();
          handle.focus();
        }
      });
    }
  }
}

/** The loops the pane lives on: the tabs shown lately, its web views' events, its commands. */
export function listen(view: Browser, cx: AsyncContext): void {
  // The tabs shown lately (newest last, `{ space, tab }`): picture in picture
  // puts this tab away and shows the one before. Polled gently: a mod isn't
  // told when another tab shows.
  view.fx?.run(Effect.forever(Effect.andThen(Effect.sleep(500), Effect.sync(() => {
    noteShown(view);
    view.takeShow(cx);
  }))), { redraw: false });

  // Its web views' events: one that isn't read here is skipped; the loop ends with the stream.
  if (available()) {
    view.fx?.run(Effect.forever(WebViews.use((w) => w.next).pipe(
      Effect.tap((text) => Effect.sync(() => {
        const e = parseEvent(text);

        if (e !== undefined) view.onEvent(e, cx);
      })),
      Effect.andThen(redraw),
    )).pipe(Effect.catchTag("EventsEnded", () => Effect.void)));
  }

  view.fx?.run(Effect.forever(Commands.use((x) => x.next).pipe(
    Effect.tap((next) => Effect.sync(() => {
      const c = Str.replace(/^browser\./, "")(next);

      // "focus" comes to this copy alone (pane.go); the rest to every shown copy.
      // Sent too on a press into the page (it keeps AppKit's keyboard) and when
      // the window focuses this pane any other way (a tab switch, agent.next).
      // A blank pane: the address field it types into keeps the keyboard.
      if (c === "focus") {
        view.takeShow(cx);
        view.claim();

        if (view.editing && (view.start === null || view.start === "")) view.input?.focus();
        else view.handle?.focus();
      }
      // A tab pinned to the shelf: the pane named by its slot shows it.
      else if (Str.startsWith("show:")(c)) showCommand(view, Str.slice(5)(c), cx);
      else if (Str.startsWith("reopen:")(c)) reopenCommand(view, Str.slice(7)(c), cx);
      // A pick in a tab's menu (the menu is another copy): { slot, tab, act }.
      else if (Str.startsWith("tab_act:")(c)) view.tabAct(Str.slice(8)(c), cx);
      // open names its pane by slot (else the one that takes the rest).
      else if (c === "open" || Str.startsWith("open:")(c)) openCommand(view, Str.slice(5)(c), cx);
      else if (view.mine()) view.command(c, cx);
    })),
    Effect.andThen(redraw),
  )));
}
