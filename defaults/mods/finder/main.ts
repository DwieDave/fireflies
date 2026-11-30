// Nocturne picker: find a file, or a line, in the space's folder, and open it
// in the editor. Nocturne's palette, given two modes: files (cmd-p,
// nocturne.picker) matches paths fuzzily and typo-tolerantly; grep
// (cmd-shift-f, nocturne.grep) searches the text as you type, its lines
// grouped by file. Both are fff's (the engine behind fff.nvim): git-ignored
// files stay out, and the folder's index is kept warm while it's used. In a
// wide window a preview shows the picked file around the line.
// Props: { mode: "files" | "grep", folder, folders? (to try, best first: the
// first that's there is searched), space? (the space's folder, named when none
// is there), on, query? (the box's first text), overlay }. Opened without a
// folder (`mod.open {name: "finder"}` in any layout) it searches the shown
// space's folder (here.ts, scripts' rule).
//
// Keys: up / down (ctrl-p / ctrl-n) pick, enter opens (grep: at the line),
// tab / shift-tab switch mode keeping the query, and so do the global keys
// inside it (cmd-shift-f to grep, cmd-p to files: nocturne/picker.ts sends
// "grep" / "files" to nextCommand()), ctrl-r regex (grep), ctrl-t fuzzy lines
// (grep), esc closes. The hint bar lists every one of them: the box takes
// typing, so there's no ? list here.
//
// Tab is the base's focus key (Root's Tab action, and the Input's indent)
// before any on_key_down hears it: bound to an action in the picker's own key
// context, it switches the mode instead.
//
// Rendering stays cheap at any repo size (a render has 50 ms): typing waits
// for a pause before it searches (fff runs off the window's thread), a newer
// query interrupts an older one (keyed runs, latest wins), only the rows on
// screen are drawn (a virtual list), and each line is colored once, when it's
// first shown. Its searches, reads and loops are runs on the mod's runtime
// (@fireflies/kit), interrupted when the picker closes.

import { div, View } from "gpui-kit";
import type { AsyncContext, Color, Context, Element, KeyEvent } from "gpui-kit";
import type { Props } from "gpui-shell";
import { h_flex, v_flex, InputState, Input, Scrollbar, v_virtual_list, VirtualListScrollHandle } from "gpui-base";
import * as herdr from "herdr";
import type { Theme } from "herdr";
import { theme, settings, closeOverlay, shared, setShared, highlight, languageOf, keys } from "herdr";
import { Array as Arr, Clock, Effect, Number as Num, Option, String as Str } from "effect";
import { Commands, Exec, Files, here, readShared, redraw, writeShared } from "@fireflies/kit";
import { openInEditor } from "@fireflies/editor-route";
import { boxed, dithered, edge, fill, frameBox, glyph, hairline, kbd, lit, pick, rule } from "@fireflies/look";
import type { HeadRow, HitRun, LineRow, Mark, Mode, Run, Span } from "./logic.ts";
import { marks, split, nameRanges, dirRanges, grepRows, move, first, around, syntaxColors, colorRuns, lineRuns, PAUSE, previewWidth, previewLines, PREVIEW_LINE, otherMode, keyFor, firstFolder, goneNote, isPreviewFile } from "./logic.ts";
import { Search } from "./search.ts";
import { runtime } from "./fx.ts";
import { phone } from "@fireflies/look";
import { phoneFinder } from "./phone.ts";
import type { PickerApp, PickerFx, PickerServices } from "./fx.ts";
import { OPEN, foldersOf, gitColor, grepNote, hovered, noted, pickerProps, tilde, zoom } from "./parts.ts";
import type { FileRow, Preview, Row } from "./parts.ts";

const ROW = 28;
const LINE = 24;
const HEAD = 26;
const FILES_LIMIT = 80;
const GREP_LIMIT = 400;

/** The picker's key context, and the action tab is bound to in it. */
export const CONTEXT = "NocturnePicker";

export const SWITCH = "nocturne_picker::switch";

/** How long to wait before asking again while fff's first index of the folder grows. */
const SCANNING = "800 millis";

/** The command and its default key that open each mode (what its chip names). */
const GLOBAL = { files: ["nocturne.picker", "cmd-p"], grep: ["nocturne.grep", "cmd-shift-f"] } as const satisfies { readonly [M in Mode]: readonly [string, string] };

/** How long after opening the box takes the keyboard again (the overlay's own focus lands first). */
const FOCUS = "200 millis";

