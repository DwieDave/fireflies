// A row of the git window's lists as the phone draws it (phone.ts): its
// mark, title, second line and value, from the same records the desktop's
// rows draw (items.ts).

import type { Color } from "gpui-kit";
import type { Theme } from "herdr";
import { Array as Arr, Option, String as Str } from "effect";
import type { RowSpec } from "@fireflies/look";
import type { Item } from "./items.ts";
import { isBranch, isCheckout, isCommit, isReflog, isRemote, isRemoteBranch, isReviewFile, isStash, isTag, isTreeRow, nameOf, pathOf, subjectOf } from "./items.ts";
import { age } from "./parse.ts";
import type { default as GitView } from "./main.ts";

/** A row's parts (its id is the list's to give), and its title as text (a hold menu's first line). */
export type PhoneRow = Omit<RowSpec, "id"> & { readonly titleText: string };

/** A path's last part and the folder before it (none at the top). */
export const nameAndDir = (path: string): readonly [string, string | null] => Option.match(Str.lastIndexOf("/")(path), {
  onNone: () => [path, null],
  onSome: (i) => [Str.slice(i + 1)(path), Str.slice(0, i)(path)],
});

/** A row of title and second line, nothing else. */
const plain = (title: string, sub: string | null, mark: string | null = null, markColor: Color | null = null): PhoneRow => ({ title, titleText: title, sub, mark, markColor });

/** "3d" ago, from the window's clock. */
const ago = (v: GitView, unix: number) => age(unix, v.nowS);

/** A commit-like row: its subject, its short hash and age (and author). */
function commitLike(v: GitView, t: Theme, x: Item): PhoneRow | null {
  if (isCommit(x)) {
    const head = v.isHead(x);

    return { ...plain(x.subject, `${x.short} · ${x.author} · ${ago(v, x.date)}`, head ? "●" : "○", head ? t.accent : t.muted), trail: Arr.isReadonlyArrayNonEmpty(x.refs) ? x.refs[0]?.name ?? null : null, trailColor: t.done };
  }

  if (isReflog(x)) return plain(x.subject, `${x.short} · ${x.selector} · ${ago(v, x.date)}`);

  if (isStash(x)) return plain(x.subject, `stash@{${x.index}} · ${ago(v, x.date)}`);

  return null;
}

/** A ref-like row: a branch (the checked-out one marked), a remote, a remote's branch, a tag, a worktree. */
function refLike(v: GitView, t: Theme, x: Item): PhoneRow | null {
  if (isBranch(x)) {
    const track = x.gone ? "gone" : x.ahead + x.behind > 0 ? `↑${x.ahead} ↓${x.behind}` : null;

    return { ...plain(x.name, `${x.subject} · ${ago(v, x.date)}`, x.head ? "*" : null, t.accent), trail: track, trailColor: x.gone ? t.blocked : t.muted };
  }

  if (isRemoteBranch(x)) return plain(x.name, x.subject);

  if (isRemote(x)) return plain(x.name, x.url);

  if (isTag(x)) return plain(x.name, `${x.subject} · ${ago(v, x.date)}`);

  if (isCheckout(x)) return plain(x.branch ?? "(detached)", v.tilde(x.path), x.path === v.folder ? "*" : null, t.accent);

  return null;
}

/** Any row of a list, for the phone. */
export function listRow(v: GitView, t: Theme, x: Item): PhoneRow {
  const made = commitLike(v, t, x) ?? refLike(v, t, x);

  if (made !== null) return made;

  if (isReviewFile(x)) return plain(x.path, null);

  if (isTreeRow(x)) {
    const [name, dir] = nameAndDir(x.path);

    return plain(name, dir, x.kind === "dir" ? "▸" : null, t.muted);
  }

  const title = nameOf(x) ?? pathOf(x) ?? subjectOf(x) ?? "status";

  return plain(title === "status" ? Str.capitalize(v.data.status?.head ?? "status") : title, title === "status" ? v.folder : null);
}
