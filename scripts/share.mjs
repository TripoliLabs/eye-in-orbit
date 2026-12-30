// The picture people see when the link is shared: the first screen, without the menu.
//   pnpm build && pnpm preview &   then   node scripts/share.mjs
import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';

const cache = `${homedir()}/.cache/ms-playwright`;
const shell = readdirSync(cache).find((d) => d.startsWith('chromium_headless_shell'));
const browser = await chromium.launch({ executablePath: process.env.CHROME || `${cache}/${shell}/chrome-headless-shell-linux64/chrome-headless-shell` });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(process.argv[2] || 'http://localhost:4173/');
await page.waitForSelector('body.loaded');
await page.addStyleTag({ content: '.top nav, .go, .when, .hello p { display: none !important } h1 { font-size: 5.2rem } .name { font-size: 2rem } .name img { width: 73px; height: 56px } .hello { margin-bottom: 3.2rem }' });
await page.evaluate(() => Promise.all([...document.querySelectorAll('.top img')].map((i) => i.decode())));
await page.screenshot({ path: 'public/share.jpg', type: 'jpeg', quality: 86 });
await browser.close();
