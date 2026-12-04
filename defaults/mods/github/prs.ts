// The Pull requests tab, lazygit's way: the open PRs and the selected one's
// checks down the left, the PR itself on the right (description and the
// conversation, rendered markdown). h / l move between the three panels,
// j / k inside one; J / K scroll the PR from anywhere.

import { div } from "gpui-kit";
import { Semaphore, Schema, Array as Arr, Option, String as Str } from "effect";
import type { Context, Element, KeyEvent, Size } from "gpui-kit";
import type { Pt } from "@fireflies/menu-place";
import { h_flex, v_flex, v_virtual_list, VirtualListScrollHandle, ScrollHandle, TextareaState, Textarea } from "gpui-base";
import type { Theme } from "herdr";
import { pollPrs } from "./prs-reads.ts";
import * as Gh from "./gh.ts";
import type { CheckRow, PrFilter, PrRow, PrView, ReviewComment, WebLink } from "./model.ts";
import { PrFilterSchema, PrRowSchema, PrViewSchema, ReviewCommentSchema, checkRows, maybe, rollupTone, readAgo, SLOW, linksIn } from "./model.ts";
import type { Pieces } from "./cache.ts";
import { slimPr, slimPrRow, slimReviewComment, newest, LIMITS } from "./cache.ts";
import { markdown } from "@fireflies/markdown";
import { PrForm } from "./prForm.ts";
import type { Hint } from "./kit.ts";
import { dither, panel, empty, stop, eyebrow, splitter, unzoom, chip, noteOf, within, ring } from "./kit.ts";
import type { Host, ReadOptions } from "./host.ts";
import { prMenu, prRowMenu } from "./pr-menu.ts";
import type { KeyRow } from "@fireflies/keyhelp";
import type { Said } from "./pr-draw.ts";
import { ROW, CHECK_ROW, prRow, prHead, saidCard, checkRow } from "./pr-draw.ts";
import { edge } from "@fireflies/tones";

const FILTERS: readonly PrFilter[] = ["all", "mine", "review"];

/** A filter in words. */
export const FILTER_WORD = { all: "open", mine: "mine", review: "to review" } as const satisfies { readonly [K in PrFilter]: string };

// While the selected PR's checks still run, its view is read this often.
const CHECKS_LIVE = 8000;

/** The tab's panels, in h / l order. */
type Panel = "list" | "checks" | "main";

const PANELS: readonly Panel[] = ["list", "checks", "main"];

/** What the tab keeps in shared state between openings (main.ts STATE): the filter, the PR, the dragged sizes. */
import type { PrsKept } from "./kept.ts";

export type { PrsKept };

/** The splitters' sizes, once dragged. */
interface Sizes {
  left?: number;
  top?: number;
  checks?: number;
}

/** A filter's last list and when it was read. */
interface Listed {
  readonly list: readonly PrRow[];
  readonly at: number;
}

/** A PR's view, its review comments (and their ETag), when they were read. */
interface Detail {
  readonly pr: PrView;
  readonly review: readonly ReviewComment[];
  readonly reviewTag: string | null;
  readonly at: number;
}

/** A filter's list as the cache keeps it. */
const isListPiece = Schema.is(Schema.Struct({ list: Schema.Array(PrRowSchema), at: maybe(Schema.Finite) }));

/** A PR's view as the cache keeps it. */
const isDetailPiece = Schema.is(Schema.Struct({ pr: PrViewSchema, review: maybe(Schema.Array(ReviewCommentSchema)), reviewTag: maybe(Schema.String), at: maybe(Schema.Finite) }));

/** A filter the list was read with. */
const isPrFilter = Schema.is(PrFilterSchema);

/** The cache's part for this tab (cache.ts entry.prs). */
export interface PrsCached {
  readonly lists?: Pieces | undefined;
  readonly details?: Pieces | undefined;
}

/** What the tab gives the cache (cache.ts entry.prs): each filter's list, the newest PRs' views. */
export interface PrsSnapshot {
  readonly lists: Map<string, Listed>;
  readonly details: Map<string, Detail>;
}

