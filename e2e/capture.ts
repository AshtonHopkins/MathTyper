import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

/**
 * Captures the README screenshots from the real application.
 *
 * Run against a server you have already started:
 *   npm run preview -- --port 4173
 *   npx tsx e2e/capture.ts
 *
 * Screenshots are generated rather than hand-taken so they cannot drift from
 * what the app currently looks like — a stale screenshot in a README is a
 * quietly broken promise.
 */
const BASE = process.env.CAPTURE_URL ?? 'http://localhost:4173';
const OUT = fileURLToPath(new URL('../docs/images/', import.meta.url));

const SHOTS = [
  {
    name: 'editor-dark',
    theme: 'dark',
    source: 'integral from zero to infinity of x squared e to the minus x dx',
  },
  {
    name: 'editor-light',
    theme: 'light',
    source: 'x equals fraction minus b plus or minus square root of (b squared minus 4 a c) over 2 a',
  },
  {
    name: 'ambiguity',
    theme: 'dark',
    source: 'sin x squared',
  },
  {
    name: 'recovery',
    theme: 'dark',
    source: 'integral from',
  },
  {
    name: 'matrix',
    theme: 'dark',
    source: 'matrix [1, 2; 3, 4] times vector [x, y]',
  },
  {
    name: 'suggestions',
    theme: 'dark',
    source: 'intergal from zerro to infinnity of x squarred dx',
  },
  {
    name: 'multiline',
    theme: 'light',
    source: [
      'e to the i pi plus 1 equals 0',
      'sum from i equals 1 to n of i equals fraction n times (n plus 1) over 2',
      'for all epsilon > 0 there exists delta > 0',
    ].join('\n'),
  },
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

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch();

  for (const shot of SHOTS) {
    // A fresh context per shot. `addInitScript` accumulates on a reused page,
    // so successive shots would stack seed scripts on top of each other.
    const context = await browser.newContext({
      viewport: { width: 1440, height: 860 },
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
    await page.goto(BASE, { waitUntil: 'load' });
    await page.waitForSelector('.mt-sheet .katex', { timeout: 15_000 });
    // Long enough for webfonts to settle *and* for the suggestion debounce
    // (600 ms) to elapse, so a capture never shows a half-populated panel.
    await page.waitForTimeout(1400);
    await page.screenshot({ path: `${OUT}${shot.name}.png` });
    console.log(`captured ${shot.name}.png`);
    await context.close();
  }

  await browser.close();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
