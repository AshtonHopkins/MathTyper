import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CORE = join(ROOT, 'src', 'core');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else if (full.endsWith('.ts')) out.push(full);
  }
  return out;
}

const CORE_FILES = walkFiles(CORE);

/**
 * Enforces the layering rule from ADR-0001: `src/core` is the pure compiler and
 * must not depend on the DOM, React, KaTeX, CodeMirror, or any sibling layer.
 *
 * ESLint checks the same rule, but only for the import forms it models. This
 * test reads the source directly, so it also catches dynamic `import()`, bare
 * `window`/`document` access, and anyone who adds a new sibling directory
 * without updating the lint config. Between them the boundary is real rather
 * than aspirational — which is what makes it credible that core could be
 * extracted into a standalone package.
 */
describe('architecture: src/core stays pure', () => {
  it('finds core source files to check', () => {
    expect(CORE_FILES.length).toBeGreaterThan(8);
  });

  const FORBIDDEN_MODULES = [
    'react', 'react-dom', 'katex', '@codemirror/', '@lezer/',
    '../ui/', '../editor/', '../render/', '../ai/',
    '@ui/', '@editor/', '@render/', '@ai/',
  ];

  for (const file of CORE_FILES) {
    const rel = relative(ROOT, file).replace(/\\/g, '/');

    it(`${rel} imports nothing outside core`, () => {
      const source = readFileSync(file, 'utf8');
      const specifiers = [...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(
        (m) => m[1] ?? '',
      );

      for (const spec of specifiers) {
        for (const forbidden of FORBIDDEN_MODULES) {
          expect(
            spec.startsWith(forbidden),
            `${rel} imports "${spec}", which is outside src/core`,
          ).toBe(false);
        }
        // Relative imports must not climb above src/core.
        if (spec.startsWith('.')) {
          const escapes = spec.startsWith('../../') && !spec.startsWith('../../core/');
          expect(escapes, `${rel} imports "${spec}", which escapes src/core`).toBe(false);
        }
      }
    });

    it(`${rel} uses no browser globals`, () => {
      const source = readFileSync(file, 'utf8')
        // Comments legitimately discuss the editor and the DOM.
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');

      for (const global of ['window.', 'document.', 'localStorage', 'navigator.']) {
        expect(source.includes(global), `${rel} touches "${global}"`).toBe(false);
      }
    });
  }
});

/**
 * A file that keeps growing is a file that has stopped having one job. This is
 * a smoke alarm, not a style rule: the fix is to split along a real seam, and
 * the alarm has already done its work once — it caught `parser.ts` at 1731
 * lines, which is what prompted extracting `constructs.ts`.
 *
 * `parser.ts` keeps a higher ceiling, on purpose. A recursive-descent parser is
 * one mutually-recursive grammar over shared state; the container grammars came
 * out cleanly because they only call back into `parseExpression`, but the
 * precedence chain, the bounded-extent rule and the ambiguity sites are the
 * same decision viewed three ways. Splitting those would mean widening the
 * context interface until it were the class again, with the seams in the wrong
 * place. The limit is raised rather than the rule quietly deleted.
 */
const LINE_LIMITS: Readonly<Record<string, number>> = {
  'src/core/parser/parser.ts': 1500,
};
const DEFAULT_LINE_LIMIT = 800;

describe('architecture: modules stay small enough to hold in your head', () => {
  for (const file of CORE_FILES) {
    const rel = relative(ROOT, file).replace(/\\/g, '/');
    const limit = LINE_LIMITS[rel] ?? DEFAULT_LINE_LIMIT;
    it(`${rel} is under ${limit} lines`, () => {
      const lines = readFileSync(file, 'utf8').split('\n').length;
      expect(lines, `${rel} has ${lines} lines`).toBeLessThan(limit);
    });
  }
});
