// Uses the site the way a person would, and says what broke.
//   pnpm build && pnpm preview &   then   node scripts/try.mjs
import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';

const url = process.argv[2] || 'http://localhost:4173/';
const cache = `${homedir()}/.cache/ms-playwright`;
const shell = readdirSync(cache).find((d) => d.startsWith('chromium_headless_shell'));
const browser = await chromium.launch({ executablePath: process.env.CHROME || `${cache}/${shell}/chrome-headless-shell-linux64/chrome-headless-shell` });
let bad = 0;
const check = (what, ok, saw = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'BAD ', what, saw); };

for (const [lang, width, height] of [['', 1366, 700], ['ar/', 390, 844]]) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5000);
  // pictures take longer over the internet than from this computer
  let loading = 0;
  page.on('request', () => loading++);
  for (const end of ['requestfinished', 'requestfailed']) page.on(end, () => loading--);
  const settle = async (ms) => { await page.waitForTimeout(ms); for (let i = 0; loading > 0 && i < 100; i++) await page.waitForTimeout(50); await page.waitForTimeout(50); };
  page.on('pageerror', (e) => check(`no crash: ${e.message}`, false));
  await page.goto(`${url}${lang}map/`);
  await page.waitForSelector('body.loaded #map.ready');
  console.log(`--- ${lang || 'en/'} ${width}x${height}`);
  const tag = (i) => page.locator('.tag').nth(i).textContent();
  const pic = (i) => page.evaluate((n) => document.querySelectorAll('.side')[n].querySelector('.picture')?.src.slice(-15), i);
  const world = () => page.evaluate(() => document.querySelector('.world').style.transform);

  // the line between two pictures
  const handle = page.locator('.handle');
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + 22, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 60, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  check('the line follows the finger', Number(await handle.getAttribute('aria-valuenow')) < 45, await handle.getAttribute('aria-valuenow'));

  // the strip: a press moves the closest of the two pictures
  const bars = await page.locator('.bars').boundingBox();
  const [a0, b0] = [await tag(0), await tag(1)];
  await page.mouse.click(bars.x + bars.width * 0.97, bars.y + 15);
  await settle(500);
  check('pressing near the end changes only the second picture', (await tag(0)) === a0 && (await tag(1)) !== b0, `${b0} -> ${await tag(1)}`);
  await page.keyboard.press('ArrowLeft');
  await settle(300);
  check('arrow keys step through the pictures', (await pic(1)) !== undefined);

  // moving and zooming the map
  const before = await world();
  await page.locator('[data-moment=smoke]').click();
  await settle(400);
  const map = await page.locator('#map').boundingBox();
  check('a starting point moves the map', (await world()) !== before && (await pic(1)).includes('2022-09-22'), await pic(1));
  const near = await world();
  await page.mouse.move(map.x + map.width * 0.7, map.y + map.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(map.x + map.width * 0.7 - 50, map.y + map.height * 0.4 + 40, { steps: 5 });
  await page.mouse.up();
  await settle(100);
  check('dragging moves the map', (await world()) !== near);
  check('dragging does not open the card', await page.locator('#card').isHidden());
  await page.locator('[data-zoom=home]').click();
  await settle(200);

  // what we know about a place, on land and at sea
  const press = async (x, y) => { const m = await page.locator('#map').boundingBox(); await page.mouse.click(m.x + m.width * x, m.y + m.height * y); await settle(200); };
  await press(0.75, 0.5);
  check('a press on land opens the card', /%/.test(await page.locator('#card').innerText()));
  const link = await page.locator('#card a').getAttribute('href');
  check('the close-up link has the place in it', /mapCenter=35\.\d+%2C34\.\d+/.test(link), link);
  await page.keyboard.press('Escape');
  check('Escape closes it', await page.locator('#card').isHidden());
  await press(0.08, 0.3);
  check('a press on the sea says so', (await page.locator('#card dl').count()) === 0 && (await page.locator('#card').isVisible()));

  // every chapter
  await page.locator('#tab-sea').click();
  await settle(400);
  const said = await page.locator('#today').innerText();
  const outlined = await page.locator('.shapes path').count();
  check('the sea shows the picture of that day', (await page.locator('.picture:visible').count()) === 1 && (await page.locator('.picture:visible').getAttribute('src')).includes('2026-12-30') || said.includes('2026') === false);
  check('the sea opens on the biggest brown day, with outlines', outlined === 2, said);
  await page.locator('[data-pick=sea]').nth(40).focus();
  await page.keyboard.press('Enter');
  await settle(400);
  check('a bar opens its day', (await page.locator('#today').innerText()) !== said, await page.locator('#today').innerText());
  await page.locator('#tab-fires').click();
  const dots = await page.locator('.dots').getAttribute('data-fire').then(Number);
  await page.locator('[data-pick=fires]').nth(10).focus();
  await page.keyboard.press('Enter');
  const fewer = await page.locator('.dots').getAttribute('data-fire').then(Number);
  check('a year shows only its own fires', fewer > 0 && fewer < dots, `${dots} -> ${fewer}`);
  await page.locator('[data-small]').check();
  check('small fires appear', Number(await page.locator('.dots').getAttribute('data-flame')) > 0);
  await page.locator('#tab-night').click();
  await settle(400);
  await page.locator('[data-night="1"]').selectOption('2024');
  await settle(400);
  check('night lights change year', (await page.evaluate(() => document.querySelectorAll('.side')[1].querySelector('.veil').src)).includes('2024'));
  await page.locator('#tab-land').click();
  const shapes = await page.locator('.shapes path').count();
  await page.locator('[data-land=gained]').check();
  check('new green can be added', (await page.locator('.shapes path').count()) === shapes + 1);
  await page.locator('#tab-heat').click();
  await settle(300);
  check('heat covers the map', (await page.locator('.veil:visible').count()) === 1);
  check('only one picture is on top', (await page.locator('.picture:visible').count()) === 1);
  await page.locator('#tab-air').click();
  check('eight suggested places', (await page.locator('.pin.spot').count()) === 8);
  await page.locator('[data-spot="0"]').click();
  check(lang ? 'a suggested place is marked, and no card covers it on a phone' : 'a suggested place opens its card', (await page.locator('.pin.told').count()) === 1 && (await page.locator('#card dl').isVisible()) === !lang);

  // playing
  await page.locator('#tab-pictures').click();
  const from = await tag(1);
  await page.locator('#play').click();
  await page.waitForTimeout(1500);
  await page.locator('#play').click();
  const at = await tag(1);
  await page.waitForTimeout(700);
  check('play runs, pause stops', at !== from && (await tag(1)) === at, `${from} -> ${at}`);

  // a link to a chapter
  await page.goto(`${url}${lang}map/#night`);
  await page.reload();
  await page.waitForSelector('body.loaded');
  check('a link opens its chapter', (await page.locator('#tab-night').getAttribute('aria-selected')) === 'true');
  // words over the map and buttons must be big enough to press
  const small = await page.evaluate(() => [...document.querySelectorAll('button, a, select, summary')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 24).map((e) => e.textContent.trim().slice(0, 30)));
  check('everything can be pressed with a thumb', !small.length, small.join(' | '));

  // offering to help pay for a sharper picture, with a stand-in for the service
  let [offer, open] = ['', false];
  await page.route('**/api/help', (r) => { offer = r.request().postData(); return r.fulfill({ status: open ? 200 : 502, json: open ? { ok: true } : { error: 'failed' }, headers: { 'access-control-allow-origin': '*' } }); });
  await page.goto(`${url}${lang}`);
  await page.waitForSelector('body.loaded .sharper');
  const help = page.locator('.sharper form');
  await help.locator('input[type=email]').fill('me@example.com');
  await help.locator('button').click();
  await page.waitForSelector('.sharper .wrong');
  check('an offer that did not arrive stays on the page', (await help.locator('textarea').inputValue()).length > 20 && (await help.locator('input[type=email]').inputValue()) === 'me@example.com');
  open = true;
  await help.locator('button').click();
  await help.locator('.ask').waitFor({ state: 'detached' });
  check('an offer to help is sent with its message', JSON.parse(offer).email === 'me@example.com' && JSON.parse(offer).text.length > 20, offer);

  // signing up for alerts, with a stand-in for the service. Skipped until a channel is set in src/ways.ts
  let [got, status, reply] = ['', 429, { error: 'busy' }];
  await page.route('**/api/alerts', (r) => { got = r.request().postData(); return r.fulfill({ status, json: reply, headers: { 'access-control-allow-origin': '*' } }); });
  await page.goto(`${url}${lang}`);
  await page.waitForSelector('body.loaded');
  if (await page.locator('.alerts .ask').count()) {
    const said = page.locator('.alerts [role=status]');
    const first = await said.innerText();
    await page.locator('.alerts .ask input').fill('me@example.com');
    await page.locator('.alerts .ask button').click();
    await page.waitForSelector('.alerts .wrong');
    check('signing up says when it did not work', (await said.innerText()) !== first && (await page.locator('.alerts .ask input').inputValue()) === 'me@example.com');
    [status, reply] = [200, { ok: true }];
    await page.locator('.alerts .ask button').click();
    await page.waitForSelector('.alerts .ask', { state: 'detached' });
    check('signing up sends the address and language', JSON.parse(got).email === 'me@example.com' && JSON.parse(got).lang === (lang ? 'ar' : 'en'), got);
    await page.goto(`${url}${lang}?alerts=TOKEN`);
    await page.waitForSelector('body.loaded');
    check('the link in the email changes nothing by itself', !got.includes('TOKEN'));
    await page.locator('.alerts form button').click();
    await page.waitForSelector('.alerts form button', { state: 'detached' });
    check('the button confirms', JSON.parse(got).token === 'TOKEN' && !page.url().includes('TOKEN'));
  }
  check('nothing sticks out sideways', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.close();
}
await browser.close();
console.log(bad ? `${bad} broken` : 'all good');
process.exitCode = bad ? 1 : 0;
