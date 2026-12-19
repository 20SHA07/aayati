"""Turn a fine-tuned vowels.nemo into the app's model files, without touching the pack.

The encoder graph the app runs has local adaptations (see
offline-recitation-prepare.py), so it is not re-exported: the new weights are
copied into the converted fp32 graph, matched tensor by tensor against the
original checkpoint, then quantized the same way. Decoder and joiner use NeMo's
own export. The CTC head of the follow engine is written next to them.

usage (voice-pack venv): python -X utf8 convert_for_app.py <vowels.nemo> <out dir>
"""
import os
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
BUILD = ROOT / 'packages' / 'voice-pack' / 'build'
POC = BUILD / 'streaming-poc'
ORIGINAL = POC / 'streaming_v11_epoch7.nemo'
GRAPH = BUILD / 'encoder.converted-fp32.onnx'
sys.path.insert(0, str(POC))
import nemo_import_stubs  # noqa: E402,F401  (stubs AppLocker-blocked deps)

import numpy as np  # noqa: E402
import onnx  # noqa: E402
import onnxruntime as ort  # noqa: E402
import torch  # noqa: E402
from onnx import numpy_helper  # noqa: E402


def weights(path, scratch):
    with tarfile.open(path) as archive:
        member = next(m for m in archive.getmembers() if m.name.endswith('model_weights.ckpt'))
        member.name = 'model_weights.ckpt'
        archive.extract(member, scratch, filter='data')
    state = torch.load(Path(scratch) / 'model_weights.ckpt', map_location='cpu', weights_only=True)
    return {key: value.numpy() for key, value in state.items()}


def fold_batch_norm(state):
    """The export merged each convolution module's batch norm into its depthwise conv."""
    folded = dict(state)
    for key in [k for k in state if k.endswith('.conv.batch_norm.weight')]:
        module = key[:-len('batch_norm.weight')]
        norm, conv = module + 'batch_norm.', module + 'depthwise_conv.'
        scale = state[norm + 'weight'] / np.sqrt(state[norm + 'running_var'] + 1e-5)
        bias = state.get(conv + 'bias', np.zeros_like(scale))
        folded[conv + 'weight'] = (state[conv + 'weight'] * scale[:, None, None]).astype(np.float32)
        folded[conv + 'bias'] = ((bias - state[norm + 'running_mean']) * scale + state[norm + 'bias']).astype(np.float32)
        del folded[norm + 'weight'], folded[norm + 'bias']
    return folded


def graph_tensors(model):
    for tensor in model.graph.initializer:
        yield tensor
    for node in model.graph.node:
        if node.op_type == 'Constant':
            for attribute in node.attribute:
                if attribute.name == 'value':
                    yield attribute.t


def transplant(old, new, out):
    old, new = fold_batch_norm(old), fold_batch_norm(new)
    model = onnx.load(GRAPH)
    names = [k for k, v in old.items() if k.startswith('encoder.') and v.dtype == np.float32 and v.size > 1]
    changed = {k for k in names if not np.array_equal(old[k], new[k])}
    used, unmatched = set(), []
    for tensor in graph_tensors(model):
        if tensor.data_type != onnx.TensorProto.FLOAT:
            continue
        value = numpy_helper.to_array(tensor)
        if value.size <= 1:
            continue
        found = None
        for key in names:
            for turn in (lambda a: a, lambda a: a.T if a.ndim == 2 else a):
                candidate = turn(old[key])
                if candidate.size == value.size and np.squeeze(candidate).shape == np.squeeze(value).shape \
                        and np.allclose(candidate.reshape(value.shape), value, rtol=0, atol=1e-5):
                    found = (key, turn)
                    break
            if found:
                break
        if not found:
            unmatched.append((tensor.name, value.shape))
            continue
        key, turn = found
        used.add(key)
        replacement = np.ascontiguousarray(turn(new[key]).reshape(value.shape))
        tensor.CopyFrom(numpy_helper.from_array(replacement, tensor.name))
    missing = sorted(changed - used)
    print(f'encoder: {len(changed)} tensors changed in training, {len(used)} placed, '
          f'{len(missing)} missing; graph constants without a source: {len(unmatched)}')
    for name, shape in unmatched[:12]:
        print('  unmatched', name, shape)
    if missing:
        raise SystemExit('Changed weights not found in the graph: ' + ', '.join(missing[:8]))
    onnx.checker.check_model(model)
    onnx.save(model, out)


def features(seconds=4.0):
    noise = np.random.default_rng(0).standard_normal((1, 80, int(seconds * 100) + 1))
    return noise.astype(np.float32)


def main():
    source, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as scratch:
        old = weights(ORIGINAL, scratch)
        new = weights(source, scratch)
    assert old.keys() == new.keys(), 'the checkpoints do not have the same layers'
    fp32 = out / 'encoder.fp32.onnx'
    transplant(old, new, fp32)

    import nemo.collections.asr as nemo_asr
    model = nemo_asr.models.ASRModel.restore_from(str(source), map_location='cpu')
    model.eval()
    x = features()
    length = np.array([x.shape[2]], np.int64)
    with torch.no_grad():
        expected = model.encoder(audio_signal=torch.from_numpy(x), length=torch.from_numpy(length))[0].numpy()
    session = ort.InferenceSession(str(fp32))
    got = session.run(None, {'audio_signal': x, 'length': length})[0]
    assert got.shape == expected.shape, (got.shape, expected.shape)
    difference = float(np.abs(got - expected).max())
    print(f'encoder parity with the trained model: max difference {difference:.6f}')
    assert difference < 1e-2, 'the app graph does not reproduce the trained encoder'

    from onnxruntime.quantization import quantize_dynamic
    from onnxruntime.quantization.quant_utils import QuantType
    quantize_dynamic(str(fp32), str(out / 'encoder.onnx'), weight_type=QuantType.QUInt8,
                     op_types_to_quantize=['MatMul'])
    fp32.unlink()

    layer = model.ctc_decoder.decoder_layers[0]
    w = layer.weight.detach().numpy()[:, :, 0].astype(np.float32)
    b = layer.bias.detach().numpy().astype(np.float32)
    np.concatenate([w.ravel(), b]).astype('<f4').tofile(out / 'ctc-head.bin')

    model.decoder.export(os.path.join(out, 'decoder.onnx'))
    model.joint.export(os.path.join(out, 'joiner.onnx'))
    for name in ('encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'ctc-head.bin'):
        print(f'{name}: {(out / name).stat().st_size:,} bytes')


if __name__ == '__main__':
    main()
