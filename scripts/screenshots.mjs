// Screenshots of the six tabs with the demo data (no sync), for before/after comparison:
//   node scripts/screenshots.mjs OUT_DIR   (serve the app first: node scripts/serve.mjs 4173)
// Fixed date and no network to GitHub, so two runs of the same code give the same pictures.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const out = process.argv[2] || '.screens'; fs.mkdirSync(out, {recursive: true});
const sizes = [[375, 812], [390, 844], [430, 932], [768, 1024], [1280, 900]];
const tabs = ['today', 'food', 'log', 'habits', 'stats', 'settings'];
const browser = await chromium.launch();
const errors = [];
for (const scheme of ['light', 'dark']) for (const [w, h] of sizes) {
  const ctx = await browser.newContext({viewport: {width: w, height: h}, colorScheme: scheme, serviceWorkers: 'block'});
  await ctx.addInitScript(() => { const T = new Date('2026-12-16T10:00:00').getTime(); const D = Date;
    globalThis.Date = class extends D { constructor(...a){ super(...(a.length ? a : [T])); } static now(){ return T; } }; });
  await ctx.route(/api\.github\.com/, r => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${scheme} ${w}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`${scheme} ${w}: ${m.text()}`); });
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('#view-today .wrap, #view-today *');
  for (const t of tabs) {
    await page.click(`.tab[data-view="${t}"]`); await page.waitForTimeout(250);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    if (overflow) errors.push(`${scheme} ${w} ${t}: horizontal overflow`);
    await page.screenshot({path: `${out}/${scheme}-${w}-${t}.png`, fullPage: true});
  }
  await ctx.close();
}
await browser.close();
fs.writeFileSync(`${out}/console.txt`, errors.join('\n') + '\n');
console.log(`${sizes.length * 2 * tabs.length} screenshots in ${out}; ${errors.length} console error(s)/overflow(s)`);
