/**
 * The evaluation harness.
 *
 * Runs a repair provider over the hand-written set and reports how often it
 * recovers the gold reading. This is the instrument the whole interpretation
 * effort is measured against, so it is deliberately strict about what counts.
 *
 * **Success is LaTeX equality, not string equality.** A repair that produces
 * different words but the same mathematics is a success — `sqrt of x` and
 * `square root of x` are the same answer. Comparing the proposed text against
 * the gold text would punish correct repairs for choosing different synonyms.
 *
 * **Only the top suggestion counts, by default.** A provider that returns forty
 * candidates and happens to include the right one has not solved the user's
 * problem; they still have to find it. `--top-k` relaxes this for diagnosis.
 *
 * Usage:
 *   npx tsx tools/eval/run.ts                      heuristic, top-1
 *   npx tsx tools/eval/run.ts --top-k 3            count a hit in the top 3
 *   npx tsx tools/eval/run.ts --failures           list every miss
 */

import { compile } from '../../src/core/pipeline/compile.ts';
import { needsRepairWhenSettled, unknownVocabulary } from '../../src/ai/index.ts';
import { HeuristicProvider } from '../../src/ai/heuristic.ts';
import { RetrievalProvider } from '../../src/ai/retrieval.ts';
import type { CorrectionPair } from '../../src/ai/corpus.ts';
import type { AiProvider, Suggestion } from '../../src/ai/types.ts';
import { EVAL_CASES, PROSE_CASES } from '../../tests/eval/cases.ts';
import type { Category, EvalCase } from '../../tests/eval/cases.ts';
import { CORPUS } from '../../tests/corpus.ts';

const topK = Number(argValue('--top-k') ?? '1');
const showFailures = process.argv.includes('--failures');
/** `--no-retrieval` isolates the offline matcher, for comparing against the original baseline. */
const withRetrieval = !process.argv.includes('--no-retrieval');

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

interface Outcome {
  readonly testCase: EvalCase;
  /** The gate never fired, so the provider was never consulted. */
  readonly gated: boolean;
  readonly repaired: boolean;
  readonly best: string | undefined;
}

async function evaluate(provider: AiProvider): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  const goldLatex = new Map(EVAL_CASES.map((c) => [c.gold, compile(c.gold).latex]));

  for (const testCase of EVAL_CASES) {
    const { diagnostics, partial } = compile(testCase.input);
    const unknown = unknownVocabulary(testCase.input);

    // The settled question, because the harness is measuring what a user sees
    // after the debounce rather than mid-keystroke.
    if (!needsRepairWhenSettled(diagnostics, unknown, partial)) {
      outcomes.push({ testCase, gated: true, repaired: false, best: undefined });
      continue;
    }

    const request = { source: testCase.input, diagnostics, unknownWords: unknown };
    const signal = new AbortController().signal;

    // Leave-one-out for retrieval: the held-out case is never in the corpus, so
    // a hit means the shape transferred rather than the answer being memorised.
    const corpus: CorrectionPair[] = withRetrieval
      ? EVAL_CASES.filter((c) => c.input !== testCase.input).map((c) => ({
          before: c.input,
          after: c.gold,
          at: Date.now(),
          origin: 'edit' as const,
        }))
      : [];

    const rank = (list: readonly Suggestion[]) =>
      [...list].sort((a, b) => b.confidence - a.confidence);

    const suggestions = [
      ...rank(await provider.repair(request, signal)),
      ...rank(withRetrieval ? await new RetrievalProvider(corpus).repair(request, signal) : []),
    ];

    const want = goldLatex.get(testCase.gold)!;
    const considered = suggestions.slice(0, topK);
    const hit = considered.find((s) => compile(s.replacement).latex === want);

    outcomes.push({
      testCase,
      gated: false,
      repaired: hit !== undefined,
      best: considered[0]?.replacement,
    });
  }
  return outcomes;
}

/** False alarms: input that already works must not attract a suggestion. */
function noOpRegressions(): string[] {
  return CORPUS.filter((entry) => {
    const { diagnostics, partial } = compile(entry.input);
    return needsRepairWhenSettled(diagnostics, unknownVocabulary(entry.input), partial);
  }).map((e) => e.input);
}

/** Prose must be recognised as needing attention, not silently read as maths. */
function proseDetected(): number {
  return PROSE_CASES.filter((text) => {
    const { diagnostics, partial } = compile(text);
    return needsRepairWhenSettled(diagnostics, unknownVocabulary(text), partial);
  }).length;
}

const provider = new HeuristicProvider();
const outcomes = await evaluate(provider);

// --- per-category table ----------------------------------------------------
const categories = [...new Set(EVAL_CASES.map((c) => c.category))] as Category[];

console.log(`\n\x1b[1mProvider: ${provider.label}   (top-${topK})\x1b[0m\n`);
console.log(`${'category'.padEnd(22)} ${'n'.padStart(4)} ${'repaired'.padStart(9)} ${'gated'.padStart(6)}  rate`);
console.log('─'.repeat(64));

for (const category of categories) {
  const group = outcomes.filter((o) => o.testCase.category === category);
  const repaired = group.filter((o) => o.repaired).length;
  const gated = group.filter((o) => o.gated).length;
  const rate = repaired / group.length;
  const bar = '█'.repeat(Math.round(rate * 20)).padEnd(20, '·');
  const colour = rate >= 0.5 ? '\x1b[32m' : rate > 0 ? '\x1b[33m' : '\x1b[31m';
  console.log(
    `${category.padEnd(22)} ${String(group.length).padStart(4)} ${String(repaired).padStart(9)} ` +
    `${String(gated).padStart(6)}  ${colour}${bar}\x1b[0m ${(rate * 100).toFixed(0).padStart(3)}%`,
  );
}

const repaired = outcomes.filter((o) => o.repaired).length;
const gated = outcomes.filter((o) => o.gated).length;
const regressions = noOpRegressions();
const prose = proseDetected();

console.log('─'.repeat(64));
console.log(
  `${'TOTAL'.padEnd(22)} ${String(outcomes.length).padStart(4)} ${String(repaired).padStart(9)} ` +
  `${String(gated).padStart(6)}  ${((repaired / outcomes.length) * 100).toFixed(1)}%`,
);

console.log(`\n${'═'.repeat(64)}`);
console.log(`repaired to the gold reading   ${repaired} / ${outcomes.length}  (${((repaired / outcomes.length) * 100).toFixed(1)}%)`);
console.log(`never reached the provider     ${gated} / ${outcomes.length}  — the gate did not fire`);
console.log(`prose flagged for attention    ${prose} / ${PROSE_CASES.length}`);
console.log(
  `no-op regressions on the corpus ${regressions.length} / ${CORPUS.length}` +
  (regressions.length === 0 ? '  \x1b[32m✓\x1b[0m' : `  \x1b[31m✗ ${regressions.join(', ')}\x1b[0m`),
);

if (showFailures) {
  console.log(`\n\x1b[1mmisses\x1b[0m`);
  for (const outcome of outcomes.filter((o) => !o.repaired)) {
    const why = outcome.gated ? '\x1b[31mgated\x1b[0m' : '\x1b[33mwrong\x1b[0m';
    console.log(`\n  ${why}  [${outcome.testCase.category}]`);
    console.log(`    typed : ${outcome.testCase.input}`);
    console.log(`    want  : ${outcome.testCase.gold}`);
    if (outcome.best !== undefined) console.log(`    got   : ${outcome.best}`);
  }
}
