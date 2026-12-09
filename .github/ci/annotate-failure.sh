#!/usr/bin/env bash
# Turns the end of a failed step's logs into GitHub error annotations, which anyone can read on the run's
# summary page (the raw job logs need admin rights).
#
# Usage: .github/ci/annotate-failure.sh <title> <log file>...
#   Missing files are skipped. Each file's last lines go out in a few annotations (GitHub shows at most 10 per step).
set -uo pipefail

TITLE=$1
shift
LINES=${ANNOTATE_LINES:-120}
CHUNK=40

encode() {
    local s=$1
    s=${s//'%'/'%25'}
    s=${s//$'\r'/'%0D'}
    s=${s//$'\n'/'%0A'}
    printf '%s' "$s"
}
# an annotation property (the title) also escapes : and ,
encode_property() {
    local s
    s=$(encode "$1")
    s=${s//':'/'%3A'}
    s=${s//','/'%2C'}
    printf '%s' "$s"
}

for file in "$@"; do
    [ -f "$file" ] || continue
    # portable to macOS's bash 3.2 (no mapfile)
    tail_text=$(tail -n "$LINES" "$file")
    total=$(printf '%s\n' "$tail_text" | wc -l | tr -d ' ')
    for ((start = 1; start <= total; start += CHUNK)); do
        end=$((start + CHUNK - 1 < total ? start + CHUNK - 1 : total))
        block=$(printf '%s\n' "$tail_text" | sed -n "${start},${end}p")
        echo "::error title=$(encode_property "$TITLE - $(basename "$file") [$start-$end/$total]")::$(encode "$block")"
    done
done
exit 0
