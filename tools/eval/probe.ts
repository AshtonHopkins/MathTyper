/**
 * Failure probe — what does the compiler actually reject today?
 *
 * Run before authoring the evaluation set. Writing 400 hand-made cases without
 * this would waste most of them on input that already works, and would leave the
 * baseline measuring the wrong thing.
 *
 * Usage: npx tsx tools/eval/probe.ts
 */

import { compile } from '../../src/core/pipeline/compile.ts';
import { unknownVocabulary } from '../../src/ai/index.ts';

type Verdict = 'ok' | 'partial' | 'error' | 'unknown-words' | 'wrong';

interface Probe {
  readonly input: string;
  /** What a competent user would expect. Absent when only failure/success matters. */
  readonly expect?: string;
}

const GROUPS: ReadonlyArray<{ name: string; cases: readonly Probe[] }> = [
  {
    name: 'typos (heuristic should own these)',
    cases: [
      { input: 'intergal from 0 to 1 of x squared dx' },
      { input: 'sqaure root of x' },
      { input: 'dervative of f with respect to x' },
      { input: 'x squarred' },
      { input: 'sumation from i equals 1 to n of i' },
      { input: 'limt as x approaches 0 of sin x over x' },
      { input: 'alhpa plus beta' },
      { input: 'the intergal of x squard from nought to 1' },
    ],
  },
  {
    name: 'phrasing the lexicon does not know',
    cases: [
      { input: 'the square of x', expect: 'x^2' },
      { input: 'x all squared', expect: 'x^2' },
      { input: 'antiderivative of f', expect: '\\int f' },
      { input: 'the reciprocal of x', expect: '\\frac{1}{x}' },
      { input: 'x to the second power', expect: 'x^2' },
      { input: 'the sum of the first n integers' },
      { input: 'f composed with g' },
      { input: 'the absolute value of x minus 1' },
      { input: 'take the derivative of f', expect: "f'" },
      { input: 'add 1 to x squared', expect: 'x^2 + 1' },
    ],
  },
  {
    name: 'reordering (canonical order differs)',
    cases: [
      { input: 'the integral of x squared from 0 to 1' },
      { input: 'the integral of f dx from a to b' },
      { input: 'the sum of i squared for i from 1 to n' },
      { input: 'the limit of sin x over x as x goes to 0' },
      { input: 'derivative with respect to x of x cubed' },
    ],
  },
  {
    name: 'dropped structural words',
    cases: [
      { input: 'integral 0 to 1 x squared dx' },
      { input: 'sum i equals 1 to n i squared' },
      { input: 'limit x approaches 0 sin x over x' },
      { input: 'derivative f x' },
      { input: 'integral from 0 to 1 x squared' },
    ],
  },
  {
    name: 'spoken / dictated forms',
    cases: [
      { input: 'eks squared plus why squared' },
      { input: 'sine of theta' },
      { input: 'x sub i plus one' },
      { input: 'the quantity x plus 1 all over 2' },
      { input: 'open paren x plus 1 close paren squared' },
      { input: 'e to the minus x over 2' },
    ],
  },
  {
    name: 'half-remembered LaTeX typed as input',
    cases: [
      { input: '\\int_0^1 x^2 dx' },
      { input: 'x^2 + 1' },
      { input: '\\frac{a}{b}' },
      { input: '\\sqrt{x+1}' },
      { input: '\\sum_{i=1}^n i^2' },
      { input: 'x_1 + x_2' },
    ],
  },
  {
    name: 'abbreviations',
    cases: [
      { input: 'deriv of f wrt x' },
      { input: 'int from 0 to inf of e to the minus x dx' },
      { input: 'lim as n goes to inf of 1 over n' },
      { input: 'sqrt of x' },
      { input: 'x sq' },
    ],
  },
  {
    name: 'run-together words',
    cases: [
      { input: 'xsquared plus 1' },
      { input: 'squareroot of x' },
      { input: 'sinx' },
      { input: 'dx/dy' },
    ],
  },
  {
    name: 'wrong prepositions / near-miss grammar',
    cases: [
      { input: 'derivative of f with respect of x' },
      { input: 'integral from 0 until 1 of x dx' },
      { input: 'sum for i equals 1 to n of i' },
      { input: 'limit when x approaches 0 of x' },
      { input: 'x raise to the power 2' },
    ],
  },
  {
    name: 'prose (must NOT be read as maths)',
    cases: [
      { input: 'Let f be a continuous function on the interval.' },
      { input: 'We now prove the theorem by induction.' },
      { input: 'This follows immediately from the lemma above.' },
      { input: 'Therefore the sequence converges.' },
    ],
  },
];

function verdictOf(input: string, expect?: string): { verdict: Verdict; latex: string; detail: string } {
  const result = compile(input);
  const unknown = unknownVocabulary(input);
  const errors = result.diagnostics.filter((d) => d.severity === 'error');

  if (errors.length > 0) {
    return { verdict: 'error', latex: result.latex, detail: errors[0]!.message };
  }
  if (unknown.length > 0) {
    return { verdict: 'unknown-words', latex: result.latex, detail: unknown.join(', ') };
  }
  if (result.partial) {
    return { verdict: 'partial', latex: result.latex, detail: 'incomplete tree' };
  }
  if (expect !== undefined && result.latex !== expect) {
    return { verdict: 'wrong', latex: result.latex, detail: `wanted ${expect}` };
  }
  return { verdict: 'ok', latex: result.latex, detail: '' };
}

const MARK: Record<Verdict, string> = {
  ok: '  ok  ',
  partial: 'PARTIAL',
  error: ' ERROR',
  'unknown-words': ' UNKNWN',
  wrong: ' WRONG',
};

const tally: Record<Verdict, number> = {
  ok: 0, partial: 0, error: 0, 'unknown-words': 0, wrong: 0,
};

for (const group of GROUPS) {
  console.log(`\n\x1b[1m${group.name}\x1b[0m`);
  console.log('─'.repeat(100));
  for (const probe of group.cases) {
    const { verdict, latex, detail } = verdictOf(probe.input, probe.expect);
    tally[verdict]++;
    const colour = verdict === 'ok' ? '\x1b[32m' : verdict === 'wrong' ? '\x1b[33m' : '\x1b[31m';
    const shown = latex.length > 42 ? `${latex.slice(0, 39)}...` : latex;
    console.log(
      `${colour}${MARK[verdict]}\x1b[0m  ${probe.input.padEnd(46).slice(0, 46)}  ${shown.padEnd(42)}  ${detail}`,
    );
  }
}

const total = Object.values(tally).reduce((a, b) => a + b, 0);
console.log(`\n${'═'.repeat(100)}`);
console.log(
  `total ${total}   ok ${tally.ok}   wrong ${tally.wrong}   partial ${tally.partial}   ` +
  `error ${tally.error}   unknown-words ${tally['unknown-words']}`,
);
console.log(
  `\ngenuinely failing: ${total - tally.ok} / ${total} ` +
  `(${Math.round(((total - tally.ok) / total) * 100)}%)`,
);
