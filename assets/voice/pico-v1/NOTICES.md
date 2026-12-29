# Campus voice components

- **KittenTTS 2 Pico**, English INT4 model, vocabulary, and Eleanor voice data.
  KittenML, [Apache 2.0](Apache-2.0.txt).
  [Pinned model and source files](https://huggingface.co/KittenML/kitten-tts-2-pico/tree/a5632deac7d92f6178db814d933eba746a97f2dc).
  The model is gzip-compressed without changing its weights. `eleanor.bin`
  contains the unmodified little-endian float32 samples from the Eleanor array
  in `voices_en.npz`, with its NumPy file header removed.
- **ONNX Runtime Web 1.31.1**, Microsoft and contributors.
  [MIT licence](onnxruntime.LICENSE) and
  [third-party notices](onnxruntime.ThirdPartyNotices.txt).
  [Source at v1.31.1](https://github.com/microsoft/onnxruntime/tree/v1.31.1).
  The WASM binary is distributed with gzip compression.
- **fflate 0.8.2**, Arjun Barrett.
  [MIT licence](fflate.LICENSE.txt).
  [Source at v0.8.2](https://github.com/101arrowz/fflate/tree/v0.8.2).
- **Phonemizer.js 1.2.1**, Joshua Lochner, [Apache 2.0](Apache-2.0.txt).
  Its unmodified browser bundle includes eSpeak NG and pronunciation data under
  the [GNU GPL v3 or later](espeak.LICENSE.txt). Corresponding source and build
  files are available at [Phonemizer.js 1.2.1](https://github.com/xenova/phonemizer.js/tree/6835144b7ee9043129222549c1ed2f6a27216278)
  and [the matching eSpeak NG source archive](https://codeload.github.com/espeak-ng/espeak-ng/tar.gz/0dfd1d77dd7f96ef1ea6856c9fa5cfac01599582).
