import { describe, expect, it } from 'vitest';
import { rewrite, splitRunTogether, splitWordsInLine } from '../src/core/rewrite/engine.ts';
import { HELD_OUT_RULES, REWRITE_RULES, TRAINING_RULES, exampleFor } from '../src/core/rewrite/rules.ts';
import { RewriteProvider } from '../src/ai/rewrite-provider.ts';
import { compile } from '../src/core/pipeline/compile.ts';
import { CORPUS } from './corpus.ts';

const signal = new AbortController().signal;
const first = (source: string) => rewrite(source)[0]?.result;

describe('slot matching', () => {
  it('moves an operand from the front to the back', () => {
    expect(first('the square of x')).toBe('x squared');
    expect(first('the factorial of n')).toBe('n factorial');
  });

  it('restructures rather than substituting', () => {
    expect(first('the reciprocal of x')).toBe('1 over x');
  });

  it('binds two slots around a literal', () => {
    expect(first('the quotient of a and b')).toBe('a over b');
    expect(first('add 1 to x squared')).toBe('x squared plus 1');
  });

  /**
   * A medial slot takes the *shortest* run that still lets the rest of the
   * pattern match. Greedy binding would let `$1` swallow the `and` and leave
   * `$2` with nothing.
   */
  it('does not let a slot swallow the literal that follows it', () => {
    expect(first('the quotient of a plus b and c')).toBe('a plus b over c');
  });

  it('leaves the rest of the line alone', () => {
    expect(first('2 times the square of x')).toBe('2 times x squared');
  });

  it('says nothing when no rule applies', () => {
    expect(rewrite('x squared plus 1')).toEqual([]);
  });

  /** More of the line matched is a more specific reading, so it ranks first. */
  it('prefers the longest match', () => {
    const results = rewrite('the second root of x');
    expect(results[0]?.result).toBe('square root of x');
  });
});

describe('run-together words', () => {
  /**
   * Neither side can be privileged. `xsquared` needs the bare variable on the
   * left and `sinx` needs it on the right, which is why the rule is "one piece
   * must be real vocabulary" rather than a rule about position.
   */
  it('splits with the variable on either side', () => {
    expect(splitRunTogether('xsquared')[0]).toBe('x squared');
    expect(splitRunTogether('sinx')[0]).toBe('sin x');
  });

  it('splits two known words', () => {
    expect(splitRunTogether('squareroot')[0]).toBe('square root');
  });

  it('recurses for three pieces', () => {
    expect(splitRunTogether('alphaplusbeta')[0]).toBe('alpha plus beta');
  });

  it('prefers fewer pieces', () => {
    // `x square d` is also technically splittable; `x squared` is the reading.
    expect(splitRunTogether('xsquared')[0]).toBe('x squared');
  });

  /**
   * The constraint that keeps this from firing on ordinary algebra. `xy` and
   * `abc` are products of variables — which is what the compiler already reads
   * them as — and no piece of them is vocabulary.
   */
  it('leaves products of variables alone', () => {
    for (const word of ['xy', 'abc', 'xyz', 'abcd', 'dx']) {
      expect(splitRunTogether(word), word).toEqual([]);
    }
  });

  it('never splits a word the language already knows', () => {
    for (const word of ['power', 'integral', 'squared', 'over']) {
      expect(splitRunTogether(word), word).toEqual([]);
    }
  });

  it('fixes every run-together word in a line at once', () => {
    expect(splitWordsInLine('cosx plus sinx')[0]).toBe('cos x plus sin x');
  });
});

describe('the rewrite rung', () => {
  const provider = new RewriteProvider();
  const repair = async (source: string) =>
    provider.repair({ source, diagnostics: compile(source).diagnostics, unknownWords: [] }, signal);

  /**
   * Every proposal is compiled before it is offered — the verification rung
   * applied one level early. A rule that fires on input it does not really fit
   * produces something that fails to parse, and the user never sees it.
   */
  it('offers only proposals that compile', async () => {
    for (const suggestion of await repair('the reciprocal of x')) {
      const result = compile(suggestion.replacement);
      expect(result.diagnostics.some((d) => d.severity === 'error')).toBe(false);
    }
  });

  /**
   * The property the whole ladder is built around: input that already works
   * must never attract a suggestion.
   */
  it('stays silent on input that already compiles', async () => {
    for (const entry of CORPUS.slice(0, 60)) {
      expect(await repair(entry.input), entry.input).toEqual([]);
    }
  });

  it('proposes the canonical form for a known phrasing', async () => {
    const suggestions = await repair('the reciprocal of x');
    expect(suggestions[0]?.replacement).toBe('1 over x');
    expect(compile(suggestions[0]!.replacement).latex).toBe('\\frac{1}{x}');
  });
});

describe('the held-out split', () => {
  /**
   * With no teacher model available, this split is the primary defence against
   * circularity. Training data is generated from the `train` rules only; the
   * held-out ones are evaluated and never seen. A model that repairs held-out
   * patterns learned the *class* of transformation; one that only repairs
   * trained patterns memorised.
   *
   * These assertions guard the experiment's validity, not its result.
   */
  it('keeps the two groups disjoint and non-empty', () => {
    expect(TRAINING_RULES.length).toBeGreaterThan(0);
    expect(HELD_OUT_RULES.length).toBeGreaterThan(0);
    expect(TRAINING_RULES.length + HELD_OUT_RULES.length).toBe(REWRITE_RULES.length);

    const trainIds = new Set(TRAINING_RULES.map((r) => r.id));
    expect(HELD_OUT_RULES.filter((r) => trainIds.has(r.id))).toEqual([]);
  });

  it('holds out enough to measure', () => {
    // Too few and the generalisation result is noise.
    expect(HELD_OUT_RULES.length / REWRITE_RULES.length).toBeGreaterThan(0.2);
  });

  it('gives every rule a unique id', () => {
    const ids = new Set(REWRITE_RULES.map((r) => r.id));
    expect(ids.size).toBe(REWRITE_RULES.length);
  });

  /**
   * A rule whose own output does not compile can never help anyone.
   *
   * Checked by applying the rule to its example rather than by compiling `to`
   * in isolation, because some rules rewrite a *fragment*: `as n gets large`
   * only means anything inside a limit, and asserting that it compiles alone
   * would be asserting something false.
   */
  it('every rule fires on its example and produces compilable output', () => {
    const broken: string[] = [];

    for (const rule of REWRITE_RULES) {
      const example = exampleFor(rule);
      const [match] = rewrite(example, [rule]);
      if (match === undefined) {
        broken.push(`${rule.id}: did not fire on “${example}”`);
        continue;
      }
      const result = compile(match.result);
      if (result.diagnostics.some((d) => d.severity === 'error')) {
        broken.push(`${rule.id}: “${match.result}” does not compile`);
      }
    }

    expect(broken).toEqual([]);
  });
});
