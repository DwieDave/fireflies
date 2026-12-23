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
revisions here and run `tree-sitter test`.
