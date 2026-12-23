"""Regenerates aayati_vowels.ipynb from augment.py and train_vowels.py."""
import json
import pathlib

here = pathlib.Path(__file__).parent


def cell(source, kind="code"):
    out = {"cell_type": kind, "metadata": {}, "source": source.splitlines(keepends=True)}
    if kind == "code":
        out.update(outputs=[], execution_count=None)
    return out


def writefile(name):
    return cell(f"%%writefile {name}\n" + (here / name).read_text(encoding="utf-8"))


CHECK_LOSS = """%%writefile check_loss.py
# One training loss on the GPU, so a broken install fails here and not after the data is prepared.
import torch
from nemo.collections.asr.losses.rnnt import RNNTLoss

d = 'cuda'
loss = RNNTLoss(num_classes=10)(log_probs=torch.randn(2, 8, 4, 11, device=d).log_softmax(-1), targets=torch.randint(0, 10, (2, 3), device=d),
                                input_lengths=torch.tensor([8, 8], device=d), target_lengths=torch.tensor([3, 3], device=d))
print('gpu loss ok', loss.mean().item())"""

cells = [
    cell("# Aayati vowel training\nSettings first: **Accelerator = GPU T4**, **Internet = On**. Then Run All.\nOnly public data is used.", "markdown"),
    cell(CHECK_LOSS),
    # Kaggle's own Python is too new for NeMo 2.4.0, so it gets a separate 3.11.
    cell('!pip install -q uv\n'
         '!uv venv -q --allow-existing --python 3.11 /tmp/nemo\n'
         '!uv pip install -q -p /tmp/nemo/bin/python "torch==2.7.1" "nemo_toolkit[asr]==2.4.0" "onnx==1.18.0" "datasets==3.6.0" "pyarrow==19.0.1" "numba==0.61.2" soundfile librosa\n'
         '!PYTHONPATH= MPLBACKEND=Agg /tmp/nemo/bin/python -c "import torch, datasets, nemo.collections.asr; print(\'imports ok, gpu\', torch.cuda.is_available())"\n'
         '!PYTHONPATH= MPLBACKEND=Agg /tmp/nemo/bin/python check_loss.py'),
    writefile("augment.py"),
    writefile("train_vowels.py"),
    cell("# A small trial first: proves everything works before the long run.\n!PYTHONPATH= MPLBACKEND=Agg /tmp/nemo/bin/python train_vowels.py --work /kaggle/working/trial --hours 0.4 --per-reciter-minutes 3 --epochs 1"),
    cell("# The real run (about 6 hours; a Kaggle session allows 12). On Colab, change /kaggle/working to a Google Drive folder.\n!PYTHONPATH= MPLBACKEND=Agg /tmp/nemo/bin/python train_vowels.py --work /kaggle/working/full --hours 50 --per-reciter-minutes 100 --epochs 8"),
    # The audio is only scratch data; keep the saved output to the model and scores.
    cell("!rm -rf /kaggle/working/trial /kaggle/working/full/wav /kaggle/working/full/train_bad /kaggle/working/full/test_*\n"
         "!cat /kaggle/working/full/scores.json; ls -la /kaggle/working/full/vowels.nemo"),
]
notebook = {"cells": cells, "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}}, "nbformat": 4, "nbformat_minor": 5}
(here / "aayati_vowels.ipynb").write_text(json.dumps(notebook, ensure_ascii=False, indent=1), encoding="utf-8")
