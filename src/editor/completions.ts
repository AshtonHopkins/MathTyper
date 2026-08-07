import type { CompletionContext, CompletionResult, Completion } from '@codemirror/autocomplete';
import { PHRASES } from '../core/grammar/lexicon.ts';
import { FUNCTIONS, GREEK_LOWER } from '../core/grammar/lexicon.ts';

/**
 * Autocomplete over the language's own vocabulary.
 *
 * The suggestions come straight from the lexicon, so the editor can only ever
 * offer phrasings the parser actually understands. A completion list that
 * drifts from the grammar is worse than none — it teaches the user syntax that
 * does not work.
 *
 * Suggestions are ranked by how much they disambiguate: multi-word phrases
 * first (they are the ones nobody guesses), then functions, then Greek letters.
 * Within a rank, shorter phrases win, because they are the more common spelling.
 */

interface Entry {
  readonly label: string;
  readonly detail: string;
  readonly boost: number;
}

const PHRASE_HINTS: Readonly<Record<string, string>> = {
  power: 'exponent',
  bigop: 'operator',
  integral: 'operator',
  limit: 'operator',
  derivative: 'calculus',
  partialderiv: 'calculus',
  sqrt: 'root',
  nthroot: 'root',
  frac: 'fraction',
  matrix: 'container',
  vector: 'container',
  piecewise: 'container',
  setof: 'set',
  probability: 'probability',
  forall: 'logic',
  exists: 'logic',
  constant: 'constant',
};

const ENTRIES: readonly Entry[] = (() => {
  const out: Entry[] = [];
  const seen = new Set<string>();

  for (const phrase of PHRASES) {
    if (seen.has(phrase.phrase)) continue;
    seen.add(phrase.phrase);
    const words = phrase.phrase.split(' ').length;
    out.push({
      label: phrase.phrase,
      detail: PHRASE_HINTS[phrase.type] ?? phrase.type,
      // Multi-word phrases are the discoverable content; single words are
      // mostly things the user would have typed anyway.
      boost: words > 1 ? 60 - phrase.phrase.length : 20 - phrase.phrase.length,
    });
  }

  for (const fn of FUNCTIONS) {
    if (seen.has(fn)) continue;
    seen.add(fn);
    out.push({ label: fn, detail: 'function', boost: 10 });
  }

  for (const greek of GREEK_LOWER) {
    if (seen.has(greek)) continue;
    seen.add(greek);
    out.push({ label: greek, detail: 'Greek', boost: 5 });
  }

  return out;
})();

const COMPLETIONS: readonly Completion[] = ENTRIES.map((e) => ({
  label: e.label,
  detail: e.detail,
  type: 'keyword',
  boost: e.boost,
}));

/** Matches the run of words before the cursor that a phrase could complete. */
const WORD_RUN = /(?:[a-zA-Z]+\s+){0,3}[a-zA-Z]*$/;

export function mathCompletions(context: CompletionContext): CompletionResult | null {
  const before = context.matchBefore(WORD_RUN);
  if (!before) return null;
  // Explicit invocation (Ctrl-Space) should always open, even on empty input.
  if (before.from === before.to && !context.explicit) return null;

  const typed = before.text.toLowerCase();
  if (typed.length === 0 && !context.explicit) return null;

  return {
    from: before.from,
    options: COMPLETIONS.filter((c) => c.label.startsWith(typed)).slice(0, 40),
    // CodeMirror can narrow the list itself while the user keeps typing, as
    // long as they stay inside the same word run.
    validFor: /^[a-zA-Z\s]*$/,
  };
}

/** Example expressions offered on an empty document. */
export const STARTER_EXAMPLES: readonly { label: string; source: string }[] = [
  {
    label: 'Gamma integral',
    source: 'integral from zero to infinity of x squared e to the minus x dx',
  },
  { label: 'Sum of squares', source: 'sum from i equals 1 to n of i squared' },
  { label: 'Derivative', source: 'partial derivative of f with respect to x' },
  { label: 'A limit', source: 'limit as x approaches 0 of sin x over x' },
  { label: 'Quadratic formula', source: 'x equals fraction minus b plus or minus square root of (b squared minus 4 a c) over 2 a' },
  { label: 'Matrix', source: 'matrix [1, 2; 3, 4]' },
  { label: 'Piecewise', source: 'piecewise x if x > 0; minus x otherwise' },
  { label: 'Set builder', source: 'set of all x such that x is an element of real numbers and x > 0' },
  { label: 'Bayes', source: 'probability of A given B equals fraction probability of B given A times probability of A over probability of B' },
  { label: 'Euler', source: 'e to the i pi plus 1 equals 0' },
];
