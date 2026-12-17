// The orchestra desk (Developer's pick of the concepts, 2026-12-17: "concept
// A"): a window of its own, git's frame and keys, where the batch an
// orchestrator runs is a place to go to. Six panels:
//
//   [1] needs you   what only Developer can give: a blocked firefly's prompt,
//                   then the log's asks (a push, a secret, a pick), each with
//                   its keys; an answered one says it was sent
//   [2] fireflies   by repository: state, name, branch, ahead / behind the
//                   integration branch, a track of stages (brief → work →
//                   report → merge → bar → ship), what it waits for in the
//                   colour of whose move it is, its item and last report line
//   [3] log         the batch log's tail, newest first
//   [4] the selected firefly: its report, brief, diff, screen or its part of
//                   the log; o hands it to the mod that shows it in full
//   [5] integrate   each integration branch: its test bar (a cell per test),
//                   the merges in it or held by a red one, the ship gate
//   [6] builds      the disks with their floors, the build slots and their queues
//
// It reads every few seconds while open (read.ts) and folds what it read
// (batch.ts): herdr-core and git alone give a useful desk (tier 0); labels
// (orchestra.by, orchestra.brief, orchestra.log) and the batch log
// (bin/orchestra) fill in the rest. It never merges, pushes or ships: a yes
// goes to the orchestrator as a message, which acts on it (acts.ts).
//
// Opened by `mod.open {"name": "orchestra"}` (a key such as cmd-shift-y), or by
// another mod through shared("orchestra.request") (state.ts). Props:
// { terminal? } the orchestrator to show (else the focused terminal when it is
// one, else the first). Keys: keytable.ts; ? lists them.
//
// On a phone the same desk is one column for a finger (phone.ts, phone-detail.ts):
// the same batch, reads and acts, at a slower pace while it is drawn.

import { View, div } from "gpui-kit";
import type { AsyncContext, Context, Element, FocusHandle, KeyEvent } from "gpui-kit";
import type { Props } from "gpui-shell";
import { Input, InputState, ScrollHandle, h_flex, v_flex } from "gpui-base";
import { Array as Arr, Effect, Option, Schema, String as Str } from "effect";
import { Commands, Files, localTime, readShared, redraw, writeShared } from "@fireflies/kit";
import type { ViewServices } from "@fireflies/kit";
import type { ActFailure } from "./acts.ts";
import { toast } from "@fireflies/kit/live";
import { keysKey, keysView, hintBar } from "@fireflies/keyhelp";
import { boxed, canvas, dithered, frameBox, phone, pick, titleBar } from "@fireflies/look";
import { appHome, closeOverlay, focused, home, props, setShared, shared, theme } from "herdr";
import type { Theme } from "herdr";
import { EMPTY, fold, orchestrators } from "./batch.ts";
import type { Ask, Batch, Firefly, Orchestrator, Stage } from "./batch.ts";
import { loadDetail } from "./detail.ts";
import type { Detail } from "./detail.ts";
import { nowMs, runtime } from "./fx.ts";
import type { DeskApp, DeskFx } from "./fx.ts";
import { answer, answerPrompt, followUp, goTo, markDone, opener, openTab, peek, shots } from "./acts.ts";
import { hints, keySections, named, pressed } from "./keytable.ts";
import type { Action } from "./keytable.ts";
import { asksPanel, flyChild, fliesPanel, logPanel } from "./left.ts";
import { buildsPanel, detailPanel, integratePanel } from "./right.ts";
import { DEFAULTS, readSeen, readSettings } from "./read.ts";
import type { Settings } from "./read.ts";
import { BATCH_KEY, DeskPropsSchema, FOCUSES, FRESH_MS, REQUEST_KEY, WINDOW_KEY, noteOf } from "./state.ts";
import type { Focus, Request, Tab } from "./state.ts";
import { size, text } from "./parts.ts";
import { phoneDesk, phoneLoop, phoneOpen, phoneSeen } from "./phone.ts";

