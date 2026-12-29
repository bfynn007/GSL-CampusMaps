// Simulate the bundled speech worker and microphone to test cancellation and permission timing.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });

await page.addInitScript(() => {
  const voice = window.voiceTest = {
    jobs: [], played: [], stops: 0, workers: [], requests: 0, starts: 0, releases: 0, aborts: 0
  };
  window.Worker = class {
    constructor(url) { voice.workers.push(url); }
    postMessage(text) { voice.jobs.push({ text, reply: () => this.onmessage({ data: { samples: new Float32Array([0.1]), sampleRate: 24000 } }) }); }
    terminate() {}
  };
  window.AudioContext = class {
    state = 'running';
    createBuffer() { return { getChannelData: () => new Float32Array(1) }; }
    createBufferSource() {
      return {
        connect() {},
        start() { voice.played.push(voice.jobs.at(-1).text); voice.endPlayback = this.onended; },
        stop() { voice.stops++; this.onended(); }
      };
    }
  };
  window.SpeechRecognition = class {
    start() { voice.starts++; voice.rec = this; this.onstart(); }
    abort() { voice.aborts++; this.onend(); }
    stop() { this.onend(); }
  };
  navigator.mediaDevices.getUserMedia = ({ audio }) => {
    if (!audio) throw new Error('Expected a microphone request');
    voice.requests++;
    return new Promise((resolve, reject) => {
      voice.allow = () => resolve({ getTracks: () => [{ stop: () => voice.releases++ }] });
      voice.deny = () => reject(new DOMException('Blocked', 'NotAllowedError'));
    });
  };
});

try {
  await page.goto(`${BASE}/makola-campus-map.html`);
  const panel = page.locator('#chatPanel');
  const launcher = page.locator('#chatLaunch');
  const mic = panel.locator('.chat-mic');
  assert.ok(await panel.isHidden());
  assert.equal(await page.evaluate(() => voiceTest.requests), 0);
  await page.evaluate(() => GSL.voice.pref('answers', true));
  await launcher.tap();
  const workerUrls = await page.evaluate(() => voiceTest.workers);
  assert.deepEqual(workerUrls, ['assets/voice/pico-v1/worker.mjs']);

  await panel.locator('input').fill('where is the canteen');
  await panel.locator('input').press('Enter');
  await page.evaluate(() => voiceTest.jobs[0].reply());
  assert.deepEqual(await page.evaluate(() => voiceTest.played), [], 'Discard an older reply once the user sends another question');
  await page.evaluate(() => voiceTest.jobs.at(-1).reply());
  assert.match((await page.evaluate(() => voiceTest.played)).at(-1), /Canteen/i);
  await panel.locator('.chat-min').tap();
  assert.equal(await page.evaluate(() => voiceTest.stops), 0, 'Minimising leaves the answer playing');
  await panel.locator('.chat-close').tap();
  assert.equal(await page.evaluate(() => voiceTest.stops), 1, 'Closing Ask stops playback and drops the queue');

  await launcher.tap();
  await mic.tap();
  assert.deepEqual(await page.evaluate(() => [voiceTest.requests, voiceTest.starts]), [1, 0]);
  await panel.locator('.chat-close').tap();
  await page.evaluate(() => voiceTest.allow());
  assert.deepEqual(await page.evaluate(() => [voiceTest.releases, voiceTest.starts]), [1, 0]);

  await launcher.tap();
  await mic.tap();
  await page.evaluate(() => voiceTest.deny());
  assert.equal(await mic.getAttribute('aria-pressed'), 'false');
  assert.match(await panel.locator('.chat-msg.bot').last().innerText(), /Tap the microphone to try again/);
  await mic.tap();
  await page.evaluate(() => voiceTest.allow());
  assert.deepEqual(await page.evaluate(() => [voiceTest.releases, voiceTest.starts]), [2, 1]);
  await page.evaluate(() => {
    voiceTest.rec.onresult({ results: [Object.assign([{ transcript: 'where is the canteen' }], { isFinal: false })] });
  });
  await panel.locator('.chat-close').tap();
  assert.equal(await page.evaluate(() => voiceTest.aborts), 1);
  assert.equal(await panel.locator('.chat-msg.me').count(), 1, 'Only the typed question was submitted');
  assert.equal(await panel.locator('input').inputValue(), '');
  await launcher.tap();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  assert.ok(await panel.isHidden());

  await page.goto(`${BASE}/gimpa-campus-map.html`);
  await page.locator('#chatLaunch').tap();
  assert.deepEqual(await page.evaluate(() => voiceTest.workers), workerUrls, 'Every campus uses the same voice worker');
  console.log('PASS speech queue, fixed voice, and microphone permissions');
} finally {
  await browser.close();
}
