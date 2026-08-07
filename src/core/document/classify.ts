import { scan } from '../tokenizer/scanner.ts';
import { normalize } from '../normalizer/normalize.ts';
import { shatteredWords } from '../validator/lexical.ts';
import { FUNCTIONS, GREEK_LOWER, NUMBER_WORDS, PHRASES } from '../grammar/lexicon.ts';
import type { Token } from '../tokenizer/tokens.ts';

/**
 * Every prefix of every word the language knows.
 *
 * The editor classifies each prefix of a line as it is typed, so a half-finished
 * keyword arrives here as an unknown word: `int`, `integ`, `integr` all shatter
 * on the way to `integral`. Without this, the preview blanks partway through
 * typing the word that was about to make it work — the one failure this app
 * promises never to produce.
 *
 * A fragment that could still become vocabulary is a word in progress; a
 * fragment that could not is a mistake. `integ` is a prefix of `integral`;
 * `intergal` is a prefix of nothing, so it still counts against the line.
 */
const WORD_PREFIXES: ReadonlySet<string> = (() => {
  const prefixes = new Set<string>();
  const add = (word: string): void => {
    for (let i = 1; i <= word.length; i++) prefixes.add(word.slice(0, i));
  };
  for (const phrase of PHRASES) for (const word of phrase.phrase.split(' ')) add(word);
  for (const fn of FUNCTIONS) add(fn);
  for (const greek of GREEK_LOWER) add(greek);
  for (const numberWord of Object.keys(NUMBER_WORDS)) add(numberWord);
  return prefixes;
})();

/** Multi-word phrases, split once, for the partial-phrase check below. */
const MULTI_WORD_PHRASES: ReadonlyArray<readonly string[]> = PHRASES.filter((p) =>
  p.phrase.includes(' '),
).map((p) => p.phrase.split(' '));

/** How many trailing words can belong to one unfinished phrase. */
const MAX_PHRASE_LOOKBACK = 4;

/**
 * Trailing words that could still become a multi-word phrase.
 *
 * The same problem as `WORD_PREFIXES` one level up. `for all` is a quantifier,
 * but `for` alone is one of the 91 phrase-internal words that shatter, so a line
 * flipped to prose in the gap between typing `for` and typing `all` — and again
 * at `for a`, where the run is a complete word followed by a partial one.
 *
 * Matching against whole phrases rather than a precomputed prefix set is what
 * handles that second case: the last word is compared as a prefix when the user
 * is still inside it, and for equality once they have typed a space.
 */
function pendingPhraseWords(words: readonly string[], endsMidWord: boolean): Set<string> {
  for (let take = Math.min(MAX_PHRASE_LOOKBACK, words.length); take >= 1; take--) {
    const tail = words.slice(-take);

    const couldContinue = MULTI_WORD_PHRASES.some((phrase) => {
      if (phrase.length < tail.length) return false;

      const matches = tail.every((word, i) => {
        const expected = phrase[i]!;
        const isPartial = endsMidWord && i === tail.length - 1;
        return isPartial ? expected.startsWith(word) : expected === word;
      });
      if (!matches) return false;

      // Still pending only while something is left to type: either more words,
      // or a final word the user has not finished. `for all` matched by `for a`
      // is pending; matched by `for all` it is complete, and a complete phrase
      // is ordinary vocabulary rather than something to discount.
      if (phrase.length > tail.length) return true;
      return endsMidWord && phrase[tail.length - 1] !== tail[tail.length - 1];
    });

    if (couldContinue) return new Set(tail);
  }
  return new Set();
}

/**
 * Is this line mathematics or prose?
 *
 * The question document mode cannot avoid, and the obvious answer does not work.
 * "Does it compile?" is useless here: prose compiles *perfectly*. The normalizer
 * splits every unrecognised word into one variable per letter, so `We now prove
 * the theorem` becomes a product of twenty-eight variables — no error, no hole,
 * a clean parse of something nobody wrote.
 *
 * So the signal has to be lexical, and the strongest one is already built. Prose
 * is made of words the language does not have; mathematics is made of words it
 * does. `shatteredWords` measures exactly that, and it is what separates the two
 * populations almost perfectly.
 *
 * ## Bias
 *
 * Deliberately asymmetric. Reading someone's sentence as an equation is far more
 * alarming than missing an equation — one silently corrupts their document, the
 * other leaves it alone. Ties therefore go to prose, and `MATH_THRESHOLD` sits
 * above 0.5 rather than at it.
 */

export type BlockMode = 'math' | 'prose';

export interface Classification {
  readonly mode: BlockMode;
  /** 0–1. Distance from the threshold, so the UI can flag close calls. */
  readonly confidence: number;
  /** Which signals fired, for the explanation shown to the user. */
  readonly reasons: readonly string[];
}