export { useServices } from "./fx.ts";

/** How often the desk reads while open. */
const EVERY = "4 seconds";

/** [1]'s height at most: five asks. */
const ASKS_MAX = 5 * 38 + 22;

/** The selected row in each panel. */
interface Selection {
  asks: number;
  flies: number;
  log: number;
}

const readProps = Schema.decodeUnknownOption(DeskPropsSchema);

export default class OrchestraDesk extends View {
  fx: DeskFx | null = null;
  overlay: string | null = null;
  /** The orchestrator shown (null: the first there is). */
  want: string | null = null;
  batch: Batch = EMPTY;
  /** Every orchestrator the last read found (] and [ step through them). */
  orchs: readonly Orchestrator[] = [];
  settings: Settings = DEFAULTS;
  focus: Focus = "flies";
  sel: Selection = { asks: 0, flies: 0, log: 0 };
  tab: Tab = "report";
  detail: Detail | null = null;
  help = false;
  /** The firefly a follow-up is being typed to, and its field. */
  composing: string | null = null;
  input: InputState | null = null;
  installed: ReadonlySet<string> = new Set();
  handle: FocusHandle | null = null;
  scrolls: { readonly flies: ScrollHandle; readonly log: ScrollHandle } | null = null;
  /** A line in the foot: what the last action did. */
  note: string | null = null;
  now = 0;
  /** The last request read (its `at`), and what it asks once the batch is read. */
  asked = 0;
  pending: Request | null = null;
  bin = "";

  override init(p: Props | undefined, cx: AsyncContext) {
    const given = Option.getOrNull(readProps(props() ?? p ?? null));

    this.overlay = given?.overlay ?? null;
    this.want = given?.terminal ?? focused()?.terminal ?? null;
    this.bin = `${appHome()}/mods/orchestra/bin/orchestra`;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.scrolls = { flies: ScrollHandle.new(), log: ScrollHandle.new() };

    const input = InputState.new({ placeholder: "a follow-up, sent to the firefly" });

    input.on("submit", (_e, cx) => {
      this.send(input.value());
      cx.notify();
    });
    this.input = input;

    const fx = runtime.attach(cx, toast("Orchestra"));

    this.fx = fx;
    this.request(nowMs());
    fx.run(Effect.flatMap(Files.use((f) => f.list(`${appHome()}/mods`)), (names) => Effect.sync(() => {
      this.installed = new Set(Option.getOrElse(names, (): readonly string[] => []));
    })));
    fx.run(phone() ? phoneLoop(this) : Effect.forever(Effect.andThen(this.refresh(), Effect.sleep(EVERY))), { redraw: false });
    fx.run(Effect.forever(Commands.use((c) => c.next).pipe(
      Effect.tap((c) => Effect.sync(() => this.command(Str.replace(/^orchestra\./, "")(c)))),
      Effect.andThen(redraw),
    )));
  }

  override close() {
    writeShared(setShared, WINDOW_KEY, null);

    return this.fx?.close();
  }

  /** One read: the batch folded, other mods told, [4] read again. */
  refresh(): Effect.Effect<void, never, DeskApp | ViewServices> {
    return Effect.gen({ self: this }, function* () {
      const seen = phone() ? yield* phoneSeen(this) : yield* this.read();

      this.orchs = orchestrators(seen.terms);
      this.batch = fold(seen, this.want);
      this.clamp();
      writeShared(setShared, BATCH_KEY, noteOf(this.batch, seen.now));

      if (this.overlay !== null) writeShared(setShared, WINDOW_KEY, { id: this.overlay, beat: seen.now, terminal: this.batch.orchestrator?.address ?? null });

      this.settle();
      yield* redraw;
      this.reload();
    });
  }

