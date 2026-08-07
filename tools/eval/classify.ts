/**
 * Classifier accuracy against the two populations we already have labelled:
 * the golden corpus (all mathematics) and the prose cases (all prose).
 *
 * Usage: npx tsx tools/eval/classify.ts [--misses]
 */

import { classifyLine } from '../../src/core/document/classify.ts';
import { CORPUS } from '../../tests/corpus.ts';
import { PROSE_CASES, EVAL_CASES } from '../../tests/eval/cases.ts';

const showMisses = process.argv.includes('--misses');

const mathMisses: Array<{ text: string; confidence: number; reasons: readonly string[] }> = [];
const proseMisses: Array<{ text: string; confidence: number; reasons: readonly string[] }> = [];

for (const entry of CORPUS) {
  const result = classifyLine(entry.input);
  if (result.mode !== 'math') {
    mathMisses.push({ text: entry.input, confidence: result.confidence, reasons: result.reasons });
  }
}

for (const text of PROSE_CASES) {
  const result = classifyLine(text);
  if (result.mode !== 'prose') {
    proseMisses.push({ text, confidence: result.confidence, reasons: result.reasons });
  }
}

// The evaluation cases are all mathematics too — badly written, but maths.
// Getting these right matters because a user mid-mistake must not have their
// line reclassified as prose underneath them.
const brokenMathMisses = EVAL_CASES.filter((c) => classifyLine(c.input).mode !== 'math');

const mathOk = CORPUS.length - mathMisses.length;
const proseOk = PROSE_CASES.length - proseMisses.length;
const brokenOk = EVAL_CASES.length - brokenMathMisses.length;

const pct = (n: number, d: number) => `${((n / d) * 100).toFixed(1)}%`;

console.log('\n\x1b[1mclassifier accuracy\x1b[0m\n');
console.log(`  correct mathematics   ${String(mathOk).padStart(4)} / ${CORPUS.length}   ${pct(mathOk, CORPUS.length)}`);
console.log(`  broken mathematics    ${String(brokenOk).padStart(4)} / ${EVAL_CASES.length}   ${pct(brokenOk, EVAL_CASES.length)}`);
console.log(`  prose                 ${String(proseOk).padStart(4)} / ${PROSE_CASES.length}   ${pct(proseOk, PROSE_CASES.length)}`);

const total = CORPUS.length + EVAL_CASES.length + PROSE_CASES.length;
const correct = mathOk + brokenOk + proseOk;
console.log(`\n  overall               ${String(correct).padStart(4)} / ${total}   ${pct(correct, total)}`);
console.log(
  `\n  \x1b[1mprose read as maths   ${proseMisses.length}\x1b[0m  ` +
  `← the failure that silently corrupts a document`,
);

if (showMisses) {
  if (proseMisses.length > 0) {
    console.log('\n\x1b[31mprose classified as mathematics\x1b[0m');
    for (const miss of proseMisses) {
      console.log(`  ${miss.text}`);
      console.log(`    confidence ${miss.confidence.toFixed(2)} — ${miss.reasons.join('; ')}`);
    }
  }
  if (mathMisses.length > 0) {
    console.log('\n\x1b[33mmathematics classified as prose\x1b[0m');
    for (const miss of mathMisses.slice(0, 20)) {
      console.log(`  ${miss.text}`);
      console.log(`    confidence ${miss.confidence.toFixed(2)} — ${miss.reasons.join('; ')}`);
    }
    if (mathMisses.length > 20) console.log(`  … and ${mathMisses.length - 20} more`);
  }
  if (brokenMathMisses.length > 0) {
    console.log('\n\x1b[33mbroken mathematics classified as prose\x1b[0m');
    for (const miss of brokenMathMisses.slice(0, 20)) {
      console.log(`  ${miss.input}`);
    }
    if (brokenMathMisses.length > 20) console.log(`  … and ${brokenMathMisses.length - 20} more`);
  }
}
