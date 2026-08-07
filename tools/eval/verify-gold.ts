/**
 * Every gold target must be reachable.
 *
 * A gold target that does not compile scores every repair as a failure forever,
 * and the resulting number looks like a model problem rather than an authoring
 * mistake. This is the check that stops that happening.
 *
 * Usage: npx tsx tools/eval/verify-gold.ts
 */

import { compile } from '../../src/core/pipeline/compile.ts';
import { EVAL_CASES } from '../../tests/eval/cases.ts';

interface Bad {
  readonly input: string;
  readonly gold: string;
  readonly reason: string;
  readonly latex: string;
}

const broken: Bad[] = [];
const clean: Array<{ gold: string; latex: string; category: string }> = [];

for (const testCase of EVAL_CASES) {
  const result = compile(testCase.gold);
  const errors = result.diagnostics.filter((d) => d.severity === 'error');
  const shattered = result.diagnostics.filter((d) => d.code === 'shattered-word');

  const reason =
    errors.length > 0 ? `error: ${errors[0]!.message}`
    : result.partial ? 'incomplete tree'
    : shattered.length > 0 ? `gold uses unknown vocabulary: ${shattered.map((d) => d.message.split('”')[0]?.slice(1)).join(', ')}`
    : '';

  if (reason) broken.push({ input: testCase.input, gold: testCase.gold, reason, latex: result.latex });
  else clean.push({ gold: testCase.gold, latex: result.latex, category: testCase.category });
}

if (broken.length > 0) {
  console.log(`\x1b[31m${broken.length} unreachable gold targets\x1b[0m\n`);
  for (const bad of broken) {
    console.log(`  input : ${bad.input}`);
    console.log(`  gold  : \x1b[31m${bad.gold}\x1b[0m`);
    console.log(`  why   : ${bad.reason}`);
    console.log(`  latex : ${bad.latex}\n`);
  }
} else {
  console.log('\x1b[32mall gold targets compile cleanly\x1b[0m');
}

console.log(`\n${'═'.repeat(96)}`);
console.log(`reachable: ${clean.length} / ${EVAL_CASES.length}\n`);

// Printed for eyeballing: a target can compile cleanly and still be wrong
// mathematics, and only reading it catches that.
if (process.argv.includes('--show')) {
  let lastCategory = '';
  for (const entry of clean) {
    if (entry.category !== lastCategory) {
      console.log(`\n\x1b[1m${entry.category}\x1b[0m`);
      lastCategory = entry.category;
    }
    console.log(`  ${entry.gold.padEnd(52).slice(0, 52)}  →  ${entry.latex}`);
  }
}
