import sys, os
from onnxruntime.quantization import quantize_dynamic
from onnxruntime.quantization.quant_utils import QuantType

src = r'apps/web/public/offline-recitation/models/encoder.onnx'
out_dir = r'research/voice-improvement/model-experiments/int8/models'
os.makedirs(out_dir, exist_ok=True)

wt = QuantType.QUInt8 if sys.argv[1] == 'quint8' else QuantType.QInt8
ops = ['MatMul'] if sys.argv[2] == 'matmul' else ['MatMul', 'Gemm']
dst = os.path.join(out_dir, f'encoder-{sys.argv[1]}-{sys.argv[2]}.onnx')
quantize_dynamic(src, dst, weight_type=wt, op_types_to_quantize=ops)
print(dst, os.path.getsize(dst))
