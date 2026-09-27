#!/usr/bin/env bash
# Generates pace / pitch / noise variants of the existing reciter fixtures and
# replays each through the real worker + model. Run from the repository root:
#   bash research/voice-robustness-2026-09-27/make-variants.sh
# Outputs: research/voice-robustness-2026-09-27/{variants/*.wav,replay/*.json,summary.tsv}
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
out="$root/research/voice-robustness-2026-09-27"
fx="$root/research/voice-improvement/fixtures"
mkdir -p "$out/variants" "$out/replay"

# source wav | expected range | short id
sources=(
  "$fx/Alafasy_128kbps-112-complete.wav|112:1-4|alafasy112"
  "$fx/Husary_128kbps-112-complete.wav|112:1-4|husary112"
  "$root/packages/voice-pack/offline-recitation/sample.wav|1:1-3|fatihah"
)

gen() { # id filter
  local id="$1" src="$2" filter="$3"
  ffmpeg -loglevel error -y -i "$src" -filter:a "$filter" -ar 16000 -ac 1 -c:a pcm_s16le "$out/variants/$id.wav"
}

for entry in "${sources[@]}"; do
  IFS='|' read -r src range sid <<<"$entry"
  gen "${sid}_t1.00" "$src" "anull"
  for t in 0.60 0.80 1.30 1.60 2.00; do gen "${sid}_t${t}" "$src" "atempo=${t}"; done
  for p in 0.85 1.18; do gen "${sid}_p${p}" "$src" "asetrate=16000*${p},aresample=16000,atempo=1/${p}"; done
  # pink room noise mixed in at two levels (unnormalized so speech level is unchanged)
  for a in 0.005 0.015; do
    ffmpeg -loglevel error -y -i "$src" -filter_complex "anoisesrc=color=pink:amplitude=${a}:seed=1:sample_rate=16000:duration=120[n];[0:a][n]amix=inputs=2:duration=first:normalize=0" -ar 16000 -ac 1 -c:a pcm_s16le "$out/variants/${sid}_n${a}.wav"
  done
  # slow AND quiet (amateur at home)
  gen "${sid}_t0.70_q0.10" "$src" "atempo=0.70,volume=0.10"
done

printf 'case\trecall\tprecision\twer\tfinals\tfinalText\n' > "$out/summary.tsv"
for wav in "$out/variants"/*.wav; do
  id="$(basename "$wav" .wav)"; sid="${id%%_*}"
  range=""; for entry in "${sources[@]}"; do IFS='|' read -r _ r s <<<"$entry"; [ "$s" = "$sid" ] && range="$r"; done
  ( cd "$root/apps/web" && node scripts/benchmark-recitation-worker.cjs --wav "$wav" --expected "$range" --label "$id" --output "$out/replay/$id.json" >/dev/null )
  node -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).scenarios[0];
    const c = r.coverage; const finals = r.results.filter(m => m.isFinal && m.text.trim()).length;
    console.log([r.name, c.sequenceRecall, c.sequencePrecision, c.wordErrorRate, finals, r.finalText.replace(/\s+/g, " ")].join("\t"));
  ' "$out/replay/$id.json" >> "$out/summary.tsv"
done
cat "$out/summary.tsv"
