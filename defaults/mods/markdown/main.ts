// Nocturne Markdown: a Markdown file, rendered, in a pane beside where it was
// opened from: a link to a .md file clicked in a terminal (Claude Code's
// output, `ls`, an OSC 8 link), a .md picked in the files pane, or the
// `markdown.open {path}` command. Props: { path, on?, slot }.
//
// Readable width, headings, code in tree-sitter colors, tables, math ($…$,
// $$…$$), mermaid diagrams, callouts (> [!NOTE]), footnotes, task lists (a
// click ticks the box in the file), images next to the
// file (copied into the app's cache so they can be drawn; a click opens one in
// the preview, preview, as do links to pictures, PDFs, tables and the
// other files it shows), links: web pages
// open as the app opens them (settings `links`), other .md files open here
// (‹ goes back), #anchors scroll to their heading, other files go to the
// system. It reads the file again whenever it changes on disk (agents edit
// these), keeping where you were.
//
// The bar: the file and its folder, ‹ back, raw / rendered, edit (the editor
// beside; another machine's file: $EDITOR in a terminal there), files (the folder in the files pane).
// Keys while it has focus:
//   j / k  ↓ ↑   scroll         d / u  space   half a page down / up
//   gg / G       top / bottom   r              raw / rendered
//   e            edit           backspace h    back
//   tab / shift-tab  next / previous link or picture (its block gets a blue
//                edge, where it goes shows at the foot), enter follows it
//   ] / [        next / previous heading
//   f            the folder in the files pane      y  copy the path
//   ?            the keys, under the bar           esc  link, then keys, away
// Commands (keys.json, `herdr-app do markdown.<c>`; every shown
// viewer takes them): down, up, top, bottom, raw, back, reload.

import { View, div } from "gpui-kit";
import type { AsyncContext, Context, Element, FocusHandle, KeyEvent } from "gpui-kit";
import type { Props } from "gpui-shell";
import { v_flex } from "gpui-base";
import * as herdr from "herdr";
import type { PaneInfo, Theme } from "herdr";
import { openInEditor } from "@fireflies/editor-route";
import { props, theme, run, panes, shared, setShared, home, window as appWindow } from "herdr";
import { Array as Arr, Clock, Effect, Match, Option, Schema, Stream, String as Str } from "effect";
import { Commands, Files, execOk, mapOf, readShared, redraw, sharedKey, writeShared } from "@fireflies/kit";
import type { FileError } from "@fireflies/kit";
import { toast } from "@fireflies/kit/live";
import { fenced, isLocalSource, MarkdownDoc, imageCopy, taskToggle } from "@fireflies/markdown";
import { follow, dirname, basename, join, tilde } from "@fireflies/markdown/paths";
import type { DocLink } from "./links.ts";
import { anchorOf, documentLinks, lastIndex, nextLink, nextHeading } from "./links.ts";
import { keysKey } from "@fireflies/keyhelp";
import type { KeyRow } from "@fireflies/keyhelp";
import { fileChanges, newestId, follow as followFiles } from "@fireflies/markdown/follow";
import * as Bars from "./bars.ts";
import { WIDTH, unzoom } from "./bars.ts";
import { runtime } from "./fx.ts";
import { phone } from "@fireflies/look";
import { phoneMarkdown } from "./phone.ts";
import type { MarkdownFx, MarkdownServices } from "./fx.ts";

const MOD = "markdown";

// Each viewer's shown file by slot, for its pane header (nocturne/header.ts).
const TITLES = sharedKey("markdown.titles", mapOf(Schema.String));

// ... and its path, for the app to find the viewer showing a file (`markdown.open`).
const PATHS = sharedKey("markdown.paths", mapOf(Schema.String));

// Local images are copied here (under the app's folder, where image() reads).
const IMAGES = "markdown";
const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|bmp|ico)$/i;

// Links to these open in the preview (preview/kinds.ts KINDS).
const PREVIEW = /\.(png|jpe?g|gif|webp|bmp|tiff?|ico|svg|avif|hei[cf]|pdf|csv|tsv|sqlite3?|db3?|diff|patch|ttf|otf|ttc|woff2?|mp4|m4v|mov|mp3|m4a|aac|wav|aiff?|flac|caf)$/i;