  /** The settings, then everything the fold reads. */
  read() {
    return Effect.gen({ self: this }, function* () {
      this.settings = yield* readSettings(appHome());

      return yield* readSeen(this.want, { home: home(), now: nowMs(), settings: this.settings });
    });
  }

  /** Each panel's selection inside its rows. */
  clamp(): void {
    const fit = (i: number, n: number) => Math.max(0, Math.min(i, n - 1));

    this.sel = { asks: fit(this.sel.asks, this.batch.asks.length), flies: fit(this.sel.flies, this.batch.fireflies.length), log: fit(this.sel.log, this.batch.events.length) };
  }

  /** [4] read again for the shown firefly and tab. */
  reload(): void {
    const f = this.shown();

    // A phone reads it only while a firefly is shown in full.
    if (f === null || (phone() && phoneOpen(this) === null)) return;

    this.fx?.run(loadDetail(f, this.tab, this.batch.events, this.settings.reports).pipe(Effect.tap((d) => Effect.sync(() => { this.detail = d; }))), { key: "detail" });
  }

  /** A command for this copy: focus, or a request another mod left (state.ts). */
  command(c: string): void {
    if (c === "focus") this.handle?.focus();
    else if (c === "open" || c === "answer" || c === "refresh") this.request(nowMs());

    if (c === "refresh") this.fx?.run(this.refresh(), { key: "refresh" });
  }

  /** A fresh request another mod left in shared("orchestra.request"), acted on once. */
  request(now: number): void {
    const r: Request | null = readShared(shared, REQUEST_KEY, null);

    if (r === null || r.at === this.asked || now - r.at > FRESH_MS) return;

    this.asked = r.at;

    if (r.terminal !== undefined) this.want = r.terminal;

    // Acted on once the batch it names is read (a desk just opening has none yet).
    this.pending = r;
    this.fx?.run(this.refresh(), { key: "refresh" });
  }

  /** The request read last, on the batch now read: a firefly to select, an ask to answer. */
  settle(): void {
    const r = this.pending;

    this.pending = null;

    if (r === null) return;

    if (r.kind === "focus" && r.name !== undefined) this.focusName(r.name);

    if (r.kind !== "answer" || r.id === undefined) return;

    const at = Arr.findFirstIndex(this.batch.asks, (a) => a.id === r.id);

    if (Option.isNone(at)) return this.say(`nothing asks ${r.id}`);

    this.focus = "asks";
    this.sel.asks = at.value;
    this.act(r.yes === false ? "no" : "yes", 0);
  }

  focusName(name: string): void {
    const at = Arr.findFirstIndex(this.batch.fireflies, (f) => f.name === name);

    if (Option.isNone(at)) return;

    this.focus = "flies";
    this.sel.flies = at.value;
    this.reload();
  }

  // ---- what the panels read

  get stages(): readonly Stage[] {
    return this.settings.stages;
  }

  at(focus: Focus): number {
    return this.sel[focus];
  }

  ask(): Ask | null {
    return this.batch.asks[this.sel.asks] ?? null;
  }

  /** The firefly [4] shows: the selected ask's, the selected event's, else the selected firefly. */
  shown(): Firefly | null {
    const open = phoneOpen(this);

    if (open !== null) return open;

    const flies = this.batch.fireflies;
    const byTerminal = (t: string | null) => Option.getOrNull(Arr.findFirst(flies, (f) => t !== null && f.terminal === t));
    const byName = (n: string | undefined) => Option.getOrNull(Arr.findFirst(flies, (f) => n !== undefined && f.name === n));

    if (this.focus === "asks") {
      const a = this.ask();
      const of = a === null ? null : byTerminal(a.terminal) ?? byName(a.from);

      if (of !== null) return of;
    }

    if (this.focus === "log") {
      const e = Arr.reverse(this.batch.events)[this.sel.log];
      const of = e === undefined ? null : byName(e.name) ?? byName(e.to);

      if (of !== null) return of;
    }

    return flies[this.sel.flies] ?? null;
  }

