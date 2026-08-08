import { describe, expect, it } from 'vitest';
import { scan } from '../src/core/tokenizer/scanner.ts';
import { normalize } from '../src/core/normalizer/normalize.ts';
import { checkVocabulary, shatteredWords } from '../src/core/validator/lexical.ts';
import { compile } from '../src/core/pipeline/compile.ts';
import { needsRepair, unknownVocabulary } from '../src/ai/index.ts';
import { CORPUS } from './corpus.ts';

const shattered = (source: string) => shatteredWords(normalize(scan(source)));

describe('shattered word detection', () => {
  /**
   * The failure this exists to prevent.
   *
   * The normalizer splits unrecognised words into one identifier per letter, so
   * `eigenvector` becomes a product of eleven variables. That parses, validates
   * and renders — it is simply not what anyone meant, and before this check
   * nothing downstream could tell.
   *
   * The example used to be `antiderivative`, until that became a lexicon entry.
   * Any word here has to be one the language genuinely does not know, and the
   * language keeps learning — so this test is picked to be *about* the mechanism
   * rather than about any particular word.
   */
  it('detects a word read as a product of variables', () => {
    const [word] = shattered('eigenvector of A');
    expect(word).toBeDefined();
    expect(word!.text).toBe('eigenvector');
    expect(word!.confident).toBe(true);
  });

  it('reports the span of the original word', () => {
    const source = 'the reciprocal of x';
    const [word] = shattered(source);
    expect(source.slice(word!.span.start, word!.span.end)).toBe('reciprocal');
  });

  /**
   * Span contiguity is the entire discriminator. `xyz` yields touching spans
   * because it was one written word; `x y z` leaves gaps because it was three.
   * Without this the check could not tell a misreading from ordinary algebra.
   */
  it('distinguishes a written word from letters typed apart', () => {
    expect(shattered('xyz')).toHaveLength(1);
    expect(shattered('x y z')).toHaveLength(0);
  });

  it('leaves short products alone', () => {
    for (const source of ['xy', 'ab', 'dx', 'x', 'xy plus ab']) {
      expect(shattered(source), source).toEqual([]);
    }
  });
});

describe('confidence', () => {
  /**
   * `lexicon-match.ts` documents `abc` as a product of three variables, and
   * `ai.test.ts` guards it. Three letters is the genuinely ambiguous length, so
   * it is resolved by asking whether the letters spell something the language
   * already knows rather than by length alone.
   */
  it('does not claim a three-letter product is a word', () => {
    const [word] = shattered('abc');
    expect(word?.text).toBe('abc');
    expect(word?.confident).toBe(false);
  });

  it('is confident about a three-letter word the lexicon knows', () => {
    // `all` exists in the language only inside `for all`, so standing alone it
    // shatters while still looking like known vocabulary to a dictionary check.
    const [word] = shattered('x all squared');
    expect(word?.text).toBe('all');
    expect(word?.confident).toBe(true);
  });

  it('is confident about anything four letters or longer', () => {
    for (const source of ['square', 'first', 'sequence', 'reciprocal']) {
      expect(shattered(source)[0]?.confident, source).toBe(true);
    }
  });
});

describe('diagnostics', () => {
  it('warns for long runs and hints for short ones', () => {
    const loud = checkVocabulary(normalize(scan('eigenvector')));
    expect(loud[0]?.severity).toBe('warning');
    expect(loud[0]?.code).toBe('shattered-word');

    const quiet = checkVocabulary(normalize(scan('abc')));
    expect(quiet[0]?.severity).toBe('info');
  });

  it('explains what the compiler actually did', () => {
    const [d] = checkVocabulary(normalize(scan('square of x')));
    expect(d?.message).toContain('s · q · u · a · r · e');
  });

  /**
   * No `fix` is attached on purpose: reporting belongs to the compiler and
   * proposing a replacement belongs to the repair layer, which has the
   * edit-distance matcher. Keeping them apart lets either change alone.
   */
  it('proposes no fix of its own', () => {
    expect(checkVocabulary(normalize(scan('eigenvector')))[0]?.fix).toBeUndefined();
  });
});

describe('the golden corpus stays silent', () => {
  /**
   * The strongest guarantee here. Every one of these inputs already produces
   * correct LaTeX, so any shattered-word diagnostic on one of them is a false
   * positive — and false positives in the suggestion panel are what teach users
   * to ignore it.
   */
  it('reports nothing on input that already compiles correctly', () => {
    const offenders = CORPUS.filter(
      (entry) => compile(entry.input).diagnostics.some((d) => d.code === 'shattered-word'),
    );
    expect(offenders.map((o) => o.input)).toEqual([]);
  });

  it('still produces the exact expected LaTeX for every entry', () => {
    for (const entry of CORPUS) {
      expect(compile(entry.input).latex, entry.input).toBe(entry.latex);
    }
  });
});

describe('the repair gate', () => {
  /**
   * Measured before this check existed: of sixteen realistically misread
   * inputs, eleven produced no diagnostic at all, so `needsRepair` stayed false
   * and the repair layer was never consulted. No amount of suggestion quality
   * helps when nothing asks the question.
   */
  it('fires on input that was silently misread', () => {
    for (const source of [
      'the square of x',
      'eigenvector of A',
      'the reciprocal of x',
      'x to the second power',
      'the sum of the first n integers',
    ]) {
      const { diagnostics } = compile(source);
      expect(needsRepair(diagnostics, unknownVocabulary(source)), source).toBe(true);
    }
  });

  it('stays quiet on correct input', () => {
    for (const source of [
      'x squared',
      'integral from 0 to 1 of x squared dx',
      'f composed with g',
      'the absolute value of x minus 1',
      'sqrt of x',
      'x sub i plus one',
    ]) {
      const { diagnostics } = compile(source);
      expect(needsRepair(diagnostics, unknownVocabulary(source)), source).toBe(false);
    }
  });

  it('surfaces the shattered word for the repair layer to work on', () => {
    expect(unknownVocabulary('the reciprocal of x')).toContain('reciprocal');
    expect(unknownVocabulary('abc')).toEqual([]);
  });
});
