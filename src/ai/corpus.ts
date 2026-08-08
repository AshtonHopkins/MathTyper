import type { Suggestion } from './types.ts';

/**
 * The local corpus: what this user actually typed, and what fixed it.
 *
 * Every pair here is produced as a side effect of ordinary use — someone types
 * something the compiler cannot read, edits it until it works, and that
 * before/after pair is a labelled training example nobody had to annotate. It is
 * the only source of evidence about how *this* person writes mathematics, as
 * opposed to how the language was designed to be written.
 *
 * ## Privacy
 *
 * Local only, permanently. Nothing here is transmitted anywhere, by anything, at
 * any time; there is no network code in this module and no caller that adds any.
 * The store is plain JSON under one key so it can be read, edited or deleted
 * with the browser's own tools — inspectability is the point, because a promise
 * about data you cannot see is not worth much.
 *
 * Mathematics can be sensitive: an unpublished proof is somebody's work. If
 * contribution is ever offered it must be explicit, reviewable pair by pair, and
 * off by default.
 */

export interface CorrectionPair {
  /** What the user typed that did not work. */
  readonly before: string;
  /** What they changed it to. */
  readonly after: string;
  /** Milliseconds since epoch, for ageing the store. */
  readonly at: number;
  /** How the correction came about, so accepted suggestions can be weighted. */
  readonly origin: 'edit' | 'accepted-suggestion';
}

const KEY = 'mathtyper.corpus.v1';

/**
 * Bounded so the store cannot grow without limit in a long-lived browser
 * profile. Oldest entries go first: recent habits describe the user better than
 * what they typed a year ago.
 */
const LIMIT = 400;

export function loadCorpus(): CorrectionPair[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isPair);
  } catch {
    // A corrupted store is not worth an error path in an editor. Losing learned
    // corrections is recoverable; failing to start is not.
    return [];
  }
}

function isPair(value: unknown): value is CorrectionPair {
  if (typeof value !== 'object' || value === null) return false;
  const pair = value as Record<string, unknown>;
  return (
    typeof pair.before === 'string' &&
    typeof pair.after === 'string' &&
    typeof pair.at === 'number' &&
    (pair.origin === 'edit' || pair.origin === 'accepted-suggestion')
  );
}

function save(pairs: readonly CorrectionPair[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(pairs.slice(-LIMIT)));
  } catch {
    // Quota exhausted, or storage disabled. Both are survivable.
  }
}

/**
 * Records a correction, replacing any earlier one for the same input.
 *
 * Replacing rather than appending matters: a user who fixes the same mistake
 * three different ways should end up with their most recent preference, not a
 * store where the oldest attempt outvotes it.
 */
export function recordCorrection(pair: CorrectionPair): CorrectionPair[] {
  const existing = loadCorpus().filter((p) => p.before !== pair.before);
  const next = [...existing, pair];
  save(next);
  return next;
}

export function clearCorpus(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to do; the store is already unreachable.
  }
}

/** Exported so a future review screen can show exactly what is held. */
export const CORPUS_STORAGE_KEY = KEY;

export interface RetrievalHit {
  readonly pair: CorrectionPair;
  /** 0–1, where 1 is an exact match on the failing text. */
  readonly score: number;
}

/**
 * Finds past corrections that look like the current failure.
 *
 * Scored on token overlap rather than edit distance, because the failures worth
 * retrieving differ by *phrasing*, not by spelling — `the integral of f from a
 * to b` and `the integral of g from 0 to 1` are the same mistake and are far
 * apart character by character. Edit distance already has its own rung; this one
 * exists to catch what that rung structurally cannot.
 */
export function retrieve(source: string, corpus: readonly CorrectionPair[], limit = 3): RetrievalHit[] {
  const wanted = shape(source);
  if (wanted.length === 0) return [];

  const hits: RetrievalHit[] = [];
  for (const pair of corpus) {
    const have = shape(pair.before);
    if (have.length === 0) continue;

    const overlap = have.filter((token) => wanted.includes(token)).length;
    const score = (2 * overlap) / (have.length + wanted.length);
    if (score >= MIN_SIMILARITY) hits.push({ pair, score });
  }

  return hits
    .sort((a, b) => b.score - a.score || b.pair.at - a.pair.at)
    .slice(0, limit);
}

/**
 * How alike two failures must be before one is evidence about the other.
 *
 * Deliberately high. Sharing a token or two means almost nothing here — `x
 * squarred` and `x cubd` have the same shape and completely different answers —
 * and a store that answers loosely is worse than one that stays quiet, because
 * a confident wrong suggestion costs more attention than a missing one.
 */
const MIN_SIMILARITY = 0.6;

/**
 * Two filters were tried here and both were rejected by measurement.
 *
 * The motivating failure is real: shape matching once answered `the reciprocal
 * of x` with `derivative of f with respect to x`, because both are `the ⟨word⟩
 * of ⟨var⟩` and the one word carrying all the meaning was the one that did not
 * match. Against 122 evaluation cases, with precision as `correct / offered`:
 *
 *   no extra filter          39 resolved, 94 offered, 36.2% precision
 *   content-word overlap     37 resolved, 87 offered, 36.8% precision
 *   relative edit distance   36 resolved, 89 offered, 34.8% precision
 *
 * Neither paid for itself — one bought 0.6 points of precision for two working
 * repairs, the other lost on both axes. Kept out rather than kept and justified,
 * and recorded here so the next person does not re-derive the same idea.
 *
 * The right fix is upstream anyway: `the reciprocal of x` should be handled by a
 * rewrite rule, and then retrieval never sees it.
 */

/**
 * The shape of an input: its words with variables and numbers flattened.
 *
 * Normalising these is what lets one recorded correction cover a pattern rather
 * than a literal string — the same idea as ambiguity signatures, applied to
 * retrieval. Without it, fixing `the integral of f from a to b` would teach the
 * store nothing about `the integral of g from 0 to 1`.
 */
function shape(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\\]+/)
    .filter((word) => word.length > 0)
    .map((word) => (/^\d+(\.\d+)?$/.test(word) ? '#' : word.length === 1 ? '_' : word));
}

/** Turns a retrieval hit into a suggestion, with confidence carried through. */
export function hitToSuggestion(hit: RetrievalHit, index: number): Suggestion {
  return {
    id: `retrieval-${index}`,
    replacement: hit.pair.after,
    label: 'What you used last time',
    rationale: `You wrote “${hit.pair.before}” before and changed it to this.`,
    // Retrieval is evidence from the user's own history, so it outranks a guess
    // — but never an exact structural fix, which is why it sits below 0.9.
    confidence: Math.min(0.88, 0.55 + hit.score * 0.35),
    origin: 'heuristic',
  };
}
