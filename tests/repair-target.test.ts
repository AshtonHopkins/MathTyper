import { describe, expect, it } from 'vitest';
import { DocumentCompiler } from '../src/core/pipeline/document.ts';
import { firstRepairTarget } from '../src/ai/target.ts';

const targetFor = (source: string) =>
  firstRepairTarget(new DocumentCompiler().compile(source).blocks);

describe('choosing what to repair', () => {
  /**
   * The bug this exists to prevent, and it was visible in a screenshot before
   * it was visible in a test.
   *
   * Repair used to run over the whole document. Prose compiles like everything
   * else — into a product of single-letter variables — so its words came back as
   * unknown vocabulary and the panel offered to "fix" them: `line` → `nine`,
   * `real` → `reals`, `gives` → `given`. Every suggestion was a proposal to
   * corrupt the author's sentences, and each one looked entirely plausible.
   */
  it('never offers to repair prose', () => {
    const source = [
      '# The Gaussian integral',
      '',
      '> We evaluate the integral over the whole real line, where $a > 0$ is fixed.',
      '',
      '> Squaring and changing to polar coordinates gives the result.',
    ].join('\n');

    expect(targetFor(source)).toBeUndefined();
  });

  it('ignores headings', () => {
    expect(targetFor('# Convergence of the sequence')).toBeUndefined();
  });

  it('finds a broken expression among prose', () => {
    const source = [
      '> Let f be a continuous function',
      '',
      'intergal from 0 to 1 of x squared dx',
      '',
      '> This completes the proof',
    ].join('\n');

    const target = targetFor(source);
    expect(target).toBeDefined();
    expect(target!.source).toBe('intergal from 0 to 1 of x squared dx');
    // Line 2 of the document, which is what an accepted suggestion replaces.
    expect(target!.line).toBe(2);
    expect(target!.unknownWords).toContain('intergal');
  });

  it('says nothing about mathematics that already works', () => {
    expect(targetFor('integral from 0 to 1 of x squared dx')).toBeUndefined();
    expect(targetFor('x squared plus y squared')).toBeUndefined();
  });

  /**
   * An incomplete expression is worth helping with once typing stops, but it is
   * not a hard failure, and the difference decides whether a spinner appears.
   */
  it('distinguishes an incomplete expression from a broken one', () => {
    expect(targetFor('integral from')?.hardFailure).toBe(false);
    expect(targetFor('intergal from 0 to 1')?.hardFailure).toBe(true);
  });

  it('takes the first failing line, not the last', () => {
    const source = [
      'dervative of f with respect to x',
      '',
      'intergal from 0 to 1 of x squared dx',
    ].join('\n');
    expect(targetFor(source)?.line).toBe(0);
  });

  /**
   * A real interaction between the two layers, recorded rather than hidden.
   *
   * `dervative of f` is three words, one of them misspelled, with no operator
   * left to count — so the classifier reads it as prose, and prose is never a
   * repair candidate. The line is broken, repairable, and invisible to the
   * layer that could fix it.
   *
   * Adding a single mathematical word restores it, which is the shape of the
   * problem: the classifier needs *something* mathematical to hold on to, and a
   * short line whose only mathematical word is the misspelled one has nothing.
   * See LIMITATIONS.md; the fix is stickiness, not a better lexical score.
   */
  it('cannot see a short broken line that reads as prose', () => {
    expect(targetFor('dervative of f')).toBeUndefined();
    expect(targetFor('dervative of f with respect to x')).toBeDefined();
  });

  it('has nothing to say about an empty document', () => {
    expect(targetFor('')).toBeUndefined();
    expect(targetFor('\n\n\n')).toBeUndefined();
  });
});
