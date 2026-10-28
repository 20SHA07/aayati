"""Local evaluation of Tarteel's public Quran Whisper model, never an app backend.

Uses pinned Apache-2.0 weights; no audio is uploaded. Cache stays in the ignored
voice-pack build directory. Score the output with the web worker's existing
--rescore option so both engines use exactly the same normalization and WER.
"""
import argparse
import hashlib
import json
import platform
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
MODEL = "tarteel-ai/whisper-base-ar-quran"
REVISION = "5c3c53fdf9272c4f6ee0bee09a1e5a4a615ee25c"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures', type=Path, default=ROOT / 'research/voice-improvement/manifest-all.json')
    parser.add_argument('--cases', default='Alafasy_128kbps-112-complete,Husary_128kbps-112-complete,diag-hud-1515')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--threads', type=int, default=2)
    parser.add_argument('--download-only', action='store_true')
    args = parser.parse_args()
    import torch
    import soundfile as sf
    from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor, pipeline
    # The old official release uses .bin tensors. Transformers' restricted
    # weights-only loader is required; do not load training_args.bin or code.
    if tuple(int(x) for x in torch.__version__.split('+')[0].split('.')[:2]) < (2, 6):
        raise RuntimeError('Requires torch >= 2.6 for restricted weights-only loading')
    torch.set_num_threads(args.threads)
    cache = ROOT / 'packages/voice-pack/build/huggingface'
    print(f'Loading {MODEL}@{REVISION} locally', flush=True)
    common = dict(revision=REVISION, cache_dir=str(cache), trust_remote_code=False)
    processor = AutoProcessor.from_pretrained(MODEL, **common)
    model = AutoModelForSpeechSeq2Seq.from_pretrained(MODEL, use_safetensors=False, weights_only=True, **common)
    if args.download_only:
        print('Pinned model and processor cached locally.', flush=True)
        return
    # This 2022 release predates language/task fields in generation_config.
    model.generation_config.forced_decoder_ids = processor.get_decoder_prompt_ids(language='arabic', task='transcribe')
    processor.feature_extractor.return_attention_mask = True
    transcribe = pipeline('automatic-speech-recognition', model=model, tokenizer=processor.tokenizer,
                          feature_extractor=processor.feature_extractor, device=-1)
    manifest = json.loads(args.fixtures.read_text(encoding='utf-8-sig'))
    chosen = args.cases.split(',')
    fixtures = {item['id']: item for item in manifest['fixtures']}
    unknown = set(chosen) - fixtures.keys()
    if unknown:
        raise ValueError(f'Unknown fixtures: {unknown}')
    report = dict(model=MODEL, revision=REVISION, license='Apache-2.0',
                  environment=dict(python=platform.python_version(), torch=torch.__version__, threads=args.threads),
                  method='Local CPU Whisper Base; full recording in 30s chunks with 5s stride. No expected Quran text is supplied to decoding. Not browser inference, streaming latency, or a comparison with the current Tarteel app.', scenarios=[])
    for name in chosen:
        item = fixtures[name]
        filename = (args.fixtures.parent / item['path']).resolve()
        if not filename.is_relative_to(args.fixtures.parent.resolve()):
            raise ValueError('Fixture escaped manifest directory')
        audio, rate = sf.read(filename, dtype='float32')
        if rate != 16000 or audio.ndim != 1:
            raise ValueError('Requires mono 16kHz WAV')
        began = time.perf_counter()
        with torch.inference_mode():
            result = transcribe(dict(raw=audio, sampling_rate=rate), chunk_length_s=30, stride_length_s=5,
                                generate_kwargs=dict(num_beams=1, max_new_tokens=256))
        row = dict(name=name, finalText=result['text'].strip(), audioSeconds=len(audio) / rate,
                   processingWallMs=round((time.perf_counter() - began) * 1000, 3),
                   source=dict(path=str(filename), sha256=hashlib.sha256(filename.read_bytes()).hexdigest()))
        report['scenarios'].append(row)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        print(json.dumps({key: value for key, value in row.items() if key != "finalText"}), flush=True)


if __name__ == '__main__':
    main()



