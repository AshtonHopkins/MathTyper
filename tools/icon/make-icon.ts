/**
 * Renders the application icon.
 *
 * Playwright is already a dependency for the end-to-end suite, so the icon is
 * drawn in the same browser that renders the app rather than by adding an image
 * library for one asset. It also means the icon uses the real KaTeX font the
 * product typesets with, instead of an approximation of it.
 *
 * Usage: npx tsx tools/icon/make-icon.ts
 * Then:  npx tauri icon src-tauri/icons/source.png
 */

import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../../src-tauri/icons');
const katexFonts = path.resolve(here, '../../node_modules/katex/dist/fonts');

const SIZE = 1024;

/*
 * The integral sign, in the same Computer Modern the app typesets with, on the
 * app's own paper. Nothing else: a mark that has to survive being 32 pixels
 * wide in a taskbar cannot afford a second idea, and the glyph already says
 * both "mathematics" and "this is a document" at once.
 */
const html = `
<!doctype html>
<html>
<head>
<style>
  @font-face {
    font-family: 'KaTeX_Size2';
    src: url('file://${katexFonts.replace(/\\/g, '/')}/KaTeX_Size2-Regular.woff2') format('woff2');
  }
  @font-face {
    font-family: 'KaTeX_Main';
    src: url('file://${katexFonts.replace(/\\/g, '/')}/KaTeX_Main-Regular.woff2') format('woff2');
  }
  html, body { margin: 0; padding: 0; }
  body {
    width: ${SIZE}px;
    height: ${SIZE}px;
    display: grid;
    place-items: center;
    background: #f7f3ea;
  }
  .plate {
    width: ${SIZE}px;
    height: ${SIZE}px;
    display: grid;
    place-items: center;
    background: linear-gradient(158deg, #fdfaf3 0%, #f2ece0 100%);
    position: relative;
  }
  /* The ruled hairline the app draws across the head of its paper sheet. */
  .plate::before {
    content: '';
    position: absolute;
    inset: 120px 150px auto;
    height: 6px;
    background: #ded6c4;
    border-radius: 3px;
  }
  .plate::after {
    content: '';
    position: absolute;
    inset: auto 150px 120px;
    height: 6px;
    background: #ded6c4;
    border-radius: 3px;
  }
  .glyph {
    font-family: 'KaTeX_Size2', 'KaTeX_Main', serif;
    font-size: 640px;
    line-height: 1;
    color: #1a1714;
    transform: translateY(-8px);
  }
</style>
</head>
<body><div class="plate"><span class="glyph">∫</span></div></body>
</html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
await page.setContent(html, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);

await mkdir(outDir, { recursive: true });
const target = path.join(outDir, 'source.png');
await page.screenshot({ path: target, omitBackground: false });
await browser.close();

console.log(`wrote ${target} (${SIZE}×${SIZE})`);
console.log('now run: npx tauri icon src-tauri/icons/source.png');
