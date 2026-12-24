#!/bin/sh
# Launches (or relaunches) one firefly of the current batch from its committed brief.
#   .claude/handoff/launch.sh <name> [worktree]
# The brief is briefs/<name>.md + briefs/_common.md + the rules block of
# .claude/agent-brief.md, with <name> and <orchestrator> filled in. A brief
# that carries the line "own rules" (look-k8s: another repository) gets neither.
# Prints the terminal id. Run it from the orchestrator's own terminal.
set -eu
name=$1
here=$(cd "$(dirname "$0")" && pwd)
W=${2:-/Volumes/data/coding/fireflies-wt/$name}
me=${FF_TERMINAL_ID:-${HC_TERMINAL_ID:?run this from a fireflies terminal}}
[ -d "$W" ] || { echo "no worktree at $W (seed it: .claude/seed-worktree.sh $name)" >&2; exit 1; }
SPACE=$(fireflies app ls | jq -r --arg t "$me" '.spaces[] | select(any(.tabs[].terminals[]; .terminal == $t)) | .id')
B=$(mktemp)
if grep -q '^own rules' "$here/briefs/$name.md"; then
  cat "$here/briefs/$name.md"
else
  cat "$here/briefs/$name.md" "$here/briefs/_common.md"; sed '1,/^---$/d' "$here/../agent-brief.md"
fi | sed -e "s/<name>/$name/g" -e "s/<orchestrator>/$me/g" > "$B"
ARGV='["env","CLAUDE_CODE_FORCE_SESSION_PERSISTENCE=1","CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1","claude","--model","claude-opus-5-5","--effort","high"]'
T=$(fireflies do tab.new "$(jq -n --rawfile b "$B" --arg n "$name" --arg s "$SPACE" --arg w "$W" --argjson a "$ARGV" '{name:$n,space:$s,folder:$w,argv:($a+[$b])}')" | jq -r .terminal)
[ -n "$T" ] || { echo "launch failed" >&2; exit 1; }
fireflies label "$T" nocturne.name="$name" >/dev/null
echo "$T"
