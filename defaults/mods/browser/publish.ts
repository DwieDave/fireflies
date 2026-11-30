// What the pane keeps and tells: its tabs saved for the next start, every
// tab's title and favicon by the pane's slot for nocturne's shelf, the
// favicons fetched into the cache.

import { Array as Arr, Deferred, Effect, Option, Record as Rec, Schema } from "effect";
import * as herdr from "herdr";
import { shared, setShared, panes } from "herdr";
import { Exec, Files, mapOf, readShared, sharedKey, writeShared } from "@fireflies/kit";
import type { SharedKey } from "@fireflies/kit";
import * as Tabs from "./tabs.ts";
import * as Favicons from "./favicons.ts";
import type { Tab } from "./tabs.ts";
import type Browser from "./main.ts";

// What each web pane shows, for the dock's shelf: { [props.slot]: the shown
// tab's page title (else its host) }, as the viewers keep theirs.
export const TITLES = sharedKey("browser.titles", mapOf(Schema.String));

// Every tab's name, for a tab pinned to the shelf: { [props.slot]: { [tab id]: title } }.
// Its entries as stored: an object keyed by tab id, every value a title. Read into maps
// (tabTitlesNow), written back from them.
export interface StoredTitles {
  readonly [tab: string]: string;
}

export const StoredTitlesSchema: Schema.Codec<StoredTitles> = Schema.Record(Schema.String, Schema.String);

/** A record of every pane's tabs' titles or icons, by slot. */
export type TitlesKey = SharedKey<ReadonlyMap<string, StoredTitles>, unknown>;

export const TAB_TITLES = sharedKey("browser.tab-titles", mapOf(StoredTitlesSchema));

/** Every pane's tab titles (or icons), by slot, then by tab. */
export const tabTitlesNow = (key: TitlesKey = TAB_TITLES): ReadonlyMap<string, ReadonlyMap<string, string>> =>
  new Map(Arr.map([...readShared(shared, key, new Map())], ([slot, titles]) => [slot, new Map(Rec.toEntries(titles))]));

/** Writes every pane's tab titles (or icons; by slot, then by tab) as stored. */
export const writeTabTitles = (all: ReadonlyMap<string, ReadonlyMap<string, string>>, key: TitlesKey = TAB_TITLES) =>
  writeShared(setShared, key, new Map(Arr.map([...all], ([slot, titles]) => [slot, Rec.fromEntries(titles)])));

// The tab each pane shows, for the shelf: { [props.slot]: tab id }. A tab pinned
// on its own is lit (and wears the focus) only while its pane shows it.
export const SHOWN_TABS = sharedKey("browser.shown-tabs", mapOf(Schema.String));

// Favicons (favicons.ts), for the shelf: the shown tab's by slot, and every
// tab's by slot, then by tab, as the titles. A value is the icon's file as
// image() takes it ("cache/browser-icons/<host>", under the app's folder); a
// tab without a known icon has none.
export const PAGE_ICONS = sharedKey("browser.icons", mapOf(Schema.String));

export const TAB_ICONS = sharedKey("browser.tab-icons", mapOf(StoredTitlesSchema));

/** Same titles, in the same order. */
export const sameTitles = (a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>) =>
  a.size === b.size && Arr.every([...a], ([k, v], i) => [...b.keys()][i] === k && b.get(k) === v);

/** The tabs, kept for the next start (and the shown page, as before tabs). */
export function saveTabs(view: Browser) {
  try {
    localStorage.setItem("tabs", Tabs.save(view.tabs));

    if (view.page.href !== null && view.page.href !== "") localStorage.setItem("url", view.page.href);
  } catch {
    /* not kept */
  }

  publishTitle(view);
}

/** The browser panes' slots (their pins and titles are kept by them). */
export function liveSlots(): Set<string> {
  return new Set(Arr.flatMap(panes(), (p) => {
    const slot = p.mod === "browser" ? Tabs.paneSlot(p) : null;

    return slot === null ? [] : [slot];
  }));
}

/** The shown tab's name in shared TITLES under this pane's slot (a blank
 *  tab: none, the shelf says the host or "Web"); slots of panes that are
 *  gone go. Written only when something changed. */
export function publishTitle(view: Browser) {
  if (!view.ownSlot || (view.inspect !== null && view.inspect !== "") || view.gone) return;

  const live = liveSlots();

  publishTabTitles(view, live);
  publishIcons(view, live);
  publishShownTab(view, live);

  const was = readShared(shared, TITLES, new Map());
  const name = (view.page.href !== null && view.page.href !== "") || (view.page.title !== null && view.page.title !== "") ? Tabs.label(view.tab) : null;
  const stale = Arr.some([...was.keys()], (k) => !live.has(k) && k !== view.slot);

  if ((was.get(view.slot) ?? null) === name && !stale) return;

  const next = new Map(Arr.filter([...was], ([k]) => live.has(k) && k !== view.slot));

  if (name !== null && name !== "") next.set(view.slot, name);

  writeShared(setShared, TITLES, next);
}

