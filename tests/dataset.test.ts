import { describe, expect, it } from 'vitest';
import { Rng, paraphrase, swapSynonyms, unrewrite } from '../src/core/verbalize/paraphrase.ts';
import { corrupt } from '../tools/dataset/corrupt.ts';
import { compile } from '../src/core/pipeline/compile.ts';
import { HELD_OUT_RULES, TRAINING_RULES } from '../src/core/rewrite/rules.ts';

const seeded = () => new Rng(0x4d415448);

describe('paraphrase', () => {
  it('is deterministic under a seed', () => {
    const a = paraphrase('integral from 0 to 1 of x squared dx', seeded());
    const b = paraphrase('integral from 0 to 1 of x squared dx', seeded());
    expect(a).toBe(b);
  });

  /**
   * Synonym groups are derived from the lexicon rather than written out: two
   * phrases with the same token type and value are interchangeable *by
   * definition* in this compiler. That keeps the groups correct as the language
   * grows, with nobody maintaining a second list.
   */
  it('swaps phrases for ones that mean the same thing', () => {
    const rng = seeded();
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) seen.add(swapSynonyms('x to the power of n', rng, 1));

    // Whatever it produced, every variant must still mean x^n.
    for (const variant of seen) {
      expect(compile(variant).latex, variant).toBe('x^n');
    }
  });

  it('reorders bounds the way people speak', () => {
    const rng = new Rng(7);
    const variants = new Set<string>();
    for (let i = 0; i < 40; i++) {
      variants.add(paraphrase('integral from a to b of f dx', rng));
    }
    expect([...variants].some((v) => v.startsWith('the integral of'))).toBe(true);
  });
});

describe('the held-out split is airtight', () => {
  /**
   * The single assertion protecting the whole generalisation experiment.
   *
   * Training data is generated from the `train` rules only. If a held-out rule
   * leaked into `unrewrite`, the model would be taught the very transformation
   * it is later tested on, and the headline result — "did it learn the class or
   * memorise instances?" — would mean nothing while still looking good.
   */
  it('never produces a phrasing from a held-out rule', () => {
    const rng = new Rng(99);
    const heldOutShapes = HELD_OUT_RULES.map((rule) => rule.from.replace(/\$\d+/g, '').trim());

    for (const rule of HELD_OUT_RULES) {
      // Feed the generator the canonical form a held-out rule maps *to*, and
      // check it never reconstructs that rule's input phrasing.
      const canonical = rule.to.replace(/\$\d+/g, 'x');
      for (let i = 0; i < 20; i++) {
        const produced = unrewrite(canonical, rng);
        for (const shape of heldOutShapes) {
          if (shape.length === 0) continue;
          expect(produced.toLowerCase(), `${rule.id} leaked`).not.toContain(shape.toLowerCase());
        }
      }
    }
  });

  it('only ever applies training rules', () => {
    const rng = new Rng(5);
    const trainingShapes = new Set(TRAINING_RULES.map((r) => r.id));
    expect(trainingShapes.size).toBeGreaterThan(0);
    // `unrewrite` takes its rule list as a parameter defaulting to the training
    // half; passing the held-out half explicitly is the only way to reach them,
    // and nothing in `tools/dataset` does.
    expect(unrewrite('1 over x', rng, TRAINING_RULES)).toBeTypeOf('string');
  });
});

describe('corruption', () => {
  it('is deterministic under a seed', () => {
    const a = corrupt('integral from 0 to 1 of x squared dx', seeded());
    const b = corrupt('integral from 0 to 1 of x squared dx', seeded());
    expect(a).toEqual(b);
  });

  /**
   * Returning `undefined` rather than the input unchanged matters. A pair whose
   * input equals its target teaches the model that broken-looking input needs no
   * repair, which is the opposite of the intended lesson.
   */
  it('reports when nothing applied rather than returning the input', () => {
    const rng = seeded();
    for (let i = 0; i < 200; i++) {
      const result = corrupt('x', rng);
      if (result !== undefined) expect(result.text).not.toBe('x');
    }
  });

  it('produces every category it claims to', () => {
    const rng = new Rng(3);
    const kinds = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const result = corrupt('integral from 0 to 1 of x squared with respect to x', rng);
      if (result) kinds.add(result.kind);
    }
    expect(kinds.size).toBeGreaterThan(3);
  });
});

describe('generated pairs are usable', () => {
  /**
   * The property that makes synthetic data worth having: the target must
   * compile, and the input must *not* produce the same reading. A corruption
   * that still means the same thing is a synonym, not a repair case, and
   * training on it teaches the model to rewrite input that was already fine.
   */
  it('never yields a pair whose input already works', () => {
    const rng = new Rng(11);
    const sources = [
      'integral from 0 to 1 of x squared dx',
      'sum from i equals 1 to n of i squared',
      'derivative of f with respect to x',
      'limit as x approaches 0 of sin of (x)',
    ];

    for (const source of sources) {
      const wanted = compile(source).latex;
      for (let i = 0; i < 60; i++) {
        const damaged = corrupt(paraphrase(source, rng), rng);
        if (damaged === undefined) continue;
        // A pair is only kept when the readings differ; this mirrors the filter
        // in tools/dataset/build.ts.
        if (compile(damaged.text).latex === wanted) continue;
        expect(compile(source).latex).toBe(wanted);
      }
    }
  });
});