export default class Prs {
  readonly app: Host;
  filter: PrFilter = "all";

  /** The PR number. */
  sel: number | null = null;
  focus: Panel = "list";
  list: readonly PrRow[] | null = null;
  listAt = 0;

  /** Each filter's last list (cached between openings). */
  lists = new Map<PrFilter, Listed>();
  details = new Map<number, Detail>();
  checkSel = 0;
  scrollY = 0;
  contentH = 0;
  viewH = 400;
  listScroll = VirtualListScrollHandle.new();

  /** The checks list follows its cursor. */
  checksScroll = ScrollHandle.new();

  /** `${pr}:${index}` the checks list last scrolled to. */
  checksAt: string | null = null;
  checksH: number | null = null;

  /** While writing a comment. */
  composer: TextareaState | null = null;
  error = "";

  /** Dragged splitters: left (width), top (height, narrow), checks (height). */
  sizes: Sizes;

  /** While a new pull request is written. */
  flow: PrForm | null = null;

  /** A pull request just made: selected once the list has it. */
  want: number | null = null;

  /** One read of this tab at a time (the shown tab's, and the read behind it: window-reads.ts). */
  readonly reading = Semaphore.makeUnsafe(1);

  constructor(app: Host, kept: PrsKept = {}) {
    this.app = app;
    this.filter = kept.filter ?? "all";
    this.sel = kept.sel ?? null;
    this.sizes = { ...kept.sizes };
  }

  /** The open form (form.ts), if any: it takes the keys and the body. */
  get form() {
    return this.flow?.form ?? null;
  }

  /** n, + new, the menu, the palette, the git window: a new pull request (from `head`, else the current branch). */
  newPr(cx: Context, { head = null }: { readonly head?: string | null } = {}): void {
    const repo = this.app.repo;

    if (repo === null) return;

    this.flow?.form.release();
    this.flow = new PrForm(this.app, this, repo, { head });
    this.flow.load(cx);
    this.flow.form.go(head === null || head === "" ? 0 : 2, cx); // from a branch: base and head are set, the title is next
  }

  closeForm(): void {
    if (this.flow !== null) this.flow.closed = true;

    this.flow = null;
    this.app.focusSelf();
  }

  /** The shown filter's list (or none yet). */
  useList(): void {
    const l = this.lists.get(this.filter);

    this.list = l?.list ?? null;
    this.listAt = l?.at ?? 0;
  }

  /** Made: the form goes, the list shows every open pull request and selects the new one once GitHub lists it. */
  created(number: number | null, cx: Context): void {
    this.closeForm();
    this.app.note = noteOf(number === null || number === 0 ? "Opened the pull request." : `Opened #${number}.`, "done", this.app.now());

    if (number === null) {
      this.app.refresh(cx, true);

      return;
    }

    this.want = number;

    if (this.filter !== "all") {
      this.filter = "all";
      this.useList();
    }

    this.app.refresh(cx, true);

    const again = (n: number) => cx.timer.after(2500, (cx) => {
      if (this.want !== number || n > 8 || this.app.closed) return;

      this.app.refresh(cx, true);
      again(n + 1);
    });

    again(1);
  }

  save(): PrsKept {
    return { filter: this.filter, sel: this.sel, sizes: this.sizes };
  }

  /** Shows what an earlier opening read (cache.ts entry.prs), until GitHub answers. Each piece is
   *  proven here: one in another shape is left out. */
  hydrate(c: PrsCached | null | undefined): void {
    this.lists = new Map();

    for (const [f, l] of c?.lists ?? []) if (isPrFilter(f) && isListPiece(l)) this.lists.set(f, { list: l.list, at: l.at ?? 0 });

    this.details = new Map();

    for (const [n, d] of c?.details ?? []) {
      if (isDetailPiece(d)) this.details.set(Number(n), { pr: d.pr, review: d.review ?? [], reviewTag: d.reviewTag ?? null, at: d.at ?? 0 });
    }

    this.useList();

    if (this.list !== null && (this.sel === null || !Arr.some(this.list, (p) => p.number === this.sel))) this.sel = this.list[0]?.number ?? null;
  }

