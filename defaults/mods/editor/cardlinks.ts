// The links in a hover card (the server's Markdown), as plain functions so
// scripts/editor-links.test.ts checks them: which links a card holds
// and where each goes. rust-analyzer links its docs to doc.rust-lang.org /
// docs.rs; TypeScript's {@link} points at `file:///…/x.ts#L12%2C5`; others
// write relative paths or `path:12:5`.

import type { HoverPart } from "./lsp-replies.ts";
import { follow } from "@fireflies/markdown/paths";
import { Option, String as Str } from "effect";

/** A link's words without Markdown's marks (`code`, *emphasis*). */
function plain(label: string): string {
  // Emphasis marks only at a word's edge: `with_capacity` keeps its underscore.
  return Str.trim(Str.replace(/\s+/g, " ")(Str.replace(/(^|\s)[*_]+|[*_]+(?=\s|$)/g, "$1")(Str.replace(/`/g, "")(label))));
}

/** The links in a card's parts (hoverParts: `{ text }` paragraphs and
 *  `{ code }` blocks; only the text has links): inline `[label](url)` (not
 *  images), reference definitions `[label]: url`, `<url>` and bare http(s)
 *  addresses; each address once, in order. -> [{ label, url }] */
export function cardLinks(parts: readonly HoverPart[] | null | undefined): CardLink[] {
  const out: CardLink[] = [];
  const seen = new Set<string>();

  const add = (label: string, url: string): void => {
    const u = Str.replace(/^<|>$/g, "")(Str.trim(url));

    if (u === "" || Str.startsWith("#")(u) || seen.has(u)) return;

    seen.add(u);
    const words = plain(label);

    out.push({ label: label === url || words === "" ? u : words, url: u });
  };

  for (const p of parts ?? []) {
    if (!("text" in p)) continue;

    const t = p.text;
    // Where each link starts, its words and its address.
    const found: [number, string, string][] = [];

    for (const m of Str.matchAll(/(!?)\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*(<[^>]*>|[^\s)]+)(?:\s+"[^"]*")?\s*\)/g)(t)) if ((m[1] === undefined || m[1] === "")) found.push([m.index ?? 0, m[2] ?? "", m[3] ?? ""]);

    for (const m of Str.matchAll(/^[ \t]*\[([^\]]+)\]:[ \t]*(\S+)/gm)(t)) found.push([m.index ?? 0, m[1] ?? "", m[2] ?? ""]);

    for (const m of Str.matchAll(/<((?:https?|file):\/\/[^>\s]+)>/g)(t)) found.push([m.index ?? 0, m[1] ?? "", m[1] ?? ""]);

    for (const m of Str.matchAll(/(^|[^(<[\w/])(https?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"`])/g)(t)) found.push([(m.index ?? 0) + (m[1] ?? "").length, m[2] ?? "", m[2] ?? ""]);

    for (const [, label, url] of found.sort((a, b) => a[0] - b[0])) add(label, url);
  }

  return out;
}

/** A link in a hover card: its words and its address. */
export interface CardLink {
  readonly label: string;
  readonly url: string;
}

/** Where a card's link goes (linkTarget). */
export type LinkTarget =
  | { readonly kind: "web" | "other"; readonly url: string }
  | { readonly kind: "file"; readonly path: string; readonly line: number | null; readonly col: number | null };

/** Where a card's link goes, from the file the card is in:
 *  { kind: "web", url }                     http(s): a browser pane
 *  { kind: "file", path, line?, col? }      a file (file:// or a path; `#L12`,
 *                                           `#L12,5`, `#L12%2C5` or `:12:5`
 *                                           give its place, one-based): a tab
 *  { kind: "other", url }                   mailto: and the like: the system
 *  null                                     nothing to follow (an anchor) */
export function linkTarget(url: string | null | undefined, from: string | null | undefined): LinkTarget | null {
  const raw = Str.trim((url ?? ""));

  if (raw === "") return null;

  // A place written after the path (`src/a.rs:12:5`), before follow() reads it as a scheme or a name.
  let place: { line: number; col: number | null } | null = null;
  let href = raw;
  const tail = Option.getOrNull(Str.match(/^(.*[^:\d]):(\d+)(?::(\d+))?$/)(raw));

  if (tail?.[1] !== undefined && !/^[a-z][a-z0-9+.-]*:\/\/[^/]*$/i.test(tail[1])) {
    href = tail[1];
    place = { line: Number(tail[2]), col: (tail[3] !== undefined && tail[3] !== "") ? Number(tail[3]) : null };
  }

  const to = follow(href, from ?? "/");

  if (to === null || to.kind === "anchor") return null;

  if (to.kind === "web" || to.kind === "other") return { kind: to.kind, url: to.url };

  // `#L12`, `#L12,5`, `#L12%2C5`, `#L12C5`.
  let hash = Option.match(Str.indexOf("#")(href), { onNone: () => "", onSome: (at) => Str.slice(at + 1)(href) });

  try {
    hash = decodeURIComponent(hash);
  } catch {
    /* as written */
  }

  const m = Option.getOrNull(Str.match(/^L(\d+)(?:[,:C](\d+))?/i)(hash));

  if (m !== null) place = { line: Number(m[1]), col: (m[2] !== undefined && m[2] !== "") ? Number(m[2]) : null };

  return { kind: "file", path: to.path, line: place?.line ?? null, col: place?.col ?? null };
}

/** The short "where" beside a link's words: a web page's host, a file's name and line. */
export function linkWhere(to: LinkTarget | null | undefined): string {
  if ((to === null || to === undefined)) return "";

  if (to.kind === "file") return `${Str.split(to.path, "/").pop() ?? ""}${to.line !== null && to.line !== 0 ? `:${to.line}` : ""}`;

  if (to.kind === "web") {
    try {
      return new URL(to.url).host;
    } catch {
      return to.url;
    }
  }

  return Str.split(to.url, ":")[0] ?? "";
}