export default class Picker extends View {
  static bound = false;
  /** This copy's runs (the commands loop, the folder, searches, previews): interrupted in close(). */
  fx: PickerFx | null = null;
  mode: Mode = "files";
  on: string | null = null;
  // The folders to try; the root is the first one that's there, once
  // that's known (init's first run), the repository's top when it's one.
  folders: readonly string[] = [];
  space: string | null = null;
  root: string | null = null;
  finding = false;
  // The note when none of them is there.
  gone: string | null = null;
  regex = false;
  fuzzy = false;
  rows: Row[] = [];
  at = -1;
  // A line under the input: scanning, an error.
  note: string | null = null;
  total: number | null = null;
  files: number | null = null;
  ms: number | null = null;
  preview: Preview | null = null;
  size = { width: 760, height: 520 };
  colors: ReadonlyMap<string, Color> = new Map();
  scroll: VirtualListScrollHandle | null = null;
  input: InputState | null = null;
  // Which answer the rows are: a click on an older list's row is dropped.
  gen = 0;

  override init(p: Props | undefined, cx: AsyncContext): void {
    // A failure nobody handled shows on the note line, under the box.
    const fx = runtime.attach(cx, (message) => { this.note = message; });
    const pr = pickerProps(p);

    this.fx = fx;
    this.mode = pr.mode === "grep" ? "grep" : "files";
    this.on = pr.on ?? null;
    this.folders = foldersOf(pr);
    this.space = pr.space ?? null;
    // The first search waits for the folder (and, opened without one, the shown space's).
    this.finding = true;
    this.colors = syntaxColors(theme());
    this.scroll = VirtualListScrollHandle.new();
    this.makeInput(pr.query ?? "");

    // The opener's note names this picker (again, after a reload of the mod).
    if (pr.overlay !== undefined && pr.overlay !== "") writeShared(setShared, OPEN, { id: pr.overlay, mode: this.mode });

    fx.run(Effect.andThen(Effect.sleep(FOCUS), Effect.sync(() => this.input?.focus())), { redraw: false });

    if (!Picker.bound) {
      try {
        cx.bind_keys([
          { keystroke: "tab", action: SWITCH, context: CONTEXT },
          { keystroke: "shift-tab", action: SWITCH, context: CONTEXT },
        ]);
        Picker.bound = true;
      } catch {
        // The app refused the binding: tab still reaches onKey, which switches the mode.
      }
    }

    // cmd-shift-f / cmd-p while it's open (nocturne/picker.ts): that mode, here.
    fx.run(Effect.forever(Effect.flatMap(Commands.use((c) => c.next), (c) => (c === "files" || c === "grep"
      ? Effect.andThen(Effect.sync(() => this.setMode(c)), redraw)
      : Effect.void))));

    fx.run(Effect.andThen(this.findRoot(), Effect.sync(() => this.query())));
  }

  /** The folder to search: the first of the props' that's there (a folder
   *  moved or deleted, a space's, a finished shell's, is passed over), else
   *  the shown space's (the kit's `here`, scripts' rule); the repository's
   *  top when it's in one. Another machine's are searched nowhere yet. */
  findRoot(): Effect.Effect<void, never, PickerApp> {
    return Effect.gen({ self: this }, function* () {

      if (this.folders.length === 0 && this.on === null) {
        const shown = yield* here;

        this.folders = Option.match(shown.folder, { onNone: () => [], onSome: (folder) => [folder] });
        this.on = shown.on;
      }

      if (this.on !== null && this.on !== "") {
        this.root = this.folders[0] ?? null;
        this.finding = false;

        return;
      }

      // Listed (the engine's fs, no program: the first draw runs none): there. A path it may not
      // read, or a file, can't tell: it counts as there, and fff says what it finds.
      const there = (f: string) => Effect.match(Files.use((files) => files.list(f)), { onFailure: () => null, onSuccess: Option.isSome });
      const root = yield* firstFolder(this.folders, there);

      this.root = root;

      if (root === null && this.folders.length > 0) this.gone = goneNote(this.folders, this.space, tilde);

      this.finding = false;

      if (root === null) return;

      // The repository's top, so the whole project is searched; not a repository (or no git to ask): the folder itself.
      const top = yield* Effect.option(Exec.use((e) => e.run("git", ["rev-parse", "--show-toplevel"], { cwd: root })));
      const dir = Option.getOrElse(Option.map(Option.filter(top, (r) => r.code === 0), (r) => Str.trim(r.stdout)), () => "");

      if (dir !== "") this.root = dir;
    });
  }

