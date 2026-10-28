# Local recitation engine attribution

The speech recognition engine runs on the user's device. Audio is never sent to
an inference service. The first use fetches model/runtime files from this app's
own origin. Cache Storage keeps verified copies when the browser permits it.

## Arabic model

- Author: **dev-ahmedhany**; original base model by **NVIDIA**.
- Model: [stt_ar_fastconformer_hybrid_large_streaming_pcd_v1.1-sherpa](https://huggingface.co/dev-ahmedhany/stt_ar_fastconformer_hybrid_large_streaming_pcd_v1.1-sherpa).
- Pinned source revision: `2efcdd746b5470480de0787ba781e5622c080fc1`.
- License: **Creative Commons Attribution 4.0 International**. The full text is
  in `licenses/CC-BY-4.0.txt`; the original model card is retained in
  `licenses/MODEL-CARD.md`. NVIDIA's base is
  `nvidia/stt_ar_fastconformer_hybrid_large_pcd_v1.0`.
- Training provenance stated by the publisher: Quran recitation from
  `tarteel-ai/everyayah`. This app did not train the weights.
- **Modified locally:** the published export omitted sherpa metadata and the blank
  token. The app adds those, freezes empty cache inputs for a complete utterance,
  exposes all encoder frames and removes the cache-history trim from the beginning.
  The original regular attention and trained parameter tensors are unchanged.
  The shipped encoder is dynamically quantized to int8 for its MatMul weights
  only (deterministic, decoder and joiner stay fp32); the fp32 source hash is
  recorded under `quantization` in `model-manifest.json`.
  The offline runtime applies the required NeMo input feature normalization.
  Exact changes and source/output hashes
  are recorded in `model-manifest.json`; `offline-recitation-prepare.py` reproduces
  the conversion. The publisher's evaluation claims do not evaluate this local
  adaptation, and are not claims of this app's accuracy.

## Runtime

- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), by the
  sherpa-onnx contributors; **Apache License 2.0**. Full license in
  `licenses/SHERPA-ONNX-LICENSE.txt`.
- Runtime: built locally from sherpa-onnx source tag **v1.12.28**
  (commit `86d3d00`) with emsdk **3.1.53** by
  `packages/voice-pack/scripts/wasm-runtime/build.sh` (reproducible: pinned
  toolchain plus `patches/`). Variant: generic single-thread SIMD VAD+ASR WASM
  with the C API, no bundled model and no `.data` package — the local worker
  writes model files into MEMFS itself. It statically incorporates
  ONNX Runtime 1.17.1 (Microsoft, MIT — `licenses/ONNX-RUNTIME-LICENSE.txt`),
  kaldi-native-fbank (Apache 2.0) and simple-sentencepiece v0.7
  (pkufool, Apache 2.0 — `licenses/SIMPLE-SENTENCEPIECE-LICENSE.txt`,
  used for the optional contextual-hotword BPE encoder; the app decodes with
  greedy search and does not pass hotwords).

## Voice activity detector

- `models/silero_vad.onnx` is [Silero VAD](https://github.com/snakers4/silero-vad)
  by the **Silero Team**, MIT License, from the same pinned model revision as
  the recognizer. It supplies per-block speech decisions and segment
  boundaries; the worker keeps its energy detector as a fallback.
- The VAD JavaScript wrapper (`runtime/sherpa-onnx-vad.js`) ships unmodified
  from the sherpa-onnx v1.12.28 source tree (same local build), Apache License 2.0.
- The runtime lacks a Boolean `Trilu` kernel. The conversion expresses the same
  triangular attention masks using coordinate comparisons and Boolean `And`;
  model attention bounds are preserved exactly.
- sherpa-onnx incorporates ONNX Runtime (Microsoft and contributors, MIT) and
  kaldi-native-fbank (Apache 2.0); their upstream source and notices are available
  through the pinned sherpa-onnx source/release and respective repositories.

## Optional test recording

`sample.wav` is a **test fixture**, not generated speech. It contains Al-Fatihah
1:1–1:3 recited by **Mishary Rashid Alafasy**, sourced from EveryAyah:

- https://everyayah.com/data/Alafasy_128kbps/001001.mp3
- https://everyayah.com/data/Alafasy_128kbps/001002.mp3
- https://everyayah.com/data/Alafasy_128kbps/001003.mp3

The clips were concatenated, mixed from stereo to mono and resampled to 16 kHz
PCM16 (16.137375 seconds). Recognition consumes only the audio; expected verses
are never supplied to the recognition engine. Recording rights remain with their
respective owners. This attribution does not assert a new license for the recording.

## Recognition mode and practical limits

This pack uses **whole-phrase inference with replaceable partial transcripts**.
It is not a cache-streaming model. The first provisional decode is eligible after
0.6 seconds of buffered speech; later intervals adapt to inference cost between
0.6 and 5 seconds. A phrase finalizes when the VAD ends a speech segment
(about 500 ms of quiet), on an energy pause when the VAD is unavailable, or at a
280 ms relative energy valley after four seconds of context. Unbroken phrases
older than five seconds may commit at a quiet window; at seven seconds they
commit at the quietest available window, retaining up to 1.0 second of overlap
for context. A 30-second safety bound limits PCM.
Early partials can predict words that were not
spoken yet or change after more audio; they must not count as confirmed recitation.
Phrase boundaries use the Silero VAD segment detector with DC-removed energy,
an adaptive noise estimate, onset hysteresis and relative voice-energy valleys
as its fallback.
Bounded peak normalization helps quiet voiced phrases without altering captured
PCM. Quiet speech can still be missed and background noise can postpone
boundaries. The Stop action always finalizes the current phrase. Final transcripts
can also contain recognition errors; this engine is not proof that every word
was recited correctly.

Runtime tuning is recorded in `model-manifest.json` and checked against the worker
by the cache/metadata regression suite. New offline manifests are promoted only
after successful verified initialization and storage. Interrupted updates retain
the previous saved pack; invalid cached files are evicted before one network retry.
Voice-pack removal is also available before initialization to repair storage errors.

The local desktop WASM smoke test recognized the 16.14-second Al-Fatihah sample
correctly. In that Node test, loading took about 1.43 seconds; decoding a two-second
prefix took 0.34 seconds and the full phrase about 1.58 seconds. This is not a
phone benchmark. Native checks also covered each Surah Al-Ikhlas verse, combined
recitations by Alafasy and Husary, and silence. Reports are retained alongside
the build scripts; the browser worker is tested separately through the app.

The downloadable pack is approximately 210 MB including the runtime. Initial download,
load time, memory use, recitation accuracy and inference speed depend on the
device. This is speech transcription and Quran text matching, not tajwid scoring
or certification. A successful sample check does not establish accuracy for
unseen reciters, microphones, accents or noisy rooms.

The current default uses unbiased greedy decoding. Contextual beam search and
the shared-model live/verification decoder remain explicit experimental pack
modes. The latter is implemented by `nemo-shared-decoders.patch`; both decoders
share one set of model sessions. Token scores affected by hotword boosts are
not calibrated probabilities of correct recitation.