// A file on another machine (or in a folder too big to watch) can't be watched: read it this often.
const POLL = "4 seconds";

/** A second g within this long goes to the top (gg). */
const GG = 500;

/** What the viewer is opened with (the app's `markdown.open`: { path, on, slot, anchor? }). */
const MarkdownPropsSchema = Schema.Struct({
  path: Schema.optionalKey(Schema.String),
  on: Schema.optionalKey(Schema.NullOr(Schema.String)),
  slot: Schema.optionalKey(Schema.NullOr(Schema.String)),
  anchor: Schema.optionalKey(Schema.String),
});

type MarkdownProps = typeof MarkdownPropsSchema.Type;

const decodeProps = Schema.decodeUnknownOption(MarkdownPropsSchema);

/** The props the app holds for this copy, else those `init` was given, else none. */
const propsOf = (p?: Props): MarkdownProps => Option.getOrElse(Option.orElse(decodeProps(props()), () => decodeProps(p)), () => ({}));

/** A viewer pane's slot, when it is one. */
const slotOf = (p: PaneInfo): string | null => (p.mod === MOD ? Option.getOrNull(Option.flatMap(decodeProps(p.props), (pr) => Option.fromNullOr(pr.slot ?? null))) : null);

/** A file as read: its text, or why there's none. */
interface Read {
  readonly text: string | null;
  readonly error: string | null;
}

/** Given: neither null nor "" (a machine, a slot). */
const given = (s: string | null | undefined): s is string => s !== null && s !== undefined && s !== "";

/** `preview.open`'s arguments: the file, beside which pane, on which machine (a type, not an
 *  interface: `run` takes a record). */
type PreviewOpen = {
  path: string;
  pane?: string;
  on?: string;
};

/** `terminal.open`'s arguments for $EDITOR on another machine's file. */
type TerminalOpen = {
  readonly argv: readonly string[];
  readonly folder: string;
  readonly place: "left";
  readonly on: string;
  pane?: string;
};

/** Where ‹ goes back to: a file and how far down it was. */
interface Visited {
  readonly path: string;
  readonly scrollY: number;
}

/** A local image's place, and its name in the app's cache: undefined while it's copied, null when it can't be. */
interface ImageSpot {
  readonly abs: string | null;
  readonly name: string | null | undefined;
}

/** A key's name: the typed character for printable keys ("G", "?", "]"), else GPUI's key. */
function keyOf(e: KeyEvent): string {
  const typed = e.key_char ?? "";

  return typed.length === 1 && Str.trim(typed) !== "" ? typed : e.key;
}

// What `?` lists.
// Every key key() takes, ? keys last.
export const KEYS: readonly KeyRow[] = [["j k  ↑ ↓", "scroll"], ["d u  ctrl-d ctrl-u", "half a page down / up"], ["space  pgdn pgup", "half a page down · down / up"],
  ["gg G  home end", "top / bottom"], ["tab ⇧tab", "links"], ["enter", "follow"], ["] [", "headings"], ["h ←  ⌫", "back"],
  ["r", "raw"], ["e", "edit"], ["f", "files"], ["y", "copy path"], ["esc", "off the link · keys away"], ["?", "keys"]];

export default class Markdown extends View {
  /** This copy's runs (reads, the watch, writes, pictures, commands): interrupted in close(). */
  fx: MarkdownFx | null = null;
  on: string | null = null;
  slot: string | null = null;
  handle: FocusHandle | null = null;
  raw = false;
  history: Visited[] = [];
  images = new Map<string, string | null | undefined>(); // abs path -> cache name | null (can't) | undefined (copying)
  doc = new MarkdownDoc("md");
  rawDoc = new MarkdownDoc("md-raw");
  width = 600;
  seenChange = 0;
  path = "";
  text: string | null = null;
  error: string | null = null;
  links: DocLink[] = [];

