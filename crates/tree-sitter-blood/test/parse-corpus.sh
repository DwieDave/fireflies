#!/bin/sh
# Parses every .blood file below the given folders (default: the repository's
# ./corpus) and lists the ones with ERROR or MISSING nodes; fails if there are any.
# The parser is built from this folder and named by path: the CLI's own cache
# goes by language name and could be another checkout's.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
[ $# -gt 0 ] || set -- "$here/../../corpus"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tree-sitter build -o "$tmp/blood.dylib" "$here"
find "$@" -type f -name '*.blood' >"$tmp/files"
tree-sitter parse -q --stat -l "$tmp/blood.dylib" --lang-name blood --paths "$tmp/files"
