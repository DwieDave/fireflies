// Text helpers the editor's files share, over Effect's String (which returns
// Option where the native calls return null, undefined or -1).

import { Option, String as Str } from "effect";

/** The first match of `re` in `s`, or "" (a line's leading blanks: matchText(/^\s*\/, line)). */
export const matchText = (re: RegExp, s: string): string => Option.match(Str.match(re)(s), { onNone: () => "", onSome: (m) => m[0] });

/** Where `sub` is in `s` at or after `from`. */
export const indexFrom = (s: string, sub: string, from: number): Option.Option<number> => {
  const start = Math.max(0, from);

  return Option.map(Str.indexOf(sub)(Str.slice(start)(s)), (i) => i + start);
};

/** Where `sub` last starts in `s` at or before `at`. */
export const lastIndexAt = (s: string, sub: string, at: number): Option.Option<number> => (at < 0 ? Option.none() : Str.lastIndexOf(sub)(Str.slice(0, at + sub.length)(s)));
