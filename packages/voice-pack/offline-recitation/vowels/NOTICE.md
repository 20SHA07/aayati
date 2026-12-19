# Closer vowel check

- `models/letters.onnx`: ridloabelian/quran-recitation-align-v2-onnx (Hugging Face), Apache-2.0. Downloaded, not committed.
- `models/sounds.onnx`: Hisnlabs/tajweed-v2 (Hugging Face), labelled Apache-2.0, but trained from a teacher model with stricter terms (QML-1.0). Downloaded, not committed. Check this before publishing.
- `phonetic.json`: made from the app's Quran text with quran-transcript 0.11.0 (MIT) by `scripts/vowel-check-prepare.py --phonetic`.

Marks are suggestions, not proof of a mistake.
