import { describe, expect, it } from 'vitest';
import { compile } from '../src/core/pipeline/compile.ts';
import { needsRepair, needsRepairWhenSettled, unknownVocabulary } from '../src/ai/index.ts';
import { HeuristicProvider } from '../src/ai/heuristic.ts';
import { EVAL_CASES, PROSE_CASES } from './eval/cases.ts';
import { CORPUS } from './corpus.ts';

/**
 * Guards on the measuring instrument itself.
 *
 * The evaluation set decides whether every later claim about interpretation is
 * true, so its own integrity needs defending. These assert properties of the set
 * rather than the score — the score is expected to move, the properties are not.
 */

describe('every gold target is reachable', () => {
  /**
   * An unreachable gold target scores every repair as a failure forever, and the
   * resulting number looks like a model problem rather than an authoring
   * mistake. This is the check that stops a typo in this file being mistaken for
   * a research finding.
   */
  it('compiles without errors or holes', () => {
    const broken = EVAL_CASES.filter((testCase) => {
      const result = compile(testCase.gold);
      return result.partial || result.diagnostics.some((d) => d.severity === 'error');
    });
    expect(broken.map((b) => b.gold)).toEqual([]);
  });

  it('uses only vocabulary the language actually has', () => {
    const usingUnknownWords = EVAL_CASES.filter((testCase) =>
      compile(testCase.gold).diagnostics.some((d) => d.code === 'shattered-word'),
    );
    expect(usingUnknownWords.map((b) => b.gold)).toEqual([]);
  });
});

describe('cases graduate rather than disappear', () => {
  /**
   * Every case here failed when it was authored. Some no longer do, because the
   * compiler learned the vocabulary — `antiderivative of f` is a lexicon entry
   * now, not a repair.
   *
   * Those stay in the set. Removing them would shrink the denominator and make
   * the headline percentage incomparable between phases, which is worse than
   * useless in a measurement whose whole job is tracking progress. The harness
   * counts them as `compiles` instead of `repaired`, and both are wins.
   *
   * What must hold is that a graduated case is *pinned somewhere* — otherwise
   * the compiler could quietly lose the vocabulary again and the eval set would
   * simply start reporting it as a repair failure, which reads as a model
   * problem rather than a regression.
   */
  it('pins every graduated case in the corpus', () => {
    const corpusInputs = new Set(CORPUS.map((entry) => entry.input.toLowerCase()));
    const unpinned = EVAL_CASES.filter(
      (testCase) =>
        compile(testCase.input).latex === compile(testCase.gold).latex &&
        !corpusInputs.has(testCase.input.toLowerCase()),
    );
    expect(unpinned.map((c) => c.input)).toEqual([]);
  });

  it('never lists an input identical to its gold', () => {
    expect(EVAL_CASES.filter((c) => c.input === c.gold).map((c) => c.input)).toEqual([]);
  });

  it('contains no duplicate inputs', () => {
    const seen = new Set<string>();
    const duplicates = EVAL_CASES.filter((c) => !seen.add(c.input));
    expect(duplicates.map((c) => c.input)).toEqual([]);
  });
});

describe('the no-op property', () => {
  /**
   * The single most important guarantee in the repair layer: input that already
   * works must never attract a suggestion. False positives are what teach users
   * to ignore the panel, and an ignored panel is worse than no panel.
   */
  it('offers nothing on input the compiler already handles', () => {
    const falseAlarms = CORPUS.filter((entry) => {
      const { diagnostics, partial } = compile(entry.input);
      // The settled question, because that is the one the shipped editor asks
      // once the debounce has elapsed. Guarding the stricter variant would let
      // a regression through in the path users actually hit.
      return needsRepairWhenSettled(diagnostics, unknownVocabulary(entry.input), partial);
    });
    expect(falseAlarms.map((e) => e.input)).toEqual([]);
  });
});

describe('the settled gate', () => {
  /**
   * A partial parse is the normal state of a line mid-keystroke, so the strict
   * gate ignores it. After the debounce it is the most informative signal there
   * is: a dropped `from` or `of` leaves input that is lexically perfect and
   * structurally wrong, so no vocabulary signal exists and only the hole in the
   * tree remains. Including it took the gated count from 32 to 22.
   */
  it('asks for help with an incomplete expression once typing stops', () => {
    const { diagnostics, partial } = compile('integral from');
    const unknown = unknownVocabulary('integral from');
    expect(needsRepair(diagnostics, unknown)).toBe(false);
    expect(needsRepairWhenSettled(diagnostics, unknown, partial)).toBe(true);
  });

  it('still says nothing about a complete expression', () => {
    const { diagnostics, partial } = compile('integral from 0 to 1 of x squared dx');
    const unknown = unknownVocabulary('integral from 0 to 1 of x squared dx');
    expect(needsRepairWhenSettled(diagnostics, unknown, partial)).toBe(false);
  });
});

describe('prose reaches the repair layer', () => {
  /**
   * Prose compiles perfectly today — into a product of single-letter variables.
   * Document mode therefore cannot classify by "did it compile", and every prose
   * line must at least raise a signal, or paragraphs would silently become
   * mathematics.
   */
  it('flags English sentences as needing attention', () => {
    const missed = PROSE_CASES.filter((text) => {
      const { diagnostics } = compile(text);
      return !needsRepair(diagnostics, unknownVocabulary(text));
    });
    expect(missed).toEqual([]);
  });
});

describe('the heuristic baseline', () => {
  /**
   * Measured 2026-08-08: 24 of 122, with 32 cases never reaching the provider
   * because the gate stayed shut. Asserted as a floor rather than an equality —
   * this number should only ever go up, and a drop means something regressed in
   * the matcher or the gate.
   */
  const BASELINE_FLOOR = 24;

  it('repairs at least as many cases as it did when last measured', async () => {
    const provider = new HeuristicProvider();
    let repaired = 0;

    for (const testCase of EVAL_CASES) {
      const { diagnostics } = compile(testCase.input);
      const unknown = unknownVocabulary(testCase.input);
      if (!needsRepair(diagnostics, unknown)) continue;

      const suggestions = await provider.repair(
        { source: testCase.input, diagnostics, unknownWords: unknown },
        new AbortController().signal,
      );
      const want = compile(testCase.gold).latex;
      if (suggestions[0] !== undefined && compile(suggestions[0].replacement).latex === want) {
        repaired++;
      }
    }

    expect(repaired).toBeGreaterThanOrEqual(BASELINE_FLOOR);
  });

  /** Typos are the heuristic's job and it is good at them. Everything else is not. */
  it('is strong on typos and weak everywhere else', async () => {
    const provider = new HeuristicProvider();
    const rateFor = async (category: string): Promise<number> => {
      const group = EVAL_CASES.filter((c) => c.category === category);
      let hit = 0;
      for (const testCase of group) {
        const { diagnostics } = compile(testCase.input);
        const unknown = unknownVocabulary(testCase.input);
        if (!needsRepair(diagnostics, unknown)) continue;
        const suggestions = await provider.repair(
          { source: testCase.input, diagnostics, unknownWords: unknown },
          new AbortController().signal,
        );
        const want = compile(testCase.gold).latex;
        if (suggestions[0] !== undefined && compile(suggestions[0].replacement).latex === want) hit++;
      }
      return hit / group.length;
    };

    expect(await rateFor('typo')).toBeGreaterThan(0.7);
    // Edit distance cannot reorder words, so these are structurally out of reach.
    expect(await rateFor('reordering')).toBe(0);
    expect(await rateFor('phrasing')).toBe(0);
  });
});