/**
 * Token types that are mathematics and nothing else.
 *
 * Notably absent: `and`, `or`, `not`, `in`, `to`, `if`, `as`, `from`, `given`.
 * The normalizer emits those for ordinary English words, so counting them would
 * make every sentence containing "and" look like logic.
 */
const MATH_TOKENS: ReadonlySet<string> = new Set([
  'num', 'greek', 'constant', 'func', 'rawlatex',
  'plus', 'minus', 'times', 'cdot', 'cross', 'divide', 'mod', 'plusminus',
  'minusplus', 'power', 'subscript', 'compose',
  'squared', 'cubed', 'factorial', 'prime', 'inverse', 'transpose', 'conjugate',
  'accent', 'dots', 'sqrt', 'nthroot', 'frac', 'over', 'choose',
  'eq', 'ne', 'lt', 'gt', 'le', 'ge', 'approx', 'equiv', 'sim', 'cong', 'propto',
  'divides', 'perp', 'parallel', 'mapsto',
  'notin', 'subset', 'subseteq', 'supset', 'supseteq',
  'setunion', 'setintersect', 'setminus', 'setof', 'suchthat',
  'xor', 'implies', 'iff', 'forall', 'exists', 'existsunique', 'notexists',
  'bigop', 'integral', 'limit', 'derivative', 'partialderiv', 'differential',
  'matrix', 'vector', 'piecewise', 'abs', 'norm', 'floor', 'ceil',
  'probability', 'base', 'row', 'wrt', 'mapsto', 'suchthat',
]);

/** Words that are overwhelmingly prose even though the lexicon knows them. */
const PROSE_MARKERS: ReadonlySet<string> = new Set([
  'we', 'this', 'that', 'these', 'those', 'it', 'its', 'is', 'was', 'are', 'were',
  'be', 'been', 'being', 'now', 'then', 'thus', 'hence', 'therefore', 'however',
  'note', 'observe', 'recall', 'suppose', 'assume', 'consider', 'follows',
  'proof', 'theorem', 'lemma', 'corollary', 'proposition', 'remark', 'definition',
  'first', 'second', 'third', 'next', 'finally', 'similarly', 'conversely',
  'immediately', 'standard', 'exercise', 'reader', 'argument', 'steps', 'case',
  'holds', 'gives', 'yields', 'implies', 'shows', 'proves', 'completes',
]);

/** Above this, the line is mathematics. Above 0.5 on purpose — ties go to prose. */
const MATH_THRESHOLD = 0.58;

