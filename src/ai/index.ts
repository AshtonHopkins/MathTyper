import { scan } from '../core/tokenizer/scanner.ts';
import { normalize } from '../core/normalizer/normalize.ts';
import { shatteredWords } from '../core/validator/lexical.ts';
import {
  FILLER_WORDS,
  FUNCTIONS,
  GREEK_LOWER,
  NUMBER_WORDS,
  PHRASES,
} from '../core/grammar/lexicon.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import type { AiProvider, RepairRequest, Suggestion } from './types.ts';
import { HeuristicProvider } from './heuristic.ts';
import { ClaudeProvider } from './claude.ts';
import { RetrievalProvider } from './retrieval.ts';
import { RewriteProvider } from './rewrite-provider.ts';
import { looksLikeTypo } from './lexicon-match.ts';

export type { AiProvider, RepairRequest, Suggestion } from './types.ts';
export { MIN_CONFIDENCE, REPAIR_DEBOUNCE_MS } from './types.ts';
export { clearCorpus, loadCorpus, recordCorrection, retrieve } from './corpus.ts';
export type { CorrectionPair } from './corpus.ts';

/** Every word the lexicon recognises, for detecting vocabulary gaps. */
const KNOWN_WORDS: ReadonlySet<string> = (() => {
  const words = new Set<string>();
  for (const phrase of PHRASES) {
    for (const word of phrase.phrase.split(' ')) words.add(word);
  }
  for (const fn of FUNCTIONS) words.add(fn);
  for (const greek of GREEK_LOWER) words.add(greek);
  for (const numberWord of Object.keys(NUMBER_WORDS)) words.add(numberWord);
  for (const filler of FILLER_WORDS) words.add(filler);
  for (const prefix of ['capital', 'uppercase', 'upper', 'big']) words.add(prefix);
  return words;
})();

const DIFFERENTIAL = /^d[a-z]$/;

/**
 * Words that look like vocabulary the author expected to work.
 *
 * Two independent signals, because neither alone is enough.
 *
 * **Proximity.** A word being absent from the lexicon does not make it a
 * mistake: `xy` and `abc` are absent too, and they are products of variables —
 * correct mathematics that happens to use letters the dictionary does not list.
 * `intergal` is one edit from `integral`; `abc` is nowhere near anything. Gating
 * on a near-miss is what keeps the panel from firing on ordinary algebra.
 *
 * **Shattering.** Proximity alone misses two whole classes, both measured. A
 * word far from any entry — `antiderivative`, `reciprocal` — is never flagged,
 * because nothing is within edit range. Worse, 91 words in the lexicon exist
 * only inside a multi-word phrase (`square` in `square root of`, `power` in `to
 * the power of`), so standing alone they look *known* to any dictionary check
 * while the normalizer quietly splits them into single letters.
 *
 * Both show up structurally: the word was read as a product of one-letter
 * variables. That is what `shatteredWords` detects, and adding it took the
 * repair gate's recall on misread input from 31% to 75%, with no new false
 * positives on the golden corpus or on correct input.
 *
 * What it still misses, measured rather than assumed: runs shorter than the
 * confidence threshold (`x sq`, and phonetic spellings like `eks`/`why` that no
 * lexicon knows), and half-remembered LaTeX typed as input (`\int_0^1 x^2 dx`),
 * which needs its own detector because nothing about it shatters.
 */
export function unknownVocabulary(source: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  const add = (text: string): void => {
    const lower = text.toLowerCase();
    if (seen.has(lower)) return;
    seen.add(lower);
    out.push(text);
  };

  for (const token of scan(source)) {
    if (token.kind !== 'word') continue;
    const lower = token.lower;
    if (lower.length < 3) continue;
    if (KNOWN_WORDS.has(lower) || DIFFERENTIAL.test(lower)) continue;
    if (lower.startsWith('var') && GREEK_LOWER.has(lower.slice(3))) continue;
    if (!looksLikeTypo(lower)) continue;
    add(token.text);
  }

  // Structural pass. Catches what proximity cannot: words too far from the
  // lexicon to match, and phrase-internal words used outside their phrase.
  for (const word of shatteredWords(normalize(scan(source)))) {
    if (!word.confident) continue;
    if (DIFFERENTIAL.test(word.text.toLowerCase())) continue;
    add(word.text);
  }

  return out;
}