/** Every tab's name in shared TAB_TITLES under this pane's slot (a tab
 *  pinned to the shelf is named by it); gone panes' entries go. Written
 *  only when something changed. */
export function publishTabTitles(view: Browser, live: ReadonlySet<string>, key: TitlesKey = TAB_TITLES, mine: ReadonlyMap<string, string> = Tabs.tabTitles(view.tabs)) {
  const was = tabTitlesNow(key);
  const same = sameTitles(was.get(view.slot) ?? new Map(), mine);
  const stale = Arr.some([...was.keys()], (k) => !live.has(k) && k !== view.slot);

  if (same && !stale) return;

  const next = new Map(Arr.filter([...was], ([k]) => live.has(k) && k !== view.slot));

  if (mine.size !== 0) next.set(view.slot, mine);

  writeTabTitles(next, key);
}

/** The shown tab's id in shared SHOWN_TABS under this pane's slot; gone panes'
 *  entries go. Written only when something changed. */
export function publishShownTab(view: Browser, live: ReadonlySet<string>) {
  const was = readShared(shared, SHOWN_TABS, new Map());
  const stale = Arr.some([...was.keys()], (k) => !live.has(k) && k !== view.slot);

  if (was.get(view.slot) === view.tab.id && !stale) return;

  const next = new Map(Arr.filter([...was], ([k]) => live.has(k) && k !== view.slot));

  next.set(view.slot, view.tab.id);
  writeShared(setShared, SHOWN_TABS, next);
}

// ---- favicons (favicons.ts)

/** Tab `t`'s favicon file (image()'s path), or null: none cached for its origin. */
export function tabIcon(view: Browser, t: Tab): string | null {
  return Favicons.tabIcons([t], view.icons).get(t.id) ?? null;
}

/** Every tab's icon in shared TAB_ICONS, the shown tab's in PAGE_ICONS, under
 *  this pane's slot, as the titles (written only when something changed). */
export function publishIcons(view: Browser, live: ReadonlySet<string>) {
  const mine = Favicons.tabIcons(view.tabs.list, view.icons);

  publishTabTitles(view, live, TAB_ICONS, mine);

  const was = readShared(shared, PAGE_ICONS, new Map());
  const icon = mine.get(view.tab.id) ?? null;
  const stale = Arr.some([...was.keys()], (k) => !live.has(k) && k !== view.slot);

  if ((was.get(view.slot) ?? null) === icon && !stale) return;

  const next = new Map(Arr.filter([...was], ([k]) => live.has(k) && k !== view.slot));

  if (icon !== null && icon !== "") next.set(view.slot, icon);

  writeShared(setShared, PAGE_ICONS, next);
}

/** The origins cached at start (the cache folder's names): their tabs show
 *  their icons at once, after a restart too, with no page loaded. A folder that
 *  isn't there yet is none cached; one that can't be read is said, and the
 *  fetches go on (each lands in the cache anyway). Fetches wait for it. */
export function listIcons(view: Browser) {
  const dir = `${herdr.appHome()}/${Favicons.ICON_DIR}`;

  view.fx?.run(Files.use((f) => f.list(dir)).pipe(
    Effect.map((names) => {
      for (const k of Favicons.listed(Arr.join(Option.getOrElse(names, () => []), "\n"))) view.icons.add(k);

      publishTitle(view);
    }),
    Effect.ensuring(Deferred.succeed(view.iconsListed, undefined)),
  ));
}

/** The page in tab `t` named its icon (`link`, null: none): fetched into the cache
 *  folder for its origin, once a run, unless it is there already. Until it is (or
 *  when it can't be), the tab wears the web pane's mark. */
export function fetchIcon(view: Browser, t: Tab, link: string | null) {
  const o = Favicons.originOf(t.page.href);

  if (o === null || view.iconAsked.has(o.key)) return;

  view.iconAsked.add(o.key);
  view.fx?.run(Effect.gen(function* () {
    yield* Deferred.await(view.iconsListed);

    if (view.icons.has(o.key)) return;

    const args = ["-c", Favicons.FETCH, "favicon", `${herdr.appHome()}/${Favicons.ICON_DIR}`, o.key, ...Favicons.iconUrls(o, link)];

    // An icon that can't be fetched (no network, none there, sh can't run): the tab keeps the web mark.
    const fetched = yield* Exec.use((x) => x.run("sh", args, { timeout: 30000 })).pipe(
      Effect.map((r) => r.code === 0),
      Effect.catchTag("ExecError", () => Effect.succeed(false)),
    );

    if (!fetched) return;

    view.icons.add(o.key);
    publishTitle(view);
  }));
}

// ---- a tab pinned to the shelf (Tabs.pinTab; nocturne's shelf draws it)

/** This pane's entry out of a record keyed by slot. */
export function dropSlot<T, I>(view: Browser, key: SharedKey<ReadonlyMap<string, T>, I>) {
  const titles = readShared(shared, key, new Map());

  if (!view.ownSlot || !titles.has(view.slot)) return;

  const rest = new Map(titles);

  rest.delete(view.slot);
  writeShared(setShared, key, rest);
}
