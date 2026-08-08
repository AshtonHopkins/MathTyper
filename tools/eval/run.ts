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
import { RewriteProvider } from '../../src/ai/rewrite-provider.ts';
import type { CorrectionPair } from '../../src/ai/corpus.ts';
import type { AiProvider, Suggestion } from '../../src/ai/types.ts';
import { EVAL_CASES, PROSE_CASES } from '../../tests/eval/cases.ts';
import type { Category, EvalCase } from '../../tests/eval/cases.ts';
import { CORPUS } from '../../tests/corpus.ts';
import { byField, loadHumanCases } from '../../tests/eval/human.ts';

const topK = Number(argValue('--top-k') ?? '1');
const showFailures = process.argv.includes('--failures');
/** `--human` reports the peer-collected set instead, when any exists. */
const humanOnly = process.argv.includes('--human');
/** `--no-retrieval` isolates the offline matcher, for comparing against the original baseline. */
const withRetrieval = !process.argv.includes('--no-retrieval');

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

/**
 * What became of a case.
 *
 * Three outcomes against a **fixed denominator**, because cases graduate. When
 * the compiler learns `antiderivative of f`, that case stops being a repair and
 * becomes a compile — a win, not a disappearance. Counting it as a failure
 * (which "the gate never fired" would) or dropping it from the set (which
 * shrinks the denominator) both misreport progress.
 */
type Verdict =
  /** The compiler reads it correctly now, unaided. */
  | 'compiles'
  /** The ladder proposed the gold reading. */
  | 'repaired'
  /** Neither. */
  | 'failing';

interface Outcome {
  readonly testCase: EvalCase;
  readonly verdict: Verdict;
  /** True when the repair layer was never consulted at all. */
  readonly gated: boolean;
  readonly best: string | undefined;
  /**
   * A suggestion was put in front of the user.
   *
   * Tracked because counting hits alone is blind to the cost that matters most:
   * a confident wrong suggestion. `the reciprocal of x` answered with
   * `derivative of f with respect to x` scores the same zero as offering
   * nothing, while being far worse — it is what teaches people to ignore the
   * panel. Precision makes that visible.
   */
  readonly offered: boolean;
}

