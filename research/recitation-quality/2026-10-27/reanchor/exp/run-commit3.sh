#!/bin/sh
# Real-clock replays of the three Ikhlas clips with an earlier forced phrase commit (3 s / 4.5 s). Sequential, nothing else running.
cd "$(dirname "$0")/../../../../.."
D=research/recitation-quality/2026-10-27; F=$D/frozen
for spec in control:ikhlas-control repeat:ikhlas-repeat-verse2 skip:ikhlas-skip-verse2; do
  tag=${spec%%:*}; fx=${spec##*:}
  node --experimental-strip-types $F/replay-recitation-realtime.cjs --wav $F/fixtures/audio/$fx.wav --expected 112:1-4 --worker $D/reanchor/exp/worker-commit3.js --pack $F/pack --bias 40 --output $D/reanchor/exp/paced-$tag-commit3.json > $D/reanchor/exp/paced-$tag-commit3.log 2>&1
  echo "$tag exit $?"
done
