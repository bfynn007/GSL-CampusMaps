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
  s.getVoices = () => [];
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

await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
