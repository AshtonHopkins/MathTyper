/**
 * Does every evaluation case actually fail?
 *
 * An input that already compiles to the gold reading is not a failure — it is a
 * corpus entry that wandered into the wrong file. Left in, it inflates the
 * baseline and makes every later model look worse than it is, because no repair
 * is possible or needed.
 *
 * Usage: npx tsx tools/eval/selfcheck.ts
 */

import { compile } from '../../src/core/pipeline/compile.ts';
import { EVAL_CASES } from '../../tests/eval/cases.ts';

const alreadyCorrect: Array<{ input: string; gold: string; latex: string }> = [];
const identical: string[] = [];

for (const testCase of EVAL_CASES) {
  if (testCase.input === testCase.gold) identical.push(testCase.input);

  const got = compile(testCase.input).latex;
  const want = compile(testCase.gold).latex;
  if (got === want) alreadyCorrect.push({ input: testCase.input, gold: testCase.gold, latex: got });
}

if (identical.length > 0) {
  console.log(`\x1b[31m${identical.length} cases where input === gold\x1b[0m`);
  for (const input of identical) console.log(`  ${input}`);
  console.log();
}

if (alreadyCorrect.length > 0) {
  console.log(`\x1b[31m${alreadyCorrect.length} cases that already produce the gold reading\x1b[0m\n`);
  for (const entry of alreadyCorrect) {
    console.log(`  typed : ${entry.input}`);
    console.log(`  gold  : ${entry.gold}`);
    console.log(`  both  : ${entry.latex}\n`);
  }
} else {
  console.log('\x1b[32mevery case genuinely fails today\x1b[0m');
}

console.log(`${'═'.repeat(70)}`);
console.log(`genuine failures: ${EVAL_CASES.length - alreadyCorrect.length} / ${EVAL_CASES.length}`);
