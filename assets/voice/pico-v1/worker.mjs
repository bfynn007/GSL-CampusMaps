import * as ort from './ort.wasm.min.mjs';
import { gunzipSync } from './fflate.mjs';
import { phonemize } from './phonemizer.mjs';

const STYLE_WIDTH = 256;
const SAMPLE_RATE = 24000;
let engine;

async function asset(name) {
  const response = await fetch(new URL(name, import.meta.url));
  if (!response.ok) throw new Error('Could not load ' + name);
  return response;
}

async function unpack(name) {
  const response = await asset(name);
  return gunzipSync(new Uint8Array(await response.arrayBuffer()));
}

async function loadEngine() {
  const [runtime, model, vocab, styles] = await Promise.all([
    unpack('ort-wasm-simd-threaded.wasm.gz'),
    unpack('kitten_tts_2_pico_en_int4.onnx.gz'),
    asset('vocab.json').then(response => response.json()),
    asset('eleanor.bin').then(response => response.arrayBuffer())
  ]);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = runtime.buffer;
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  return { session, vocab, styleRows: new Float32Array(styles) };
}

async function speak(text) {
  const { session, vocab, styleRows } = await (engine ||= loadEngine());
  const phones = (await phonemize(text, 'en-gb')).join(' ').trim();
  const ids = [0];
  for (const ch of phones) {
    if (Object.prototype.hasOwnProperty.call(vocab, ch)) ids.push(vocab[ch]);
  }
  if (ids.length === 1) return new Float32Array(0);
  const ending = text.trim().slice(-1);
  if ('.?!'.includes(ending) && !phones.endsWith(ending)) ids.push(vocab[ending]);
  ids.push(10, 0);

  // Pico uses a voice style row keyed by the input length.
  const row = Math.min(ids.length - 1, styleRows.length / STYLE_WIDTH - 1) * STYLE_WIDTH;
  const result = await session.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    style: new ort.Tensor('float32', styleRows.subarray(row, row + STYLE_WIDTH), [1, STYLE_WIDTH]),
    speed: new ort.Tensor('float32', Float32Array.of(1), [1])
  });

  // Match the upstream sample trimming and fade at the end of each sentence.
  const { waveform, durations } = result;
  const frames = durations.data.reduce((sum, count) => sum + Number(count), 0);
  const samplesPerFrame = Math.max(1, Math.round(waveform.data.length / Math.max(frames, 1)));
  const tail = Math.max(0, Number(durations.data[durations.data.length - 1]) - 1) * samplesPerFrame;
  const length = tail + samplesPerFrame < waveform.data.length ? waveform.data.length - tail : waveform.data.length;
  const samples = waveform.data.slice(0, length);
  const fade = Math.min(120, Math.floor(samples.length / 8));
  for (let i = 0; i < fade; i++) {
    const end = samples.length - i - 1;
    samples[end] *= i / fade;
  }
  waveform.dispose();
  durations.dispose();
  return samples;
}

self.onmessage = async ({ data: text }) => {
  try {
    const samples = await speak(text);
    self.postMessage({ samples, sampleRate: SAMPLE_RATE }, [samples.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