  /** What's worth keeping for the next opening (slim: only what's drawn). */
  snapshot(): PrsSnapshot {
    const lists = new Map<string, Listed>();

    for (const [f, l] of this.lists) lists.set(f, { list: Arr.map(l.list, slimPrRow), at: l.at });

    const details = new Map<string, Detail>();

    for (const [n, d] of this.details) details.set(String(n), { pr: slimPr(d.pr) ?? d.pr, review: Arr.map(d.review, slimReviewComment), reviewTag: d.reviewTag, at: d.at });

    return { lists, details: newest(details, LIMITS.details) };
  }

  /** When the shown list was read (0: never). */
  readAt(): number {
    return this.listAt;
  }

  // ---- data

  current(): PrRow | null {
    return Option.getOrNull(Arr.findFirst(this.list ?? [], (p) => p.number === this.sel)) ?? this.list?.[0] ?? null;
  }

  detail(): Detail | null {
    const p = this.current();

    return p === null ? null : this.details.get(p.number) ?? null;
  }

  checks(): CheckRow[] {
    return checkRows((this.detail()?.pr ?? this.current())?.statusCheckRollup);
  }

  /** When the visible data wants reading again. */
  interval(): number {
    const live = Arr.some(this.checks(), (c) => c.tone === "working" || c.tone === "queued");

    return live ? CHECKS_LIVE : SLOW;
  }

  /** Reads GitHub (prs-reads.ts): the list, and the shown PR's view beside it (both at once).
   *  all: past the timers; fresh: past the ETags. */
  read(opts: ReadOptions) {
    return pollPrs(this, opts);
  }

  wantsDetail(p: PrRow, all: boolean, now: number): boolean {
    const d = this.details.get(p.number);

    return all || d === undefined || now - d.at >= this.interval() - 500;
  }



  /** The list's rows follow what their PR's view read (checks, review, title). */
  follow(): void {
    const list = this.list;

    if (list === null) return;

    let changed = false;

    const next = Arr.map(list, (p) => {
      const d = this.details.get(p.number);

      if (d === undefined || d.at < this.listAt - 1000) return p;

      const tone = rollupTone(checkRows(d.pr.statusCheckRollup)), reviewDecision = d.pr.reviewDecision ?? null, title = d.pr.title;

      if (p.tone === tone && p.reviewDecision === reviewDecision && p.title === title) return p;

      changed = true;

      return { ...p, tone, reviewDecision, title };
    });

    if (!changed) return;

    // The filter's kept list follows too (it is the same list).
    const kept = this.lists.get(this.filter);

    if (kept?.list === list) this.lists.set(this.filter, { ...kept, list: next });

    this.list = next;
  }

  /** The conversation: comments, reviews and review comments, oldest first. */
  timeline(d: Detail): Said[] {
    const out: Said[] = [];

    for (const c of d.pr.comments ?? []) out.push({ kind: "comment", who: c.author?.login ?? null, body: c.body ?? "", at: c.createdAt ?? null, url: c.url ?? null });

    for (const r of d.pr.reviews ?? []) {
      if ((r.body ?? "") === "" && r.state === "COMMENTED") continue;

      out.push({ kind: "review", state: r.state ?? "", who: r.author?.login ?? null, body: r.body ?? "", at: r.submittedAt ?? null });
    }

    for (const c of d.review) {
      out.push({
        kind: "line", who: c.user?.login ?? null, body: c.body ?? "", at: c.created_at ?? null, path: c.path ?? "", line: c.line ?? c.original_line ?? null,
        reply: Boolean(c.in_reply_to_id), url: c.html_url ?? null,
      });
    }

    return out.sort((a, b) => Date.parse(a.at ?? "0") - Date.parse(b.at ?? "0"));
  }

  // ---- moves