  /** The chosen link's index (tab / shift-tab), null: none. */
  sel: number | null = null;
  keysShown = false;

  /** When g was last pressed (gg goes to the top). */
  gAt = 0;

  override init(p: Props | undefined, cx: AsyncContext): void {
    const pr = propsOf(p);
    const handle = cx.focus_handle();
    // A failure no line of the viewer says (a task's write, the system's opener): a toast.
    const fx = runtime.attach(cx, toast("Markdown"));

    this.fx = fx;
    this.on = pr.on ?? null;
    this.slot = pr.slot ?? null;
    this.handle = handle;

    // Renamed or moved from the files pane (follow.ts): the viewer follows,
    // only what comes after this start.
    this.seenChange = newestId(fileChanges(shared));
    this.open(pr.path ?? "", pr.anchor);

    // markdown.<command> (keys.json, `fireflies do`): every shown viewer takes it.
    fx.run(Effect.forever(Commands.use((c) => c.next).pipe(
      Effect.tap((c) => Effect.sync(() => (c === "focus" ? handle.focus() : this.command(c)))),
      Effect.andThen(redraw),
    )));
  }

  /** Fireflies' last call: every run of this copy ends with it. */
  override close(): Promise<void> {
    return this.fx === null ? Promise.resolve() : this.fx.close();
  }

  // ---- the file

  /** Shows `path` (scrolled to `anchor`), from the top unless `keep`. */
  open(path: string, anchor?: string | null, keep?: boolean): void {
    this.path = path;
    this.text = null;
    this.error = null;
    this.doc.setText(null);
    this.rawDoc.setText(null);
    this.links = [];
    this.sel = null;

    if (keep === undefined) {
      this.doc.scrollY = 0;
      this.rawDoc.scrollY = 0;
    }

    this.doc.want = given(anchor) ? anchor : null;
    this.title();
    this.load();
    this.watch();
  }

  /** Reads the file again; the scroll stays where it was (a newer read takes over). */
  load(): void {
    if (this.path === "") {
      this.error = "No file given";

      return;
    }

    this.fx?.run(this.reading(), { key: "load" });
  }

  /** The file read now and shown, the page redrawn. */
  reading(): Effect.Effect<void, never, MarkdownServices> {
    return Effect.andThen(Effect.flatMap(this.read(this.path), (r) => Effect.sync(() => this.show(r))), redraw);
  }

  /** `path`'s text (here or on the viewer's machine), or why there's none. */
  read(path: string): Effect.Effect<Read, never, Files> {
    return Files.use((f) => f.read(path, { on: this.on })).pipe(
      Effect.map(Option.match({
        onNone: (): Read => ({ text: null, error: "It isn't there (moved or deleted?)" }),
        onSome: (text): Read => (Str.includes("\0")(text) ? { text: null, error: "Not a text file" } : { text, error: null }),
      })),
      // Unreadable (too big, not allowed, the machine away): the app's reason on the page.
      Effect.catchTag("FileError", (e) => Effect.succeed<Read>({ text: null, error: e.message })),
    );
  }

  /** What was read, on the page: only when it differs, the chosen link kept while it's there. */
  show({ text, error }: Read): void {
    if (text === this.text && error === this.error) return;

    this.text = text;
    this.error = error;
    this.doc.setText(text);
    this.links = documentLinks(this.doc.parts);

    if (this.sel !== null && this.sel >= this.links.length) this.sel = null;

    this.rawDoc.setText(text === null ? null : fenced(text));

    if (this.doc.want !== null && this.doc.want !== "") this.doc.scrollTo(this.doc.want);

    this.loadImages();
  }

  /** Follows the file's changes while it's shown: its folder's watch here,
   *  a poll on another machine or where the folder can't be watched. A newer
   *  open takes over. */
  watch(): void {
    if (this.path === "") return;

    const poll = Effect.forever(Effect.andThen(Effect.sleep(POLL), Effect.suspend(() => this.reading())));

    if (given(this.on)) {
      this.fx?.run(poll, { key: "watch" });

      return;
    }

    const dir = dirname(this.path);
    const watched = Files.use((f) => Stream.runForEach(f.watch(dir), (changed) => this.changed(changed)));

    this.fx?.run(Effect.catchTag(watched, "FileError", () => poll), { key: "watch" });
  }

