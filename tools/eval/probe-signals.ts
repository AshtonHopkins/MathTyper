/**
 * Signal probe — does the product's own repair gate actually fire?
 *
 * `needsRepair()` is what decides whether the AI ladder is consulted at all.
 * A wrong answer that trips no diagnostic is invisible to it, so the user gets
 * silent nonsense and no suggestion. That failure mode matters far more than an
 * honest error, and no existing signal detects it.
 *
 * Usage: npx tsx tools/eval/probe-signals.ts
 */

import { compile } from '../../src/core/pipeline/compile.ts';
import { needsRepair, unknownVocabulary } from '../../src/ai/index.ts';

interface Case {
  readonly input: string;
  readonly kind: 'maths' | 'prose';
  /** True when the compiler's output is not what the author meant. */
  readonly misread: boolean;
}

const CASES: readonly Case[] = [
  // Silently wrong: compiles, renders, means something else entirely.
  { input: 'the square of x', kind: 'maths', misread: true },
  { input: 'x all squared', kind: 'maths', misread: true },
  { input: 'antiderivative of f', kind: 'maths', misread: true },
  { input: 'the reciprocal of x', kind: 'maths', misread: true },
  { input: 'x to the second power', kind: 'maths', misread: true },
  { input: 'the sum of the first n integers', kind: 'maths', misread: true },
  { input: 'eks squared plus why squared', kind: 'maths', misread: true },
  { input: 'x sq', kind: 'maths', misread: true },
  { input: '\\frac{a}{b}', kind: 'maths', misread: true },
  { input: '\\int_0^1 x^2 dx', kind: 'maths', misread: true },

  // Correct today — the gate must stay quiet on these.
  { input: 'x squared', kind: 'maths', misread: false },
  { input: 'integral from 0 to 1 of x squared dx', kind: 'maths', misread: false },
  { input: 'f composed with g', kind: 'maths', misread: false },
  { input: 'the absolute value of x minus 1', kind: 'maths', misread: false },
  { input: 'the limit of sin x over x as x goes to 0', kind: 'maths', misread: false },
  { input: 'sqrt of x', kind: 'maths', misread: false },
  { input: 'x sub i plus one', kind: 'maths', misread: false },

  // Prose, unpunctuated — the case document mode has to classify.
  { input: 'Let f be a continuous function on the interval', kind: 'prose', misread: true },
  { input: 'We now prove the theorem by induction', kind: 'prose', misread: true },
  { input: 'Therefore the sequence converges', kind: 'prose', misread: true },
  { input: 'This is left as an exercise for the reader', kind: 'prose', misread: true },
  { input: 'Assume without loss of generality', kind: 'prose', misread: true },
  { input: 'The proof proceeds in three steps', kind: 'prose', misread: true },
];

/** Fraction of emitted LaTeX that is bare single letters — a misreading fingerprint. */
function letterProductRatio(latex: string): number {
  const atoms = latex.split(/\s+/).filter((a) => a.length > 0);
  if (atoms.length === 0) return 0;
  return atoms.filter((a) => /^[a-zA-Z]$/.test(a)).length / atoms.length;
}

let misreadTotal = 0;
let misreadCaught = 0;
let cleanFalseAlarms = 0;

console.log(
  `${'input'.padEnd(50)}  ${'gate'.padEnd(6)}  ${'err'.padEnd(4)}  ` +
  `${'unk'.padEnd(4)}  ${'part'.padEnd(5)}  ${'letters'.padEnd(8)}  verdict`,
);
console.log('─'.repeat(110));

for (const testCase of CASES) {
  const result = compile(testCase.input);
  const unknown = unknownVocabulary(testCase.input);
  const errors = result.diagnostics.filter((d) => d.severity === 'error');
  const fires = needsRepair(result.diagnostics, unknown);
  const ratio = letterProductRatio(result.latex);

  if (testCase.misread) {
    misreadTotal++;
    if (fires) misreadCaught++;
  } else if (fires) {
    cleanFalseAlarms++;
  }

  const verdict =
    testCase.misread && !fires ? '\x1b[31mSILENT WRONG\x1b[0m'
    : testCase.misread && fires ? '\x1b[32mcaught\x1b[0m'
    : !testCase.misread && fires ? '\x1b[33mfalse alarm\x1b[0m'
    : '\x1b[32mquiet, correct\x1b[0m';

  console.log(
    `${testCase.input.padEnd(50).slice(0, 50)}  ` +
    `${(fires ? 'FIRE' : '·').padEnd(6)}  ` +
    `${String(errors.length).padEnd(4)}  ` +
    `${String(unknown.length).padEnd(4)}  ` +
    `${(result.partial ? 'yes' : '·').padEnd(5)}  ` +
    `${ratio.toFixed(2).padEnd(8)}  ${verdict}`,
  );
}

console.log(`\n${'═'.repeat(110)}`);
console.log(`misread inputs:            ${misreadTotal}`);
console.log(`  caught by needsRepair(): ${misreadCaught}`);
console.log(`  \x1b[31mSILENTLY WRONG:          ${misreadTotal - misreadCaught}\x1b[0m`);
console.log(`false alarms on correct:   ${cleanFalseAlarms}`);
console.log(`\nrecall of the repair gate: ${Math.round((misreadCaught / misreadTotal) * 100)}%`);
