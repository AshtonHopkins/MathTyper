import type { RewriteRule } from './rules.ts';
import { REWRITE_RULES } from './rules.ts';
import { LEXICON_WORDS } from '../grammar/lexicon.ts';
import { scan } from '../tokenizer/scanner.ts';
import { normalize } from '../normalizer/normalize.ts';

/**
 * Applying rewrite rules to a line.
 *
 * Word-level rather than token-level, deliberately. The input these run on is
 * text the tokenizer *failed* to make sense of — that is why a rewrite is being
 * attempted at all — so matching against the token stream would mean matching
 * against the parser's confusion. Words are what the user typed.
 *
 * Nothing here is applied automatically. A rewrite produces a proposal, which
 * the repair ladder offers and the user accepts, and which is compiled like
 * anything else. The compiler remains the source of truth.
 */

export interface RewriteMatch {
  readonly rule: RewriteRule;
  /** The whole line with the rule applied. */
  readonly result: string;
  /** Character span of the part that changed, for highlighting. */
  readonly span: { start: number; end: number };
}

interface Word {
  readonly text: string;
  readonly lower: string;
  readonly start: number;
  readonly end: number;
}

function splitWords(text: string): Word[] {
  const words: Word[] = [];
  const pattern = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    words.push({
      text: match[0],
      lower: match[0].toLowerCase(),
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return words;
}

const isSlot = (token: string): boolean => /^\$\d+$/.test(token);

/**
 * Matches a pattern against words starting at `from`.
 *
 * A slot followed by a literal binds the **shortest** run that lets the rest of
 * the pattern match, which is what keeps `the quotient of a plus b and c` from
 * letting `$1` swallow the `and`. A trailing slot takes everything remaining,
 * because there is nothing left to anchor against.
 */
function matchAt(
  pattern: readonly string[],
  words: readonly Word[],
  from: number,
): { slots: Map<string, string>; end: number } | undefined {
  const slots = new Map<string, string>();

  const walk = (p: number, w: number): number | undefined => {
    if (p === pattern.length) return w;

    const piece = pattern[p]!;
    if (!isSlot(piece)) {
      if (w >= words.length || words[w]!.lower !== piece) return undefined;
      return walk(p + 1, w + 1);
    }

    // A trailing slot takes everything left. Shortest-match is right for a slot
    // anchored by a literal after it, and wrong here: `add 1 to x squared` would
    // bind `$2` to `x` alone and strand the `squared` outside the rewrite.
    if (p === pattern.length - 1) {
      if (w >= words.length) return undefined;
      slots.set(piece, words.slice(w).map((x) => x.text).join(' '));
      return words.length;
    }

    // A medial slot binds the shortest run that lets the rest of the pattern
    // match, so `the quotient of a plus b and c` cannot swallow the `and`.
    for (let take = 1; w + take <= words.length; take++) {
      const bound = words.slice(w, w + take).map((x) => x.text).join(' ');
      slots.set(piece, bound);
      const end = walk(p + 1, w + take);
      if (end !== undefined) return end;
      slots.delete(piece);
    }
    return undefined;
  };

  const end = walk(0, from);
  return end === undefined ? undefined : { slots, end };
}

/**
 * Every rule that fires on this line, best first.
 *
 * "Best" is longest match: a rule consuming more of the line is a more specific
 * reading of it, and a specific reading should beat a general one.
 */
export function rewrite(
  source: string,
  rules: readonly RewriteRule[] = REWRITE_RULES,
): RewriteMatch[] {
  const words = splitWords(source);
  if (words.length === 0) return [];

  const matches: RewriteMatch[] = [];

  for (const rule of rules) {
    const pattern = rule.from.split(' ');

    for (let start = 0; start + 1 <= words.length; start++) {
      const found = matchAt(pattern, words, start);
      if (found === undefined) continue;

      // Substituted inside tokens, not only as whole ones: `d$2` is how a
      // differential is written, and splitting on spaces would leave it intact.
      const replacement = rule.to.replace(
        /\$\d+/g,
        (slot) => found.slots.get(slot) ?? slot,
      );

      const spanStart = words[start]!.start;
      const spanEnd = words[found.end - 1]!.end;

      matches.push({
        rule,
        result: source.slice(0, spanStart) + replacement + source.slice(spanEnd),
        span: { start: spanStart, end: spanEnd },
      });
      break; // one match per rule; the first is the leftmost
    }
  }

  return matches.sort((a, b) => b.span.end - b.span.start - (a.span.end - a.span.start));
}

/**
 * Words typed without their space: `sinx`, `xsquared`, `squareroot`.
 *
 * Tried at every split point, keeping only splits where **both** halves are
 * vocabulary the language knows. That constraint is what stops it firing on
 * ordinary algebra — `xy` splits into `x` and `y`, but neither is a lexicon word
 * and the parser already reads it correctly as a product.
 *
 * Longer left halves are preferred, so `squareroot` becomes `square root` rather
 * than `s quareroot`, and single letters are allowed on the left because `sinx`
 * and `xsquared` both need them.
 */
export function splitRunTogether(word: string): string[] {
  const lower = word.toLowerCase();

  // Never split what the compiler already understands.
  //
  // Checking the lexicon alone is not enough, and the gap bites in a way worth
  // recording: `varepsilon` is the variant ε and the tokenizer reads it whole,
  // but `var` became vocabulary when variance was added and `epsilon` always
  // was — so the splitter cheerfully offered `var epsilon`. Asking the tokenizer
  // rather than the word list means the rule tracks what the compiler can
  // actually read, including forms the lexicon never lists explicitly.
  if (isRecognised(lower)) return [];

  const results = splitParts(lower, 0);

  // Prefer fewer pieces, then the longest recognised trailing piece: `xsquared`
  // becomes `x squared`, never `x squa red` even if every fragment were a word.
  return results.sort((a, b) => {
    const piecesA = a.split(' ').length;
    const piecesB = b.split(' ').length;
    if (piecesA !== piecesB) return piecesA - piecesB;
    return b.slice(b.lastIndexOf(' ') + 1).length - a.slice(a.lastIndexOf(' ') + 1).length;
  });
}

/** How many pieces a run-together word may be broken into. `alphaplusbeta` needs three. */
const MAX_SPLIT_DEPTH = 3;

/**
 * Every way of cutting `word` into recognised pieces.
 *
 * A piece counts if it is lexicon vocabulary **or** a single letter, and at
 * least one piece in the result must be real vocabulary. That asymmetry is the
 * whole difficulty: `xsquared` needs the bare variable on the left and `sinx`
 * needs it on the right, so neither side can be privileged — but allowing bare
 * letters everywhere would split any string of characters into variables, which
 * is exactly what the compiler already does and what this is meant to catch.
 */
function splitParts(word: string, depth: number): string[] {
  if (depth >= MAX_SPLIT_DEPTH || word.length < 2) return [];

  const out: string[] = [];
  for (let cut = 1; cut < word.length; cut++) {
    const head = word.slice(0, cut);
    const tail = word.slice(cut);
    if (!isRealWord(head) && head.length !== 1) continue;

    if (isRealWord(tail) || tail.length === 1) out.push(`${head} ${tail}`);

    // The tail may itself be several words run together: `alphaplusbeta` is
    // `alpha` + `plusbeta`, and `plusbeta` is `plus` + `beta`.
    for (const rest of splitParts(tail, depth + 1)) out.push(`${head} ${rest}`);
  }

  // At least one piece has to be genuine vocabulary. Without this the split
  // degenerates into "every string is a product of variables", which is what the
  // compiler already does and what this exists to catch.
  return out.filter((candidate) => candidate.split(' ').some(isRealWord));
}

/**
 * Vocabulary, as opposed to a variable that happens to be a letter.
 *
 * The length check is load-bearing. Single letters leak into `LEXICON_WORDS`
 * through multi-word phrases — `a` appears in `there exists a`, `d` in a
 * differential — so without it `abcd` split into `a b c d` and `dx` into `d x`,
 * both of which the compiler already reads correctly as products.
 */
const isRealWord = (piece: string): boolean => piece.length >= 2 && LEXICON_WORDS.has(piece);

/**
 * Does the tokenizer make sense of this word as it stands?
 *
 * True when it normalises to a single token rather than shattering into one
 * identifier per letter. That covers vocabulary the lexicon lists, and also
 * forms it does not — `varepsilon`, `dx`, unicode — which is exactly the set
 * that must never be split.
 */
function isRecognised(word: string): boolean {
  const tokens = normalize(scan(word)).filter((t) => t.type !== 'eof');
  if (tokens.length !== 1) return false;
  return tokens[0]!.text.length === word.length;
}

/**
 * Rewrites a line by splitting the run-together words it contains.
 *
 * The all-at-once version comes first. `cosx plus sinx` has two of them, and
 * offering to fix one at a time means the user applies a repair, re-reads, and
 * applies another — the same reason `HeuristicProvider` leads with a combined
 * "fix all N words" suggestion.
 */
export function splitWordsInLine(source: string): string[] {
  const words = splitWords(source);
  const candidates: Array<{ word: (typeof words)[number]; split: string }> = [];

  for (const word of words) {
    const [best] = splitRunTogether(word.text);
    if (best !== undefined) candidates.push({ word, split: best });
  }
  if (candidates.length === 0) return [];

  const applyAll = (chosen: typeof candidates): string => {
    let out = '';
    let cursor = 0;
    for (const { word, split } of chosen) {
      out += source.slice(cursor, word.start) + split;
      cursor = word.end;
    }
    return out + source.slice(cursor);
  };

  const results = [applyAll(candidates)];

  // Then each on its own, for when only one of them was actually a mistake.
  if (candidates.length > 1) {
    for (const candidate of candidates) results.push(applyAll([candidate]));
  }
  return results;
}
