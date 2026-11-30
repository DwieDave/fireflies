#!/usr/bin/env python3
# Resolves a conflict on the justfile's effect_sources line: the union of both sides, in first-seen order.
import re, sys
p = sys.argv[1] if len(sys.argv) > 1 else "justfile"
s = open(p).read()
def fix(m):
    ours, theirs = m.group(1), m.group(3)
    get = lambda t: re.search(r'effect_sources := "([^"]*)"', t).group(1).split()
    out = []
    for x in get(ours) + get(theirs):
        if x not in out: out.append(x)
    return 'effect_sources := "' + " ".join(out) + '"\n'
pat = re.compile(r'<<<<<<< [^\n]*\n(effect_sources[^\n]*\n)(\|\|\|\|\|\|\| [^\n]*\n(?:.*?\n)?)?=======\n(effect_sources[^\n]*\n)>>>>>>> [^\n]*\n', re.S)
s2, n = pat.subn(fix, s)
open(p, "w").write(s2); print("resolved", n, "left", s2.count("<<<<<<<"))
