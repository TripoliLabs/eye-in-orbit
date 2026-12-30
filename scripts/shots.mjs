// Pictures of the site at every size, to check it by eye, plus a check that nothing scrolls sideways.
//   pnpm build && pnpm preview &   then   node scripts/shots.mjs [names] [chapters]
import { chromium } from 'playwright-core';
import { mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';

const [names = '', chapters = '', url = 'http://localhost:4173/'] = process.argv.slice(2);
const cache = `${homedir()}/.cache/ms-playwright`;
const shell = readdirSync(cache).find((d) => d.startsWith('chromium_headless_shell'));
const executablePath = process.env.CHROME || `${cache}/${shell}/chrome-headless-shell-linux64/chrome-headless-shell`;
const sizes = { small: [320, 568], phone: [390, 844], side: [844, 390], tablet: [820, 1180], laptop: [1366, 650], desktop: [1920, 1000], wide: [2560, 1300] };
const all = ['home', 'pictures', 'sea', 'fires', 'night', 'land', 'heat', 'air'];
mkdirSync('shots', { recursive: true });
const browser = await chromium.launch({ executablePath });
let bad = 0;
const extra = process.env.EXTRA;
const queue = (names || 'phone,ar-phone,laptop,ar-laptop').split(',');
const shoot = async (name) => {
  const [width, height] = sizes[name.replace('ar-', '')];
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: width < 800 });
  page.setDefaultTimeout(20000);
  page.on('console', (m) => m.type() === 'error' && (bad++, console.log(name, m.text())));
  page.on('pageerror', (e) => (bad++, console.log(name, e.message)));
  const root = `${url}${name.startsWith('ar-') ? 'ar/' : ''}`;
  for (const c of chapters ? chapters.split(',') : all) {
    if (c === 'home') {
      // The overview, top screen and whole page. The pictures further down only load when they are near.
      await page.goto(root);
      await page.waitForSelector('body.loaded');
      await page.evaluate(() => Promise.all([...document.images].map((i) => { i.loading = 'eager'; return i.decode(); })));
      await page.screenshot({ path: `shots/${name}-home.png` });
      await page.screenshot({ path: `shots/${name}-home-long.png`, fullPage: true });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) { bad++; console.log(name, 'overview scrolls sideways by', over); }
      continue;
    }
    await page.goto(`${root}map/#${c}`);
    await page.reload();
    await page.waitForSelector('body.loaded #map.ready', { timeout: 8000 });
    await page.waitForTimeout(450);
    await page.screenshot({ path: `shots/${name}-${c}.png` });
    const wide = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.querySelector('#page').scrollWidth - document.querySelector('#page').clientWidth]);
    if (wide.some((w) => w > 0)) { bad++; console.log(name, c, 'scrolls sideways by', wide); }
    if (process.env.LONG) {
      const h = await page.evaluate(() => document.querySelector('#page').scrollHeight);
      await page.setViewportSize({ width, height: h + 400 });
      await page.locator('#page').screenshot({ path: `shots/${name}-${c}-long.png` });
      await page.setViewportSize({ width, height });
    }
  }
  if (extra) {
    // The four starting points, and what we know about one place.
    await page.goto(`${root}map/`);
    await page.waitForSelector('body.loaded #map.ready');
    for (const m of ['plume', 'smoke', 'strip', 'cover']) {
      await page.locator(`[data-moment=${m}]`).click();
      await page.waitForTimeout(600);
      await page.screenshot({ path: `shots/${name}-moment-${m}.png` });
    }
    await page.locator('[data-zoom=home]').click();
    const map = await page.locator('#map').boundingBox();
    await page.mouse.click(map.x + map.width * 0.7, map.y + map.height * 0.6);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `shots/${name}-card.png` });
  }
  await page.close();
};
// Four at a time: more than that and the pictures wait for each other.
await Promise.all([1, 2, 3, 4].map(async () => { for (let n; (n = queue.shift()); ) await shoot(n); }));
await browser.close();
console.log(bad ? `${bad} problems` : 'no errors, nothing scrolls sideways');
process.exitCode = bad ? 1 : 0;
