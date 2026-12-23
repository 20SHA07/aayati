"""Fine-tunes the app's Quran recognizer on spliced mistakes, so it writes the
vowels and words that were actually said instead of the canonical verse.

Runs on a free Kaggle/Colab T4. Steps: download the public checkpoint and a
slice of tarteel-ai/everyayah, align words, build mistake samples, score the
checkpoint on unseen reciters, fine-tune, score again.

  python train_vowels.py --work /kaggle/working --hours 20 --epochs 6
  python train_vowels.py --smoke --model <local.nemo> --smoke-data <dir>   # CPU self-test
"""
import argparse
import collections
import difflib
import io
import json
import os
import random
import sys

import numpy as np
import soundfile as sf
import torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from augment import SR, ctc_align, make_mistake, roughen, skeleton, vowel_conflict, word_spans  # noqa: E402

CHECKPOINT = ("dev-ahmedhany/stt_ar_fastconformer_hybrid_large_streaming_pcd_v1.1-mirror", "streaming_v11_epoch7.nemo")
DATASET = "tarteel-ai/everyayah"


def fetch_verses(work, hours, per_reciter_minutes):
    """Streams everyayah and keeps a balanced slice of tartil (not mujawwad) reciters."""
    from datasets import Audio, load_dataset
    os.makedirs(os.path.join(work, "wav"), exist_ok=True)
    stream = load_dataset(DATASET, split="train", streaming=True).cast_column("audio", Audio(decode=False))
    stream = stream.shuffle(seed=7, buffer_size=2000)
    used, verses, total = collections.Counter(), [], 0.0
    for row in stream:
        reciter = row["reciter"]
        if "mujawwad" in reciter.lower() or used[reciter] >= per_reciter_minutes * 60:
            continue
        audio, rate = sf.read(io.BytesIO(row["audio"]["bytes"]), dtype="float32", always_2d=True)
        audio = audio.mean(1)
        if rate != SR:
            import librosa
            audio = librosa.resample(audio, orig_sr=rate, target_sr=SR)
        seconds = len(audio) / SR
        if not 1.0 <= seconds <= 20.0:
            continue
        path = os.path.join(work, "wav", f"{len(verses):06d}.wav")
        sf.write(path, audio, SR, subtype="PCM_16")
        verses.append({"path": path, "text": row["text"], "reciter": reciter, "seconds": seconds})
        used[reciter] += seconds
        total += seconds
        if len(verses) % 500 == 0:
            print(f"{total / 3600:.1f} h, {len(used)} reciters", flush=True)
        if total >= hours * 3600:
            break
    return verses


def load(path):
    return sf.read(path, dtype="float32")[0]


def align_verses(model, verses, device):
    """Adds words and per-word time spans, using the checkpoint's own CTC head."""
    out = []
    model.eval().to(device)
    for n, verse in enumerate(verses):
        audio = torch.from_numpy(load(verse["path"])).to(device)[None]
        with torch.no_grad():
            encoded, length = model.forward(input_signal=audio, input_signal_length=torch.tensor([audio.shape[1]], device=device))[:2]
            logp = model.ctc_decoder(encoder_output=encoded)[0, : int(length[0])].float().cpu().numpy()
        words = verse["text"].split()
        ids = [model.tokenizer.text_to_ids(w) for w in words]
        if not words or any(not i for i in ids):
            continue
        spans = ctc_align(logp, [t for i in ids for t in i], blank=logp.shape[1] - 1)
        if spans is None:
            continue
        out.append({**verse, "words": words, "spans": word_spans(spans, [len(i) for i in ids], len(audio[0]) / SR)})
        if n % 500 == 499:
            print(f"aligned {n + 1}/{len(verses)}", flush=True)
    return out


def build_bank(verses):
    bank = collections.defaultdict(list)
    for verse in verses:
        for word, (a, b) in zip(verse["words"], verse["spans"]):
            if 0.2 <= b - a <= 3.0 and len(bank[skeleton(word)]) < 60:
                bank[skeleton(word)].append((word, verse["path"], a, b))
    return dict(bank)


def mistakes(verses, bank, out_dir, share, rng, kinds=None, weights=None):
    """Writes spliced renderings for a share of the verses."""
    os.makedirs(out_dir, exist_ok=True)
    extra = {} if kinds is None else {"kinds": kinds, "weights": weights}
    out = []
    for n, verse in enumerate(verses):
        if rng.random() >= share:
            continue
        made = make_mistake(load(verse["path"]), verse["words"], verse["spans"], bank, load, rng, **extra)
        if made is None:
            continue
        path = os.path.join(out_dir, f"{n:06d}.wav")
        sf.write(path, made.pop("audio"), SR, subtype="PCM_16")
        out.append({**made, "path": path, "seconds": sf.info(path).duration, "words": verse["words"]})
    return out


