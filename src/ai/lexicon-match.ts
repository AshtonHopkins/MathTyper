import { FUNCTIONS, GREEK_LOWER, NUMBER_WORDS, PHRASES } from '../core/grammar/lexicon.ts';

/**
 * Nearest-match against the language's own vocabulary.
 *
 * This is the signal that separates a typo from mathematics. Both `intergal`
 * and `abc` are words the lexicon does not contain, but only one of them is
 * *near* something it does: `intergal` is one edit from `integral`, while `abc`
 * is far from everything — because it is a product of three variables, which is
 * exactly what it should be.
 *
 * Length is not that signal, and using it produces false positives on ordinary
 * algebra. Proximity is, so the same matcher drives both detection and repair.
 */

/** Every single-token spelling the language accepts. */
export const VOCABULARY: readonly string[] = (() => {
  const words = new Set<string>();
  for (const phrase of PHRASES) {
    words.add(phrase.phrase);
    // Individual words too: a typo usually lands inside a phrase, not on it.
    for (const word of phrase.phrase.split(' ')) words.add(word);
  }
  for (const fn of FUNCTIONS) words.add(fn);
  for (const greek of GREEK_LOWER) words.add(greek);
  for (const numberWord of Object.keys(NUMBER_WORDS)) words.add(numberWord);
  return [...words];
})();

/**
 * Levenshtein distance, bailing out once it exceeds `limit`.
 *
 * The early exit matters: this runs against the full vocabulary for every
 * candidate word, and most candidates are obviously wrong. Abandoning a row
 * whose best case already exceeds the threshold skips the majority of the work.
 */
export function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  let current = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    current[0] = i;
    let rowBest = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        (current[j - 1] ?? 0) + 1,
        (previous[j] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
      current[j] = value;
      if (value < rowBest) rowBest = value;
    }
    if (rowBest > limit) return limit + 1;
    const swap = previous;
    previous = current;
    current = swap;
  }
  return previous[b.length] ?? limit + 1;
}

/**
 * How far a word may stray and still count as a typo of a known one.
 *
 * Deliberately strict for short words: at distance 2, a three-letter word is
 * closer to "anything" than to any particular thing, and every product of two
 * or three variables would be flagged.
 */
export const toleranceFor = (word: string): number =>
  word.length <= 4 ? 1 : word.length <= 7 ? 2 : 3;

export interface LexiconMatch {
  readonly word: string;
  readonly distance: number;
}

export function nearestWords(word: string, count: number): LexiconMatch[] {
  const limit = toleranceFor(word);
  const matches: LexiconMatch[] = [];

  for (const candidate of VOCABULARY) {
    const distance = editDistance(word, candidate, limit);
    if (distance > 0 && distance <= limit) matches.push({ word: candidate, distance });
  }

  return matches
    .sort((a, b) => a.distance - b.distance || a.word.length - b.word.length)
    .slice(0, count);
}

/** True when `word` is close enough to real vocabulary to look like a typo of it. */
export const looksLikeTypo = (word: string): boolean => nearestWords(word, 1).length > 0;
