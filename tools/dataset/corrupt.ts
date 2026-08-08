import type { Rng } from '../../src/core/verbalize/paraphrase.ts';
import { LEXICON_WORDS } from '../../src/core/grammar/lexicon.ts';

/**
 * The noise channel: how people mistype mathematics.
 *
 * Every corruption here is modelled on a category measured in
 * `tests/eval/cases.ts`, not invented. That distinction is the whole point —
 * the evaluation set was written by probing the real compiler for what actually
 * fails, so shaping the training noise to match it means the model practises on
 * the distribution it will face rather than on the one that was easiest to code.
 *
 * The categories and their observed share, from the original 122 failures:
 *
 *   typo             16%   `intergal`, `sqaure root`
 *   phrasing         12%   handled by `paraphrase.ts`, not here
 *   dropped word      6%   `integral 0 to 1 x squared` — no `from`, `of`, `dx`
 *   spoken            9%   `eks squared`, `sine of theta`
 *   run-together      7%   `xsquared`, `sinx`
 *   preposition       8%   `with respect of x`, `sum for i equals`
 *   abbreviation      6%   `deriv`, `wrt`, `inf`
 *
 * What is deliberately *not* modelled: half-remembered LaTeX. It is a real
 * category, but generating it needs a LaTeX reader to produce the paired target,
 * which does not exist yet — see the roadmap.
 */

/** QWERTY neighbours, for typos that look like typos rather than noise. */
const NEIGHBOURS: Readonly<Record<string, string>> = {
  a: 'qwsz', b: 'vghn', c: 'xdfv', d: 'serfcx', e: 'wsdr', f: 'drtgvc',
  g: 'ftyhbv', h: 'gyujnb', i: 'ujko', j: 'huikmn', k: 'jiolm', l: 'kop',
  m: 'njk', n: 'bhjm', o: 'iklp', p: 'ol', q: 'wa', r: 'edft',
  s: 'awedxz', t: 'rfgy', u: 'yhji', v: 'cfgb', w: 'qase', x: 'zsdc',
  y: 'tghu', z: 'asx',
};

/** Letter names people write out when dictating or typing phonetically. */
const SPOKEN_LETTERS: Readonly<Record<string, string>> = {
  x: 'eks', y: 'why', z: 'zee', a: 'ay', b: 'bee', c: 'see',
};

/** Function names as they are said rather than written. */
const SPOKEN_FUNCTIONS: Readonly<Record<string, string>> = {
  sin: 'sine', cos: 'cosine', tan: 'tangent', log: 'logarithm', ln: 'natural log',
};

const ABBREVIATIONS: Readonly<Record<string, string>> = {
  derivative: 'deriv', integral: 'int', infinity: 'inf', 'with respect to': 'wrt',
  probability: 'prob', 'absolute value': 'abs', determinant: 'det',
  'square root': 'sqrt', limit: 'lim', squared: 'sq',
};

/** Prepositions people reach for that the grammar does not accept. */
const WRONG_PREPOSITIONS: ReadonlyArray<readonly [string, string]> = [
  ['with respect to', 'with respect of'],
  ['from', 'for'],
  ['as', 'when'],
  ['approaches', 'tends'],
  ['of', 'for'],
  ['to', 'until'],
  ['is an element of', 'is element of'],
];

/** Words whose removal leaves input that is lexically fine and structurally wrong. */
const DROPPABLE = ['from', 'of', 'to', 'the', 'as'];

export type CorruptionKind =
  | 'typo'
  | 'dropped-word'
  | 'spoken'
  | 'run-together'
  | 'preposition'
  | 'abbreviation';

export interface Corruption {
  readonly text: string;
  readonly kind: CorruptionKind;
}

/**
 * Corrupts one line, or returns `undefined` when nothing applied.
 *
 * Returning `undefined` rather than the input unchanged matters: a training pair
 * whose input equals its target teaches the model that some broken-looking input
 * needs no repair, which is the opposite of the lesson intended. The caller
 * drops those.
 */
export function corrupt(text: string, rng: Rng): Corruption | undefined {
  /**
   * Weighted toward what the rungs above the model cannot do, not toward the
   * overall failure distribution.
   *
   * Typos are the largest measured category — 16% of real failures — and edit
   * distance already repairs 85% of them. Training the model on them would spend
   * its capacity re-learning what a 200-line Levenshtein matcher does perfectly,
   * and a model that gets `intergal` wrong 5% of the time is a regression
   * against a rung that never does.
   *
   * So typos stay in the mix — the model should not be *surprised* by one — but
   * at roughly their honest share rather than amplified. The weight goes to the
   * categories the ladder scores near zero on.
   */
  const kinds: CorruptionKind[] = [
    'typo',
    'dropped-word', 'dropped-word',
    'spoken', 'spoken',
    'run-together', 'run-together',
    'preposition', 'preposition',
    'abbreviation', 'abbreviation',
  ];

  const kind = rng.pick(kinds);
  const out = apply(text, kind, rng);
  return out === undefined || out === text ? undefined : { text: out, kind };
}

