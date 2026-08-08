/**
 * What does the sheet actually contain for a given document?
 *
 * Written because a screenshot capture timed out waiting for rendered
 * mathematics and the block model looked correct in isolation — the question
 * "is it in the DOM at all" needed a direct answer rather than another guess.
 *
 * Usage: npm run preview -- --port 4173, then npx tsx tools/eval/render-check.ts
 */

import { chromium } from '@playwright/test';

const BASE = process.env.CAPTURE_URL ?? 'http://localhost:4173';

const SOURCE = [
  '# The Gaussian integral',
  '',
  '> We evaluate the integral over the whole real line, where $a > 0$ is fixed.',
  '',
  'integral from minus infinity to infinity of e to the minus a x squared dx',
].join('\n');

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 860 } });
await context.addInitScript((source) => {
  localStorage.clear();
  localStorage.setItem('mathtyper.theme', 'light');
  localStorage.setItem('mathtyper.document', source as string);
}, SOURCE);

const page = await context.newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

await page.goto(BASE, { waitUntil: 'load' });
await page.waitForTimeout(2500);

const counts = await page.evaluate(() => ({
  sheet: document.querySelectorAll('.mt-sheet').length,
  doc: document.querySelectorAll('.mt-doc').length,
  heading: document.querySelectorAll('.mt-doc-h').length,
  prose: document.querySelectorAll('.mt-doc-prose').length,
  math: document.querySelectorAll('.mt-doc-math').length,
  katex: document.querySelectorAll('.mt-sheet .katex').length,
  sheetText: document.querySelector('.mt-sheet')?.textContent?.slice(0, 160) ?? '(none)',
}));

console.log(counts);
if (errors.length > 0) {
  console.log('\npage errors:');
  for (const e of errors.slice(0, 5)) console.log(`  ${e}`);
}

await browser.close();
