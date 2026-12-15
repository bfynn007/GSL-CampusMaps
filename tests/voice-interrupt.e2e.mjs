// A new choice takes over the voice at once (user, 2026-12-14): while the assistant is still
// reading, tapping a suggestion, a pin or a Directions button stops the old reading, and the
// reply to the new choice is what is heard. Shrinking the assistant or opening Steps doesn't.
//
// Headless Chrome can't speak, so the speech engine is replaced by a stand-in that keeps a
// queue: speak() adds to it, cancel() empties it, and "speaking" is true while it has items.
//
//   cd tests && node voice-interrupt.e2e.mjs        (also part of npm test)
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
let failures = 0, passes = 0;
function check(name, ok, detail) {
  if (ok) { passes++; console.log(`PASS  ${name}`); }
  else { failures++; console.log(`FAIL  ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)}` : ''}`); }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.addInitScript(() => {
  const s = window.speechSynthesis;
  window.__queue = []; window.__cancels = 0;
  Object.defineProperty(s, 'speaking', { get: () => window.__queue.length > 0 });
  Object.defineProperty(s, 'pending', { get: () => window.__queue.length > 1 });
  s.speak = (u) => window.__queue.push(u.text);
  s.cancel = () => { window.__cancels++; window.__queue = []; };
  s.getVoices = () => [{ voiceURI: 'test', name: 'Test', lang: 'en-GB' }];
});
await page.goto(`${BASE}/makola-campus-map.html`);
await page.waitForFunction(() => window.GSL && GSL.app && GSL.voice && document.querySelector('.pin'));
await page.evaluate(() => { GSL.voice.pref('answers', true); GSL.voice.pref('guide', false); });
await page.click('#chatLaunch');
await page.waitForSelector('#chatPanel:not([hidden]) .chat-chips button');

const state = () => page.evaluate(() => ({ queue: window.__queue.slice(), cancels: window.__cancels }));
const longReply = async () => { await page.evaluate(() => { window.__queue = []; GSL.app.chat.ask('help'); }); return state(); };

// 1. A suggestion tapped mid-reading: the old reply is cut, the new one is all that's queued.
let before = await longReply();
check('the long "help" reply is being read (several sentences queued)', before.queue.length >= 2, before.queue);
const replyButtons = page.locator('.chat-msg.bot').last().locator('.chat-chips button, .chat-acts button');
const suggestion = await replyButtons.count() ? replyButtons.first() : page.locator('.chat-chips button').last();
await suggestion.click();
let after = await state();
check('tapping a suggestion while reading stops the old reply', after.cancels > before.cancels, { before, after });
check('…and what is queued now is the reply to the tap, not the rest of the old one',
  after.queue.length > 0 && !after.queue.some((t) => before.queue.includes(t)), after.queue);

// 2. A pin on the map mid-reading.
before = await longReply();
await page.locator('.pin').first().click({ force: true });
after = await state();
check('tapping a pin on the map while reading stops it', after.cancels > before.cancels && after.queue.length === 0, after);

// 3. Typing a new question and pressing Enter mid-reading (open the assistant again first).
await page.evaluate(() => GSL.app.chat.open());
before = await longReply();
await page.fill('#chatPanel input[aria-label="Your question"]', 'where is the canteen');
await page.keyboard.press('Enter');
after = await state();
check('a new typed question cuts off the old reading and is answered', after.cancels > before.cancels &&
  after.queue.join(' ').toLowerCase().includes('canteen') && !after.queue.some((t) => before.queue.includes(t)), after.queue);

// 4. Not choices: shrinking the assistant leaves the reading going.
before = await longReply();
await page.click('#chatPanel .chat-min');
after = await state();
check('shrinking the assistant does not stop the reading', after.cancels === before.cancels && after.queue.length === before.queue.length, { before, after });

const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
await phone.addInitScript(() => {
  window.__voice = {
    british: { voiceURI: 'natural-gb', name: 'Microsoft Sonia Online (Natural)', lang: 'en_GB', localService: true },
    american: { voiceURI: 'natural-us', name: 'Natural', lang: 'en-US', localService: true },
    oldVoice: { voiceURI: 'natural-ng', name: 'Google Natural Online', lang: 'en-NG', localService: false },
    spoken: [],
    requests: 0,
    starts: 0,
    releases: 0,
    aborts: 0
  };
  const v = window.__voice;
  v.list = [v.oldVoice, v.american,
    { voiceURI: 'standard-gb', name: 'Standard', lang: 'en-GB' },
    { voiceURI: 'natural-other-gb', name: 'Google Natural Online', lang: 'en-GB' },
    v.british];
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  speechSynthesis.getVoices = () => v.list;
  speechSynthesis.speak = (utterance) => v.spoken.push(utterance.voice?.voiceURI);
  speechSynthesis.cancel = () => { v.spoken.length = 0; };
  window.SpeechRecognition = class {
    start() { v.starts++; v.rec = this; this.onstart(); }
    abort() { v.aborts++; this.onend(); }
    stop() { this.onend(); }
  };
  navigator.mediaDevices.getUserMedia = ({ audio }) => {
    if (!audio) throw new Error('Expected a microphone request');
    v.requests++;
    return new Promise((resolve, reject) => {
      v.allow = () => resolve({ getTracks: () => [{ stop: () => v.releases++ }] });
      v.deny = () => reject(new DOMException('Blocked', 'NotAllowedError'));
    });
  };
});
await phone.goto(`${BASE}/makola-campus-map.html`);
await phone.evaluate(() => localStorage.setItem('gsl-voice-default', 'natural-ng'));
await phone.reload();
await phone.evaluate(() => GSL.voice.say('First answer.'));
check('Sonia Natural replaces a saved Nigerian voice when the device offers Sonia',
  await phone.evaluate(() => __voice.spoken.at(-1) === 'natural-gb' &&
    localStorage.getItem('gsl-voice-en-GB') === 'natural-gb'));

const preferAnotherVoice = () => {
  __voice.list.unshift({ voiceURI: 'another-gb', name: 'Natural Online', lang: 'en-GB', localService: true });
  speechSynthesis.dispatchEvent(new Event('voiceschanged'));
  GSL.voice.say('Another answer.');
  return __voice.spoken.at(-1);
};
check('a late-arriving voice does not change the voice already used', await phone.evaluate(preferAnotherVoice) === 'natural-gb');
await phone.reload();
const afterReload = await phone.evaluate(() => {
  __voice.list = [__voice.american];
  GSL.voice.say('Wait for the saved voice.');
  const waited = __voice.spoken.length === 0;
  __voice.list.push(__voice.british);
  speechSynthesis.dispatchEvent(new Event('voiceschanged'));
  return waited && __voice.spoken.at(-1) === 'natural-gb';
});
check('a reload waits for the saved voice before speaking', afterReload);
await phone.goto(`${BASE}/gimpa-campus-map.html`);
check('another campus uses the same voice in this browser', await phone.evaluate(preferAnotherVoice) === 'natural-gb');

await phone.evaluate(() => {
  __voice.list = [__voice.oldVoice, __voice.american];
  GSL.voice.say('The UK voice is unavailable.');
});
await phone.waitForFunction(() => __voice.spoken.at(-1) === 'natural-us', null, { timeout: 2000 });
check('a temporary fallback uses another English voice and keeps the saved UK preference',
  await phone.evaluate(() => localStorage.getItem('gsl-voice-en-GB') === 'natural-gb'));
await phone.evaluate(() => {
  __voice.list.push(__voice.british);
  GSL.voice.say('The UK voice is back.');
});
check('speech switches back to the same UK voice when it becomes available again',
  await phone.evaluate(() => __voice.spoken.at(-1) === 'natural-gb'));

const launcher = phone.locator('#chatLaunch');
const panel = phone.locator('#chatPanel');
const mic = panel.locator('.chat-mic');
check('Ask starts closed and requests no microphone access on load',
  await panel.isHidden() && await phone.evaluate(() => __voice.requests === 0));
await launcher.tap();
await mic.tap();
check('tapping the microphone requests permission before starting recognition',
  await phone.evaluate(() => __voice.requests === 1 && __voice.starts === 0));
await panel.locator('.chat-close').tap();
await phone.evaluate(() => __voice.allow());
check('closing Ask during the permission prompt releases the microphone and prevents recognition',
  await panel.isHidden() && await phone.evaluate(() => __voice.releases === 1 && __voice.starts === 0));

await launcher.tap();
await mic.tap();
await phone.evaluate(() => __voice.deny());
check('a refused microphone request can be retried',
  await mic.getAttribute('aria-pressed') === 'false' &&
  (await panel.locator('.chat-msg.bot').last().innerText()).includes('Tap the microphone to try again'));
await mic.tap();
await phone.evaluate(() => __voice.allow());
check('recognition starts after the browser grants access',
  await phone.evaluate(() => __voice.releases === 2 && __voice.starts === 1) && await mic.getAttribute('aria-pressed') === 'true');

await phone.evaluate(() => {
  __voice.rec.onresult({ results: [Object.assign([{ transcript: 'where is the canteen' }], { isFinal: false })] });
});
await panel.locator('.chat-close').tap();
check('closing Ask cancels the partial question and quiets spoken output',
  await panel.isHidden() &&
  await phone.evaluate(() => __voice.aborts === 1 && __voice.spoken.length === 0) &&
  (await panel.locator('.chat-msg.me').count()) === 0 && await panel.locator('input').inputValue() === '');
await launcher.tap();
await phone.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
check('a page saved for Back navigation leaves Ask closed', await panel.isHidden());

await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
