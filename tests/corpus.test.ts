import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { compile } from '../src/core/pipeline/compile.ts';
import { CORPUS, RECOVERY_INPUTS } from './corpus.ts';

describe('golden corpus', () => {
  for (const entry of CORPUS) {
    const label = entry.note ? `${entry.input}  — ${entry.note}` : entry.input;
    it(`compiles: ${label}`, () => {
      expect(compile(entry.input).latex).toBe(entry.latex);
    });
  }
});

/**
 * The single most valuable property in the suite.
 *
 * The emitter can produce a string that looks plausible in a diff but that
 * KaTeX rejects — a missing brace, a command run into its argument, an
 * environment that does not exist. Rendering every corpus entry for real is the
 * only way to know the output is *valid* LaTeX rather than merely the expected
 * characters.
 */
describe('every corpus output is valid LaTeX', () => {
  for (const entry of CORPUS) {
    it(`renders: ${entry.input}`, () => {
      expect(() => katex.renderToString(entry.latex, { throwOnError: true })).not.toThrow();
    });
  }
});

describe('incomplete input degrades gracefully', () => {
  for (const input of RECOVERY_INPUTS) {
    it(`recovers from: ${JSON.stringify(input)}`, () => {
      const result = compile(input);
      // Totality: a tree and a string always come back.
      expect(result.ast).toBeDefined();
      expect(typeof result.latex).toBe('string');
      // And whatever comes back must still render, so the live preview never
      // goes blank while the user is mid-thought.
      expect(() => katex.renderToString(result.latex, { throwOnError: true })).not.toThrow();
    });
  }
});

describe('determinism', () => {
  it('produces byte-identical output for repeated compiles', () => {
    for (const entry of CORPUS) {
      const a = compile(entry.input);
      const b = compile(entry.input);
      expect(a.latex).toBe(b.latex);
      expect(JSON.stringify(a.ast)).toBe(JSON.stringify(b.ast));
    }
  });
});
