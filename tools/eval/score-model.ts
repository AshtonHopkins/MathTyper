/**
 * Scores model predictions through the real compiler.
 *
 * The Python side cannot do this. Grading a proposed repair means asking whether
 * it *compiles to the right mathematics*, and only the compiler knows — comparing
 * text against text would mark a correct repair wrong for choosing a different
 * synonym, and would mark a confident nonsense string right if it happened to
 * match. This is the same reason the ladder verifies candidates rather than
 * trusting them.
 *
 * Two things are reported that the training loss cannot see:
 *
 * **Held-out pattern accuracy.** The rewrite rules are split 30 train / 15 held
 * out, and training data was generated from the training half only. A model that
 * repairs held-out patterns learned the class of transformation; one that only
 * repairs trained patterns memorised instances. With no teacher available this
 * is the primary defence against circularity.
 *
 * **The no-op rate.** Input that already works must never attract a suggestion,
 * whatever the accuracy numbers say.
 *
 *   npx tsx tools/eval/score-model.ts --predictions model/out/predictions.json
 *   npx tsx tools/eval/score-model.ts --emit-inputs model/out/eval-inputs.json
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { compile } from '../../src/core/pipeline/compile.ts';
import { isPartial } from '../../src/core/ast/visitor.ts';
import { EVAL_CASES } from '../../tests/eval/cases.ts';
import { CORPUS } from '../../tests/corpus.ts';
import { HELD_OUT_RULES, TRAINING_RULES, exampleFor } from '../../src/core/rewrite/rules.ts';
import { rewrite } from '../../src/core/rewrite/engine.ts';

const args = process.argv.slice(2);
const argValue = (flag: string): string | undefined => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

/**
 * Everything the model should be asked to repair.
 *
 * The evaluation inputs, plus one example per rewrite rule. The rule examples
 * are what make the held-out split measurable: they are the only inputs whose
 * provenance — trained on or not — is known exactly.
 */
function evaluationInputs(): { inputs: string[]; ruleOf: Map<string, string> } {
  const ruleOf = new Map<string, string>();
  const inputs = EVAL_CASES.map((c) => c.input);

  for (const rule of [...TRAINING_RULES, ...HELD_OUT_RULES]) {
    const example = exampleFor(rule);
    inputs.push(example);
    ruleOf.set(example, rule.id);
  }
  return { inputs: [...new Set(inputs)], ruleOf };
}

// --- emit mode: hand the inputs to the Python side ---------------------------
const emitTo = argValue('--emit-inputs');
if (emitTo !== undefined) {
  const { inputs } = evaluationInputs();
  mkdirSync(path.dirname(path.resolve(emitTo)), { recursive: true });
  writeFileSync(emitTo, JSON.stringify(inputs, null, 2), 'utf8');
  console.log(`wrote ${inputs.length} inputs to ${emitTo}`);
  console.log(`then: python model/evaluate.py --eval-inputs ${emitTo}`);
  process.exit(0);
}

// --- score mode --------------------------------------------------------------
const predictionsPath = argValue('--predictions');
if (predictionsPath === undefined) {
  console.error('need --predictions <file> or --emit-inputs <file>');
  process.exit(1);
}

interface Report {
  readonly predictions?: Record<string, string>;
  readonly synthetic?: { rate: number };
}

const report: Report = JSON.parse(readFileSync(predictionsPath, 'utf8')) as Report;
const predictions = report.predictions ?? {};
if (Object.keys(predictions).length === 0) {
  console.error('no predictions in that file — run evaluate.py with --eval-inputs');
  process.exit(1);
}

const { ruleOf } = evaluationInputs();
const heldOutIds = new Set(HELD_OUT_RULES.map((r) => r.id));

/** A proposal counts only if it compiles cleanly *and* means the target. */
function scores(proposal: string, wantLatex: string): boolean {
  const result = compile(proposal);
  if (result.diagnostics.some((d) => d.severity === 'error')) return false;
  if (isPartial(result.ast)) return false;
  return result.latex === wantLatex;
}

// --- the hand-written evaluation set ----------------------------------------
let repaired = 0;
let attempted = 0;
const missed: string[] = [];

for (const testCase of EVAL_CASES) {
  const proposal = predictions[testCase.input];
  if (proposal === undefined) continue;
  attempted++;

  if (scores(proposal, compile(testCase.gold).latex)) repaired++;
  else missed.push(`  ${testCase.input}\n    wanted ${testCase.gold}\n    got    ${proposal}`);
}

// --- the held-out patterns: the experiment ----------------------------------
const patternScore = (ids: ReadonlySet<string>): { hit: number; total: number } => {
  let hit = 0;
  let total = 0;
  for (const [input, ruleId] of ruleOf) {
    if (!ids.has(ruleId)) continue;
    const proposal = predictions[input];
    if (proposal === undefined) continue;
    total++;

    // The rule's own output is the target: what the deterministic engine would
    // have produced for this input.
    const expected = rewrite(input)[0]?.result;
    if (expected !== undefined && scores(proposal, compile(expected).latex)) hit++;
  }
  return { hit, total };
};

const trained = patternScore(new Set(TRAINING_RULES.map((r) => r.id)));
const heldOut = patternScore(heldOutIds);

// --- the no-op property ------------------------------------------------------
let damaged = 0;
for (const entry of CORPUS) {
  const proposal = predictions[entry.input];
  if (proposal === undefined) continue;
  if (compile(proposal).latex !== entry.latex) damaged++;
}

// --- report ------------------------------------------------------------------
const pct = (hit: number, total: number) =>
  total === 0 ? '  n/a' : `${((hit / total) * 100).toFixed(1)}%`;

console.log('\n\x1b[1mmodel, scored through the compiler\x1b[0m\n');
console.log(`evaluation set        ${repaired}/${attempted}   ${pct(repaired, attempted)}`);
console.log(`  the ladder alone is 60/122  49.2% — this has to beat it`);

console.log(`\ntrained patterns      ${trained.hit}/${trained.total}   ${pct(trained.hit, trained.total)}`);
console.log(
  `\x1b[1mheld-out patterns     ${heldOut.hit}/${heldOut.total}   ${pct(heldOut.hit, heldOut.total)}\x1b[0m`,
);
console.log('  near zero here means it memorised instances rather than learning the class,');
console.log('  and every other number stops meaning what it appears to.');

if (report.synthetic !== undefined) {
  const gap = report.synthetic.rate - repaired / Math.max(1, attempted);
  console.log(`\nsynthetic ${(report.synthetic.rate * 100).toFixed(1)}% vs human ${pct(repaired, attempted)}`);
  console.log(`  gap ${(gap * 100).toFixed(1)} points — a large one means it learned the generator`);
}

console.log(
  `\nno-op on the corpus   ${CORPUS.length - damaged}/${CORPUS.length}` +
  (damaged === 0 ? '  \x1b[32m✓\x1b[0m' : `  \x1b[31m✗ damaged ${damaged}\x1b[0m`),
);

if (args.includes('--misses')) {
  console.log('\nmisses:');
  for (const miss of missed.slice(0, 40)) console.log(miss);
}
