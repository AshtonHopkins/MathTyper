import type { Token } from '../tokenizer/tokens.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { diagnostic } from '../diagnostics.ts';
import type { Span } from '../ast/span.ts';
import { FUNCTIONS, NUMBER_WORDS, PHRASES } from '../grammar/lexicon.ts';

/**
 * Every word the language knows, including words that only ever appear inside a
 * longer phrase. Those are the interesting ones here: `all` is meaningful in
 * `for all` and meaningless alone, so seeing it shatter is strong evidence the
 * author meant the word rather than a product.
 */
const LEXICON_WORDS: ReadonlySet<string> = (() => {
  const words = new Set<string>();
  for (const phrase of PHRASES) for (const word of phrase.phrase.split(' ')) words.add(word);
  for (const fn of FUNCTIONS) words.add(fn);
  for (const numberWord of Object.keys(NUMBER_WORDS)) words.add(numberWord);
  return words;
})();

/**
 * Vocabulary checks over the token stream.
 *
 * A third stage alongside the parser (grammar) and the validator (semantics):
 * this one reports what the *lexicon* could not place. It exists because of a
 * specific silent failure.
 *
 * The normalizer splits any unrecognised word into one identifier per letter, so
 * `xy` becomes `x·y` — correct, and how it reads on paper. But the same rule
 * turns `antiderivative` into a product of fourteen variables, and nothing
 * downstream can tell that apart from mathematics the author meant. It parses,
 * it validates, it renders, and it is nonsense.
 *
 * Measured before this existed: of sixteen realistically misread inputs, eleven
 * produced no diagnostic at all. The repair layer is never consulted for those,
 * so no amount of suggestion quality helps — nothing asks the question.
 *
 * The signal is structural rather than lexical, which is what makes it robust:
 * a shattered word is visible in the spans regardless of *why* the lexicon
 * missed it. That matters because there are two unrelated causes — a word the
 * lexicon has never heard of, and one of the 91 words that are only valid inside
 * a multi-word phrase (`square` in `square root of`, `power` in `to the power
 * of`). The second kind reads as known vocabulary to any dictionary check while
 * still shattering.
 */

export interface ShatteredWord {
  /** The word as the author wrote it, reassembled from the split identifiers. */
  readonly text: string;
  readonly span: Span;
  /**
   * True when this is a word rather than a plausible product of variables.
   *
   * Only confident runs are worth repairing. Unconfident ones still get a hint,
   * because `xyz` deserves a quiet "did you mean a word?" and nothing louder.
   */
  readonly confident: boolean;
}

/**
 * Two-letter runs are excluded outright: `xy`, `ab` and `dx` are ordinary
 * products and differentials, and no signal separates them from words.
 */
const MIN_RUN = 3;

/**
 * At four letters and above, a run of single letters is a word rather than a
 * product — nobody writes `abcd` meaning four multiplied variables.
 *
 * Three is the genuinely ambiguous length, and it is resolved by asking whether
 * the letters spell something the language already knows. `all` is a word: it
 * lives in `for all`, so standing alone it is one of the 91 phrase-internal
 * words that shatter while looking known. `abc` is in no phrase at all, and
 * `lexicon-match.ts` documents it as a product of three variables — deliberately,
 * with a test guarding it.
 */
const CERTAIN_RUN = 4;

/** At and above this length, report as a warning rather than a hint. */
const LOUD_RUN = 5;

/**
 * Runs of single-letter identifiers whose spans touch, meaning they came from
 * one written word rather than from letters separated by spaces.
 *
 * Span contiguity is the whole trick: `xy` yields `[0,1)[1,2)` while `x y`
 * yields `[0,1)[2,3)`. The gap is what separates a shattered word from a product
 * the author actually typed as one.
 */
export function shatteredWords(tokens: readonly Token[]): ShatteredWord[] {
  const out: ShatteredWord[] = [];
  let run: Token[] = [];

  const flush = (): void => {
    if (run.length >= MIN_RUN) {
      const first = run[0]!;
      const last = run[run.length - 1]!;
      const text = run.map((t) => t.text).join('');
      out.push({
        text,
        span: { start: first.span.start, end: last.span.end },
        confident: text.length >= CERTAIN_RUN || LEXICON_WORDS.has(text.toLowerCase()),
      });
    }
    run = [];
  };

  for (const token of tokens) {
    const isLetter = token.type === 'ident' && token.text.length === 1;
    const touchesPrevious =
      run.length === 0 || run[run.length - 1]!.span.end === token.span.start;

    if (isLetter && touchesPrevious) {
      run.push(token);
    } else {
      flush();
      if (isLetter) run = [token];
    }
  }
  flush();

  return out;
}

/**
 * Diagnostics for shattered words.
 *
 * Severity splits on length because the ambiguity is real at the short end.
 * A five-letter run is a word with near-certainty, so it is a warning. A three-
 * or four-letter run genuinely could be a product, so it is a hint — loud enough
 * that the repair layer is consulted, quiet enough that `abc` does not look like
 * a mistake.
 *
 * No `fix` is attached deliberately. Reporting is the compiler's job; proposing
 * a replacement belongs to the repair layer, which has the edit-distance matcher
 * and the user's own history. Keeping those apart is what lets either change
 * without the other.
 */
export function checkVocabulary(tokens: readonly Token[]): Diagnostic[] {
  return shatteredWords(tokens).map((word) =>
    diagnostic(
      word.text.length >= LOUD_RUN ? 'warning' : 'info',
      'shattered-word',
      `“${word.text}” is not in the language, so it was read as ${word.text.length} separate variables ` +
        `multiplied together (${word.text.split('').join(' · ')}).`,
      word.span,
    ),
  );
}
