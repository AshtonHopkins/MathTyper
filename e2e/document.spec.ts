import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Document mode, end to end.
 *
 * The unit suite proves the classifier and the block model are correct. What
 * only a browser can prove is that a document typed into the real editor comes
 * out as a document — headings as headings, sentences as sentences, and
 * mathematics as mathematics, all on one page.
 */

const EDITOR = '.cm-content';
const SHEET = '.mt-sheet';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('mt-e2e-initialised')) {
      localStorage.clear();
      sessionStorage.setItem('mt-e2e-initialised', '1');
    }
  });
  await page.goto('/');
  await expect(page.locator(EDITOR)).toBeVisible();
});

async function typeDocument(page: Page, lines: readonly string[]): Promise<void> {
  await page.locator(EDITOR).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  // Typed rather than pasted so the editor sees the same keystroke stream a
  // user would produce, including every intermediate classification.
  await page.locator(EDITOR).pressSequentially(lines.join('\n'), { delay: 2 });
}

test('renders a mixed document of headings, prose and mathematics', async ({ page }) => {
  await typeDocument(page, [
    '# Convergence',
    '',
    'Let f be a continuous function',
    '',
    'integral from 0 to 1 of f dx',
  ]);

  const sheet = page.locator(SHEET);
  await expect(sheet.locator('.mt-doc-h1')).toHaveText('Convergence');
  await expect(sheet.locator('.mt-doc-prose')).toContainText('Let f be a continuous function');
  await expect(sheet.locator('.mt-doc-math .katex')).toBeVisible();
  await expect(sheet.locator('.mt-doc-math')).toContainText('∫');
});

test('keeps prose out of the LaTeX output', async ({ page }) => {
  await typeDocument(page, ['Let f be a continuous function', 'x squared']);

  // Only the mathematics contributes. Prose parses into a product of variables,
  // and emitting that would fill the output with nonsense.
  await expect(page.locator('.mt-latex')).toHaveText('x^2');
});

test('counts what the classifier decided', async ({ page }) => {
  await typeDocument(page, ['# Notes', '', 'We now prove the theorem', '', 'x squared']);
  await expect(page.locator('.mt-pane--output')).toContainText('1 heading');
  await expect(page.locator('.mt-pane--output')).toContainText('1 equation');
  await expect(page.locator('.mt-pane--output')).toContainText('1 paragraph');
});

test('lets the user overrule the classifier, and remembers it', async ({ page }) => {
  await typeDocument(page, ['x squared plus 1']);
  await expect(page.locator('.mt-doc-math')).toBeVisible();

  // The control is revealed on hover, so the interaction has to mirror that.
  await page.locator('.mt-doc-math').hover();
  await page.getByRole('button', { name: 'Treat this line as prose' }).click();
  await expect(page.locator('.mt-doc-prose')).toBeVisible();
  await expect(page.locator('.mt-doc-math')).toHaveCount(0);

  // The choice is keyed by pattern and persisted, so it survives a reload and
  // applies to a different variable.
  await page.waitForTimeout(700);
  await page.reload();
  await typeDocument(page, ['y squared plus 1']);
  await expect(page.locator('.mt-doc-prose')).toBeVisible();
});

test('lets the user take back a choice they made by mistake', async ({ page }) => {
  await typeDocument(page, ['x squared plus 1']);
  await page.locator('.mt-doc-math').hover();
  await page.getByRole('button', { name: 'Treat this line as prose' }).click();
  await expect(page.locator('.mt-doc-prose')).toBeVisible();

  // The panel appears only once there is something in it, and starts collapsed
  // because it is for repair rather than routine use.
  const disclosure = page.getByRole('button', { name: /Your choices/ });
  await expect(disclosure).toBeVisible();
  await disclosure.click();

  await page.getByRole('button', { name: /^Forget the choice for/ }).click();

  // Back to mathematics, and the panel is gone because nothing is recorded.
  await expect(page.locator('.mt-doc-math')).toBeVisible();
  await expect(disclosure).toHaveCount(0);
});

test('honours explicit markers', async ({ page }) => {
  await typeDocument(page, ['> x squared plus 1']);
  await expect(page.locator('.mt-doc-prose')).toBeVisible();

  await typeDocument(page, ['$ We now prove the theorem']);
  await expect(page.locator('.mt-doc-math')).toBeVisible();
});

test('typesets mathematics inline within a sentence', async ({ page }) => {
  await typeDocument(page, ['> Let $x sub 1$ be the first term']);
  await expect(page.locator('.mt-doc-inline .katex')).toBeVisible();
});

test('never blanks the page while a document is being typed', async ({ page }) => {
  await page.locator(EDITOR).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');

  // Typing `integral` passes through `int`, `integ`, `integr` — none of which
  // the lexicon knows. The classifier must not flip to prose partway through.
  for (const char of 'integral from 0 to 1 of x squared dx') {
    await page.keyboard.type(char);
    await expect(page.locator(SHEET)).not.toContainText('Start typing');
  }
  await expect(page.locator('.mt-doc-math .katex')).toBeVisible();
});