  /** The box's text. */
  value(): string {
    return this.input?.value() ?? "";
  }

  /** The text box, holding `value`; made again on a mode switch, as its
   *  placeholder names the mode. */
  makeInput(value: string): void {
    this.input?.release();

    const input = InputState.new({ placeholder: this.placeholder(), value });

    input.on("change", () => this.typing());
    input.on("submit", () => this.open());
    input.focus();
    this.input = input;
  }

  placeholder(): string {
    if (this.mode === "files") return "find a file";

    if (this.regex) return "grep (regex)";

    return this.fuzzy ? "grep (fuzzy lines)" : "grep";
  }

  dismiss(): void {
    const overlay = pickerProps().overlay;

    if (overlay !== undefined) closeOverlay(overlay);
  }

  /** Fireflies' last call: nocturne's cmd-p noted the open picker
   *  (nocturne/picker.ts); it's gone now, if the note is this one's. Every
   *  run of this copy ends with it. */
  override close(): Promise<void> {
    const open = readShared(shared, OPEN, null);
    const me = pickerProps().overlay;

    if (me === undefined || me === "" || open?.id === me) writeShared(setShared, OPEN, null);

    return this.fx === null ? Promise.resolve() : this.fx.close();
  }

  /** A key in the box: search once typing pauses (the newest text then); a
   *  key typed meanwhile starts the wait again, and a search still running
   *  for older text is dropped. */
  typing(): void {
    this.fx?.run(Effect.andThen(Effect.sleep(PAUSE[this.mode]), Effect.suspend(() => this.searchNow())), { key: "query" });
  }

  /** Asks fff for what's in the box now (latest wins). */
  query(): void {
    this.fx?.run(Effect.suspend(() => this.searchNow()), { key: "query" });
  }

  /** One search for the box's text: the rows, the counts and the note. */
  searchNow(): Effect.Effect<void, never, PickerServices> {
    const q = this.value();

    if (this.on !== null && this.on !== "") {
      this.note = "Files on another machine can't be searched here yet.";
      this.rows = [];

      return Effect.void;
    }

    // The first search follows.
    if (this.finding) return Effect.void;

    const root = this.root;

    if (root === null || root === "") {
      this.note = this.gone ?? "No folder: open a terminal in the project first.";

      return Effect.void;
    }

    return Effect.gen({ self: this }, function* () {
      const started = yield* Clock.currentTimeMillis;
      const search = yield* Search;
      let scanning = false;

      if (this.mode === "files") {
        const r = yield* search.files(root, q, FILES_LIMIT);

        this.rows = Arr.map(r.files, (f): FileRow => ({ head: false, path: f.path, file: f }));
        this.total = r.total;
        this.note = r.scanning ? "indexing the folder… (results grow)" : null;
        scanning = r.scanning;
      } else {
        const r = Str.isNonEmpty(Str.trim(q))
          ? yield* search.grep(root, q, GREP_LIMIT, this.regex ? "regex" : this.fuzzy ? "fuzzy" : "plain")
          : { matches: [], files: 0, truncated: false, error: null, scanning: false };

        this.rows = grepRows(r.matches);
        this.total = r.matches.length;
        this.files = r.files;
        this.note = grepNote(r.error, r.truncated, r.scanning);
      }

      this.gen++;
      this.ms = (yield* Clock.currentTimeMillis) - started;
      this.at = first(this.rows);

      if (this.at >= 0) this.scroll?.scroll_to_item(this.at);

      this.loadPreview();

      // fff's first index of a big folder grows: ask again while it does (a key typed meanwhile takes over).
      if (scanning) {
        yield* redraw;
        yield* Effect.sleep(SCANNING);
        yield* this.searchNow();
      }
    }).pipe(Effect.catchTag("SearchFailed", (e) => Effect.sync(() => {
      this.rows = [];
      this.note = e.message;
    })));
  }

  /** Tab, a chip, or the other mode's global key: the other mode, the
   *  query kept. */
  switchMode(): void {
    this.setMode(otherMode(this.mode));
  }

