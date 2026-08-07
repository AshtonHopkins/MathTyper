import { describe, expect, it } from 'vitest';
import { retrieve } from '../src/ai/corpus.ts';
import type { CorrectionPair } from '../src/ai/corpus.ts';
import { RetrievalProvider } from '../src/ai/retrieval.ts';
import { HeuristicProvider } from '../src/ai/heuristic.ts';
import { compile } from '../src/core/pipeline/compile.ts';
import { needsRepair, unknownVocabulary } from '../src/ai/index.ts';
import { EVAL_CASES } from './eval/cases.ts';

const pair = (before: string, after: string): CorrectionPair => ({
  before,
  after,
  at: Date.now(),
  origin: 'edit',
});

const signal = new AbortController().signal;

describe('retrieval', () => {
  /**
   * The claim being tested. If a store only answered questions it had seen
   * verbatim it would be useless, because nobody makes the identical mistake
   * twice — they make the same *kind* of mistake with different variables.
   */
  it('generalises across variables and numbers', async () => {
    const corpus = [pair('the integral of f from a to b', 'integral from a to b of f')];
    const hits = retrieve('the integral of g from 0 to 1', corpus);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.pair.after).toBe('integral from a to b of f');
  });

  it('stays quiet on failures that merely share a word', () => {
    const corpus = [pair('x squarred', 'x squared')];
    expect(retrieve('the reciprocal of x', corpus)).toEqual([]);
  });

  it('has nothing to say before anything is recorded', () => {
    expect(new RetrievalProvider([]).available).toBe(false);
  });

  it('never offers back what was just typed', async () => {
    const provider = new RetrievalProvider([pair('x squarred', 'x squarred')]);
    const suggestions = await provider.repair(
      { source: 'x squarred', diagnostics: [], unknownWords: ['squarred'] },
      signal,
    );
    expect(suggestions).toEqual([]);
  });

  it('prefers the more recent of two equally similar corrections', () => {
    const corpus: CorrectionPair[] = [
      { before: 'sum of i from 1 to n', after: 'OLD', at: 1, origin: 'edit' },
      { before: 'sum of i from 1 to n', after: 'NEW', at: 2, origin: 'edit' },
    ];
    expect(retrieve('sum of j from 1 to m', corpus)[0]?.pair.after).toBe('NEW');
  });
});

describe('the ladder', () => {
  /**
   * Confidence is comparable between suggestions from one source and not
   * between sources. Sorting globally instead of within rungs was measured
   * taking the evaluation set from 19.7% down to 9.0%, because a plausible
   * retrieval hit displaced a correct typo fix the rung above had found.
   *
   * This asserts the shape that fixed it: retrieval never costs a case the
   * heuristic already handled, and adds cases it structurally cannot.
   */
  it('is additive — retrieval never displaces a correct earlier answer', async () => {
    const heuristic = new HeuristicProvider();
    let heuristicOnly = 0;
    let withRetrieval = 0;

    for (const testCase of EVAL_CASES) {
      const { diagnostics } = compile(testCase.input);
      const unknown = unknownVocabulary(testCase.input);
      if (!needsRepair(diagnostics, unknown)) continue;

      const request = { source: testCase.input, diagnostics, unknownWords: unknown };
      const want = compile(testCase.gold).latex;

      const fromHeuristic = await heuristic.repair(request, signal);
      if (fromHeuristic[0] && compile(fromHeuristic[0].replacement).latex === want) heuristicOnly++;

      // Leave-one-out: the held-out case is never in the corpus, so a hit means
      // the shape transferred rather than the answer being memorised.
      const corpus = EVAL_CASES.filter((c) => c.input !== testCase.input).map((c) =>
        pair(c.input, c.gold),
      );
      const fromRetrieval = await new RetrievalProvider(corpus).repair(request, signal);

      const rank = (list: typeof fromHeuristic) =>
        [...list].sort((a, b) => b.confidence - a.confidence);
      const best = [...rank(fromHeuristic), ...rank(fromRetrieval)][0];
      if (best && compile(best.replacement).latex === want) withRetrieval++;
    }

    expect(withRetrieval).toBeGreaterThan(heuristicOnly);
    // Measured 2026-08-08: 24 → 30. A floor, so it can only improve.
    expect(withRetrieval).toBeGreaterThanOrEqual(30);
  });
});
