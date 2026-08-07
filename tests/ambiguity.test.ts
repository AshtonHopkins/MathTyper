import { describe, expect, it } from 'vitest';
import { compile, compileWithChoice } from '../src/core/pipeline/compile.ts';
import { ambiguitySignature } from '../src/core/ambiguity/types.ts';

const signatureOf = (source: string): string | undefined =>
  compile(source).ambiguities[0]?.signature;

describe('ambiguity detection', () => {
  it('offers both readings of a postfix exponent on a function', () => {
    const { ambiguities, latex } = compile('sin x squared');
    expect(latex).toBe('\\sin x^2');

    const record = ambiguities[0];
    expect(record).toBeDefined();
    expect(record!.kind).toBe('function-postfix');
    expect(record!.choices).toHaveLength(2);
    expect(record!.resolvedByUser).toBe(false);
  });

  it('detects the documented ambiguity classes', () => {
    const kinds = (source: string) => compile(source).ambiguities.map((a) => a.kind);
    expect(kinds('sin x squared')).toContain('function-postfix');
    expect(kinds('sin 2x')).toContain('function-juxtaposition');
    expect(kinds('a / b c')).toContain('division-juxtaposition');
    expect(kinds('sum from i equals 1 to n i squared plus 1')).toContain('bigop-extent');
    expect(kinds('square root of x plus 1')).toContain('root-extent');
  });

  it('produces no ambiguity for unambiguous input', () => {
    for (const source of ['x squared plus 1', 'sin(x) squared', 'integral of x dx']) {
      expect(compile(source).ambiguities, source).toEqual([]);
    }
  });
});

describe('recorded resolutions', () => {
  it('applies a recorded choice', () => {
    const signature = signatureOf('sin x squared');
    expect(signature).toBeDefined();

    const resolved = compileWithChoice('sin x squared', signature!, 'outer');
    expect(resolved.latex).toBe('\\left(\\sin x\\right)^2');
    expect(resolved.ambiguities[0]?.resolvedByUser).toBe(true);
  });

  it('falls back to the default when a recorded choice is not valid', () => {
    const signature = signatureOf('sin x squared')!;
    const resolutions = new Map([[signature, 'nonsense-choice-id']]);
    // A stale or corrupted stored value must not break the compile.
    expect(compile('sin x squared', { resolutions }).latex).toBe('\\sin x^2');
  });
});

/**
 * The property that makes a resolution worth storing at all.
 *
 * Keying on literal text would ask the same question again for every variable
 * the user ever writes — which is a worse experience than guessing would have
 * been. Normalising variables means one decision covers the pattern.
 */
describe('signatures generalise across variable names', () => {
  it('treats single-letter variables as interchangeable', () => {
    expect(signatureOf('sin x squared')).toBe(signatureOf('sin y squared'));
    expect(signatureOf('a / b c')).toBe(signatureOf('p / q r'));
  });

  it('treats Greek letters as variables too', () => {
    expect(signatureOf('sin theta squared')).toBe(signatureOf('sin x squared'));
  });

  it('ignores spacing and capitalisation', () => {
    expect(ambiguitySignature('function-postfix', 'sin X  squared')).toBe(
      ambiguitySignature('function-postfix', 'sin x squared'),
    );
  });

  it('still distinguishes genuinely different constructs', () => {
    expect(signatureOf('sin x squared')).not.toBe(signatureOf('cos x squared'));
    expect(signatureOf('sin x squared')).not.toBe(signatureOf('a / b c'));
  });

  /** The whole point: one decision, applied to the pattern. */
  it('applies one decision to every variable', () => {
    const signature = signatureOf('sin x squared')!;
    const resolutions = new Map([[signature, 'outer']]);

    expect(compile('sin x squared', { resolutions }).latex).toBe('\\left(\\sin x\\right)^2');
    expect(compile('sin y squared', { resolutions }).latex).toBe('\\left(\\sin y\\right)^2');
    expect(compile('sin theta squared', { resolutions }).latex).toBe(
      '\\left(\\sin \\theta\\right)^2',
    );
  });
});
