#!/bin/sh
# Loads every file in queries/ with Neovim's own query loader against the
# committed parser, highlights-extra.scm as after/queries/blood/highlights.scm
# (a mistake in it takes all of Blood's highlighting down), and runs each query
# over a sample, where Neovim reports a predicate it doesn't know.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/rtp/queries/blood" "$tmp/rtp/after/queries/blood"
tree-sitter build -o "$tmp/blood.dylib" "$here"
cp "$here"/queries/*.scm "$tmp/rtp/queries/blood/"
mv "$tmp/rtp/queries/blood/highlights-extra.scm" "$tmp/rtp/after/queries/blood/highlights.scm"
cat >"$tmp/check.lua" <<'LUA'
local tmp, here = vim.env.BLOOD_TMP, vim.env.BLOOD_HERE
local function check()
  vim.opt.runtimepath:prepend(tmp .. "/rtp")
  vim.opt.runtimepath:append(tmp .. "/rtp/after")
  vim.treesitter.language.add("blood", { path = tmp .. "/blood.dylib" })
  local read = function(path) return table.concat(vim.fn.readfile(path), "\n") .. "\n" end
  local sample = read(here .. "/test/corpus/guide.txt")
  local root = vim.treesitter.get_string_parser(sample, "blood"):parse()[1]:root()
  local bad, seen = 0, 0
  local try = function(name, make)
    local ok, err = pcall(function()
      local query, n = assert(make(), "not found"), 0
      for _ in query:iter_captures(root, sample) do n = n + 1 end
      return n
    end)
    seen = seen + 1
    if not ok then bad = bad + 1 end
    io.stdout:write((ok and "ok   " .. name .. ", " .. err .. " captures" or "FAIL " .. name .. ": " .. err) .. "\n")
  end
  for _, path in ipairs(vim.fn.glob(here .. "/queries/*.scm", true, true)) do
    try(vim.fs.basename(path), function() return vim.treesitter.query.parse("blood", read(path)) end)
  end
  try("highlights with the extras, as loaded", function()
    assert(#vim.treesitter.query.get_files("blood", "highlights") == 2, "the extras were not found")
    return vim.treesitter.query.get("blood", "highlights")
  end)
  return bad == 0 and seen > 1
end
local ok, good = pcall(check)
if not ok then io.stdout:write("FAIL " .. tostring(good) .. "\n") end
vim.cmd((ok and good) and "qa!" or "cq")
LUA
BLOOD_TMP="$tmp" BLOOD_HERE="$here" nvim --clean --headless -c "luafile $tmp/check.lua"
