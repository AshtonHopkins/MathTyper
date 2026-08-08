/**
 * Captures only the document-mode screenshots.
 *
 * Separate from `e2e/capture.ts` because re-running all nine shots to refresh
 * two of them is slow enough to be its own obstacle, and a capture that takes
 * minutes gets skipped, which is how a README ends up showing a version of the
 * app that no longer exists.
 *
 * Usage: start `npm run preview -- --port 4173`, then run this.
 */

import { chromium } from '@playwright/test';

const BASE = process.env.CAPTURE_URL ?? 'http://localhost:4173';
const OUT = new URL('../../docs/images/', import.meta.url).pathname.replace(/^\//, '');

const SHOTS = [
  {
    name: 'document',
    theme: 'light',
    source: [
      '# The Gaussian integral',
      '',
      '> We evaluate the integral over the whole real line, where $a > 0$ is fixed.',
      '',
      'integral from minus infinity to infinity of e to the minus a x squared dx',
      '',
      '> Squaring and changing to polar coordinates gives the result.',
      '',
      'square root of (pi over a)',
    ].join('\n'),
  },
  {
    name: 'document-dark',
    theme: 'dark',
    source: [
      '# Convergence',
      '',
      '> Let f be continuous on the interval $[0, 1]$. Then the following holds.',
      '',
      'limit as n approaches infinity of sum from i equals 1 to n of f of (i over n) times 1 over n',
      '',
      '> This is the Riemann sum, and it converges to the integral below.',
      '',
      'integral from 0 to 1 of f of x dx',
    ].join('\n'),
  },
];

const browser = await chromium.launch();

for (const shot of SHOTS) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  await context.addInitScript(
    ([theme, source]) => {
      localStorage.clear();
      localStorage.setItem('mathtyper.theme', theme as string);
      localStorage.setItem('mathtyper.document', source as string);
    },
    [shot.theme, shot.source] as const,
  );

  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.mt-doc-math .katex', { timeout: 20_000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}${shot.name}.png` });
  process.stdout.write(`captured ${shot.name}.png\n`);
  await context.close();
}

await browser.close();
