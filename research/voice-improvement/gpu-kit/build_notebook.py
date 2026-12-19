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


cells = [
    cell("# Aayati vowel training\nSettings first: **Accelerator = GPU T4**, **Internet = On**. Then Run All.\nOnly public data is used.", "markdown"),
    cell('!pip install -q "nemo_toolkit[asr]==2.4.0" "datasets>=3" soundfile librosa'),
    writefile("augment.py"),
    writefile("train_vowels.py"),
    cell("# A short trial first (about 30-60 minutes): proves everything works before the long run.\n!python train_vowels.py --work /kaggle/working/trial --hours 1 --per-reciter-minutes 6 --epochs 1"),
    cell("# The real run (several hours). On Colab, change /kaggle/working to a Google Drive folder.\n!python train_vowels.py --work /kaggle/working/full --hours 20 --per-reciter-minutes 60 --epochs 6"),
    cell("!cat /kaggle/working/full/scores.json; ls -la /kaggle/working/full/vowels.nemo"),
]
notebook = {"cells": cells, "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}}, "nbformat": 4, "nbformat_minor": 5}
(here / "aayati_vowels.ipynb").write_text(json.dumps(notebook, ensure_ascii=False, indent=1), encoding="utf-8")
