/**
 * Does retrieval generalise, or only echo?
 *
 * Leave-one-out across the evaluation set: for each case, seed the corpus with
 * every *other* case's correction and ask whether the held-out one can be
 * repaired from them. A store that only answers questions it has already seen
 * verbatim is worthless; the claim being tested is that repeated phrasings share
 * a shape, so fixing one teaches the others.
 *
 * The held-out case is never in the corpus, which is the whole point — a hit
 * means the shape transferred, not that the answer was memorised.
 *
 * Usage: npx tsx tools/eval/retrieval.ts [--misses]
 */

import { compile } from '../../src/core/pipeline/compile.ts';
import { needsRepair, unknownVocabulary } from '../../src/ai/index.ts';
import { RetrievalProvider } from '../../src/ai/retrieval.ts';
import { HeuristicProvider } from '../../src/ai/heuristic.ts';
import type { CorrectionPair } from '../../src/ai/corpus.ts';
import { EVAL_CASES } from '../../tests/eval/cases.ts';
import type { Category } from '../../tests/eval/cases.ts';

const showMisses = process.argv.includes('--misses');
const signal = new AbortController().signal;

const asPair = (c: { input: string; gold: string }): CorrectionPair => ({
  before: c.input,
  after: c.gold,
  at: Date.now(),
  origin: 'edit',
});

interface Result {
  readonly category: Category;
  readonly input: string;
  readonly heuristicHit: boolean;
  readonly ladderHit: boolean;
}

const results: Result[] = [];
const heuristic = new HeuristicProvider();

for (const testCase of EVAL_CASES) {
  const { diagnostics } = compile(testCase.input);
  const unknown = unknownVocabulary(testCase.input);
  const want = compile(testCase.gold).latex;

  if (!needsRepair(diagnostics, unknown)) {
    results.push({ category: testCase.category, input: testCase.input, heuristicHit: false, ladderHit: false });
    continue;
  }

  const request = { source: testCase.input, diagnostics, unknownWords: unknown };

  const fromHeuristic = await heuristic.repair(request, signal);
  const heuristicHit =
    fromHeuristic[0] !== undefined && compile(fromHeuristic[0].replacement).latex === want;

  // Everything except this case. Leave-one-out, so nothing is memorised.
  const corpus = EVAL_CASES.filter((c) => c.input !== testCase.input).map(asPair);
  const fromRetrieval = await new RetrievalProvider(corpus).repair(request, signal);

  // Ladder order: within a rung by confidence, across rungs by position. The
  // same rule `RepairService.merge` uses, because measuring a different
  // ordering than the product ships would measure nothing useful.
  const rank = (list: readonly typeof fromHeuristic[number][]) =>
    [...list].sort((a, b) => b.confidence - a.confidence);
  const best = [...rank(fromHeuristic), ...rank(fromRetrieval)][0];
  const ladderHit = best !== undefined && compile(best.replacement).latex === want;

  results.push({ category: testCase.category, input: testCase.input, heuristicHit, ladderHit });
}

const categories = [...new Set(EVAL_CASES.map((c) => c.category))];

console.log('\n\x1b[1mleave-one-out retrieval, on top of the heuristic\x1b[0m\n');
console.log(`${'category'.padEnd(22)} ${'n'.padStart(4)} ${'heuristic'.padStart(10)} ${'+retrieval'.padStart(11)}   gain`);
console.log('─'.repeat(66));

for (const category of categories) {
  const group = results.filter((r) => r.category === category);
  const h = group.filter((r) => r.heuristicHit).length;
  const l = group.filter((r) => r.ladderHit).length;
  const gain = l - h;
  const mark = gain > 0 ? `\x1b[32m+${gain}\x1b[0m` : gain < 0 ? `\x1b[31m${gain}\x1b[0m` : ' 0';
  console.log(
    `${category.padEnd(22)} ${String(group.length).padStart(4)} ${String(h).padStart(10)} ` +
    `${String(l).padStart(11)}   ${mark}`,
  );
}

const h = results.filter((r) => r.heuristicHit).length;
const l = results.filter((r) => r.ladderHit).length;
const pct = (n: number) => `${((n / results.length) * 100).toFixed(1)}%`;

console.log('─'.repeat(66));
console.log(
  `${'TOTAL'.padEnd(22)} ${String(results.length).padStart(4)} ${String(h).padStart(10)} ` +
  `${String(l).padStart(11)}   \x1b[1m+${l - h}\x1b[0m`,
);
console.log(`\nheuristic alone       ${h} / ${results.length}   ${pct(h)}`);
console.log(`heuristic + retrieval ${l} / ${results.length}   ${pct(l)}`);

if (showMisses) {
  console.log('\n\x1b[1mstill unrepaired\x1b[0m');
  for (const r of results.filter((x) => !x.ladderHit)) {
    console.log(`  [${r.category}] ${r.input}`);
  }
}