export function classifyLine(text: string): Classification {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { mode: 'prose', confidence: 1, reasons: ['empty'] };
  }

  const tokens = normalize(scan(text)).filter((t) => t.type !== 'eof');
  const reasons: string[] = [];

  // A trailing fragment that could still become vocabulary is discounted, so
  // the line does not flip to prose in the middle of typing `integral`. Only
  // the last word qualifies, and only when the text does not already end in
  // whitespace — once the user types a space, the word is finished and any
  // remaining unknown-ness is real.
  const endsMidWord = !/\s$/.test(text);
  const lastWord = endsMidWord ? (/([a-zA-Z]+)$/.exec(text)?.[1] ?? '') : '';
  const pendingWord =
    lastWord.length > 0 && WORD_PREFIXES.has(lastWord.toLowerCase()) ? lastWord.toLowerCase() : '';

  const pendingPhrase = pendingPhraseWords(trimmed.toLowerCase().split(/\s+/), endsMidWord);

  const isPending = (word: string): boolean => {
    const lower = word.toLowerCase();
    return lower === pendingWord || pendingPhrase.has(lower);
  };

  const shattered = shatteredWords(tokens).filter((word) => !isPending(word.text));
  if (pendingWord !== '' || pendingPhrase.size > 0) {
    reasons.push('trailing words look half-typed');
  }

  const words = trimmed.toLowerCase().split(/\s+/);

  // Counted per *word*, not per character or per token, and that choice is what
  // separates a typo from a sentence. One misspelling in an otherwise
  // mathematical line is one shattered word out of six; an English sentence is
  // five out of seven. A character ratio blurs the two, because a single long
  // typo covers as many characters as several short words.
  const shatterRatio = words.length === 0 ? 0 : shattered.length / words.length;

  // Structural mathematics: operators, numbers, functions, big operators.
  //
  // The denominator excludes the letters a shattered word exploded into. A
  // single typo like `intergal` becomes eight identifier tokens, and counting
  // those would bury the real mathematical tokens beside it — the line would
  // look like prose precisely because one word was misspelled.
  const shatteredTokenCount = shattered.reduce((sum, w) => sum + w.text.length, 0);
  const effectiveTokens = tokens.length - shatteredTokenCount + shattered.length;
  const mathTokens = tokens.filter((t) => MATH_TOKENS.has(t.type)).length;
  const mathRatio = effectiveTokens <= 0 ? 0 : mathTokens / effectiveTokens;

  // Bare single-letter variables, excluding the ones a shattered word exploded
  // into. Weaker evidence than an operator but real: prose almost never leaves a
  // letter standing alone, while mathematics does it constantly. This is what
  // rescues `x squarred`, where the only mathematical word is the misspelled one
  // and no operator survives to be counted.
  const insideShattered = (t: Token): boolean =>
    shattered.some((w) => t.span.start >= w.span.start && t.span.end <= w.span.end);
  const loneIdents = tokens.filter(
    (t) => t.type === 'ident' && t.text.length === 1 && !insideShattered(t),
  ).length;
  const proseMarkers = words.filter((w) => PROSE_MARKERS.has(w.replace(/[.,;:!?]$/, ''))).length;
  const endsLikeSentence = /[.!?]$/.test(trimmed);

  let score = 0.5;

  if (shatterRatio > 0) {
    score -= Math.min(0.45, shatterRatio * 0.75);
    reasons.push(`${Math.round(shatterRatio * 100)}% of the words are not in the language`);
  }
  if (mathRatio > 0) {
    score += Math.min(0.45, mathRatio * 1.6);
    reasons.push(`${Math.round(mathRatio * 100)}% mathematical tokens`);
  }
  if (loneIdents > 0) {
    score += Math.min(0.25, loneIdents * 0.14);
    reasons.push(`${loneIdents} bare variable${loneIdents === 1 ? '' : 's'}`);
  }
  if (proseMarkers > 0) {
    score -= Math.min(0.3, proseMarkers * 0.12);
    reasons.push(`${proseMarkers} word${proseMarkers === 1 ? '' : 's'} that read as prose`);
  }
  if (endsLikeSentence) {
    score -= 0.15;
    reasons.push('ends like a sentence');
  }

  // Length. `x` and `f of x` carry no operators at all, but nobody writes a
  // one-word paragraph of prose — brevity is itself evidence. Sentences are
  // long, expressions are short, and this is what rescues the bare-identifier
  // case that no other signal reaches.
  if (words.length <= 4 && shatterRatio === 0) {
    score += 0.2;
    reasons.push('too short to be a sentence');
  } else if (words.length >= 8 && mathRatio < 0.2) {
    score -= 0.15;
    reasons.push('sentence-length with little mathematics');
  }

  const mode: BlockMode = score >= MATH_THRESHOLD ? 'math' : 'prose';
  // Confidence is distance from the boundary, normalised to the wider side.
  const confidence =
    mode === 'math'
      ? Math.min(1, (score - MATH_THRESHOLD) / (1 - MATH_THRESHOLD))
      : Math.min(1, (MATH_THRESHOLD - score) / MATH_THRESHOLD);

  return { mode, confidence, reasons };
}

/**
 * Spans inside a prose line that are mathematics — `f`, `[0,1]`, `x > 0`.
 *
 * Deliberately conservative. Inline detection inside a sentence has far less
 * context than a whole-line decision, and a false positive italicises a word
 * mid-sentence for no reason. Only runs that are unambiguously mathematical
 * qualify: symbols, numbers with operators, or a single letter standing alone
 * between spaces.
 */
export interface InlineMath {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

const INLINE_PATTERNS: readonly RegExp[] = [
  // Explicit dollar-delimited maths always wins.
  /\$([^$]+)\$/g,
  // A relation between simple operands: `x > 0`, `n = 1`.
  /\b[a-zA-Z]\s*(?:[<>=]=?|≤|≥|≠)\s*-?\d+(?:\.\d+)?\b/g,
  // Bracketed intervals and tuples of numbers: `[0,1]`, `(a, b)`.
  /[[(]\s*-?[\w.]+\s*,\s*-?[\w.]+\s*[\])]/g,
];

export function inlineMath(text: string): InlineMath[] {
  const found: InlineMath[] = [];
  const taken: Array<[number, number]> = [];

  for (const pattern of INLINE_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      // Patterns are tried in priority order, so an earlier match wins any
      // overlap — `$x > 0$` should be one span, not a dollar span plus a
      // relation span inside it.
      if (taken.some(([s, e]) => start < e && end > s)) continue;
      taken.push([start, end]);
      found.push({ start, end, text: match[1] ?? match[0] });
    }
  }

  return found.sort((a, b) => a.start - b.start);
}

/** Exported for the classifier's own tests and for the tuning tool. */
export const CLASSIFIER_INTERNALS = { MATH_THRESHOLD, MATH_TOKENS, PROSE_MARKERS };

export type { Token };