def rough_copies(rows, out_dir, rng):
    """The same clips as heard through a poor microphone, for a second score."""
    os.makedirs(out_dir, exist_ok=True)
    out = []
    for n, row in enumerate(rows):
        path = os.path.join(out_dir, f"{n:06d}.wav")
        sf.write(path, roughen(load(row["path"]), rng), SR, subtype="PCM_16")
        out.append({**row, "path": path})
    return out


def manifest(path, rows):
    with open(path, "w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps({"audio_filepath": row["path"], "duration": row["seconds"], "text": row["text"]}, ensure_ascii=False) + "\n")


def transcribe(model, paths, batch=8):
    model.eval()
    out = model.transcribe(paths, batch_size=batch, verbose=False)
    if isinstance(out, tuple):
        out = out[0]
    return [getattr(item, "text", item) for item in out]


def heard_word(words, hypothesis, index):
    """The hypothesis word standing where canonical word `index` was, or ''."""
    hyp = hypothesis.split()
    match = difflib.SequenceMatcher(a=[skeleton(w) for w in words], b=[skeleton(w) for w in hyp], autojunk=False)
    for tag, i1, i2, j1, j2 in match.get_opcodes():
        if i1 <= index < i2:
            if tag == "equal" or (tag == "replace" and i2 - i1 == j2 - j1):
                return hyp[j1 + index - i1]
            return ""
    return ""


def score(model, clean, broken):
    """Caught mistakes and false alarms, counted the way the app would judge them."""
    result = {}
    for kind in ("vowel", "word", "skip"):
        rows = [r for r in broken if r["kind"] == kind]
        if not rows:
            continue
        caught = 0
        for row, hyp in zip(rows, transcribe(model, [r["path"] for r in rows])):
            heard = heard_word(row["words"], hyp, row["index"])
            if kind == "vowel":
                caught += vowel_conflict(row["canonical"], heard)
            else:
                caught += skeleton(heard) != skeleton(row["canonical"])
        result[f"{kind}_caught"] = f"{caught}/{len(rows)}"
    words = wrong_letters = wrong_vowels = 0
    for row, hyp in zip(clean, transcribe(model, [r["path"] for r in clean])):
        for i, word in enumerate(row["words"]):
            heard = heard_word(row["words"], hyp, i)
            words += 1
            wrong_letters += skeleton(heard) != skeleton(word)
            wrong_vowels += vowel_conflict(word, heard)
    result["false_word_flags"] = f"{wrong_letters}/{words}"
    result["false_vowel_flags"] = f"{wrong_vowels}/{words}"
    return result


def fine_tune(model, train_json, val_json, args):
    import lightning.pytorch as pl
    from omegaconf import OmegaConf

    loader = {"sample_rate": SR, "batch_size": args.batch, "num_workers": args.workers, "pin_memory": True}
    model.setup_training_data(OmegaConf.create({**loader, "manifest_filepath": train_json, "shuffle": True, "max_duration": 25, "min_duration": 0.5, "trim_silence": False}))
    model.setup_validation_data(OmegaConf.create({**loader, "manifest_filepath": val_json, "shuffle": False}))
    model.setup_optimization(OmegaConf.create({"name": "adamw", "lr": args.lr, "weight_decay": 1e-3, "sched": {"name": "CosineAnnealing", "warmup_ratio": 0.05, "min_lr": 1e-6}}))
    gpu = torch.cuda.is_available()
    trainer = pl.Trainer(
        accelerator="gpu" if gpu else "cpu", devices=1, max_epochs=args.epochs, precision=32,
        accumulate_grad_batches=args.accumulate, gradient_clip_val=1.0, logger=False, log_every_n_steps=50,
        enable_checkpointing=False, limit_train_batches=1 if args.smoke else 1.0, limit_val_batches=1 if args.smoke else 1.0,
        num_sanity_val_steps=0,
    )
    model.set_trainer(trainer)

    # The pretrained batch-norm statistics stay as they are: small spliced batches
    # only damage them, and on the first Kaggle trial they overflowed to NaN.
    class FreezeNorm(pl.Callback):
        def on_train_batch_start(self, trainer, module, batch, batch_idx):
            for layer in module.modules():
                if isinstance(layer, torch.nn.BatchNorm1d):
                    layer.eval()

    class Save(pl.Callback):
        def on_train_epoch_end(self, trainer, module):
            broken = [k for k, v in module.state_dict().items() if v.is_floating_point() and not torch.isfinite(v).all()]
            if broken:
                raise RuntimeError(f"training broke {len(broken)} weights, e.g. {broken[:3]}; not saving")
            module.save_to(os.path.join(args.work, "vowels.nemo"))
            print("saved epoch", trainer.current_epoch, flush=True)

    trainer.callbacks.extend([FreezeNorm(), Save()])
    for metric in (getattr(model, "wer", None), getattr(model, "ctc_wer", None)):
        if metric is not None:
            metric.log_prediction = False  # thousands of lines of transcripts otherwise
    model.train()
    trainer.fit(model)


def smoke_verses(folder, limit):
    """Local stand-in for everyayah: <name>.wav with <name>.txt beside it."""
    out = []
    for name in sorted(os.listdir(folder)):
        if name.endswith(".wav") and len(out) < limit:
            path = os.path.join(folder, name)
            with open(path[:-4] + ".txt", encoding="utf-8") as handle:
                out.append({"path": path, "text": handle.read().strip(), "reciter": name.split("-")[0], "seconds": sf.info(path).duration})
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--work", default="work")
    parser.add_argument("--model", help="local .nemo; downloaded from Hugging Face when omitted")
    parser.add_argument("--hours", type=float, default=20)
    parser.add_argument("--per-reciter-minutes", type=float, default=60)
    parser.add_argument("--epochs", type=int, default=6)
    parser.add_argument("--batch", type=int, default=8)
    parser.add_argument("--accumulate", type=int, default=2)
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--lr", type=float, default=5e-5)
    parser.add_argument("--share", type=float, default=0.4, help="share of verses that also get a mistaken copy")
    parser.add_argument("--noisy", type=float, default=0.5, help="share of training clips made to sound like a poor microphone")
    parser.add_argument("--smoke", action="store_true")
    parser.add_argument("--smoke-data")
    args = parser.parse_args()
    if args.smoke:
        args.epochs, args.batch, args.accumulate, args.workers = 1, 2, 1, 0
    os.makedirs(args.work, exist_ok=True)
    rng = random.Random(11)

    import nemo.collections.asr as nemo_asr
    if not args.model:
        from huggingface_hub import hf_hub_download
        args.model = hf_hub_download(*CHECKPOINT)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = nemo_asr.models.ASRModel.restore_from(args.model, map_location=device)

    verses = smoke_verses(args.smoke_data, 6) if args.smoke else fetch_verses(args.work, args.hours, args.per_reciter_minutes)
    verses = align_verses(model, verses, device)
    reciters = sorted({v["reciter"] for v in verses})
    # Test reciters are never trained on, so the score shows what carries over to a new voice.
    held = set(reciters[-max(1, len(reciters) // 10):])
    train = [v for v in verses if v["reciter"] not in held]
    test = [v for v in verses if v["reciter"] in held]
    if not train:
        train = test
    rng.shuffle(test)
    test = test[:400]
    train_bank, test_bank = build_bank(train), build_bank(test + train[:2000])
    share = 1.0 if args.smoke else args.share
    broken_train = mistakes(train, train_bank, os.path.join(args.work, "train_bad"), share, rng)
    broken_test = []
    for kind in ("vowel", "word", "skip"):
        broken_test += mistakes(test, test_bank, os.path.join(args.work, f"test_{kind}"), 1.0, rng, kinds=(kind,), weights=(1,))
    print(f"train {len(train)} + {len(broken_train)} mistaken; test {len(test)} clean, {len(broken_test)} mistaken; held-out {sorted(held)}")

    rough_test = rough_copies(test, os.path.join(args.work, "test_noisy_clean"), rng)
    rough_broken = rough_copies(broken_test, os.path.join(args.work, "test_noisy_bad"), rng)
    before, before_noisy = score(model, test, broken_test), score(model, rough_test, rough_broken)
    print("BEFORE", json.dumps(before))
    print("BEFORE noisy", json.dumps(before_noisy))
    # Only now: the banks and test clips above were cut from the clean audio.
    roughened = 0
    for row in train + broken_train:
        if rng.random() < args.noisy:
            sf.write(row["path"], roughen(load(row["path"]), rng), SR, subtype="PCM_16")
            roughened += 1
    print(f"roughened {roughened} training clips", flush=True)
    train_json, val_json = os.path.join(args.work, "train.json"), os.path.join(args.work, "val.json")
    manifest(train_json, train + broken_train)
    manifest(val_json, (broken_test or test)[:200])
    fine_tune(model, train_json, val_json, args)
    model.to(device)
    after, after_noisy = score(model, test, broken_test), score(model, rough_test, rough_broken)
    print("AFTER ", json.dumps(after))
    print("AFTER noisy", json.dumps(after_noisy))
    model.save_to(os.path.join(args.work, "vowels.nemo"))
    with open(os.path.join(args.work, "scores.json"), "w") as handle:
        json.dump({"before": before, "after": after, "beforeNoisy": before_noisy, "afterNoisy": after_noisy, "heldOut": sorted(held)}, handle, indent=1)


if __name__ == "__main__":
    main()