  opener(tab: Tab): string | null {
    return opener(this.installed, tab);
  }

  compose(): Element | null {
    const input = this.input;

    if (this.composing === null || input === null) return null;

    const t = theme();

    return boxed(t, h_flex().id("follow-up").mx(6).px(6).h(24).gap(8).items_center()
      .child(text(t.accent, `to ${this.composing}:`).flex_none())
      .child(Input.new(input).flex_1().text_size(size()).text_color(t.foreground))
      .child(text(t.dim, "enter sends · esc").flex_none()), t.accent);
  }

  // ---- what a click or a key asks

  select(focus: Focus, i: number, _cx: Context): void {
    this.focus = focus;
    this.sel[focus] = i;
    this.reload();
  }

  setTab(tab: Tab): void {
    this.tab = tab;
    this.detail = null;
    this.reload();
  }

  /** A click on an ask's key button. */
  press(key: string, i: number, cx: Context): void {
    this.focus = "asks";
    this.sel.asks = i;

    const p = named(key);

    if (p !== null) this.act(p.action, p.n, cx);
  }

  start(effect: Effect.Effect<unknown, ActFailure, DeskApp>): void {
    this.fx?.run(Effect.andThen(effect, this.refresh()));
  }

  /** A hand-off's close: the desktop's pane behind shows; a phone's mods stack, ‹ comes back to the desk. */
  closeDesk(): void {
    if (!phone()) this.closeWindow();
  }

  closeWindow(): void {
    if (this.overlay !== null) closeOverlay(this.overlay);
  }

  say(words: string): void {
    this.note = words;
  }

  send(words: string): void {
    const name = this.composing;
    const f = name === null ? null : Option.getOrNull(Arr.findFirst(this.batch.fireflies, (x) => x.name === name));

    this.composing = null;
    this.input?.set_value("");
    this.handle?.focus();

    if (f !== null) followUp(this, f, words);
  }

  key(e: KeyEvent, cx: Context): void {
    if (this.composing !== null) {
      if (e.key === "escape") {
        this.composing = null;
        this.handle?.focus();
        cx.stop_propagation();
        cx.notify();
      }

      // Everything else is the field's: typed, or enter to send.
      return;
    }

    const k = keysKey(e, this.help);

    if (k !== null) {
      this.help = k === "toggle" ? !this.help : false;
      cx.stop_propagation();
      cx.notify();

      return;
    }

    const p = pressed(e);

    if (p === null) return;

    cx.stop_propagation();
    this.note = null;
    this.act(p.action, p.n, cx);
    cx.notify();
  }

  /** An action of the key table on what is selected. */
  act(action: Action, n: number, cx: Context | null = null): void {
    if (this.move(action, n)) return;

    if (this.focus === "asks" && this.askAct(action, cx)) return;

    this.flyAct(action);
  }

  /** The moves: rows, panels, the nth ask, batches; the desk's own keys. */
  move(action: Action, n: number): boolean {
    const count = { asks: this.batch.asks.length, flies: this.batch.fireflies.length, log: this.batch.events.length }[this.focus];

    const to = (i: number) => {
      this.sel[this.focus] = Math.max(0, Math.min(i, count - 1));
      this.scrollTo();
      this.reload();
    };

    const panelBy = (d: number) => {
      const i = FOCUSES.indexOf(this.focus);

      this.focus = FOCUSES[(i + d + FOCUSES.length) % FOCUSES.length] ?? "flies";
      this.reload();
    };

    switch (action) {
      case "down": to(this.sel[this.focus] + 1);

 return true;
      case "up": to(this.sel[this.focus] - 1);

 return true;
      case "first": to(0);

 return true;
      case "last": to(count - 1);

 return true;
      case "next-panel": panelBy(1);

 return true;
      case "prev-panel": panelBy(-1);

 return true;
      case "pick": {
        if (n >= 1 && n <= this.batch.asks.length) {
          this.focus = "asks";
          this.sel.asks = n - 1;
          this.reload();
        }

        return true;
      }

      case "next-batch": case "prev-batch": this.stepBatch(action === "next-batch" ? 1 : -1);

 return true;
      case "refresh": this.fx?.run(this.refresh(), { key: "refresh" });

 return true;
      case "keys": this.help = !this.help;

 return true;
      case "close": this.closeWindow();

 return true;
      default: return false;
    }
  }