/**
 * Decides whether the AI layer should be consulted at all.
 *
 * The bar is deliberately high. A partial parse is the normal state of a line
 * being typed, so "incomplete" is never a reason to ask for help — that would
 * fire on every keystroke and train the user to ignore the panel. Only a hard
 * parse error or genuinely unrecognised vocabulary qualifies.
 */
export function needsRepair(diagnostics: readonly Diagnostic[], unknownWords: readonly string[]): boolean {
  if (unknownWords.length > 0) return true;
  return diagnostics.some((d) => d.severity === 'error');
}

/**
 * The same question, asked once the user has stopped typing.
 *
 * A partial parse is the normal state of a line mid-keystroke, so `needsRepair`
 * ignores it — nagging on every character would train the user to ignore the
 * panel. But after the debounce has elapsed, "this expression is still
 * incomplete" stops being noise and becomes the most informative signal
 * available: the parser knows exactly what it was waiting for.
 *
 * That distinction matters more than it sounds. Of 122 measured real failures,
 * 32 reached no provider at all, and most were structurally wrong rather than
 * misspelled — a dropped `from` or `of` leaves input that is lexically perfect,
 * so no vocabulary signal exists to catch it. Only the hole in the tree does.
 */
export function needsRepairWhenSettled(
  diagnostics: readonly Diagnostic[],
  unknownWords: readonly string[],
  partial: boolean,
): boolean {
  return needsRepair(diagnostics, unknownWords) || partial;
}

/**
 * The repair ladder.
 *
 * Rungs run cheapest-first and each is allowed to answer before the next is
 * asked. The order is not arbitrary — it follows the measured baseline, where
 * edit distance repairs 85% of typos and structurally cannot touch reordering or
 * phrasing, because it cannot move a word.
 *
 *   1. edit distance   — instant, offline, owns typos
 *   2. rewrite rules   — exact, deterministic, owns known phrasings
 *   3. retrieval       — exact, untrained, owns repeated phrasings
 *   4. model           — optional, remote, everything left over
 *
 * A working suggestion is therefore on screen before any network request
 * completes, and if the network never answers, nothing is missing. Whatever a
 * model adds, it is asked only for what the rungs above could not answer.
 */
export class RepairService {
  private readonly heuristic = new HeuristicProvider();
  private readonly rewrites = new RewriteProvider();
  private readonly retrieval = new RetrievalProvider();
  private readonly claude = new ClaudeProvider();

  /** Asks the proxy whether model suggestions are available. Safe to call once at startup. */
  async probe(): Promise<boolean> {
    return this.claude.probe();
  }

  get providers(): AiProvider[] {
    return [this.heuristic, this.rewrites, this.retrieval, this.claude];
  }

  get modelAvailable(): boolean {
    return this.claude.available;
  }

  /** Re-reads the local corpus after a correction is recorded. */
  refreshCorpus(): void {
    this.retrieval.refresh();
  }

  async repair(request: RepairRequest, signal: AbortSignal): Promise<Suggestion[]> {
    const offline = await this.heuristic.repair(request, signal);
    if (signal.aborted) return offline;

    const rewritten = await this.rewrites.repair(request, signal);
    if (signal.aborted) return merge(offline, rewritten);

    const remembered = this.retrieval.available
      ? await this.retrieval.repair(request, signal)
      : [];
    if (signal.aborted) return merge(offline, rewritten, remembered);

    const model = this.claude.available ? await this.claude.repair(request, signal) : [];
    return merge(offline, rewritten, remembered, model);
  }
}

/**
 * Merges rungs, earliest first.
 *
 * Sorted *within* a rung and concatenated *across* rungs, never sorted globally.
 * That distinction is the ladder, and getting it wrong is not a nuance: a global
 * confidence sort was measured taking the evaluation set from 19.7% to 9.0%,
 * because a plausible-looking retrieval hit would displace a correct typo fix
 * that the rung above had already found. Confidence is only comparable between
 * suggestions from the same source; across sources it is not a common currency.
 *
 * De-duplicated on the replacement text, so when two rungs land on the same fix
 * the earlier one keeps it — it is the cheaper and better-evidenced route to an
 * identical answer.
 */
function merge(...groups: ReadonlyArray<readonly Suggestion[]>): Suggestion[] {
  const seen = new Set<string>();
  const merged: Suggestion[] = [];

  for (const group of groups) {
    const ranked = [...group].sort((a, b) => b.confidence - a.confidence);
    for (const suggestion of ranked) {
      if (seen.has(suggestion.replacement)) continue;
      seen.add(suggestion.replacement);
      merged.push(suggestion);
    }
  }

  return merged.slice(0, 5);
}