  select(i: number, cx: Context): void {
    const list = this.list ?? [];

    if (list.length === 0) return;

    const k = Math.max(0, Math.min(list.length - 1, i));
    const p = list[k];

    if (p !== undefined && p.number !== this.sel) {
      this.sel = p.number;
      this.scrollY = 0;
      this.checkSel = 0;
      this.app.kick(cx);
    }

    this.listScroll.scroll_to_item(k);
  }

  scroll(dy: number): void {
    const max = Math.max(0, this.contentH - this.viewH);

    this.scrollY = Math.max(0, Math.min(max, this.scrollY + dy));
  }

  cycleFilter(cx: Context): void {
    this.filter = FILTERS[(FILTERS.indexOf(this.filter) + 1) % FILTERS.length] ?? "all";
    this.useList();
    this.sel = this.list?.[0]?.number ?? null;
    this.app.refresh(cx, true);
  }

  openCheck(c: CheckRow | undefined, cx: Context): void {
    if (c === undefined) return;

    if (c.runId !== null && c.runId !== 0) this.app.showRun(c.runId, c.jobId, cx);
    else if (c.url !== null && c.url !== "") this.app.openUrl(c.url, cx);
  }

  /** The PR's page on GitHub. */
  urlOf(p: PrRow): string {
    return this.detail()?.pr.url ?? `${this.app.repo?.url ?? ""}/pull/${p.number}`;
  }

  /** Keys while this tab shows; true when one was used. */
  key(k: string, e: KeyEvent, cx: Context): boolean | "typing" {
    if (this.composer !== null) return this.composeKey(this.composer, k, e, cx);

    const list = this.list ?? [], p = this.current(), i = p === null ? -1 : list.indexOf(p);
    const checks = this.checks();
    const page = Math.max(80, this.viewH / 2);
    const at = PANELS.indexOf(this.focus);
    const panelAt = (n: number) => PANELS[n] ?? this.focus;
    const ctrl = e.modifiers.control;

    if (k === "l" || k === "right") this.focus = panelAt(Math.min(PANELS.length - 1, at + 1 + (at === 0 && checks.length === 0 ? 1 : 0)));
    else if (k === "h" || k === "left") this.focus = panelAt(Math.max(0, at - 1 - (at === 2 && checks.length === 0 ? 1 : 0)));
    else if (k === "tab") this.focus = panelAt((at + (e.modifiers.shift ? PANELS.length - 1 : 1)) % PANELS.length);
    else if (k === "escape" && this.focus !== "list") this.focus = "list";
    else if (this.focus === "list" && (k === "j" || k === "down")) this.select(i + 1, cx);
    else if (this.focus === "list" && (k === "k" || k === "up")) this.select(i - 1, cx);
    else if (this.focus === "list" && (k === "g" || k === "home")) this.select(0, cx);
    else if (this.focus === "list" && (k === "G" || k === "end")) this.select(list.length - 1, cx);
    else if (this.focus === "list" && k === "enter") this.focus = "main";
    else if (this.focus === "checks" && (k === "j" || k === "down")) this.checkSel = Math.min(checks.length - 1, this.checkSel + 1);
    else if (this.focus === "checks" && (k === "k" || k === "up")) this.checkSel = Math.max(0, this.checkSel - 1);
    else if (this.focus === "checks" && k === "enter") this.openCheck(checks[this.checkSel], cx);
    else if (this.focus === "main" && (k === "j" || k === "down")) this.scroll(60);
    else if (this.focus === "main" && (k === "k" || k === "up")) this.scroll(-60);
    else if (this.focus === "main" && (k === "g" || k === "home")) this.scrollY = 0;
    else if (this.focus === "main" && (k === "G" || k === "end")) this.scroll(1e9);
    else if (k === "J" || k === "pagedown" || (k === "d" && ctrl)) this.scroll(page);
    else if (k === "K" || k === "pageup" || (k === "u" && ctrl)) this.scroll(-page);
    else if (k === "f") this.cycleFilter(cx);
    else if (k === "n") this.newPr(cx);
    else if (k === "d" && p !== null) this.app.openDiff(p.number);
    else if (k === "c" && p !== null) this.startComment(cx);
    else if (k === "C" && p !== null) this.app.ask(`Check out #${p.number} (${p.headRefName ?? ""}) in ${this.app.repo?.root ?? ""}?`, (cx) => this.checkout(p, cx), { yes: "check out" });
    else if (k === "o" && p !== null) this.app.openUrl(this.urlOf(p), cx);
    else if (k === "a" && p !== null) this.app.showRuns({ branch: p.headRefName ?? "", label: `#${p.number}` }, cx);
    else return false;

    return true;
  }

