"""Convert pinned cache export to whole-utterance inference with original weights.

Short-chunk streaming failed real-recitation checks. This deliberately uses
whole-utterance offline inference and NeMo's proper feature normalization.
"""
from pathlib import Path
import hashlib
import json
import shutil
import onnx
from onnx import numpy_helper
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'offline-recitation'
BUILD = ROOT / 'build'


def main():
    path = OUT / 'models' / 'encoder.onnx'
    original = BUILD / 'encoder.upstream.onnx'
    if not original.exists():
        shutil.copyfile(path, original)
    assert hashlib.sha256(original.read_bytes()).hexdigest() == '23858ea8dec981c0cc7a8286cf983fd3ca900fc2e7ca9e15d2137b2c4c771df0', 'Expected the pinned upstream encoder, not an already converted or corrupt file'
    model = onnx.load(original)
    changes = []
    for node in model.graph.node:
        if node.op_type != 'Constant':
            continue
        tensor = node.attribute[0].t
        value = numpy_helper.to_array(tensor)
        replacement = None
        if node.name in ('/Constant_98', '/Constant_100'):
            assert value.item() == 1
            replacement = np.full_like(value, np.iinfo(np.int64).max)
        elif node.name in ('/Constant_5', '/Constant_8'):
            assert value.item() == 2
            replacement = np.zeros_like(value)
        if replacement is not None:
            changes.append({'node': node.name, 'from': value.tolist(), 'to': replacement.tolist()})
            tensor.CopyFrom(numpy_helper.from_array(replacement))
    assert len(changes) == 4, len(changes)
    caches = {'cache_last_channel': np.zeros((1, 17, 70, 512), np.float32),
              'cache_last_time': np.zeros((1, 17, 512, 4), np.float32),
              'cache_last_channel_len': np.array([0], np.int64)}
    for value in list(model.graph.input):
        if value.name in caches:
            model.graph.input.remove(value)
    model.graph.initializer.extend([numpy_helper.from_array(value, name) for name, value in caches.items()])
    for value in list(model.graph.output)[2:]:
        model.graph.output.remove(value)
    required = {value.name for value in model.graph.output}
    kept = []
    for node in reversed(model.graph.node):
        if any(value in required for value in node.output):
            kept.append(node)
            required.update(node.input)
    del model.graph.node[:]
    model.graph.node.extend(reversed(kept))
    for initializer in list(model.graph.initializer):
        if initializer.name not in required:
            model.graph.initializer.remove(initializer)
    # The pinned generic offline WASM omits the Boolean Trilu kernel. Express
    # the identical triangular attention mask with integer coordinates and And.
    portable_nodes = []
    for node in model.graph.node:
        if node.op_type != 'Trilu':
            portable_nodes.append(node)
            continue
        prefix = 'hifz_' + node.name.strip('/').replace('/', '_')
        consts = {'row_index': np.array(-2, np.int64), 'col_index': np.array(-1, np.int64),
                  'zero': np.array(0, np.int64), 'one': np.array(1, np.int64),
                  'row_axis': np.array([1], np.int64), 'col_axis': np.array([0], np.int64)}
        model.graph.initializer.extend([numpy_helper.from_array(value, prefix + '_' + name) for name, value in consts.items()])
        def op(kind, inputs, output, **kwargs):
            return onnx.helper.make_node(kind, inputs, [prefix + '_' + output], name=prefix + '_' + output, **kwargs)
        upper = next((a.i for a in node.attribute if a.name == 'upper'), 1)
        portable_nodes.extend([
            op('Shape', [node.input[0]], 'shape'),
            op('Gather', [prefix + '_shape', prefix + '_row_index'], 'rows', axis=0),
            op('Gather', [prefix + '_shape', prefix + '_col_index'], 'cols', axis=0),
            op('Range', [prefix + '_zero', prefix + '_rows', prefix + '_one'], 'row_range'),
            op('Range', [prefix + '_zero', prefix + '_cols', prefix + '_one'], 'col_range'),
            op('Unsqueeze', [prefix + '_row_range', prefix + '_row_axis'], 'row_grid'),
            op('Unsqueeze', [prefix + '_col_range', prefix + '_col_axis'], 'col_grid'),
            op('Sub', [prefix + '_col_grid', prefix + '_row_grid'], 'diagonal'),
            op('GreaterOrEqual' if upper else 'LessOrEqual', [prefix + '_diagonal', node.input[1]], 'mask'),
            onnx.helper.make_node('And', [node.input[0], prefix + '_mask'], list(node.output), name=prefix + '_apply'),
        ])
    del model.graph.node[:]
    model.graph.node.extend(portable_nodes)
    metadata = dict(vocab_size=1024, normalize_type='per_feature',
                    pred_rnn_layers=1, pred_hidden=640, feat_dim=80,
                    subsampling_factor=8, model_type='EncDecHybridRNNTCTCBPEModel',
                    version=1, model_author='dev-ahmedhany',
                    comment='Whole-utterance graph: zero initial caches, full encoder output; original regular attention and trained parameters preserved')
    onnx.helper.set_model_props(model, {key: str(value) for key, value in metadata.items()})
    onnx.checker.check_model(model)
    onnx.save(model, path)
    # Dynamic int8 quantization of MatMul weights (deterministic, weight-only).
    # Measured ~30% faster inference on diagnostic replays at identical
    # alignment accuracy; decoder/joiner stay fp32. The converted fp32 graph
    # is kept in the gitignored build/ scratch for reproduction.
    converted = BUILD / 'encoder.converted-fp32.onnx'
    shutil.copyfile(path, converted)
    converted_sha = hashlib.sha256(converted.read_bytes()).hexdigest()
    from onnxruntime.quantization import quantize_dynamic
    from onnxruntime.quantization.quant_utils import QuantType
    quantize_dynamic(str(converted), str(path), weight_type=QuantType.QUInt8,
                     op_types_to_quantize=['MatMul'])
    tokens = OUT / 'models' / 'tokens.txt'
    text = tokens.read_text(encoding='utf-8')
    if '<blk>' not in text:
        tokens.write_text(text.rstrip() + '\n<blk> 1024\n', encoding='utf-8')
    # Remove the English model's Emscripten .data preloader, retaining the full
    # unmodified inference runtime. Models are loaded into MEMFS by our worker.
    runtime = OUT / 'runtime' / 'sherpa-onnx-wasm-main-asr.js'
    text = runtime.read_text(encoding='utf-8')
    start = text.find('if(!Module["expectedDataFileDownloads"])')
    end = text.find('var arguments_=[];')
    if start < 0:
        start = text.find('if(!Module.expectedDataFileDownloads)')
        end = text.find('var moduleOverrides=')
    if start >= 0:
        assert end > start
        text = text[:start] + text[end:]
        runtime.write_text(text, encoding='utf-8')
    manifest = json.loads((OUT / 'model-manifest.json').read_text(encoding='utf-8'))
    manifest['recognitionDecoder'] = 'greedy-v1'
    manifest['quantization'] = {'encoder': 'dynamic-quint8-matmul',
                                'source': converted_sha}
    manifest['mode'] = 'offline-phrase-cumulative'
    for obsolete in ('partialIntervalSeconds', 'maxPhraseSeconds', 'silenceEndpointSeconds'):
        manifest.pop(obsolete, None)
    manifest['recognitionTuning'] = {
        'partialMinSeconds': 0.6, 'partialMaxSeconds': 5, 'maxPhraseSeconds': 30,
        'silenceEndpointSeconds': 0.5, 'longPhraseSeconds': 4,
        'longPhraseSilenceEndpointSeconds': 0.28, 'speechDetector': 'silero',
        'forcedCommitSeconds': 5, 'forcedCommitHardSeconds': 7,
        'commitWindowSeconds': 0.2, 'commitGatedWindowSeconds': 0.12,
        'commitMinLeadSeconds': 1.0, 'commitTailSeconds': 0.8,
        'commitOverlapSeconds': 1.0, 'hotwordsScore': 0.8, 'maxActivePaths': 2,
    }
    manifest['adaptation'] = {'metadata': metadata, 'graphConstants': changes,
                              'portableOps': 'Boolean Trilu replaced by equivalent coordinate comparison and And',
                              'upstreamEncoderSha256': hashlib.sha256(original.read_bytes()).hexdigest()}
    manifest['files'] = [dict(path=p.relative_to(OUT).as_posix(), size=p.stat().st_size,
                              sha256=hashlib.sha256(p.read_bytes()).hexdigest())
                         for folder in ('models', 'runtime') for p in sorted((OUT / folder).glob('*'))]
    # Any changed model/runtime bytes must get a distinct cache namespace.
    fingerprint = hashlib.sha256(json.dumps(manifest['files'], sort_keys=True, separators=(',', ':')).encode()).hexdigest()[:12]
    manifest['packVersion'] = f'arabic-fastconformer-v1.1-offline-phrase-6-{fingerprint}'
    if b'greedy_search_with_hotwords' in (OUT / 'runtime' / 'sherpa-onnx-wasm-main-asr.wasm').read_bytes():
        manifest['runtimeSource']['patches'] = ['vad-asr-cmakelists.patch', 'ssentencepiece-emscripten-threadpool.patch', 'nemo-shared-decoders.patch']
    (OUT / 'model-manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print('Prepared whole-utterance model and local runtime')


if __name__ == '__main__':
    main()
