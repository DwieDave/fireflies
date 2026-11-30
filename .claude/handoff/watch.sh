#!/bin/sh
N=$1; T=$2; while s=$(fireflies get $T | jq -r 'if .state != "live" then "exited" else .status.state // "working" end'); [ "$s" = working ]; do fireflies wait $T --timeout 600 >/dev/null 2>&1; done; echo "$N $T $s"