  /** L: the links in the shown pull request (its body and conversation). */
  links(): WebLink[] {
    const d = this.detail();

    return d === null ? [] : linksIn([d.pr.body, ...Arr.map(this.timeline(d), (c) => c.body)]);
  }

  checkout(p: PrRow, cx: Context): void {
    const repo = this.app.repo;

    if (repo !== null) this.app.act(Gh.ghRun(repo, ["pr", "checkout", String(p.number)], 120000), `Checked out #${p.number}.`, cx);
  }

  startComment(cx: Context): void {
    this.composer = TextareaState.new({ placeholder: "Leave a comment (markdown). cmd-enter posts, esc cancels." });
    this.composer.set_auto_grow(3, 10);
    this.composer.focus();
    cx.notify();
  }

  composeKey(_composer: TextareaState, k: string, e: KeyEvent, cx: Context): boolean | "typing" {
    if (k === "escape") {
      this.cancelComment();

      return true;
    }

    if (k === "enter" && (e.modifiers.platform || e.modifiers.control)) {
      this.postComment(cx);

      return true;
    }

    return "typing"; // the textarea's own: don't let the window act on it
  }

  /** esc (a phone's cancel): the comment goes. */
  cancelComment(): void {
    this.composer?.release();
    this.composer = null;
    this.app.focusSelf();
  }

  /** cmd-enter (a phone's post): the comment is posted, unless it's empty. */
  postComment(cx: Context): void {
    const composer = this.composer;

    if (composer === null) return;

    const body = Str.trim(composer.value()), p = this.current(), repo = this.app.repo;

    if (body === "" || p === null || repo === null) return;

    composer.release();
    this.composer = null;
    this.app.focusSelf();
    this.app.act(Gh.ghRun(repo, ["pr", "comment", String(p.number), "--body", body]), `Commented on #${p.number}.`, cx, () => {
      this.details.delete(p.number);
      this.scroll(1e9);
    });
  }

  hints(): Hint[] {
    if (this.form !== null) return this.form.hints();

    if (this.composer !== null) return [["cmd-enter", "post"], ["esc", "cancel"]];

    const base: Hint[] = [["j/k", "move"], ["h/l", "panel"]];

    if (this.focus === "checks") return [...base, ["enter", "open run"], ["d", "diff"], ["?", "keys"]];

    if (this.focus === "main") return [...base, ["J/K", "page"], ["c", "comment"], ["d", "diff"], ["?", "keys"]];

    return [...base, ["n", "new"], ["d", "diff"], ["c", "comment"], ["a", "actions"], ["f", FILTER_WORD[this.filter]], ["?", "keys"]];
  }

  static help(): KeyRow[] {
    return [
      ["j k ↓ ↑", "move in the panel"], ["h l ← → tab ⇧tab", "previous / next panel"], ["g G home end", "first / last"],
      ["J K pgup pgdn ctrl-d ctrl-u", "scroll the pull request"], ["esc", "back to the list"], ["enter", "read it / open the check's run"], ["f", "open · mine · to review"], ["n", "new pull request"],
      ["d", "its diff (Git's review)"], ["c", "comment"], ["C", "check it out here"], ["a", "its Actions runs"],
      ["L", "a link in it"], ["o", "in the browser"], ["r", "refresh"],
    ];
  }

  // ---- drawing

