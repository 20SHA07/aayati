# GPU training kit: hearing wrong vowels

Fine-tunes the shipped recognizer on spliced mistakes. Everything used is public and CC-BY-4.0:

| What | Source |
|---|---|
| Checkpoint | `dev-ahmedhany/stt_ar_fastconformer_hybrid_large_streaming_pcd_v1.1-mirror` (built on NVIDIA's `stt_ar_fastconformer_hybrid_large_pcd_v1.0`) |
| Audio and text | `tarteel-ai/everyayah`, tartil reciters only |

CC-BY-4.0 requires crediting these in the shipped app.

## Run it on Kaggle (free)

1. Make a Kaggle account and verify your phone number (needed for GPU and internet).
2. New Notebook → File → Import Notebook → upload `aayati_vowels.ipynb`.
3. Settings: Accelerator **GPU T4**, Internet **On**.
4. Run the cells up to the trial run. If it prints `BEFORE` and `AFTER`, run the long one
   (use **Save Version → Save & Run All** so it keeps going with the browser closed).
5. From the Output tab download `full/vowels.nemo` and `full/scores.json`.

## Reading the scores

`BEFORE` is today's model, `AFTER` is the trained one, both on reciters never trained on.
`*_caught` should go up; `false_*_flags` must not go up. If false flags rise, do not ship it.

## Not covered yet

- Converting `vowels.nemo` to the ONNX files the app loads (done after the scores look good).
- Mistakes here are spliced from real audio. Real human mistakes sound smoother, so test on
  your own recordings before trusting the numbers.

Change the code in the `.py` files, then run `python build_notebook.py`.