async function evaluate(provider: AiProvider): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  const goldLatex = new Map(EVAL_CASES.map((c) => [c.gold, compile(c.gold).latex]));

  for (const testCase of EVAL_CASES) {
    const { diagnostics, partial, latex } = compile(testCase.input);
    const unknown = unknownVocabulary(testCase.input);
    const want = goldLatex.get(testCase.gold)!;

    // Graduated: the compiler learned it, so no repair is needed or possible.
    if (latex === want) {
      outcomes.push({ testCase, verdict: 'compiles', gated: false, best: undefined, offered: false });
      continue;
    }

    const request = { source: testCase.input, diagnostics, unknownWords: unknown };
    const signal = new AbortController().signal;

    // Rewrites run ungated. They are deterministic and every proposal is
    // compiled before it is offered, so the gate — which exists to keep guessy
    // rungs quiet — buys nothing and costs the cases that compile cleanly into
    // the wrong thing.
    const fromRewrites = await new RewriteProvider().repair(request, signal);

    // The settled question, for everything that *is* a guess. Measured on what a
    // user sees after the debounce rather than mid-keystroke.
    if (!needsRepairWhenSettled(diagnostics, unknown, partial) && fromRewrites.length === 0) {
      outcomes.push({ testCase, verdict: 'failing', gated: true, best: undefined, offered: false });
      continue;
    }
    const gatedForGuesses = !needsRepairWhenSettled(diagnostics, unknown, partial);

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

    const suggestions = gatedForGuesses
      ? rank(fromRewrites)
      : [
          ...rank(await provider.repair(request, signal)),
          ...rank(fromRewrites),
          ...rank(withRetrieval ? await new RetrievalProvider(corpus).repair(request, signal) : []),
        ];

    const considered = suggestions.slice(0, topK);
    const hit = considered.find((s) => compile(s.replacement).latex === want);

    outcomes.push({
      testCase,
      verdict: hit !== undefined ? 'repaired' : 'failing',
      gated: false,
      best: considered[0]?.replacement,
      offered: considered.length > 0,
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
console.log(
  `${'category'.padEnd(22)} ${'n'.padStart(4)} ${'compiles'.padStart(9)} ` +
  `${'repaired'.padStart(9)}  resolved`,
);
console.log('─'.repeat(70));

const count = (list: readonly Outcome[], verdict: Verdict) =>
  list.filter((o) => o.verdict === verdict).length;

for (const category of categories) {
  const group = outcomes.filter((o) => o.testCase.category === category);
  const compiles = count(group, 'compiles');
  const repaired = count(group, 'repaired');
  const rate = (compiles + repaired) / group.length;
  const bar = '█'.repeat(Math.round(rate * 20)).padEnd(20, '·');
  const colour = rate >= 0.5 ? '\x1b[32m' : rate > 0 ? '\x1b[33m' : '\x1b[31m';
  console.log(
    `${category.padEnd(22)} ${String(group.length).padStart(4)} ${String(compiles).padStart(9)} ` +
    `${String(repaired).padStart(9)}  ${colour}${bar}\x1b[0m ${(rate * 100).toFixed(0).padStart(3)}%`,
  );
}

const compiles = count(outcomes, 'compiles');
const repaired = count(outcomes, 'repaired');
const resolved = compiles + repaired;
const gated = outcomes.filter((o) => o.gated).length;
const regressions = noOpRegressions();
const prose = proseDetected();
const pct = (n: number) => `${((n / outcomes.length) * 100).toFixed(1)}%`;

console.log('─'.repeat(70));
console.log(
  `${'TOTAL'.padEnd(22)} ${String(outcomes.length).padStart(4)} ${String(compiles).padStart(9)} ` +
  `${String(repaired).padStart(9)}  ${pct(resolved)}`,
);

console.log(`\n${'═'.repeat(70)}`);
console.log(`\x1b[1mresolved                        ${resolved} / ${outcomes.length}  (${pct(resolved)})\x1b[0m`);
console.log(`  the compiler reads it now     ${compiles}  — graduated to the corpus`);
console.log(`  the ladder repaired it        ${repaired}`);
console.log(`still failing                   ${outcomes.length - resolved} / ${outcomes.length}`);
console.log(`  of which never reached a rung ${gated}  — the gate did not fire`);

// Precision. Hits alone cannot see the cost that matters most: a confident
// wrong suggestion is worse than silence, and scores identically to it.
const offered = outcomes.filter((o) => o.offered).length;
const wrong = outcomes.filter((o) => o.offered && o.verdict !== 'repaired').length;
console.log(
  `\nsuggestions offered             ${offered}` +
  `\n  correct                       ${repaired}` +
  `\n  \x1b[33mwrong\x1b[0m                         ${wrong}` +
  `\n  precision                     ${offered === 0 ? 'n/a' : `${((repaired / offered) * 100).toFixed(1)}%`}`,
);
console.log(`prose flagged for attention     ${prose} / ${PROSE_CASES.length}`);
console.log(
  `no-op regressions on the corpus ${regressions.length} / ${CORPUS.length}` +
  (regressions.length === 0 ? '  \x1b[32m✓\x1b[0m' : `  \x1b[31m✗ ${regressions.join(', ')}\x1b[0m`),
);

if (showFailures) {
  console.log(`\n\x1b[1mmisses\x1b[0m`);
  for (const outcome of outcomes.filter((o) => o.verdict === 'failing')) {
    const why = outcome.gated ? '\x1b[31mgated\x1b[0m' : '\x1b[33mwrong\x1b[0m';
    console.log(`\n  ${why}  [${outcome.testCase.category}]`);
    console.log(`    typed : ${outcome.testCase.input}`);
    console.log(`    want  : ${outcome.testCase.gold}`);
    if (outcome.best !== undefined) console.log(`    got   : ${outcome.best}`);
  }
}

/**
 * The peer-collected set, when any exists.
 *
 * Reported separately from the authored set and never merged with it. The gap
 * between the two *is* the circularity — if interpretation scores far better on
 * phrasings I invented than on phrasings other people wrote, that difference is
 * the measure of how much the whole effort learned my imagination.
 *
 * Grading is deliberately partial. The compiler cannot mark its own homework:
 * `meant` is written in whatever form the contributor found easiest, so what is
 * reported here is how much the compiler accepts without complaint, and the
 * correctness of what it produced still needs a human eye.
 */
if (humanOnly) {
  const human = loadHumanCases();

  if (human.length === 0) {
    console.log('\nNo peer-collected data yet.');
    console.log('See docs/COLLECTING.md for the protocol — about fifteen minutes per person.');
    console.log('Drop .jsonl files into tests/eval/human/ and this becomes the headline number.');
  } else {
    console.log(`\n\x1b[1mPeer-collected set — ${human.length} cases\x1b[0m\n`);
    console.log(`${'field'.padEnd(24)} ${'cases'.padStart(6)} ${'accepted'.padStart(9)}`);
    console.log('─'.repeat(42));

    for (const [field, cases] of byField(human)) {
      const accepted = cases.filter((entry) => {
        const { diagnostics, partial } = compile(entry.typed);
        return !needsRepairWhenSettled(diagnostics, unknownVocabulary(entry.typed), partial);
      }).length;
      console.log(
        `${field.padEnd(24)} ${String(cases.length).padStart(6)} ${String(accepted).padStart(9)}`,
      );
    }

    console.log('\nAccepted means the compiler raised no complaint, not that it was right.');
    console.log('Checking the reading against `meant` needs a human.');
  }
}
