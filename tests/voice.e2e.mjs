// What the assistant says out loud: a route reply reads only its one-line
// summary (the steps stay on screen), distances are spoken as metres, and
// while Speak directions is on the chat stays quiet (the route voice talks).
//
//   cd tests && node voice.e2e.mjs        (also part of npm test)
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
let failures = 0, passes = 0;
function check(name, ok, detail) {
  if (ok) { passes++; console.log(`PASS  ${name}`); }
  else { failures++; console.log(`FAIL  ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)}` : ''}`); }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto(`${BASE}/makola-campus-map.html`);
await page.waitForFunction(() => window.GSL && GSL.app && GSL.voice);

// Capture what would be spoken (after the voice's own clean-up), with "Read answers aloud" on.
const run = (questions, guide) => page.evaluate(([qs, guide]) => {
  const said = [];
  GSL.voice.canSpeak = true;
  GSL.voice.say = (t) => said.push(GSL.voice._forSpeech(t));
  GSL.voice.pref('answers', true);
  GSL.voice.pref('guide', !!guide);
  const out = qs.map((q) => {
    const n = said.length;
    GSL.app.chat.ask(q);
    const steps = [...document.querySelectorAll('.chat-msg.bot')].pop().querySelectorAll('.chat-steps li').length;
    return { q, said: said.slice(n), steps };
  });
  GSL.voice.pref('answers', false);
  GSL.voice.pref('guide', false);
  return out;
}, [questions, guide]);

const res = await run(['take me to the cafeteria', 'how do I get to the canteen from the dome', 'nearest washroom', 'someone fainted', 'lunch']);
const caf = res[0];
check('cafeteria: says only the one-line summary', caf.said.length === 1 &&
  caf.said[0] === 'Directions from the Main Entrance to the Cafeteria in the Southern Student Services: 115 metres, about a minute\u2019s walk.', caf);
check('cafeteria: the steps are still shown on screen', caf.steps > 0, caf.steps);
for (const r of res) {
  const text = r.said.join(' ');
  check(`"${r.q}": no steps read out`, !/\bWalk \d|turn (left|right)|Face the|With the /.test(text), text);
  check(`"${r.q}": distances spoken as metres, never "m"`, !/\d\s?m\b/.test(text) && (/metre/.test(text) || !/\d/.test(text)), text);
}

// Navigating (Speak directions on): the chat doesn't speak the route; the route voice does.
await page.evaluate(() => GSL.app.router.clear());          // back to starting from the Main Entrance
const nav = await run(['take me to the library'], true);
check('with Speak directions on, the chat stays quiet for a route (the route voice talks instead)',
  nav[0].said.length >= 1 && nav[0].said.every((t) => /^Directions to the Main Library in the Library and Academic Block\. \d+ metres, about \d+ minutes?\./.test(t)), nav[0]);

// Suggestion buttons are read out, so "For example:" is never left hanging (user, 2026-12-14).
const ex = await run(['I want to visit the', 'go back']);
check('"which place? For example:" reads the examples aloud',
  /^Sure, which place\? For example: Washrooms, Registry, Library, The Dome, Canteen, or Clinic\.$/.test(ex[0].said.join(' ').trim()), ex[0]);
check('a reply with buttons but no "For example" still names them', ex[1].said.every((t) => !/:\s*$/.test(t.trim())), ex[1]);

// What speech recognition hears (user, 2026-12-14): "Dome" comes out as "doom", and people
// say "main entrance to the Dome" without "from".
const heard = await page.evaluate(() => ['from main entrance to doom', 'main entrance to the doom', 'main entrance to the dome', 'gate to the dome',
  'take me to the doom', 'registery', 'finanse', 'reading room'].map((q) => {
  GSL.app.chat.ask(q);
  return [q, [...document.querySelectorAll('.chat-msg.bot')].pop().innerText.replace(/\s+/g, ' ')];
}));
const said = Object.fromEntries(heard);
for (const q of ['from main entrance to doom', 'main entrance to the doom', 'main entrance to the dome', 'gate to the dome']) {
  check(`"${q}": directions from the Main Entrance to The Dome`, /^Directions from the Main Entrance to The Dome/.test(said[q]), said[q].slice(0, 120));
}
check('"take me to the doom": The Dome, not a "Room"', /to The Dome/.test(said['take me to the doom']), said['take me to the doom'].slice(0, 120));
check('typos still find the listing: "registery" -> Registry, "finanse" -> Finance Unit, "reading room" -> Reading Room',
  /^The Registry is/.test(said.registery) && /^The Finance Unit is/.test(said.finanse) && /^The Reading Room is/.test(said['reading room']),
  [said.registery, said.finanse, said['reading room']].map((s) => s.slice(0, 60)));

// Text clean-up
const conv = await page.evaluate(() => ['Walk 25 m, then 5m.', '1 m left', '120 m · 2 min walk', '1.2 km'].map(GSL.voice._forSpeech));
check('the voice turns m / min / km into words', conv[0] === 'Walk 25 metres, then 5 metres.' && conv[1] === '1 metre left' &&
  /120 metres/.test(conv[2]) && /2 minutes/.test(conv[2]) && conv[3] === '1.2 kilometres', conv);

const greetingPage = await browser.newPage();
await greetingPage.goto(`${BASE}/makola-campus-map.html`);
await greetingPage.evaluate(() => {
  window.spokenGreeting = [];
  GSL.voice.canSpeak = true;
  GSL.voice.say = (text) => window.spokenGreeting.push(text);
  GSL.voice.pref('answers', true);
});
await greetingPage.click('#chatLaunch');
const greeting = await greetingPage.evaluate(() => window.spokenGreeting);
check('opening Ask reads only the welcome sentence', greeting.length === 1 &&
  greeting[0] === 'Hi! I can help you find your way around the Makola campus. What are you looking for?', greeting);
check('the intro examples remain visible', await greetingPage.locator('#chatPanel .chat-chips button').first().isVisible());
await greetingPage.close();

await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
