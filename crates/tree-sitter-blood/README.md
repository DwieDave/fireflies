# tree-sitter-blood

The tree-sitter grammar of [Blood](https://github.com/anomalyco/blood), for the
Fireflies code editor (`crates/syntax`) and for Neovim (Developer's nix-darwin
builds the parser from this folder and reads `queries/`).

## Vendored

By Anomaly, MIT (`LICENSE`), unchanged: `grammar.js`, `src/scanner.c`,
`queries/{highlights,brackets,outline}.scm`, `test/corpus/regression.txt`,
`package.json`, `tree-sitter.json`.

- Source: `editors/tree-sitter` of github.com/anomalyco/blood at
  `17b2bec73c5831e5929a9bccf7fd1e4b1c639ffc` (2026-12-23).
- Generated mirror: github.com/anomalyco/tree-sitter-blood at
  `53868306130cb4039580b2d12bf9d57684f93ab8` (v0.1.0): the same `grammar.js`;
  its `scanner.c` is one fix older.
- `src/parser.c` and the rest of `src/`: `tree-sitter generate --abi 15`, CLI 0.27.1.

To take a newer version, copy those files over, generate again, write the new
revisions here and run `tree-sitter test`, `test/parse-corpus.sh` and
`test/check-queries.sh` (every query in Neovim's own loader).

## Ours

- `Cargo.toml`, `bindings/rust/`: the crate, not published.
- `queries/highlights-extra.scm`: what `highlights.scm` leaves uncolored or names
  as only Zed does. It goes before `highlights.scm` for a reader that takes the
  earliest pattern (`HIGHLIGHTS_QUERY`), after it for Neovim
  (`after/queries/blood/highlights.scm`, or both files joined in that order).
- `queries/{folds,indents,injections,textobjects}.scm`: for Neovim. `indents.scm`
  replaces upstream's, which has Zed's capture names; `textobjects.scm` is read by
  nvim-treesitter-textobjects.
- `test/corpus/guide.txt`: a test per construct of `blood guide language` and the
  guides it leads to; `test/parse-corpus.sh [folder…]` lists the .blood files that
  don't parse clean.

## Known gaps

Of 6050 files (anomalyco/blood at 5aa0703, fireflies-core), 7 don't parse clean:

- `f(..) |x: T| -> U { .. }`, a pipe closure after a call (2 files), a block call
  without parentheses that something follows, `std.os.filter { s => .. }?` (2), and
  `Option.None<E>` alone (1): upstream leaves the last two out on purpose. Allowing
  the block call made 53 files fail: `match a.b { x => .. }` reads the same.
- `sql"..."`, a name directly before the quote (1). `patches/strings.patch` fixes
  it; it is not applied.
- `${...}` in a test's name (1), which the compiler takes as plain text there and
  rejects in any other string. No fix yet.

Both string gaps are reported as github.com/anomalyco/blood/issues/2195 (upstream
takes issues, not outside pull requests).
