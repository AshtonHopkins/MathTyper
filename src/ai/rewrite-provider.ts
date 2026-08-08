import type { AiProvider, RepairRequest, Suggestion } from './types.ts';
import { rewrite, splitWordsInLine } from '../core/rewrite/engine.ts';
import { compile } from '../core/pipeline/compile.ts';
import { isPartial } from '../core/ast/visitor.ts';

/**
 * Rung ②.5: phrasings the grammar cannot express, rewritten to ones it can.
 *
 * Sits between edit distance and retrieval, and the position is the point. These
 * rules are deterministic and exact — `the reciprocal of x` means `1 over x`
 * every time — so they should answer before anything that guesses. Edit distance
 * still goes first because a misspelling is a cheaper explanation than a
 * restructuring, and `the sqare of x` should be read as a typo before it is read
 * as a phrase.
 *
 * **Every proposal is compiled before it is offered.** That is the verification
 * rung applied one level early, and it costs ~7 µs per candidate. A rule that
 * fires on input it does not really fit produces something that fails to parse,
 * and the user never sees it — which means a rule can be added without having to
 * prove in advance that it never over-matches.
 */
export class RewriteProvider implements AiProvider {
  readonly id = 'rewrite';
  readonly label = 'Known phrasings';
  readonly available = true;

  repair(request: RepairRequest, _signal: AbortSignal): Promise<Suggestion[]> {
    const suggestions: Suggestion[] = [];
    const seen = new Set<string>([request.source]);

    for (const match of rewrite(request.source)) {
      if (seen.has(match.result)) continue;
      if (!improves(request.source, match.result)) continue;
      seen.add(match.result);

      suggestions.push({
        id: `rewrite-${match.rule.id}`,
        replacement: match.result,
        label: match.rule.why,
        rationale: `“${request.source.slice(match.span.start, match.span.end)}” can be written this way.`,
        span: match.span,
        // Below a distance-1 typo fix (0.95) and above retrieval's ceiling
        // (0.88): a rule is exact, but a misspelling is the likelier story.
        confidence: 0.92,
        origin: 'heuristic',
      });
    }

    // Run-together words are a separate deterministic pass rather than a rule,
    // because the pattern is positional rather than lexical: any word may be two
    // words stuck together, and there is nothing to write a `from` pattern for.
    for (const split of splitWordsInLine(request.source)) {
      if (seen.has(split) || !improves(request.source, split)) continue;
      seen.add(split);

      suggestions.push({
        id: `split-${split}`,
        replacement: split,
        label: 'Add the missing space',
        rationale: 'Two words the language knows were typed as one.',
        confidence: 0.9,
        origin: 'heuristic',
      });
    }

    return Promise.resolve(suggestions);
  }
}

/**
 * Is the proposal actually better than what the user typed?
 *
 * A rewrite has to *compile* — no errors, no holes — and the original has to
 * not. Without the second half a rule could fire on working input and offer to
 * change it, which is the false-positive behaviour the whole ladder is built to
 * avoid: input that already works must never attract a suggestion.
 */
function improves(source: string, candidate: string): boolean {
  const after = compile(candidate);
  if (after.diagnostics.some((d) => d.severity === 'error')) return false;
  if (isPartial(after.ast)) return false;

  const before = compile(source);

  // Broken input is the easy case: anything that compiles beats it.
  if (
    before.diagnostics.some((d) => d.severity === 'error') ||
    before.diagnostics.some((d) => d.code === 'shattered-word') ||
    isPartial(before.ast)
  ) {
    return true;
  }

  /**
   * The hard case, and the reason rewrites are not gated like the other rungs.
   *
   * `the product of a and b` compiles perfectly — into `∏ a ∧ b`, a big-operator
   * product over a conjunction, which is not remotely what was written. No
   * diagnostic fires, so the repair gate stays shut and every rung below it is
   * skipped. Measured: 21 of 122 failures reach no rung at all, and this is a
   * large part of why.
   *
   * A rule matching *is* the detection. The lexicon cannot know that `the
   * product of` is a phrase rather than a big operator, but a rule written from
   * an observed failure does. So a clean-but-different reading is worth
   * offering — as a suggestion the user can ignore, never as a silent change.
   *
   * The safety property is unchanged and asserted over all 170 corpus entries:
   * input that already produces the right answer must attract nothing. A rule
   * firing there would be a rule that is too broad, and the test says so.
   */
  return after.latex !== before.latex;
}