  /** The folder changed: the file read again (reported paths may be spelled
   *  another way, /tmp vs /private/tmp, so any change here does; it redraws
   *  only when it differs), and the pictures among `changed` copied again. */
  changed(changed: readonly string[]): Effect.Effect<void, never, MarkdownServices> {
    return Effect.andThen(this.reading(), Effect.sync(() => {
      const names = new Set(Arr.map(changed, (c) => basename(c)));
      const stale = Arr.filter([...this.images.keys()], (p) => names.has(basename(p)));

      if (stale.length === 0) return;

      for (const p of stale) this.images.delete(p);

      this.loadImages();
    }));
  }

  /** A local image's source as a path beside the shown file. */
  local(src: string): string {
    return join(dirname(this.path), decodeURI(Str.split(src, /[?#]/)[0] ?? ""));
  }

  /** The page's local pictures copied into the app's cache, each once (drawn from there). */
  loadImages(): void {
    if (given(this.on)) return;

    for (const part of this.doc.parts) {
      if (part.kind !== "images") continue;

      for (const img of part.images) {
        if (!isLocalSource(img.src)) continue;

        const abs = this.local(img.src);

        if (this.images.has(abs)) continue;

        if (!IMAGE_EXT.test(abs)) {
          this.images.set(abs, null);

          continue;
        }

        this.images.set(abs, undefined);
        this.fx?.run(imageCopy(abs, IMAGES).pipe(
          Effect.map((name) => (Str.isEmpty(name) ? null : name)),
          // Not there, not a picture, or no sh to copy it: the picture shows as its link.
          Effect.orElseSucceed(() => null),
          Effect.tap((name) => Effect.sync(() => this.images.set(abs, name))),
        ));
      }
    }
  }

  /** The files pane renamed or moved the shown file (or its folder): shown
   *  from there, the scroll kept; the back history follows too. A delete
   *  shows as the missing file it is. From a task, never a render. */
  followChanges(): void {
    const list = fileChanges(shared);
    const r = followFiles(list, this.seenChange, this.path, this.on);

    this.history = Arr.map(this.history, (h) => (h.path !== "" ? { ...h, path: followFiles(list, this.seenChange, h.path, this.on).path } : h));
    this.seenChange = r.seen;

    if (r.path !== this.path) this.open(r.path, null, true);
  }

  /** Tells the pane header which file this viewer shows. */
  title(): void {
    const slot = this.slot;

    if (!given(slot)) return;

    const live = new Set(Arr.flatMap(panes(), (p) => {
      const s = slotOf(p);

      return given(s) ? [s] : [];
    }));

    const kept = (map: ReadonlyMap<string, string>) => new Map(Arr.filter([...map], ([k]) => live.has(k)));
    const was = readShared(shared, TITLES, new Map<string, string>());
    const name = this.path !== "" ? basename(this.path) : "Markdown";

    // Its path too, so clicking a link to the file it moved on to finds this viewer.
    const paths = readShared(shared, PATHS, new Map<string, string>());

    if (paths.get(slot) !== this.path || Arr.some([...paths.keys()], (k) => !live.has(k) && k !== slot)) {
      writeShared(setShared, PATHS, kept(paths).set(slot, this.path));
    }

    if (was.get(slot) === name && Arr.every([...was.keys()], (k) => live.has(k) || k === slot)) return;

    writeShared(setShared, TITLES, kept(was).set(slot, name));
  }

  /** This viewer's pane. */
  pane(): PaneInfo | null {
    const slot = this.slot;

    return Option.getOrNull(Arr.findFirst(panes(), (p) => slot !== null && slotOf(p) === slot));
  }

  // ---- links and actions

  link(href: string): void {
    const to = follow(href, this.path);

    if (to === null) return;

    if (to.kind === "anchor") this.doc.scrollTo(to.anchor);
    else if (to.kind === "markdown") {
      if (to.path === this.path) {
        if (to.anchor !== undefined && to.anchor !== "") this.doc.scrollTo(to.anchor);
      } else {
        this.history.push({ path: this.path, scrollY: this.doc.scrollY });
        this.open(to.path, to.anchor);
      }
    } else if (to.kind === "web") run("app.open_url", { url: to.url });
    else if (to.kind === "file" && PREVIEW.test(to.path)) this.showImage(to.path);
    else if (!given(this.on)) {
      const opener = Match.value(appWindow().platform).pipe(
        Match.when("windows", () => null),
        Match.when("macos", () => "open"),
        Match.orElse(() => "xdg-open"),
      );

      // The system's app for it; one that can't open it says so (a toast).
      if (opener !== null) this.fx?.run(execOk(opener, [to.kind === "file" ? to.path : to.url]), { redraw: false });
    }
  }

  /** A picture (or a PDF, a table, …) in the preview (preview), beside this viewer. */
  showImage(path: string): void {
    const me = this.pane();
    const args: PreviewOpen = { path };

    if (me !== null) args.pane = me.pane;

    if (given(this.on)) args.on = this.on;

    run("preview.open", args);
  }

  back(): void {
    const last = this.history.pop();

    if (last === undefined) return;

    this.open(last.path);
    this.doc.scrollY = last.scrollY;
  }

  /** Ticks or unticks a task in the file itself (only over what was read). */
  tick(line: number, cx: Context): void {
    if (given(this.on) || this.text === null) return;

    const edit = taskToggle(this.text, line);

    if (edit === null) return;

    const lines = Str.split(this.text, "\n");
    const l = lines[line];

    if (l === undefined) return;

    lines[line] = Str.slice(0, edit.col)(l) + edit.text + Str.slice(edit.col + 1)(l);

    const next = Arr.join(lines, "\n"), was = this.text;

    this.text = next;
    this.doc.setText(next);
    this.rawDoc.setText(fenced(next));
    cx.notify();
    // Written only over what was read: changed meanwhile, the file as it is now; refused, that too, and why (a toast).
    this.fx?.run(Files.use((f) => f.write(this.path, next, was)).pipe(Effect.catchTags({
      StaleFile: () => this.reading(),
      FileError: (e: FileError) => Effect.andThen(this.reading(), Effect.fail(e)),
    })));
  }

  /** The app's editor (editor) in this viewer's place, its Markdown
   *  preview on (split): a tab of the tab's editor when it has one
   *  (editor-route.ts), else a new editor opened beside this viewer, which
   *  then closes so the editor takes its room. A file on another machine:
   *  $EDITOR in a terminal beside. */
  edit(): void {
    const me = this.pane();

    if (!given(this.on)) {
      openInEditor(herdr, { path: this.path, pane: me?.pane ?? null, view: "split" });

      if (me !== null) run("pane.close", { pane: me.pane });

      return;
    }

    const args: TerminalOpen = {
      argv: ["sh", "-c", 'exec "${VISUAL:-${EDITOR:-vi}}" "$1"', "edit", this.path], folder: dirname(this.path), place: "left", on: this.on,
    };

    if (me !== null) args.pane = me.pane;

    run("terminal.open", args);
  }

  revealFolder(): void {
    run("pane.split", { edge: "right", px: 280, mod: "file-tree", props: { folder: dirname(this.path), on: this.on } });
  }

  // ---- scrolling

  /** The document on screen: rendered, or the raw text. */
  shown(): MarkdownDoc {
    return this.raw ? this.rawDoc : this.doc;
  }

  scroll(dy: number): void {
    this.shown().scroll(dy);
  }

  /** Brings block `i` into view, near the top when it was out of it. */
  reveal(i: number): void {
    const doc = this.doc, top = doc.tops().tops[i], part = doc.parts[i];

    if (top === undefined || part === undefined) return;

    const h = doc.height(part);

    if (top >= doc.scrollY && top + Math.min(h, doc.viewH / 2) <= doc.scrollY + doc.viewH - 32) return;

    doc.setScroll(top - 24);
  }

  /** The first block still in view, and the last that starts in view. */
  firstShown(): number {
    const d = this.doc, { tops } = d.tops();

    const first = Arr.findFirstIndex(d.parts, (p, j) => {
      const top = tops[j];

      return top !== undefined && top + d.height(p) > d.scrollY;
    });

    return Option.getOrElse(first, () => 0);
  }

  lastShown(): number {
    const d = this.doc, { tops } = d.tops();

    return Math.max(0, lastIndex(tops, (top) => top < d.scrollY + d.viewH));
  }

  /** The chosen link, if any. */
  chosenLink(): DocLink | undefined {
    return this.sel === null ? undefined : this.links[this.sel];
  }

  /** tab / shift-tab: the next / previous link, from the ones in view. */
  pickLink(dir: number): void {
    if (this.raw || this.links.length === 0) return;

    this.sel = nextLink(this.links, this.sel, dir, dir > 0 ? this.firstShown() : this.lastShown());

    const l = this.chosenLink();

    if (l !== undefined) this.reveal(l.part);
  }

  /** enter: where the chosen link goes. */
  followLink(): void {
    const l = this.chosenLink();

    if (l === undefined) return;

    this.sel = null;

    if (l.image === true && isLocalSource(l.href) && !given(this.on)) this.showImage(this.local(l.href));
    else this.link(l.href);
  }

  /** ] / [: the next / previous heading to the top. */
  heading(dir: number): void {
    const d = this.doc, here = this.firstShown();

    // The heading at the top already counts as passed going down.
    const top = d.tops().tops[here];
    const at = dir > 0 && top !== undefined && top < d.scrollY + 30 ? here : dir > 0 ? here - 1 : here;
    const i = nextHeading(d.parts, at, dir);
    const anchor = i === null ? undefined : anchorOf(d.parts[i]);

    if (anchor !== undefined) d.scrollTo(anchor);
  }

  copyPath(cx: Context): void {
    cx.write_to_clipboard(given(this.on) ? `${this.on}:${this.path}` : this.path);
  }

  key(e: KeyEvent, cx: Context): void {
    const k = keyOf(e), m = e.modifiers;

    if (m.platform || m.alt) return;

    // ? opens the keys over the page, ? esc q close them; meanwhile they take every key (keyhelp.ts).
    const help = keysKey(e, this.keysShown);

    if (help !== null || this.keysShown) {
      if (help !== null) this.keysShown = help === "toggle" ? !this.keysShown : false;

      cx.stop_propagation();
      cx.notify();

      return;
    }

    const page = Math.max(80, this.shown().viewH / 2);

    if (k === "tab" && !m.control) this.pickLink(m.shift ? -1 : 1);
    else if (k === "enter" && this.sel !== null && !m.control) this.followLink();
    else if (k === "escape" && this.sel !== null) this.sel = null;
    else if (m.control) {
      if (k === "d") this.scroll(page);
      else if (k === "u") this.scroll(-page);
      else return;
    } else if (k === "j" || k === "down") this.scroll(60);
    else if (k === "k" || k === "up") this.scroll(-60);
    else if (k === "d" || k === "space" || k === "pagedown") this.scroll(page);
    else if (k === "u" || k === "pageup") this.scroll(-page);
    else if (k === "G" || (k === "g" && m.shift) || k === "end") this.scroll(1e9);
    else if (k === "g" || k === "home") {
      const now = runtime.now(Clock.currentTimeMillis);

      if (k === "home" || now - this.gAt < GG) {
        this.gAt = 0;
        this.shown().scrollY = 0;
      } else this.gAt = now;
    } else if (k === "r") {
      this.raw = !this.raw;
      this.sel = null;
    } else if (k === "e") this.edit();
    else if (k === "backspace" || k === "h" || k === "left") this.back();
    else if (k === "]" || k === "[") this.heading(k === "]" ? 1 : -1);
    else if (k === "f") this.revealFolder();
    else if (k === "y") this.copyPath(cx);
    else return;

    cx.stop_propagation();
    cx.notify();
  }

  /** `markdown.<command>` (keys.json, `herdr-app do`): every shown viewer takes it. */
  command(c: string): void {
    if (c === "keys" || c === "markdown.keys") {
      this.keysShown = !this.keysShown;

      return;
    }

    const page = Math.max(80, this.shown().viewH / 2);

    if (c === "down") this.scroll(page);
    else if (c === "up") this.scroll(-page);
    else if (c === "top") this.shown().scrollY = 0;
    else if (c === "bottom") this.scroll(1e9);
    else if (c === "raw") this.raw = !this.raw;
    else if (c === "back") this.back();
    else if (c === "reload") this.load();
  }

  // ---- parts

  /** The bars (bars.ts): a toolbar chip, the toolbar, the empty page. */
  chip(t: Theme, id: string, label: Element | string, action: (cx: Context) => void, on = false): Element {
    return Bars.chip(t, id, label, action, on);
  }

  toolbar(t: Theme): Element {
    return Bars.toolbar(this, t);
  }

  empty(t: Theme, title: string, hint: string): Element {
    return Bars.empty(t, title, hint);
  }

  /** A local image's place and its name in the cache (undefined while copying). */
  image(src: string): ImageSpot {
    if (!isLocalSource(src)) return { abs: null, name: null };

    const abs = this.local(src);
    const name = this.images.get(abs);

    return { abs: given(this.on) ? null : abs, name: given(name) ? `cache/${IMAGES}/${name}` : name };
  }

  /** `?`: every key, in the page's place (bars.ts, keyhelp.ts). */
  keysStrip(t: Theme): Element {
    return Bars.keysStrip(t, KEYS, () => {
      this.keysShown = false;
    });
  }

  /** The chosen link, at the foot of the page (bars.ts). */
  linkBar(t: Theme, l: DocLink, sel: number): Element {
    return Bars.linkBar(t, l, sel, this.links.length);
  }

  /** The page: the file rendered (or raw), or why it can't be. */
  body(t: Theme): Element {
    if (this.error !== null && this.error !== "") return this.empty(t, "Can't show this file", this.error);

    if (this.text === null) return this.empty(t, "Reading…", tilde(this.path, home()));

    const doc = this.shown();
    const l = this.raw ? undefined : this.chosenLink();
    const chosen = l === undefined ? null : this.doc.parts[l.part]?.key ?? null;
    const focused = this.handle?.is_focused() ?? false;

    this.width = doc.width;

    const page = v_flex().id("md-body").relative().flex_1().min_h(0).child(doc.render(t, {
      onLink: (url, cx) => {
        this.link(url);
        cx.notify();
      },
      onTask: (line, cx) => this.tick(line, cx),
      image: (src) => this.image(src),
      onImage: (abs) => {
        if (abs !== null) this.showImage(abs);
      },
      dither: (color) => Bars.dither(color, 1),
      focused, size: this.raw ? 12 : 13, maxWidth: WIDTH, unzoom, notify: (cx) => cx.notify(), chosen,
    }));

    return l === undefined || this.sel === null ? page : page.child(this.linkBar(t, l, this.sel));
  }

  override render(_cx: Context): Element {
    const t = theme();
    const handle = this.handle;

    // A newer rename or move from the files pane: answered after this render.
    if (newestId(fileChanges(shared)) > this.seenChange) this.fx?.run(Effect.sync(() => this.followChanges()), { key: "follow" });

    // A phone draws its own sheet from the same state (phone.ts).
    if (phone()) return phoneMarkdown(this);

    const view = v_flex().id("markdown").relative().size_full().bg(t.background).text_color(t.foreground);

    return (handle !== null ? view.track_focus(handle).on_mouse_down("left", () => handle.focus()) : view)
      .on_key_down((e, cx) => this.key(e, cx))
      .child(this.toolbar(t))
      // ?: the keys in the page's place, the toolbar stays (keyhelp.ts).
      .child(this.keysShown ? div().relative().flex_1().min_h(0).child(this.keysStrip(t)) : this.body(t));
  }
}
