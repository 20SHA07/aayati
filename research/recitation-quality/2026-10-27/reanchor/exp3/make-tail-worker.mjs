// Builds a scratch worker whose PARTIAL decodes cover only audio after a frozen quiet cut; finals decode the whole phrase.
// Run from the repo root: node research/recitation-quality/2026-10-27/reanchor/exp3/make-tail-worker.mjs [freezeSeconds]
import fs from 'node:fs';
const freezeSeconds = Number(process.argv[2] ?? 2.5);
const src = fs.readFileSync('apps/web/public/offline-recitation/recognizer-worker.js', 'utf8');
const once = (s, from, to) => {
  if (s.split(from).length !== 2) throw new Error('anchor not unique: ' + from.slice(0, 50));
  return s.replace(from, () => to);
};
let out = src;
out = once(out, 'let commitDeferred = false;\n',
  `let commitDeferred = false;\nlet freezeCut = 0, freezeText = '';\nconst FREEZE_SECONDS = ${freezeSeconds};\n`);
out = once(out, '  overlapCarried = 0;\n  commitDeferred = false;\n  // Prior',
  "  overlapCarried = 0;\n  commitDeferred = false;\n  freezeCut = 0; freezeText = '';\n  // Prior");
out = once(out, "    lastDecodeLength = 0;\n    lastText = '';\n    diag('commit'",
  "    lastDecodeLength = 0;\n    lastText = '';\n    freezeCut = 0; freezeText = '';\n    diag('commit'");
const decodeOld = `      stream.acceptWaveform(SAMPLE_RATE, recognitionPcm(0, phraseLength));
      recognizer.decode(stream);
      text = ((recognizer.getResult(stream).text) || '').trim();
    } finally { stream.free(); stream = null; }
    lastInferenceMs`;
const decodeNew = `      if (!isFinal) {
        if ((phraseLength - Math.max(freezeCut, overlapCarried)) / SAMPLE_RATE >= FREEZE_SECONDS) {
          const c = findCommitCut(true);
          if (c > freezeCut + SAMPLE_RATE * 0.5) {
            const side = newStream(false);
            try {
              side.acceptWaveform(SAMPLE_RATE, recognitionPcm(freezeCut, c));
              recognizer.decode(side);
              freezeText = (freezeText + ' ' + (recognizer.getResult(side).text || '')).trim();
            } finally { side.free(); }
            freezeCut = c;
          }
        }
      } else { freezeCut = 0; freezeText = ''; }
      if (freezeCut > 0 && !isFinal) {
        stream.acceptWaveform(SAMPLE_RATE, recognitionPcm(freezeCut, phraseLength));
        recognizer.decode(stream);
        text = (freezeText + ' ' + ((recognizer.getResult(stream).text) || '')).trim();
      } else {
        stream.acceptWaveform(SAMPLE_RATE, recognitionPcm(0, phraseLength));
        recognizer.decode(stream);
        text = ((recognizer.getResult(stream).text) || '').trim();
      }
    } finally { stream.free(); stream = null; }
    lastInferenceMs`;
out = once(out, decodeOld, decodeNew);
fs.writeFileSync('research/recitation-quality/2026-10-27/reanchor/exp3/worker-tail.js', out);
console.log('ok, freeze', freezeSeconds);
