import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const browser = await chromium.launch();
const context = await browser.newContext();
try {
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.generatedAudio = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const buffer = this.buffer;
      const channel = buffer.getChannelData(0);
      window.generatedAudio.push({
        rate: buffer.sampleRate,
        duration: buffer.duration,
        signal: channel.some(sample => Math.abs(sample) > 0.02)
      });
      start.apply(this, args);
    };
    speechSynthesis.speak = () => { throw new Error('Unexpected device voice'); };
  });
  const voiceRequests = [];
  page.on('request', request => { if (request.url().includes('/assets/voice/')) voiceRequests.push(request.url()); });
  await page.goto(`${BASE}/makola-campus-map.html`);
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
  assert.equal(voiceRequests.length, 0, 'Opening the map does not download the voice');
  await page.click('#chatLaunch');
  await page.click('.chat-speak');
  await page.waitForFunction(() => window.generatedAudio.length > 0, null, { timeout: 25000 });
  const audio = await page.evaluate(() => window.generatedAudio[0]);
  assert.equal(audio.rate, 24000);
  assert.ok(audio.duration > 0.2 && audio.signal);
  await page.waitForFunction(async () => {
    const cache = await caches.open('gsl-campus-voice-pico-v1');
    return Boolean(await cache.match('assets/voice/pico-v1/kitten_tts_2_pico_en_int4.onnx.gz'));
  }, null, { timeout: 15000 });
  await context.setOffline(true);
  await page.reload();
  await page.click('#chatLaunch');
  await page.waitForFunction(() => window.generatedAudio.length > 0, null, { timeout: 25000 });
  assert.deepEqual(await page.evaluate(() => window.generatedAudio[0].rate), 24000);
  console.log('PASS bundled voice is lazy-loaded, synthesizes audio and works offline after the first use');
} finally {
  await browser.close();
}