  listPanel(t: Theme): Element {
    const list = this.list ?? [], cur = this.current(), active = this.focus === "list";

    const body = this.list === null ? empty(t, "Reading pull requests…", null, { small: true })
      : list.length === 0 ? empty(t, `No ${FILTER_WORD[this.filter]} pull requests`, this.filter === "all" ? "A quiet night." : "f shows the others.", { moon: 2 })
      : div().size_full().pt(2)
        .on_mouse_down("left", (_e, cx) => {
          this.focus = "list";
          this.app.focusSelf();
          cx.stop_propagation();
        })
        .child(v_virtual_list("prs", list.length, ROW, (i) => String(list[i]?.number ?? i),
          (range) => Arr.map(within(list, range.start, range.end), (p) => prRow(t, p, p === cur, active, this.app.now())))
          .on_item_click((key, cx) => {
            this.focus = "list";
            this.select(Option.getOrElse(Arr.findFirstIndex(list, (p) => String(p.number) === key), () => -1), cx);
            cx.notify();
          })
          // A right-click on a row: that row's menu, at the pointer.
          .on_item_secondary_click((key, e, cx) => prRowMenu(this, key, e, cx))
          .size_full().track_scroll(this.listScroll));

    const right = h_flex().gap(6).items_center()
      .child(div().child(this.list === null ? "" : `${list.length}`))
      .child(chip(t, "pr-new", "+ new", false, (cx) => this.newPr(cx), t.accent));

    return panel(t, "pr-list", `Pull requests · ${FILTER_WORD[this.filter]}`, active, body, { right }).flex_1()
      .on_mouse_down("right", (e, cx) => {
        cx.stop_propagation();
        this.menu(e);
        cx.notify();
      });
  }

  /** Right-click on the list (at the press `e`): what can be done from here (pr-menu.ts). */
  menu(e: { readonly position: Pt } | null = null): void {
    prMenu(this, e);
  }

  checksPanel(t: Theme): Element | null {
    const checks = this.checks(), active = this.focus === "checks";

    if (checks.length === 0) return null;

    this.checkSel = Math.min(this.checkSel, checks.length - 1);

    // The cursor stays in view as j / k walk past the panel's edge.
    const at = `${this.sel}:${this.checkSel}`;

    if (at !== this.checksAt) {
      this.checksAt = at;
      this.checksScroll.scroll_to_item(this.checkSel);
    }

    const passed = Arr.filter(checks, (c) => c.tone === "done").length;

    const rows = Arr.map(checks, (c, i) => checkRow(t, c, i, active && i === this.checkSel, (cx) => {
      this.focus = "checks";
      this.checkSel = i;
      this.openCheck(c, cx);
      this.app.focusSelf();
      cx.notify();
    }, this.app.now()));

    const h = this.checksH ?? Math.min(checks.length, 8) * CHECK_ROW + 26;

    return panel(t, "pr-checks", "Checks", active,
      div().id("checks-body").size_full().overflow_y_scroll().track_scroll(this.checksScroll).pt(2).children(rows),
      { right: `${passed}/${checks.length} passed` }).h(h).flex_none();
  }