function apply(text: string, kind: CorruptionKind, rng: Rng): string | undefined {
  switch (kind) {
    case 'typo':
      return typo(text, rng);
    case 'dropped-word':
      return dropWord(text, rng);
    case 'spoken':
      return spoken(text, rng);
    case 'run-together':
      return runTogether(text, rng);
    case 'preposition':
      return wrongPreposition(text, rng);
    case 'abbreviation':
      return abbreviate(text, rng);
  }
}

/**
 * One misspelling in one word, biased toward long words.
 *
 * Short words are left alone because a one-character change to a two-letter word
 * usually produces a different valid word rather than a typo — and `dx` becoming
 * `dz` is a different expression, not a mistake to be corrected.
 */
function typo(text: string, rng: Rng): string | undefined {
  const words = text.split(' ');
  const candidates = words
    .map((word, index) => ({ word, index }))
    .filter(({ word }) => word.length >= 5 && /^[a-z]+$/i.test(word));
  if (candidates.length === 0) return undefined;

  const { word, index } = rng.pick(candidates);
  const at = 1 + Math.floor(rng.next() * (word.length - 2));
  const letter = word[at]!.toLowerCase();

  const roll = rng.next();
  const damaged =
    roll < 0.4 && NEIGHBOURS[letter] !== undefined
      ? // Adjacent key.
        word.slice(0, at) + rng.pick([...NEIGHBOURS[letter]!]) + word.slice(at + 1)
      : roll < 0.7
        ? // Transposition — the commonest real typing error.
          word.slice(0, at) + word[at + 1]! + word[at]! + word.slice(at + 2)
        : roll < 0.85
          ? // Dropped letter.
            word.slice(0, at) + word.slice(at + 1)
          : // Doubled letter.
            word.slice(0, at) + word[at]! + word.slice(at);

  words[index] = damaged;
  return words.join(' ');
}

/** Removes a structural word, leaving input that is lexically perfect. */
function dropWord(text: string, rng: Rng): string | undefined {
  const words = text.split(' ');
  const candidates = words
    .map((word, index) => ({ word, index }))
    .filter(({ word }) => DROPPABLE.includes(word.toLowerCase()));
  if (candidates.length === 0) return undefined;

  const { index } = rng.pick(candidates);
  return [...words.slice(0, index), ...words.slice(index + 1)].join(' ');
}

/** Phonetic spellings: `eks squared`, `sine of theta`. */
function spoken(text: string, rng: Rng): string | undefined {
  const words = text.split(' ');
  const candidates = words
    .map((word, index) => ({ word: word.toLowerCase(), index }))
    .filter(({ word }) => SPOKEN_LETTERS[word] !== undefined || SPOKEN_FUNCTIONS[word] !== undefined);
  if (candidates.length === 0) return undefined;

  const { word, index } = rng.pick(candidates);
  words[index] = SPOKEN_LETTERS[word] ?? SPOKEN_FUNCTIONS[word]!;
  return words.join(' ');
}

/** Joins two adjacent words, at least one of which is real vocabulary. */
function runTogether(text: string, rng: Rng): string | undefined {
  const words = text.split(' ');
  const joinable: number[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    const left = words[i]!.toLowerCase();
    const right = words[i + 1]!.toLowerCase();
    if (!/^[a-z]+$/.test(left) || !/^[a-z]+$/.test(right)) continue;
    // At least one side has to be vocabulary, mirroring what the splitter can
    // undo — joining two bare variables produces `xy`, which is a product.
    if (LEXICON_WORDS.has(left) || LEXICON_WORDS.has(right)) joinable.push(i);
  }
  if (joinable.length === 0) return undefined;

  const at = rng.pick(joinable);
  return [...words.slice(0, at), words[at]! + words[at + 1]!, ...words.slice(at + 2)].join(' ');
}

function wrongPreposition(text: string, rng: Rng): string | undefined {
  const applicable = WRONG_PREPOSITIONS.filter(([right]) =>
    new RegExp(`\\b${right}\\b`, 'i').test(text),
  );
  if (applicable.length === 0) return undefined;

  const [right, wrong] = rng.pick(applicable);
  return text.replace(new RegExp(`\\b${right}\\b`, 'i'), wrong);
}

function abbreviate(text: string, rng: Rng): string | undefined {
  const applicable = Object.entries(ABBREVIATIONS).filter(([long]) =>
    new RegExp(`\\b${long}\\b`, 'i').test(text),
  );
  if (applicable.length === 0) return undefined;

  const [long, short] = rng.pick(applicable);
  return text.replace(new RegExp(`\\b${long}\\b`, 'i'), short);
}
