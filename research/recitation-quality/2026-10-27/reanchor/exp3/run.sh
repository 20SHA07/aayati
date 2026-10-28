#!/bin/sh
# Back-to-back real-clock replays: current worker (base) vs tail-window partials (tail). Nothing else should be running.
cd "$(dirname "$0")/../../../../.."
D=research/recitation-quality/2026-10-27; F=$D/frozen; X=$D/reanchor/exp3
for variant in base tail base tail; do
  w=apps/web/public/offline-recitation/recognizer-worker.js; [ $variant = tail ] && w=$X/worker-tail.js
  run=$1; [ -z "$run" ] && run=1
  for spec in control:ikhlas-control repeat:ikhlas-repeat-verse2 skip:ikhlas-skip-verse2; do
    tag=${spec%%:*}; fx=${spec##*:}
    n=$(ls $X/paced-$tag-$variant-*.json 2>/dev/null | wc -l); n=$((n+1))
    node --experimental-strip-types $F/replay-recitation-realtime.cjs --wav $F/fixtures/audio/$fx.wav --expected 112:1-4 --worker $w --pack $F/pack --bias 40 --output $X/paced-$tag-$variant-$n.json > $X/paced-$tag-$variant-$n.log 2>&1
    echo "$variant $tag exit $?"
  done
done
