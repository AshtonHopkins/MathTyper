import { describe, expect, it } from 'vitest';
import { compile } from '../src/core/pipeline/compile.ts';
import { HeuristicProvider } from '../src/ai/heuristic.ts';
import { needsRepair, unknownVocabulary } from '../src/ai/index.ts';

const provider = new HeuristicProvider();
const never = new AbortController().signal;

async function suggestFor(source: string) {
  const { diagnostics } = compile(source);
  return provider.repair({ source, diagnostics, unknownWords: unknownVocabulary(source) }, never);
}

describe('unknown vocabulary detection', () => {
  it('finds misspelled keywords', () => {
    expect(unknownVocabulary('intergal from 0 to 1 of x dx')).toContain('intergal');
  });

  /**
   * The rule that keeps this from crying wolf. Short words are variables and
   * multi-letter words legitimately split into products, so neither is a gap —
   * flagging them would fire the panel on ordinary algebra.
   */
  it('does not flag ordinary mathematics', () => {
    expect(unknownVocabulary('x squared plus y squared')).toEqual([]);
    expect(unknownVocabulary('abc')).toEqual([]);
    expect(unknownVocabulary('sin x cos y')).toEqual([]);
    expect(unknownVocabulary('alpha plus beta')).toEqual([]);
    expect(unknownVocabulary('dx dt du')).toEqual([]);
  });

  it('accepts every phrasing the lexicon defines', () => {
    for (const source of [
      'integral from zero to infinity of x squared dx',
      'partial derivative of f with respect to x',
      'there exists a unique x such that x > 0',
      'probability of A given B',
      'limit as n approaches infinity',
    ]) {
      expect(unknownVocabulary(source), source).toEqual([]);
    }
  });
});

describe('when repair is offered', () => {
  it('stays silent for a valid expression', () => {
    const source = 'x squared plus 1';
    expect(needsRepair(compile(source).diagnostics, unknownVocabulary(source))).toBe(false);
  });

  /**
   * The most important case: a half-typed line is the normal state of an
   * editor, not a failure. Offering help on every keystroke would train the
   * user to ignore the panel entirely.
   */
  it('stays silent while an expression is merely unfinished', () => {
    for (const partial of ['integral from', 'sum from i equals 1 to', 'limit as x']) {
      const diagnostics = compile(partial).diagnostics;
      expect(needsRepair(diagnostics, unknownVocabulary(partial)), partial).toBe(false);
    }
  });

  it('offers help for unknown vocabulary', () => {
    const source = 'intergal from 0 to 1 of x dx';
    expect(needsRepair(compile(source).diagnostics, unknownVocabulary(source))).toBe(true);
  });
});

describe('offline repair suggestions', () => {
  it('corrects a misspelled keyword', async () => {
    const suggestions = await suggestFor('intergal from 0 to 1 of x dx');
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0]?.replacement).toContain('integral');
  });

  it('corrects a misspelled function name', async () => {
    const suggestions = await suggestFor('sqaure root of x');
    expect(suggestions.some((s) => s.replacement.includes('square'))).toBe(true);
  });

  /**
   * The contract that makes the whole AI layer safe: a suggestion is rewritten
   * *input*, so it goes back through the same compiler. If a provider could
   * return LaTeX, it would be producing output the parser never saw.
   */
  it('only ever suggests natural language, never LaTeX', async () => {
    for (const source of ['intergal of x dx', 'sqaure root of x', 'summ from 1 to n']) {
      for (const suggestion of await suggestFor(source)) {
        expect(suggestion.replacement, suggestion.replacement).not.toContain('\\');
        expect(suggestion.replacement).not.toContain('$');
      }
    }
  });

  it('produces suggestions that actually compile better than the original', async () => {
    const source = 'intergal from 0 to 1 of x dx';
    const suggestions = await suggestFor(source);
    const best = suggestions[0];
    expect(best).toBeDefined();

    const before = compile(source);
    const after = compile(best!.replacement);
    // The repair must resolve the unknown word it was offered for.
    expect(unknownVocabulary(best!.replacement).length).toBeLessThan(
      unknownVocabulary(source).length,
    );
    expect(after.latex).not.toBe(before.latex);
  });

  it('returns nothing when there is nothing wrong', async () => {
    expect(await suggestFor('x squared plus y squared')).toEqual([]);
  });

  it('never suggests the text that was already typed', async () => {
    for (const source of ['intergal of x dx', 'derivitive of f']) {
      for (const suggestion of await suggestFor(source)) {
        expect(suggestion.replacement).not.toBe(source);
      }
    }
  });

  it('stays fast enough to run between keystrokes', async () => {
    const started = performance.now();
    await suggestFor('intergal from zerro to infinnity of x squarred dx');
    // The whole point of the offline provider: no network, no waiting.
    expect(performance.now() - started).toBeLessThan(150);
  });
});
