import type { Block } from '../core/document/blocks.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import { needsRepair, needsRepairWhenSettled, unknownVocabulary } from './index.ts';
import { rewrite } from '../core/rewrite/engine.ts';

/**
 * Which line, if any, the repair layer should work on.
 *
 * Pure and exported so the rule can be tested without mounting React, because
 * the rule is where the interesting bug was. Repair used to run over the whole
 * document, and prose compiles like everything else — into a product of
 * single-letter variables — so the panel cheerfully offered to turn `line` into
 * `nine` and `real` into `reals`. Suggesting corruption of someone's sentences
 * is the worst thing this layer can do, and it looked completely plausible in
 * the UI.
 *
 * Prose blocks are therefore never candidates. Not de-prioritised: invisible.
 */

export interface RepairTarget {
  /** Index of the source line, for splicing the accepted suggestion back in. */
  readonly line: number;
  readonly source: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly unknownWords: readonly string[];
  /**
   * True for a hard failure — an error or unknown vocabulary — as opposed to a
   * merely incomplete expression. Drives whether a spinner is worth showing.
   */
  readonly hardFailure: boolean;
}

/**
 * The first mathematics block that needs help.
 *
 * One at a time rather than all at once: a panel listing repairs for six
 * different lines is a list to triage rather than an answer, and the user is
 * looking at one line anyway.
 */
export function firstRepairTarget(blocks: readonly Block[]): RepairTarget | undefined {
  for (const block of blocks) {
    if (block.kind !== 'Math') continue;
    if (block.source.trim().length === 0) continue;

    const unknownWords = unknownVocabulary(block.source);
    const { diagnostics, partial } = block.result;

    // A matching rewrite rule is its own reason to consult the ladder.
    //
    // The gate asks "did the compiler fail?", and the hardest failures are the
    // ones where it did not: `the product of a and b` compiles cleanly into a
    // big-operator product over a conjunction. No diagnostic, no hole, nothing
    // for the gate to see. A rule written from an observed failure *is* the
    // detection, so it is allowed to speak even when the gate stays shut.
    if (!needsRepairWhenSettled(diagnostics, unknownWords, partial) && !hasRewrite(block.source)) {
      continue;
    }

    return {
      line: block.line,
      source: block.source,
      diagnostics,
      unknownWords,
      hardFailure: needsRepair(diagnostics, unknownWords),
    };
  }
  return undefined;
}

/**
 * Does any rewrite rule fire on this line?
 *
 * Only the match matters here, not the result — whether the proposal is worth
 * offering is `RewriteProvider`'s decision, and duplicating that judgement would
 * mean two places to keep in step.
 */
const hasRewrite = (source: string): boolean => rewrite(source).length > 0;
