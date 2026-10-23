"""Fetch pinned, publicly redistributable local ASR assets. No audio is uploaded."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
import json
import urllib.request
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'offline-recitation'
BUILD = ROOT / 'build'
MODEL = 'dev-ahmedhany/stt_ar_fastconformer_hybrid_large_streaming_pcd_v1.1-sherpa'
REVISION = '2efcdd746b5470480de0787ba781e5622c080fc1'
CHECKSUMS = {
    # Upstream fp32, locally converted fp32, or shipped dynamic-int8 graph.
    'models/encoder.onnx': {'23858ea8dec981c0cc7a8286cf983fd3ca900fc2e7ca9e15d2137b2c4c771df0', '4bd6e36b20ee32e59f71bdca5909b8b518e4724e5f83f42620d92a1f9343683c', '28aaea9ed73bb27a30e9d338dfc69da75afa1c44f767c01d2c33b6180f865a1a'},
    'models/decoder.onnx': {'3939240c2ae6e8eddcc63b76654e346287abcf3671722f0761275b11bd3c96ca'},
    'models/joiner.onnx': {'be8b0c6cea99d4b21a34d27a09033752d5207c8c2d2382067ab48e54a5f99440'},
    'models/tokens.txt': {'3c5f37ddf9f876b17656c66c93f1d4efd70ca4a1170fd8b3c6376c86ea7450a5', 'b898c463321ce45c76a6bccdbf98e5332c814d413afa47ae6ecaf2c7e67f4ddb'},
    'models/silero_vad.onnx': {'1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3'},
}

# The WASM runtime is no longer downloaded: it is built locally by
# scripts/wasm-runtime/build.sh (sherpa-onnx v1.12.28, emsdk 3.1.53). No hash
# is pinned here because the build output is not guaranteed bit-identical
# across machines; the manifest records the built files' actual hashes.
RUNTIME_FILES = ('sherpa-onnx-asr.js', 'sherpa-onnx-vad.js',
                 'sherpa-onnx-wasm-main-asr.js', 'sherpa-onnx-wasm-main-asr.wasm')

def check_runtime():
    missing = [name for name in RUNTIME_FILES if not (OUT / 'runtime' / name).is_file()]
    if missing:
        raise RuntimeError(
            'Missing locally-built runtime files: ' + ', '.join(missing) +
            '. Run `npm run build:wasm-runtime -w @hifz/voice-pack` and copy '
            'build/wasm-build/pack/runtime/* into offline-recitation/runtime/.')

def verified(path):
    expected = CHECKSUMS.get(path.relative_to(OUT).as_posix())
    return path.exists() and path.stat().st_size > 0 and (not expected or sha256(path.read_bytes()).hexdigest() in expected)

def download(url, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    if verified(path):
        print(f'Already present: {path.name}', flush=True)
        return
    partial = path.with_suffix(path.suffix + '.part')
    print(f'Downloading {path.name}', flush=True)
    request = urllib.request.Request(url, headers={'User-Agent': 'Hifz-offline-recitation-build/1'})
    with urllib.request.urlopen(request, timeout=120) as response, partial.open('wb') as output:
        while data := response.read(1024 * 1024):
            output.write(data)
    partial.replace(path)
    if not verified(path):
        raise RuntimeError(f'Pinned checksum mismatch: {path.name}')
    print(f'Ready {path.name}: {path.stat().st_size:,} bytes', flush=True)

def main():
    check_runtime()
    jobs = [(f'https://huggingface.co/{MODEL}/resolve/{REVISION}/{name}', OUT / 'models' / name)
            for name in ('encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt')]
    jobs += [(f'https://huggingface.co/{MODEL}/resolve/{REVISION}/README.md', OUT / 'licenses' / 'MODEL-CARD.md')]
    jobs.append((f'https://huggingface.co/{MODEL}/resolve/{REVISION}/silero_vad.onnx', OUT / 'models' / 'silero_vad.onnx'))
    jobs.append(('https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/v1.12.28/LICENSE', OUT / 'licenses' / 'SHERPA-ONNX-LICENSE.txt'))
    jobs.append(('https://raw.githubusercontent.com/pkufool/simple-sentencepiece/v0.7/LICENSE', OUT / 'licenses' / 'SIMPLE-SENTENCEPIECE-LICENSE.txt'))
    jobs.append(('https://creativecommons.org/licenses/by/4.0/legalcode.txt', OUT / 'licenses' / 'CC-BY-4.0.txt'))
    jobs.append(('https://raw.githubusercontent.com/microsoft/onnxruntime/v1.17.1/LICENSE', OUT / 'licenses' / 'ONNX-RUNTIME-LICENSE.txt'))
    jobs.append(('https://raw.githubusercontent.com/csukuangfj/kaldi-native-fbank/v1.22.3/LICENSE', OUT / 'licenses' / 'KALDI-NATIVE-FBANK-LICENSE.txt'))
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(lambda job: download(*job), jobs))
    files = []
    for path in sorted((OUT / 'models').glob('*')):
        files.append({'path': path.relative_to(OUT).as_posix(), 'size': path.stat().st_size, 'sha256': sha256(path.read_bytes()).hexdigest()})
    for path in sorted((OUT / 'runtime').glob('*')):
        files.append({'path': path.relative_to(OUT).as_posix(), 'size': path.stat().st_size, 'sha256': sha256(path.read_bytes()).hexdigest()})
    manifest = {'model': MODEL, 'revision': REVISION, 'runtime': 'sherpa-onnx-offline-wasm',
                'runtimeSource': {'repo': 'k2-fsa/sherpa-onnx', 'tag': 'v1.12.28', 'commit': '86d3d00',
                                  'emsdk': '3.1.53', 'build': 'packages/voice-pack/scripts/wasm-runtime/build.sh',
                                  'onnxRuntime': '1.17.1'},
                'license': 'CC-BY-4.0', 'files': files}
    (OUT / 'model-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    subprocess.run([sys.executable, str(ROOT / 'scripts' / 'offline-recitation-prepare.py')], check=True)

if __name__ == '__main__':
    main()
