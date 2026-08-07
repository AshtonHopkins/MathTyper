import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * End-to-end coverage of the promises the product makes to a user:
 * typing produces LaTeX, the mathematics renders, half-finished input does not
 * break anything, and an ambiguity is offered rather than assumed.
 *
 * These run against the production build. The unit suite already proves the
 * compiler is correct; what only a browser can prove is that the compiler is
 * actually wired to the screen.
 */

const EDITOR = '.cm-content';
const LATEX = '.mt-latex';
const SHEET = '.mt-sheet';

/**
 * Each test starts from a clean slate, but only once.
 *
 * `addInitScript` runs on *every* navigation, including `page.reload()`. A
 * naive `localStorage.clear()` there would wipe the state during the very
 * reload that the persistence tests are checking, and they would fail against a
 * perfectly working app. The sessionStorage sentinel survives reloads within
 * the tab, so the clear happens on first load and never again.
 */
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

async function typeExpression(page: Page, text: string): Promise<void> {
  await page.locator(EDITOR).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.locator(EDITOR).pressSequentially(text, { delay: 4 });
}

test('renders the reference expression as LaTeX and as mathematics', async ({ page }) => {
  await typeExpression(page, 'integral from zero to infinity of x squared e to the minus x dx');

  await expect(page.locator(LATEX)).toHaveText('\\int_0^\\infty x^2 e^{-x}\\,dx');

  // KaTeX renders the integral sign into the sheet as real typeset output.
  const sheet = page.locator(SHEET);
  await expect(sheet.locator('.katex')).toBeVisible();
  await expect(sheet.locator('.katex-display')).toContainText('∫');
});

test('updates live while typing, without a submit step', async ({ page }) => {
  await typeExpression(page, 'x squared');
  await expect(page.locator(LATEX)).toHaveText('x^2');

  await page.locator(EDITOR).pressSequentially(' plus y cubed', { delay: 4 });
  await expect(page.locator(LATEX)).toHaveText('x^2 + y^3');
});

test('recovers from incomplete input instead of breaking', async ({ page }) => {
  await typeExpression(page, 'integral from');

  // A placeholder box, not an empty pane or an error.
  await expect(page.locator(LATEX)).toContainText('\\square');
  await expect(page.locator(SHEET).locator('.katex')).toBeVisible();
  await expect(page.locator('.mt-statusbar')).toContainText('incomplete');
});

test('never leaves the preview blank while an expression is being typed', async ({ page }) => {
  const full = 'sum from i equals 1 to n of i squared';
  await page.locator(EDITOR).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');

  for (const char of full) {
    await page.keyboard.type(char);
    // Every intermediate state must still render something.
    await expect(page.locator(SHEET).locator('.katex')).toBeVisible();
  }

  await expect(page.locator(LATEX)).toHaveText('\\sum_{i = 1}^n i^2');
});

test('offers both readings of an ambiguous expression and records the choice', async ({ page }) => {
  await typeExpression(page, 'sin x squared');

  // The default is the conventional reading, sin(x²).
  await expect(page.locator(LATEX)).toHaveText('\\sin x^2');

  const panel = page.locator('.mt-amb');
  await expect(panel).toBeVisible();
  await expect(page.locator('.mt-statusbar')).toContainText('interpretation');

  // Each option previews as rendered mathematics rather than as prose.
  const choices = panel.locator('.mt-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.first().locator('.katex')).toBeVisible();

  await choices.nth(1).click();
  await expect(page.locator(LATEX)).toHaveText('\\left(\\sin x\\right)^2');

  // The choice survives a reload — and generalises. Retyping rather than
  // relying on the document autosave keeps this a test of the *resolution*
  // store, not of debounced persistence (which has its own test below).
  await page.reload();
  await typeExpression(page, 'sin x squared');
  await expect(page.locator(LATEX)).toHaveText('\\left(\\sin x\\right)^2');

  // Keyed by pattern, not by literal text: a different variable is already
  // settled, without asking again.
  await typeExpression(page, 'sin y squared');
  await expect(page.locator(LATEX)).toHaveText('\\left(\\sin y\\right)^2');
});

test('highlights recognised vocabulary from the parser token stream', async ({ page }) => {
  await typeExpression(page, 'integral of sin x dx');

  await expect(page.locator('.mt-tok-keyword').first()).toBeVisible();
  await expect(page.locator('.mt-tok-function').first()).toHaveText('sin');
});

test('completes multi-word phrases', async ({ page }) => {
  await page.locator(EDITOR).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.type('with resp');

  const popup = page.locator('.cm-tooltip-autocomplete');
  await expect(popup).toBeVisible();
  await expect(popup).toContainText('with respect to');
});

test('keeps the document across a reload', async ({ page }) => {
  await typeExpression(page, 'alpha plus beta');
  await expect(page.locator(LATEX)).toHaveText('\\alpha + \\beta');

  // Autosave is debounced; wait for it rather than racing it.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator(LATEX)).toHaveText('\\alpha + \\beta');
});

test('switches theme and remembers it', async ({ page }) => {
  const html = page.locator('html');
  const before = await html.getAttribute('data-theme');

  await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click();
  await expect(html).not.toHaveAttribute('data-theme', before ?? 'dark');

  const after = await html.getAttribute('data-theme');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', after ?? 'light');
});

test('loads an example from the Try row', async ({ page }) => {
  await page.getByRole('button', { name: 'Quadratic formula' }).click();
  await expect(page.locator(LATEX)).toContainText('\\sqrt');
  await expect(page.locator(SHEET).locator('.katex')).toBeVisible();
});

test('reports its own compile time', async ({ page }) => {
  await typeExpression(page, 'x plus 1');
  await expect(page.locator('.mt-statusbar')).toContainText('ms');
  await expect(page.locator('.mt-statusbar')).toContainText('parsed');
});