  /** ] and [: the next or previous orchestrator's batch. */
  stepBatch(d: number): void {
    if (this.orchs.length === 0) return this.say("no orchestrator: every agent in a worktree is shown");

    const i = Option.getOrElse(Arr.findFirstIndex(this.orchs, (o) => o.address === this.batch.orchestrator?.address), () => 0);
    const next = this.orchs[(i + d + this.orchs.length) % this.orchs.length];

    this.want = next?.address ?? null;
    this.sel = { asks: 0, flies: 0, log: 0 };
    this.fx?.run(this.refresh(), { key: "refresh" });
  }

  /** Keeps the selected row of [2] or [3] in sight. */
  scrollTo(): void {
    if (this.focus === "flies") this.scrolls?.flies.scroll_to_item(flyChild(this.batch, this.sel.flies));
    else if (this.focus === "log") this.scrolls?.log.scroll_to_item(this.sel.log);
  }

  /** An ask's keys: yes, not now, copy, done, open, enter. */
  askAct(action: Action, cx: Context | null): boolean {
    const a = this.ask();

    if (a === null) return false;

    switch (action) {
      case "yes": answer(this, a, true);

 return true;
      case "no": answer(this, a, false);

 return true;
      case "done": markDone(this, a);

 return true;
      case "copy": {
        if (a.cmd === null) this.say("it names no command");
        else {
          cx?.write_to_clipboard(a.cmd);
          this.say(`copied: ${a.cmd}`);
        }

        return true;
      }

      case "enter": case "open": return this.openAsk(a, action);
      default: return false;
    }
  }

  /** enter or o on an ask: a blocked prompt to its answer; a file to its viewer. */
  openAsk(a: Ask, action: Action): boolean {
    if (a.terminal !== null && action === "enter") {
      answerPrompt(this, a.terminal, this.shown());

      return true;
    }

    if (a.path === null) {
      if (action === "enter") this.say(a.yes === null ? "x when it's done" : `y: ${a.yes} · n: not now`);

      return action === "enter";
    }

    const f = this.shown();

    if (f !== null) openTab(this, { ...f, report: null }, "report", a.path);

    return true;
  }

  /** A firefly's keys: its tab, [4]'s tabs, open, peek, shots, a follow-up. */
  flyAct(action: Action): void {
    const f = this.shown();

    if (f === null) return;

    switch (action) {
      case "enter": return goTo(this, f);
      case "tab-report": return this.setTab("report");
      case "tab-brief": return this.setTab("brief");
      case "tab-diff": return this.setTab("diff");
      case "tab-screen": return this.setTab("screen");
      case "tab-log": return this.setTab("log");
      case "open": return openTab(this, f, this.tab, this.detail?.name === f.name ? this.detail.path : null);
      case "peek": return peek(this, f);
      case "shots": return shots(this, f);
      case "follow": {
        this.composing = f.name;
        this.input?.focus();

        return;
      }

      default: return;
    }
  }

  // ---- the window

