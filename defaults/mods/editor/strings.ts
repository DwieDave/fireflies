// Text helpers the editor's files share, over Effect's String (which returns
// Option where the native calls return null, undefined or -1).

import { Option, String as Str } from "effect";

/** The first match of `re` in `s`, or "" (a line's leading blanks, with the pattern ^\s*). */
export const matchText = (re: RegExp, s: string): string => Option.match(Str.match(re)(s), { onNone: () => "", onSome: (m) => m[0] });

/** A global pattern finding `sub` (its specials escaped), one per text searched for. */
const finders = new Map<string, RegExp>();

const finder = (sub: string): RegExp => {
  const known = finders.get(sub);

  if (known !== undefined) return known;

  const re = new RegExp(Str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")(sub), "g");

  finders.set(sub, re);

  return re;
};

/** Where `sub` is in `s` at or after `from`: a search from there, not a copy of the rest (the rendered view walks long texts line by line). */
export const indexFrom = (s: string, sub: string, from: number): Option.Option<number> => {
  const re = finder(sub);

  re.lastIndex = Math.max(0, from);

  return Option.map(Option.fromNullOr(re.exec(s)), (m) => m.index);
};

/** Where `sub` last starts in `s` at or before `at`. */
export const lastIndexAt = (s: string, sub: string, at: number): Option.Option<number> => (at < 0 ? Option.none() : Str.lastIndexOf(sub)(Str.slice(0, at + sub.length)(s)));
