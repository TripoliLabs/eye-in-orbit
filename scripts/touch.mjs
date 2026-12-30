// Uses the map with fingers, on a phone four times slower than this computer.
//   pnpm build && pnpm preview &   then   node scripts/touch.mjs
import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';

const url = process.argv[2] || 'http://localhost:4173/';
const cache = `${homedir()}/.cache/ms-playwright`;
const shell = readdirSync(cache).find((d) => d.startsWith('chromium_headless_shell'));
const browser = await chromium.launch({ executablePath: process.env.CHROME || `${cache}/${shell}/chrome-headless-shell-linux64/chrome-headless-shell` });
let bad = 0;
const check = (what, ok, saw = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'BAD ', what, saw); };

for (const lang of ['', 'ar/']) {
  console.log(`--- ${lang || 'en/'}`);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => check(`no crash: ${e.message}`, false));
  const wire = await context.newCDPSession(page);
  let loaded = 0;
  page.on('request', (r) => { if (r.url().includes('/pictures/')) loaded++; });

  const touch = (type, ...points) => wire.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const move = async (from, to, steps = 20) => {
    const at = (i) => from.map(([x, y], n) => [x + ((to[n][0] - x) * i) / steps, y + ((to[n][1] - y) * i) / steps]);
    await touch('touchStart', ...from);
    for (let i = 1; i <= steps; i++) { await touch('touchMove', ...at(i)); await page.waitForTimeout(10); }
    await touch('touchEnd');
  };
  const world = () => page.evaluate(() => { const [x, y, k] = document.querySelector('.world').style.transform.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number); return { x, y, k }; });
  const open = async (chapter) => {
    await page.goto(`${url}${lang}map/#${chapter}`);
    await page.reload();
    await page.waitForSelector('body.loaded #map.ready');
    await page.waitForTimeout(500);
  };
  const wait = (ms) => page.waitForTimeout(ms);

  // ---- the map under a finger ----
  await open('fires');
  await wire.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.evaluate(() => {
    window.gaps = [];
    let last = performance.now();
    const tick = (now) => { window.gaps.push(now - last); last = now; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  await move([[120, 250]], [[240, 235]]); // away from the edge
  const left = await world();
  await wait(500);
  const rest = await world();
  check('a flick glides on', rest.x > left.x + 5, `${Math.round(rest.x - left.x)} px`);
  await wait(900);
  const still = await world();
  await wait(200);
  check('and comes to rest', (await world()).x === still.x);
  await move([[150, 250], [230, 250]], [[80, 250], [300, 250]]);
  check('two fingers zoom in', (await world()).k > still.k * 1.5, `${((await world()).k / still.k).toFixed(1)} times`);
  const slow = await page.evaluate(() => window.gaps.sort((a, b) => a - b)[Math.floor(window.gaps.length * 0.95)]);
  check('with hundreds of fires it stays smooth', slow < 40, `95 of 100 frames within ${Math.round(slow)} ms`);
  await wire.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  await open('sea');
  const card = page.locator('#card');
  await touch('touchStart', [200, 330]); await touch('touchMove', [204, 335]); await touch('touchEnd');
  await wait(500);
  check('a tap by a shaky finger tells about the place', await card.isVisible());
  const [box, stage] = [await card.boundingBox(), await page.locator('.sky').boundingBox()];
  check('the card stays on the map and off the finger', box.y >= stage.y && box.y + box.height <= stage.y + stage.height && (330 < box.y || 330 > box.y + box.height));
  await page.locator('.close').tap();
  const far = await world();
  for (let i = 0; i < 2; i++) { await page.touchscreen.tap(200, 330); await wait(60); }
  await wait(1200);
  check('two quick taps zoom in and open no card', (await world()).k > far.k * 1.6 && !(await card.isVisible()), `${((await world()).k / far.k).toFixed(1)} times`);

  // ---- ten years on a phone's data plan ----
  await wait(300);
  loaded = 0;
  await page.route('**/pictures/*', async (r) => { await wait(150); await r.continue(); });
  const bars = await page.locator('.bars').boundingBox();
  await move([[bars.x + bars.width - 4, bars.y + 15]], [[bars.x + 20, bars.y + 15]], 60);
  await wait(700);
  const day = await page.locator('.grip:visible').getAttribute('aria-valuenow');
  check('sliding over ten years loads only some pictures', loaded < 25, `${loaded} of 180`);
  check('and ends on the right one', Number(day) < 20 && (await page.locator('.picture:visible').count()) === 1, `picture ${day}`);
  await page.unroute('**/pictures/*');

  // ---- reading ----
  const height = () => page.evaluate(() => document.querySelector('#tabs').getBoundingClientRect().top);
  const tall = await height();
  await page.evaluate(() => scrollTo(0, 500));
  await wait(200);
  const small = await height();
  check('the map shrinks while you read', small < tall * 0.7 && small < 844 * 0.4, `${Math.round(tall)} -> ${Math.round(small)} px`);
  const chart = await page.locator('.chart').first().boundingBox();
  await page.touchscreen.tap(chart.x + chart.width * 0.6, chart.y + 60);
  await wait(300);
  const said = await page.locator('#tip').innerText();
  check('a finger on the chart gets a day with something to see', /[1-9]/.test(said.replace(/^[^:]*:/, '')), said.replace(/\n/g, ' '));
  await page.locator('#tab-fires').tap();
  await wait(300);
  check('a new chapter keeps the names under the thumb', Math.abs((await height()) - small) < 2);
  check('and starts at its first line', await page.evaluate(() => { const y = document.querySelector('h1').getBoundingClientRect().top - document.querySelector('#tabs').getBoundingClientRect().bottom; return y >= 0 && y < 60; }));
  const low = await page.evaluate(() => [...document.querySelectorAll('button, summary, select, nav a, .by a')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 40).map((e) => e.textContent.trim().slice(0, 20)));
  check('buttons are high enough for a thumb', !low.length, low.join(' | '));
  await context.close();

  // ---- held sideways, and small ----
  for (const [width, h] of [[844, 390], [667, 375], [320, 568]]) {
    const other = await browser.newPage({ viewport: { width, height: h }, hasTouch: true });
    for (const path of ['', 'map/']) {
      await other.goto(`${url}${lang}${path}`);
      await other.waitForSelector('body.loaded');
      await other.evaluate(() => document.fonts.ready);
      const cut = await other.evaluate(() => { const box = document.querySelector('header').getBoundingClientRect(); return document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('header a')].some((a) => { const r = a.getBoundingClientRect(); return r.width && (r.left < box.left - 1 || r.right > box.right + 1); }); });
      check(`${width}x${h} ${path || 'overview'}: nothing is cut off`, !cut);
    }
    await other.close();
  }
}
await browser.close();
console.log(bad ? `${bad} broken` : 'all good');
process.exitCode = bad ? 1 : 0;
