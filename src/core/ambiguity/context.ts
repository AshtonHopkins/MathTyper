import type { Span } from '../ast/span.ts';
import type { AmbiguityChoice, AmbiguityKind, AmbiguityRecord, ResolutionMap } from './types.ts';
import { ambiguitySignature } from './types.ts';

/**
 * Collects ambiguity sites during a parse and answers, for each one, which
 * reading to use.
 *
 * The parser calls `choose` at every genuinely ambiguous decision point and
 * continues immediately with whatever comes back — it never waits, never
 * branches into a parse forest, and never asks the user mid-keystroke. That is
 * what keeps the pipeline synchronous and sub-millisecond while still honouring
 * "never silently guess": the guess is recorded, surfaced, and reversible.
 */
export class AmbiguityContext {
  private readonly records: AmbiguityRecord[] = [];
  private readonly seen = new Set<string>();

  constructor(
    private readonly source: string,
    private readonly resolutions: ResolutionMap = new Map(),
  ) {}

  /**
   * Registers an ambiguity and returns the id of the choice to parse with:
   * the user's recorded preference when one exists, otherwise `defaultId`.
   *
   * Duplicate signatures within one parse are recorded once but still answered,
   * so `sin x squared + sin y squared` produces one chip, not two.
   */
  choose(
    kind: AmbiguityKind,
    span: Span,
    question: string,
    choices: readonly AmbiguityChoice[],
    defaultId: string,
  ): string {
    const text = this.source.slice(span.start, span.end);
    const signature = ambiguitySignature(kind, text);

    const recorded = this.resolutions.get(signature);
    const valid = recorded !== undefined && choices.some((c) => c.id === recorded);
    const selected = valid ? recorded : defaultId;

    if (!this.seen.has(signature)) {
      this.seen.add(signature);
      this.records.push({
        kind,
        signature,
        span,
        question,
        choices,
        selected,
        resolvedByUser: valid,
      });
    }
    return selected;
  }

  get all(): readonly AmbiguityRecord[] {
    return this.records;
  }

  /** Sites the user has not decided yet — what the editor should surface. */
  get unresolved(): readonly AmbiguityRecord[] {
    return this.records.filter((r) => !r.resolvedByUser);
  }
}
