#!/bin/sh
# Every bun and cargo test line of integrate's justfile, muted, with a log.  test.sh <tag>
cd /Volumes/data/coding/fireflies-wt/integrate || exit 2
mkdir -p /private/tmp/claude-501/t
export HERDR_APP_NO_SOUND=1 MACOSX_DEPLOYMENT_TARGET=14.0 TMPDIR=/private/tmp/claude-501/t/ PATH=/nix/store/mskva5g8bqz7mym9a70ablndnl1ag8jm-zig-0.16.0/bin:$PATH
L=/Volumes/data/coding/fireflies-wt/integrate-test-$1.log; : > $L; fail=0
grep -E '^    (bun|cargo) test' justfile | sed 's/ #.*$//' > $L.lines
while IFS= read -r line; do
  case "$line" in *"cargo test --locked") line="$line --no-fail-fast";; esac
  echo "### $line" >> $L
  eval "$line" >> $L 2>&1 </dev/null || { fail=1; echo "### FAILED: $line" >> $L; }
done < $L.lines
echo "head=$(git rev-parse --short HEAD) fail=$fail lines=$(grep -c '^###   ' $L)"; grep '^### FAILED' $L; grep -E '^test .* FAILED|^\(fail\)' $L | head -20