  /** The PR on the right: header, labels, the description, then the conversation. */
  mainPanel(t: Theme): Element {
    const p = this.current(), d = this.detail(), active = this.focus === "main";

    if (p === null) return panel(t, "pr-main", "Pull request", active, empty(t, "Nothing selected", null, { moon: 0 })).flex_1().h_full();

    // Its view once read, else its row.
    const pr: PrView = d?.pr ?? p;
    const head = prHead(t, pr, this.app.now());

    const md = (id: string, text: string | null | undefined) => markdown(t, id, Str.trim(text ?? "") === "" ? "_No description._" : text ?? "", { onLink: (url, cx) => this.app.openUrl(url, cx) });
    const items = d === null ? [] : this.timeline(d);

    const composer = this.composer;

    const content = v_flex().absolute().left(0).right(0).top(-this.scrollY).px(16).py(12)
      .on_size_change((size, cx) => {
        const h = unzoom(size.height);

        if (Math.abs(h - this.contentH) > 1) {
          this.contentH = h;
          this.scroll(0);
          cx.notify();
        }
      })
      .child(head)
      .child(md(`body-${pr.number}`, d === null ? "_Reading…_" : pr.body))
      .when(items.length > 0, (el) => el.child(h_flex().pt(18).pb(4).gap(8).items_center()
        .child(eyebrow(t, `Conversation · ${items.length}`))
        .child(div().flex_1().h(2).relative().child(dither(edge(t), 1)))))
      .children(Arr.map(items, (c, i) => saidCard(t, c, i, md, this.app.now())))
      .when(composer !== null, (el) => (composer !== null ? el.child(ring(t, v_flex().mt(12).gap(6).p(8), t.accent, t.accent)
        .on_mouse_down("left", stop)
        .child(eyebrow(t, "Your comment"))
        .child(Textarea.new(composer).w_full().text_size(12).text_color(t.foreground))) : el))
      .child(div().h(24));

    const max = Math.max(1, this.contentH - this.viewH);
    const shown = Math.min(1, this.viewH / Math.max(1, this.contentH));

    const view = div().id("pr-view").relative().size_full().overflow_hidden()
      .on_size_change((size, cx) => {
        const h = unzoom(size.height);

        if (Math.abs(h - this.viewH) > 1) {
          this.viewH = h;
          this.scroll(0);
          cx.notify();
        }
      })
      .on_scroll_wheel((e, cx) => {
        this.scroll(-unzoom(e.delta.y));
        cx.notify();
      })
      .on_mouse_down("left", (_e, cx) => {
        this.focus = "main";
        cx.stop_propagation();
      })
      .child(content)
      // A thin dithered thumb shows where you are.
      .when(shown < 1, (el) => el.child(div().absolute().right(1).w(3).top(Math.round((this.scrollY / max) * this.viewH * (1 - shown))).h(Math.max(16, Math.round(this.viewH * shown)))
        .child(dither(active ? t.accent : t.muted, 1))));

    const right = d === null ? "reading…" : `read ${readAgo(d.at, this.app.now())}`;

    return panel(t, "pr-main", "Pull request", active, view, { right }).flex_1().h_full();
  }

  render(t: Theme, size: Size): Element {
    if (this.form !== null) return this.form.render(t, size);

    const app = this.app, wide = size.width >= 820;
    const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(Math.max(lo, hi), Math.max(lo, v)));
    const lw = clamp(this.sizes.left ?? Math.min(460, Math.max(300, size.width * 0.38)), 220, size.width - 320);
    const th = clamp(this.sizes.top ?? size.height * 0.45, 120, size.height - 140);
    const leftH = wide ? size.height : th;

    this.checksH = this.sizes.checks === undefined || this.sizes.checks === 0 ? null : clamp(this.sizes.checks, 60, leftH - 100);

    const checks = this.checksPanel(t);

    const left = v_flex().min_h(0).h_full()
      .when(wide, (el) => el.w(lw))
      .when(!wide, (el) => el.w_full())
      .child(this.listPanel(t))
      .when(checks !== null, (el) => (checks !== null ? el
        .child(splitter(t, "pr-split-checks", "y", app.dragged("checks"), (e) => app.resize(e, "checks", "y", this.checksH ?? Math.min(this.checks().length, 8) * CHECK_ROW + 26,
          (v) => {
            this.sizes.checks = v;
          }, { min: 60, max: leftH - 100, sign: -1 })))
        .child(checks) : el));

    if (!wide) {
      return v_flex().size_full()
        .child(left.h(th).flex_none())
        .child(splitter(t, "pr-split-top", "y", app.dragged("top"), (e) => app.resize(e, "top", "y", th, (v) => {
          this.sizes.top = v;
        }, { min: 120, max: size.height - 140 })))
        .child(this.mainPanel(t));
    }

    return h_flex().size_full()
      .child(left.flex_none())
      .child(splitter(t, "pr-split-left", "x", app.dragged("left"), (e) => app.resize(e, "left", "x", lw, (v) => {
        this.sizes.left = v;
      }, { min: 220, max: size.width - 320 })))
      .child(this.mainPanel(t));
  }
}
