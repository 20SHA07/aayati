#!/bin/sh
# Runs the shipped recogniser worker over every clip. Usage: run-current-engine.sh <repo root> <clips dir> [parallel]
cd "$1/apps/web" || exit 1
export CLIPS="$2"
xargs -P "${3:-4}" -L 1 sh -c '[ -s "$CLIPS/out-$0.json" ] || node scripts/benchmark-recitation-worker.cjs --wav "$CLIPS/$0.wav" --expected "$1" --label "$0" --output "$CLIPS/out-$0.json" > /dev/null 2>"$CLIPS/err-$0.txt" && rm -f "$CLIPS/err-$0.txt"' < "$CLIPS/jobs.txt"
ls "$CLIPS" | grep -c '^out-'