  setMode(mode: Mode): void {
    if (mode === this.mode) return;

    this.mode = mode;
    this.rows = [];
    this.at = -1;
    this.preview = null;
    this.total = null;
    this.note = null;
    this.makeInput(this.value());

    // nocturne/picker.ts's note follows, so the same key again closes it.
    const open = readShared(shared, OPEN, null);

    if (open !== null && open.id !== "") writeShared(setShared, OPEN, { ...open, mode });

    this.query();
  }

  pick(d: number): void {
    if (this.rows.length === 0) return;

    this.at = move(this.rows, this.at, d);
    this.scroll?.scroll_to_item(Math.max(0, this.at));
    this.loadPreview();
  }

  /** The picked file around its line, when the preview shows (a newer pick drops an older load). */
  loadPreview(): void {
    const r = this.rows[this.at];

    if (r === undefined || previewWidth(this.size.width) === 0) {
      this.preview = null;

      return;
    }

    const path = `${this.root}/${r.path}`;
    const line = "match" in r ? r.match.line : 1;
    // As many lines as fill its height, the hit a third of the way down.
    const count = previewLines(this.size.height);

    if (this.preview?.path === path && this.preview.line === line && this.preview.count >= count) return;

    this.fx?.run(Effect.map(this.readPreview(path, line, count), (shown) => { this.preview = shown; }), { key: "preview" });
  }

  /** The preview of `path` around `line`: its lines in their colors, or why there are none. */
  readPreview(path: string, line: number, count: number): Effect.Effect<Preview, never, Files> {
    return Files.use((files) => files.read(path)).pipe(
      Effect.map(Option.match({
        onNone: () => noted(path, line, "this file isn't there any more"),
        onSome: (text) => {
          if (Str.includes("\0")(text)) return noted(path, line, "binary file");

          const { from, lines } = around(text, line, count);

          return { path, line, count, from, lines, runs: this.previewRuns(path, lines), lang: languageOf(path), note: null };
        },
      })),
      // Too big, unreadable: said, with the app's reason.
      Effect.catchTag("FileError", (e) => Effect.succeed(noted(path, line, `can't show this file: ${e.message}`))),
    );
  }

  /** The preview's lines in their colors, worked out once per file and line. */
  previewRuns(path: string, lines: readonly string[]): Run[][] {
    if (lines.length === 0) return [];

    const spans = highlight(Arr.join(lines, "\n"), path);
    let at = 0;

    return Arr.map(lines, (line) => {
      const end = at + line.length;
      const start = at;
      const mine = Arr.flatMap(spans, ([s, e, n]): Span[] => (e > start && s < end ? [[Math.max(s, start) - start, Math.min(e, end) - start, n]] : []));

      at = end + 1;

      return colorRuns(Str.replace(/\t/g, "  ")(line), mine, this.colors);
    });
  }

  /** A row clicked in the list (its key: the answer and the index). */
  clicked(key: string): void {
    const [gen, i] = Arr.map(Str.split(key, ":"), (part) => Option.getOrElse(Num.parse(part), () => -1));
    const r = i === undefined ? undefined : this.rows[i];

    if (gen !== this.gen || i === undefined || r === undefined || r.head) return;

    this.at = i;
    this.open();
  }

  open(): void {
    const r = this.rows[this.at];

    if (r === undefined || r.head) return;

    const path = `${this.root}/${r.path}`;

    // A picture, a PDF, a clip, a font, a database picked: a preview pane, as from the
    // files pane (the app shows it in one already in the tab, else opens one beside).
    if (!("match" in r) && isPreviewFile(path)) {
      // Sent now, on the mod's runtime: the picker closes next (its runs end with it), and a copy not attached yet sends too.
      runtime.now(Commands.use((c) => c.run("preview.open", { path })));
      this.dismiss();

      return;
    }

    this.dismiss();

    // The focused editor, else the shown tab's, takes it as a tab; with none, a new one (editor-route).
    // A file picked (no line): opened to be looked at, as a files pane's open: a table drawn,
    // Markdown in the editor's view for it. A grep hit: the text at its line.
    openInEditor(herdr, "match" in r ? { path, line: r.match.line, col: r.match.col + 1 } : { path, look: true });
  }

  // ---- drawing

