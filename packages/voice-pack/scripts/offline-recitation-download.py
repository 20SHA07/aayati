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
RUNTIME_SPACE = 'k2-fsa/web-assembly-vad-asr-sherpa-onnx-zh-zipformer-ctc'
RUNTIME_REVISION = '9d5fc71d88ab1222ed1af2274fb194592af48455'
CHECKSUMS = {
    # Upstream fp32, locally converted fp32, or shipped dynamic-int8 graph.
    'models/encoder.onnx': {'23858ea8dec981c0cc7a8286cf983fd3ca900fc2e7ca9e15d2137b2c4c771df0', '4bd6e36b20ee32e59f71bdca5909b8b518e4724e5f83f42620d92a1f9343683c', '28aaea9ed73bb27a30e9d338dfc69da75afa1c44f767c01d2c33b6180f865a1a'},
    'models/decoder.onnx': {'3939240c2ae6e8eddcc63b76654e346287abcf3671722f0761275b11bd3c96ca'},
    'models/joiner.onnx': {'be8b0c6cea99d4b21a34d27a09033752d5207c8c2d2382067ab48e54a5f99440'},
    'models/tokens.txt': {'3c5f37ddf9f876b17656c66c93f1d4efd70ca4a1170fd8b3c6376c86ea7450a5', 'b898c463321ce45c76a6bccdbf98e5332c814d413afa47ae6ecaf2c7e67f4ddb'},
    'models/silero_vad.onnx': {'1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3'},
    'runtime/sherpa-onnx-asr.js': {'6297ed7520e0b4569486cd89be89045146728605418254fec4172194abc36c8d'},
    'runtime/sherpa-onnx-wasm-main-asr.js': {'8a7f50a3e4e5930749e8aff9ad98f03753b87490e7796c576947611439dae9d0', '1b412c0b7d3db9f72827ffc870093357dacaed788ae1b654d8e4706f6f3f9009'},
    'runtime/sherpa-onnx-wasm-main-asr.wasm': {'e4dead1d159c531282e635069fa9e028175dee71f3f90908186994655425b3ce'},
    'runtime/sherpa-onnx-vad.js': {'ca2b0844d1cfd375cbb7faba206e456c5140561578b67f5fc6e7510d09e75510'},
}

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
    jobs = [(f'https://huggingface.co/{MODEL}/resolve/{REVISION}/{name}', OUT / 'models' / name)
            for name in ('encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt')]
    jobs += [(f'https://huggingface.co/{MODEL}/resolve/{REVISION}/README.md', OUT / 'licenses' / 'MODEL-CARD.md')]
    runtime_files = {'sherpa-onnx-wasm-main-vad-asr.js': 'sherpa-onnx-wasm-main-asr.js',
                     'sherpa-onnx-wasm-main-vad-asr.wasm': 'sherpa-onnx-wasm-main-asr.wasm',
                     'sherpa-onnx-asr.js': 'sherpa-onnx-asr.js',
                     'sherpa-onnx-vad.js': 'sherpa-onnx-vad.js'}
    jobs.append((f'https://huggingface.co/{MODEL}/resolve/{REVISION}/silero_vad.onnx', OUT / 'models' / 'silero_vad.onnx'))
    jobs.extend((f'https://huggingface.co/spaces/{RUNTIME_SPACE}/resolve/{RUNTIME_REVISION}/{source}', OUT / 'runtime' / target)
                for source, target in runtime_files.items())
    jobs.append(('https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/v1.13.7/LICENSE', OUT / 'licenses' / 'SHERPA-ONNX-LICENSE.txt'))
    jobs.append(('https://creativecommons.org/licenses/by/4.0/legalcode.txt', OUT / 'licenses' / 'CC-BY-4.0.txt'))
    jobs.append(('https://raw.githubusercontent.com/microsoft/onnxruntime/v1.17.1/LICENSE', OUT / 'licenses' / 'ONNX-RUNTIME-LICENSE.txt'))
    jobs.append(('https://raw.githubusercontent.com/csukuangfj/kaldi-native-fbank/v1.22.3/LICENSE', OUT / 'licenses' / 'KALDI-NATIVE-FBANK-LICENSE.txt'))
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(lambda job: download(*job), jobs))
    files = []
    for path in sorted((OUT / 'models').glob('*')):
        files.append({'path': path.relative_to(OUT).as_posix(), 'size': path.stat().st_size, 'sha256': sha256(path.read_bytes()).hexdigest()})
    manifest = {'model': MODEL, 'revision': REVISION, 'runtime': 'sherpa-onnx-offline-wasm',
                'runtimeSource': {'space': RUNTIME_SPACE, 'revision': RUNTIME_REVISION, 'onnxRuntime': '1.17.1'},
                'license': 'CC-BY-4.0', 'files': files}
    (OUT / 'model-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    subprocess.run([sys.executable, str(ROOT / 'scripts' / 'offline-recitation-prepare.py')], check=True)

if __name__ == '__main__':
    main()
