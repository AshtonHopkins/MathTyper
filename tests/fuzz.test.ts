import { beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import katex from 'katex';
import { compile } from '../src/core/pipeline/compile.ts';
import { checkSpanNesting, flatten } from '../src/core/ast/visitor.ts';

/**
 * Fuzzing exists to defend the three parser invariants that no fixed corpus can
 * cover, because the failures come from inputs nobody would think to write:
 *
 *   1. it never throws
 *   2. it always terminates
 *   3. spans always nest
 *
 * The editor calls the compiler on every keystroke, so "the user typed
 * something strange" is not a hypothetical — it is what half-finished input
 * looks like at every intermediate character.
 */

/**
 * Seeded by default so a failure is reproducible and CI does not go red for
 * reasons nobody can re-create. Set `FUZZ_SEED=random` (or any number) to
 * explore further — worth doing after grammar changes, since new seeds are how
 * the double-superscript and `\operatorname` bugs were found in the first place.
 * fast-check prints the seed on failure either way.
 */
beforeAll(() => {
  const requested = process.env.FUZZ_SEED;
  const seed =
    requested === undefined ? 0x4d415448
    : requested === 'random' ? Date.now()
    : Number(requested);
  fc.configureGlobal({ seed, verbose: 1 });
});

/** Vocabulary weighted toward the tokens most likely to break the grammar. */
const FRAGMENTS = [
  'integral', 'sum', 'product', 'limit', 'from', 'to', 'of', 'as', 'approaches',
  'derivative', 'partial derivative', 'with respect to', 'matrix', 'vector',
  'piecewise', 'if', 'otherwise', 'such that', 'set of', 'for all', 'there exists',
  'probability of', 'given', 'square root of', 'fraction', 'over', 'choose',
  'squared', 'cubed', 'to the power of', 'sub', 'factorial', 'prime',
  'absolute value of', 'norm of', 'floor of', 'transpose', 'inverse',
  'sin', 'cos', 'log', 'base', 'ln', 'det', 'max',
  'x', 'y', 'n', 'i', 'alpha', 'beta', 'infinity', 'pi', 'dx', 'dt',
  '0', '1', '2', '3.5', '100',
  '+', '-', '*', '/', '^', '_', '=', '<', '>', '<=', '!', '|', '||',
  '(', ')', '[', ']', '{', '}', ',', ';', ':', "'",
  'and', 'or', 'not', 'implies', 'in', 'union', 'plus', 'minus', 'times',
  '\\alpha', '"quoted"', 'α', '∫', '≤', '∞',
];

const fragmentSoup = fc
  .array(fc.constantFrom(...FRAGMENTS), { minLength: 0, maxLength: 30 })
  .map((parts) => parts.join(' '));

describe('fuzz: structured token soup', () => {
  it('never throws, always terminates, and always renders', () => {
    fc.assert(
      fc.property(fragmentSoup, (source) => {
        const started = Date.now();
        const result = compile(source);
        const elapsed = Date.now() - started;

        // Termination: a runaway loop would blow past this long before the
        // guard's iteration cap would have mattered.
        expect(elapsed).toBeLessThan(1000);

        // Totality.
        expect(result.ast).toBeDefined();
        expect(typeof result.latex).toBe('string');

        // The output must be renderable, or the live preview breaks in exactly
        // the situation where the user most needs to see what they have typed.
        expect(() => katex.renderToString(result.latex, { throwOnError: true })).not.toThrow();
      }),
      { numRuns: 2000 },
    );
  });

  it('produces well-nested spans', () => {
    fc.assert(
      fc.property(fragmentSoup, (source) => {
        const { ast } = compile(source);
        expect(checkSpanNesting(ast)).toEqual([]);
      }),
      { numRuns: 1000 },
    );
  });

  it('keeps every span inside the source', () => {
    fc.assert(
      fc.property(fragmentSoup, (source) => {
        const { ast } = compile(source);
        for (const node of flatten(ast)) {
          expect(node.span.start).toBeGreaterThanOrEqual(0);
          expect(node.span.end).toBeLessThanOrEqual(source.length);
          expect(node.span.end).toBeGreaterThanOrEqual(node.span.start);
        }
      }),
      { numRuns: 1000 },
    );
  });
});

describe('fuzz: arbitrary unicode', () => {
  /**
   * Backslashes are excluded from the strict-render assertion, and the reason
   * is a deliberate boundary rather than a convenience.
   *
   * `\command` is the raw-LaTeX escape hatch: the compiler passes it through
   * untouched by design, so a user who types `\A` gets an undefined control
   * sequence — their LaTeX, their error. Everything MathTyper *generates* must
   * render, and that is what the assertion below covers. Passthrough is
   * covered separately, and the editor's renderer degrades gracefully instead
   * of crashing. See docs/LIMITATIONS.md.
   */
  it('survives text no mathematician would ever type', () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 200 }).filter((s) => !s.includes('\\')),
        (source) => {
          const result = compile(source);
          expect(typeof result.latex).toBe('string');
          expect(() => katex.renderToString(result.latex, { throwOnError: true })).not.toThrow();
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('never throws even on input containing backslashes', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (source) => {
        expect(() => compile(source)).not.toThrow();
      }),
      { numRuns: 1000 },
    );
  });

  it('passes raw LaTeX commands through verbatim', () => {
    expect(compile('\\aleph').latex).toBe('\\aleph');
    expect(compile('\\alpha plus 1').latex).toBe('\\alpha + 1');
  });
});

describe('fuzz: every prefix of a valid expression', () => {
  /**
   * The strongest single guarantee for the live editor: typing a long
   * expression means the compiler runs on every prefix of it, so every prefix
   * must behave. This catches recovery bugs that only appear mid-token.
   */
  const COMPLETE = [
    'integral from zero to infinity of x squared e to the minus x dx',
    'sum from i equals 1 to n of i squared plus 1',
    'limit as x approaches 0 of sin x over x',
    'matrix [1, 2; 3, 4]',
    'piecewise x if x > 0; -x otherwise',
    'for all epsilon > 0 there exists delta > 0',
    'partial derivative of f with respect to x',
    'probability of A given B',
    'set of all x such that x is an element of R',
  ];

  for (const full of COMPLETE) {
    it(`handles every prefix of: ${full}`, () => {
      for (let i = 0; i <= full.length; i++) {
        const prefix = full.slice(0, i);
        const result = compile(prefix);
        expect(typeof result.latex).toBe('string');
        expect(() => katex.renderToString(result.latex, { throwOnError: true })).not.toThrow();
        expect(checkSpanNesting(result.ast)).toEqual([]);
      }
    });
  }
});