  /** The picker's keys: esc closes, ↑↓ (ctrl-p ctrl-n) and pages pick,
   *  tab switches the mode, ctrl-r / ctrl-t grep's regex and fuzzy. */
  onKey(e: KeyEvent, cx: Context): void {
    const k = e.keystroke;

    if (k === "escape") {
      this.dismiss();

      return;
    }

    if (k === "down" || k === "ctrl-n") this.pick(1);
    else if (k === "up" || k === "ctrl-p") this.pick(-1);
    else if (k === "pagedown") {
      for (let i = 0; i < 10; i++) this.pick(1);
    } else if (k === "pageup") {
      for (let i = 0; i < 10; i++) this.pick(-1);
    } else if (k === "tab" || k === "shift-tab") this.switchMode();
    else if (k === "ctrl-r" && this.mode === "grep") this.toggleRegex();
    else if (k === "ctrl-t" && this.mode === "grep") this.fuzzyLines();
    else return;

    cx.stop_propagation();
    cx.notify();
  }

  toggleRegex(): void {
    this.regex = !this.regex;
    this.fuzzy = false;
    this.query();
  }

  /** ctrl-t: grep's fuzzy lines on or off (regex off). */
  fuzzyLines(): void {
    this.fuzzy = !this.fuzzy;
    this.regex = false;
    this.query();
  }

  /** The keys line: picking, paging, enter, the other mode, grep's switches,
   *  esc; the root and the last search's time at its end. */
  keysLine(t: Theme, hint: (k: string, what: string) => Element, hint2: (a: string, b: string, what: string) => Element, key: (m: Mode) => string): Element {
    const other = otherMode(this.mode);
    const root = this.root;

    return h_flex().relative().flex_wrap().min_h(26).flex_none().px(16).py(6).gap_x(14).gap_y(4).items_center().text_size(10)
      .child(rule(t, "top"))
      .child(hint2("↑↓", "ctrl-p ctrl-n", "pick")).child(hint("pgup pgdn", "page")).child(hint("enter", this.mode === "files" ? "edit" : "edit at line"))
      .child(hint2("tab", key(other), other))
      .when(this.mode === "grep", (el) => el.child(hint("ctrl-r", "regex")).child(hint("ctrl-t", "fuzzy")))
      .child(hint("esc", "close"))
      .child(div().flex_1())
      .child(div().min_w(0).text_color(t.dim).truncate().child(root !== null && root !== "" ? `${tilde(root)} · .gitignore respected${this.ms === null ? "" : ` · ${this.ms} ms`}` : ""));
  }

  /** The count beside the box: files shown of found, or lines in files. */
  count(typed: string): string {
    if (this.mode === "files") return this.total === null ? "" : `${this.rows.length} of ${this.total}`;

    return Str.isNonEmpty(Str.trim(typed)) ? `${this.total ?? 0} lines${this.files === null ? "" : ` in ${this.files} files`}` : "";
  }

  /** What the empty list says. */
  emptyNote(typed: string): string {
    if (this.mode === "files") return typed === "" ? "" : "No file matches.";

    return Str.isNonEmpty(Str.trim(typed)) ? "No line matches." : "Type to search the text of every file.";
  }

  override render(_cx: Context): Element {
    // A phone draws its own sheet from the same state (phone.ts).
    if (phone()) return phoneFinder(this, CONTEXT, SWITCH);

    const t = theme();
    const wide = previewWidth(this.size.width) > 0;
    const bound = keys();

    const key = (m: Mode): string => {
      const [action, fallback] = GLOBAL[m];

      return keyFor(bound, action, fallback);
    };

    const font = settings().font_family;
    const code = font === "" ? "JetBrains Mono" : font;
    const typed = this.value();

    // Each chip carries its key; the one shown is lit.
    const modeChip = (m: Mode): Element => h_flex().id(`mode-${m}`).px(9).py(3).gap(8).items_center().text_color(this.mode === m ? t.background : t.dim)
      .when(this.mode === m, (el) => el.bg(t.accent))
      .when(this.mode !== m, (el) => el.hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => {
        this.setMode(m);
        cx.notify();
      }))
      .child(div().child(m))
      .child(div().text_size(9.5).text_color(this.mode === m ? t.background : t.muted).opacity(this.mode === m ? 0.75 : 1).child(key(m)));

    // A key: nocturne's accent word, or a chip in a plain layout.
    const keyOf = (k: string): Element => (dithered() ? div().text_color(t.accent).child(k) : kbd(t, k));
    const hint = (k: string, what: string): Element => h_flex().flex_none().gap(4).child(keyOf(k)).child(div().text_color(t.dim).child(what));