  override render(_cx: Context) {
    if (phone()) return phoneDesk(this);

    const t = theme();

    this.now = nowMs();

    const body = h_flex().id("orch-body").flex_1().min_h(0).w_full().gap(pick(10, 6)).px(pick(8, 0)).pt(pick(10, 0)).pb(pick(4, 0))
      .child(this.leftColumn(t))
      .child(this.rightColumn(t));

    const root = v_flex().id("orch-root").relative().size_full().bg(t.background).text_size(size()).text_color(t.foreground)
      .on_key_down((e, cx) => this.key(e, cx))
      .child(this.head(t))
      .child(canvas(t, body))
      .child(this.foot(t))
      .when(this.help, (el) => el.child(keysView(t, { id: "orch-keys", title: "the orchestra desk", list: keySections(), close: () => { this.help = false; } })));

    const focusable = this.handle === null ? root : root.track_focus(this.handle);

    if (this.overlay === null) return focusable;

    return dithered() ? focusable.border(1).border_color(t.muted) : frameBox(t, focusable);
  }

  /** A scrolling list in [2] or [3]. */
  rowsOf(which: "flies" | "log", rows: readonly Element[]): Element {
    const list = v_flex().id(`${which}-rows`).w_full().flex_1().min_h(0).overflow_y_scrollbar();
    const handle = this.scrolls?.[which] ?? null;

    return (handle === null ? list : list.track_scroll(handle)).children(rows);
  }

  leftColumn(t: Theme): Element {
    return v_flex().id("orch-left").flex_1().min_w(0).h_full().gap(pick(12, 6))
      .child(asksPanel(t, this).flex_none().max_h(ASKS_MAX))
      .child(fliesPanel(t, this, (rows) => this.rowsOf("flies", rows)).flex_grow(1.6).flex_basis(0).min_h(80))
      .child(logPanel(t, this, (rows) => this.rowsOf("log", rows)).flex_grow(1).flex_basis(0).min_h(60));
  }

  rightColumn(t: Theme): Element {
    return v_flex().id("orch-right").w(440).flex_none().h_full().gap(pick(12, 6))
      .child(detailPanel(t, this).flex_1().min_h(120))
      .child(integratePanel(t, this).flex_none())
      .child(buildsPanel(t, this).flex_none());
  }

  head(t: Theme): Element {
    const b = this.batch;
    const working = Arr.filter(b.fireflies, (f) => f.state === "working").length;
    const blocked = Arr.filter(b.fireflies, (f) => f.state === "blocked").length;
    const open = Arr.filter(b.asks, (a) => a.answered === null).length;
    const lt = localTime(this.now);
    const clock = `${Str.padStart(2, "0")(String(lt.hours))}:${Str.padStart(2, "0")(String(lt.minutes))}`;

    const who = b.orchestrator === null
      ? [text(t.muted, TIER_WORDS[0])]
      : [text(t.accent, b.orchestrator.address), text(t.foreground, b.orchestrator.name), text(t.dim, Str.isEmpty(b.since) ? TIER_WORDS[b.tier] : `· since ${b.since}`)];

    const close = div().id("orch-close").px(6).cursor_pointer().text_color(t.muted).child("✕")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.closeDesk();
      });

    return titleBar(t, { id: "orch-head", art: "moon-6", plain: "list-checks", title: "Batch" }, [
      ...who,
      div().flex_1(),
      text(t.working, `${working} working`),
      ...(blocked > 0 ? [text(t.blocked, `${blocked} blocked`)] : []),
      text(open > 0 ? t.blocked : t.dim, `${open} need you`),
      text(t.dim, clock),
      close,
    ]);
  }

  foot(t: Theme): Element {
    const orch = this.batch.orchestrator;
    const right = this.note ?? (orch === null ? "merges and ships: the orchestrator" : `merges and ships: ${orch.address}`);

    return hintBar(t, "orch-foot", hints(this.focus), { right: text(this.note === null ? t.dim : t.foreground, right), keys: { on: this.help, toggle: () => { this.help = !this.help; } } });
  }
}

/** The header's words without an orchestrator's log, by tier. */
const TIER_WORDS = {
  0: "every agent in a worktree · no orchestrator labels",
  1: "· labels, no batch log",
  2: "",
} as const satisfies { readonly [K in Batch["tier"]]: string };
