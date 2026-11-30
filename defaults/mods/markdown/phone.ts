// The Markdown viewer on a phone (docs/touch-mods.md): the same viewer
// (main.ts: its file, reads, watch, links and ticks) drawn as a sheet for a
// finger. The concept (~/Documents/personal/coding/fireflies-ios/prototypes/ios-concept)
// draws no viewer; this one is drawn in its spirit: the head names the file
// over its folder (‹ back through the .md links followed, ⋯ the bar's acts:
// raw or rendered, edit, the folder in files, copy the path, read again), the
// text at the phone's width below it, larger, scrolled by the finger; a tap on
// a link follows it, a tap on a box ticks it (a finger's square round each
// box), a tap on a picture shows it.
// No action bar: there is nothing to type, and the home indicator is kept
// clear under the text. Every key's place: PLACES below.
// The desktop never comes here: main.ts draws this only when phone().

import type { Context, Element } from "gpui-kit";
import { v_flex } from "gpui-base";
import { home, theme } from "herdr";
import { density, heldMenu, sheetHead } from "@fireflies/look";
import type { Density, HeldItem } from "@fireflies/look";
import { basename, dirname, tilde } from "@fireflies/markdown/paths";
import { WIDTH, dither, unzoom } from "./bars.ts";
import type { default as Markdown } from "./main.ts";

/** Where a key's act is on a phone: the head (its control's id), ⋯ (the entry's id), or a finger's own way (its words). */
export type Place = { readonly where: "head"; readonly id: string } | { readonly where: "more"; readonly id: string } | { readonly where: "finger"; readonly how: string };

/** Each row of main.ts' KEYS, and where a finger finds it (scripts/markdown-touch.test.ts walks them). */
export const PLACES: ReadonlyMap<string, Place> = new Map<string, Place>([
  ["j k  ↑ ↓", { where: "finger", how: "scroll the page" }], ["d u  ctrl-d ctrl-u", { where: "finger", how: "scroll the page" }],
  ["space  pgdn pgup", { where: "finger", how: "scroll the page" }], ["gg G  home end", { where: "finger", how: "scroll the page" }],
  ["tab ⇧tab", { where: "finger", how: "tap the link" }], ["enter", { where: "finger", how: "tap the link" }],
  ["] [", { where: "finger", how: "scroll the page" }], ["h ←  ⌫", { where: "head", id: "md-head-back" }],
  ["r", { where: "more", id: "md-x-raw" }], ["e", { where: "more", id: "md-x-edit" }], ["f", { where: "more", id: "md-x-files" }],
  ["y", { where: "more", id: "md-x-copy" }], ["esc", { where: "finger", how: "no keys to list" }], ["?", { where: "finger", how: "no keys to list" }],
]);

/** The text's size on a phone (the desktop's 13, raw 12). */
export const PHONE_TEXT = 15, PHONE_RAW = 13;

/** What the phone keeps beside the viewer's state: ⋯ opened, and the room it opens in. */
interface Touch {
  held: boolean;
  size: { width: number; height: number };
}

const touches = new WeakMap<Markdown, Touch>();

function touchOf(v: Markdown): Touch {
  const known = touches.get(v);

  if (known !== undefined) return known;

  const made: Touch = { held: false, size: { width: 393, height: 852 } };

  touches.set(v, made);

  return made;
}

/** Raw or rendered, as `r`: the keyboard's chosen link let go. */
function flipRaw(v: Markdown): void {
  v.raw = !v.raw;
  v.sel = null;
}

/** The ⋯ menu: raw or rendered, edit, the folder in files, copy the path, read again (a file shown; else nothing but read again). */
export function moreItems(v: Markdown): HeldItem[] {
  const shown = v.path !== "";

  const own: HeldItem[] = shown
    ? [
      { id: "md-x-raw", label: v.raw ? "show it rendered" : "show the source", go: () => flipRaw(v) },
      { id: "md-x-edit", label: "edit", sub: v.on !== null && v.on !== "" ? `$EDITOR on ${v.on}` : "in the editor", go: () => v.edit() },
      { id: "md-x-files", label: "the folder in files", go: () => v.revealFolder() },
      { id: "md-x-copy", label: "copy the path", go: (cx: Context) => v.copyPath(cx) },
    ]
    : [];

  return [...own, { id: "md-x-reload", label: "read again", go: () => v.load() }];
}

/** The head: ‹ back (after a link to another .md), the file over its folder (another machine's named), ⋯. */
function head(v: Markdown, d: Density): Element {
  const t = theme();
  const where = v.path === "" ? null : `${v.on !== null && v.on !== "" ? `${v.on}:` : ""}${tilde(dirname(v.path), home())}`;

  return sheetHead(t, d, {
    id: "md-head", title: basename(v.path || "Markdown"), sub: where, art: "scratchpad", plain: "notebook-pen",
    back: v.history.length > 0 ? () => v.back() : null,
    more: () => { touchOf(v).held = true; },
  });
}

/** The page: the file at the phone's width and size, or what's said instead. */
function page(v: Markdown, d: Density): Element {
  const t = theme();

  if (v.error !== null && v.error !== "") return v.empty(t, "Can't show this file", v.error);

  if (v.text === null) return v.empty(t, "Reading…", tilde(v.path, home()));

  const doc = v.shown();

  v.width = doc.width;

  return doc.render(t, {
    onLink: (url, cx) => {
      v.link(url);
      cx.notify();
    },
    onTask: (line, cx) => v.tick(line, cx),
    image: (src) => v.image(src),
    onImage: (abs) => {
      if (abs !== null) v.showImage(abs);
    },
    dither: (color) => dither(color, 1),
    focused: false, size: v.raw ? PHONE_RAW : PHONE_TEXT, maxWidth: WIDTH, unzoom, notify: (cx) => cx.notify(), chosen: null, hit: d.hit,
  });
}

/** The whole sheet: the head, the page (or the keys a keyboard asked for), ⋯ over it. */
export function phoneMarkdown(v: Markdown): Element {
  const t = theme();
  const d = density();
  const touch = touchOf(v);
  const handle = v.handle;

  const root = v_flex().id("markdown-phone").relative().size_full().overflow_hidden().bg(t.background).text_color(t.foreground)
    .on_key_down((e, cx) => v.key(e, cx))
    .on_size_change((size, cx) => {
      if (Math.abs(size.width - touch.size.width) > 1 || Math.abs(size.height - touch.size.height) > 1) {
        touch.size = { width: size.width, height: size.height };
        cx.notify();
      }
    })
    .child(head(v, d))
    // The text runs to the foot; the home indicator's strip stays clear under it.
    .child(v_flex().id("md-page").relative().flex_1().min_h(0).pb(d.insets.bottom).child(v.keysShown ? v.keysStrip(t) : page(v, d)));

  const shown = touch.held ? root.child(heldMenu(t, d, { id: "md-held", title: basename(v.path || "Markdown"), items: moreItems(v), close: () => { touch.held = false; } }, touch.size)) : root;

  return handle === null ? shown : shown.track_focus(handle);
}
