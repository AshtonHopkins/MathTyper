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
import { looksLikeTypo } from './lexicon-match.ts';

export type { AiProvider, RepairRequest, Suggestion } from './types.ts';
export { MIN_CONFIDENCE, REPAIR_DEBOUNCE_MS } from './types.ts';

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
 * Runs providers and merges their suggestions.
 *
 * The offline provider always runs and always returns first; the model provider
 * is additive. That ordering is the point — a working suggestion is on screen
 * before any network request completes, and if the network never answers,
 * nothing is missing.
 */
export class RepairService {
  private readonly heuristic = new HeuristicProvider();
  private readonly claude = new ClaudeProvider();

  /** Asks the proxy whether model suggestions are available. Safe to call once at startup. */
  async probe(): Promise<boolean> {
    return this.claude.probe();
  }

  get providers(): AiProvider[] {
    return [this.heuristic, this.claude];
  }

  get modelAvailable(): boolean {
    return this.claude.available;
  }

  async repair(request: RepairRequest, signal: AbortSignal): Promise<Suggestion[]> {
    const offline = await this.heuristic.repair(request, signal);
    if (signal.aborted) return offline;

    const model = this.claude.available ? await this.claude.repair(request, signal) : [];

    // De-duplicate on the replacement text: when both providers land on the
    // same fix, the offline one wins because it is already verified.
    const seen = new Set(offline.map((s) => s.replacement));
    const merged = [...offline];
    for (const suggestion of model) {
      if (seen.has(suggestion.replacement)) continue;
      seen.add(suggestion.replacement);
      merged.push(suggestion);
    }

    return merged.sort((a, b) => b.confidence - a.confidence).slice(0, 5);
  }
}