    // Two keys for one thing: "tab / cmd-shift-f grep".
    const hint2 = (a: string, b: string, what: string): Element => h_flex().flex_none().gap(4).child(keyOf(a)).child(div().text_color(t.muted).child("/"))
      .child(keyOf(b)).child(div().text_color(t.dim).child(what));

    const note = this.note;
    const shown = wide ? this.preview : null;
    const files = this.mode === "files";

    return frameBox(t, v_flex().id("finder").size_full().bg(t.background)).text_size(11)
      .key_context(CONTEXT)
      .on_action(SWITCH, (_e, cx) => {
        this.switchMode();
        cx.notify();
      })
      // Logical px in, the zoomed px every w() / h() here is drawn in out.
      .on_size_change((size, cx) => {
        this.size = { width: size.width / zoom(), height: size.height / zoom() };
        this.loadPreview();
        cx.notify();
      })
      .on_key_down((e, cx) => this.onKey(e, cx))
      .child(h_flex().relative().h(48).flex_none().px(16).gap(12).items_center()
        .child(div().relative().size(22).flex_none().flex().items_center().justify_center().when(!dithered(), (el) => el.rounded(6).overflow_hidden())
          .child(div().absolute().inset_0().opacity(0.35).child(fill(t.accent, 1)))
          .child(div().relative().text_size(13).text_color(t.foreground).child(glyph(files ? "›" : "/", files ? "search" : "file-code"))))
        .children(this.input === null ? [] : [Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground).when(this.mode === "grep", (el) => el.font_family(code))])
        .child(div().flex_none().text_size(10).text_color(t.dim).child(this.count(typed)))
        .when(this.mode === "grep", (el) => el
          .child(boxed(t, div().id("grep-regex").flex_none().px(5), this.regex ? t.accent : null).text_color(this.regex ? t.accent : t.dim)
            .on_click(() => this.toggleRegex()).child(".*")))
        .child(boxed(t, h_flex().flex_none()).when(!dithered(), (el) => el.overflow_hidden()).child(modeChip("files")).child(modeChip("grep")))
        .child(rule(t, "bottom")))
      .children(note === null ? [] : [div().px(16).py(4).text_color(t.ansi3).child(note)])
      .child(h_flex().flex_1().min_h(0)
        .child(div().id("picker-list").relative().flex_1().min_w(0).h_full().py(4)
          .when(this.rows.length > 0, (el) => el.child(this.list(t, code)).child(Scrollbar.vertical("picker-rows").absolute().inset_0()))
          .when(this.rows.length === 0 && note === null, (el) => el.child(div().px(16).py(10).text_color(t.dim).child(this.emptyNote(typed)))))
        .children(shown === null ? [] : [this.previewView(t, code, shown)]))
      // The keys wrap onto a second line in a narrow window rather than run off it.
      .child(this.keysLine(t, hint, hint2, key));
  }

  /** The rows, only those on screen drawn: files are one height, grep's
   *  file heads and lines their own. */
  list(t: Theme, code: string): Element {
    const rows = this.rows;
    const gen = this.gen;
    const sizes = this.mode === "files" ? ROW : Arr.map(rows, (r) => (r.head ? HEAD : LINE));

    const list = v_virtual_list("picker-rows", rows.length, sizes, (i) => `${gen}:${i}`,
      (range) => Arr.map(rows.slice(range.start, range.end), (r, k) => {
        const i = range.start + k;

        if ("file" in r) return this.fileRow(t, r, i);

        return r.head ? this.headRow(t, r, i) : this.lineRow(t, r, i, code);
      }))
      .on_item_click((key) => this.clicked(key))
      .size_full();

    return this.scroll === null ? list : list.track_scroll(this.scroll);
  }

  /** The picked row: in nocturne a flat accent tint and the bar, clear on
   *  moonfly's near-black while the text on it stays readable; in a plain
   *  layout the selected fill. */
  selected(t: Theme, el: Element, sel: boolean): Element {
    if (sel && !dithered()) return lit(t, el, true);

    return el.when(sel, (el) => el.bg(`${t.accent}2e`).child(div().absolute().left(0).top(0).bottom(0).w(2).bg(t.accent)));
  }

  pieces(t: Theme, parts: readonly Mark[], base: Color): Element[] {
    return Arr.map(parts, ([piece, on]) => div().text_color(on ? t.accent : base).child(piece));
  }

  fileRow(t: Theme, r: FileRow, i: number): Element {
    const { name, dir } = split(r.path);
    const g = r.file.git;
    const sel = i === this.at;

    return this.selected(t, h_flex().id(`file-${i}`).relative().h(ROW).flex_none().px(16).gap(10).items_center().text_size(12)
      .hover((s) => s.bg(hovered(t))), sel)
      .child(div().relative().w(10).flex_none().text_size(11).text_color(g === null || g === "" ? t.dim : gitColor(t, g)).child(g ?? ""))
      .child(h_flex().relative().flex_none().children(this.pieces(t, marks(name, nameRanges(r.path, r.file.ranges)), t.foreground)))
      .child(h_flex().relative().flex_1().min_w(0).overflow_hidden().children(this.pieces(t, marks(dir, dirRanges(r.path, r.file.ranges)), sel ? t.muted : t.dim)));
  }

  headRow(t: Theme, r: HeadRow, i: number): Element {
    const { name, dir } = split(r.path);

    return h_flex().id(`head-${i}`).h(HEAD).flex_none().px(16).pb(4).gap(10).items_end().text_size(10).text_color(t.muted)
      .child(div().flex_none().text_size(11).text_color(t.foreground).child(name))
      .child(div().flex_none().max_w(320).truncate().child(dir))
      .child(hairline(t).mb(5))
      .child(div().flex_none().child(String(r.count)));
  }

  /** The line, colored by its language, the matches over it: worked out the
   *  first time the row shows, kept on the row after. */
  lineRuns(r: LineRow): readonly HitRun[] {
    if (r.runs !== undefined) return r.runs;

    const text = Str.slice(0, 300)(Str.replace(/\t/g, "  ")(r.match.text));
    const runs = lineRuns(colorRuns(text, highlight(text, r.path), this.colors), r.match.ranges);

    r.runs = runs;

    return runs;
  }

  lineRow(t: Theme, r: LineRow, i: number, code: string): Element {
    const m = r.match;
    const sel = i === this.at;
    const out = this.lineRuns(r);

    return this.selected(t, h_flex().id(`line-${i}`).relative().h(LINE).flex_none().pl(26).pr(16).gap(10).items_center()
      .hover((s) => s.bg(hovered(t))), sel)
      .child(div().relative().w(40).flex_none().text_right().font_family(code).text_size(11.5).text_color(t.dim).child(String(m.line)))
      .child(h_flex().relative().flex_1().min_w(0).overflow_hidden().font_family(code).text_size(12)
        .children(Arr.map(out, ([piece, color, hit], j) => div().id(`l-${i}-${j}`).flex_none()
          .text_color(hit ? t.background : color ?? t.foreground).when(hit, (el) => el.bg(t.accent)).child(piece))));
  }

  previewView(t: Theme, code: string, p: Preview): Element {
    const root = this.root ?? "";
    const rel = Str.startsWith(`${root}/`)(p.path) ? Str.slice(root.length + 1)(p.path) : p.path;
    const line = pick(edge(t), t.border);

    return v_flex().id("picker-preview").w(previewWidth(this.size.width)).flex_none().h_full().border_l(1).border_color(line)
      .child(h_flex().h(26).flex_none().px(14).gap(10).items_center().border_b(1).border_color(line).text_color(t.dim)
        .child(div().text_color(t.foreground).truncate().child(rel))
        .child(div().child(`${p.line}`))
        .child(div().flex_1())
        .child(div().child(p.lang ?? "")))
      .children(p.note === null ? [] : [div().px(14).py(10).text_color(t.dim).child(p.note)])
      .child(v_flex().flex_1().min_h(0).pt(6).overflow_hidden().font_family(code).text_size(12)
        .children(Arr.map(p.runs, (runs, k) => {
          const n = p.from + k;
          const hit = n === p.line;
          const row = h_flex().id(`pv-${k}`).relative().h(PREVIEW_LINE).flex_none().items_center();
          const marked = hit && !dithered() ? lit(t, row, true) : row.when(hit, (el) => el.bg(`${t.accent}14`).child(div().absolute().left(0).top(0).bottom(0).w(2).bg(t.accent)));

          return marked
            .child(div().w(48).flex_none().text_right().pr(12).text_color(hit ? t.foreground : t.dim).child(String(n)))
            .child(h_flex().flex_1().min_w(0).overflow_hidden().children(Arr.map(runs, ([piece, color], j) => div().id(`pv-${k}-${j}`).flex_none().text_color(color ?? t.foreground).child(piece))));
        })));
  }
}
