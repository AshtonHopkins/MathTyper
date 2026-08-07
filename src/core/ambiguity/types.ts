import type { Span } from '../ast/span.ts';

/**
 * Ambiguity handling, the product's central promise: **never silently guess**.
 *
 * When a construct admits more than one valid reading, the parser does three
 * things at once:
 *
 *   1. proceeds with a **documented default**, so output always exists and
 *      typing never blocks on a modal;
 *   2. records the alternatives, so the editor can offer them;
 *   3. consults any previously recorded choice, so the user is asked once.
 *
 * The key design decision is that a resolution is keyed by a **pattern
 * signature** — the ambiguity kind plus the normalised text of the ambiguous
 * region — rather than by source offsets. Offsets shift on every edit, so an
 * offset-keyed choice would be forgotten as soon as the user typed anything
 * before it. A signature survives edits and, better, generalises: choosing
 * `sin(x²)` once applies to the next `sin y squared` too.
 */
export type AmbiguityKind =
  | 'function-postfix'
  | 'function-juxtaposition'
  | 'division-juxtaposition'
  | 'bigop-extent'
  | 'root-extent'
  | 'power-chain'
  | 'differential-binding';

export interface AmbiguityChoice {
  /** Stable within its record; part of the persisted resolution. */
  readonly id: string;
  /** Short label for the chooser, e.g. "sin(x²)". */
  readonly label: string;
  /** One-line explanation of the reading. */
  readonly description: string;
}

export interface AmbiguityRecord {
  readonly kind: AmbiguityKind;
  /** Stable key used to persist and recall the user's choice. */
  readonly signature: string;
  /** The source region the alternatives disagree about. */
  readonly span: Span;
  readonly question: string;
  readonly choices: readonly AmbiguityChoice[];
  /** The choice actually used for this parse. */
  readonly selected: string;
  /** Whether `selected` came from a recorded user choice or from the default. */
  readonly resolvedByUser: boolean;
}

/** A user's recorded decisions, keyed by signature. */
export type ResolutionMap = ReadonlyMap<string, string>;

/**
 * Builds the signature for an ambiguity site.
 *
 * Whitespace is collapsed and case folded so that `sin X  squared` and
 * `sin x squared` share a resolution — the reading a user wants does not depend
 * on how they spaced or capitalised it.
 */
export function ambiguitySignature(kind: AmbiguityKind, sourceText: string): string {
  return `${kind}:${sourceText.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}
