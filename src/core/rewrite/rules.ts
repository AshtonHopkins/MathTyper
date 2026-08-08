/**
 * Phrasings the grammar cannot express, and the canonical form they mean.
 *
 * Every rule here comes from a *measured* failure in `tests/eval/cases.ts`, not
 * from imagining how someone might write. That provenance matters: these rules
 * are also the training templates for the model, so anything invented here would
 * be taught to the model and then measured by an evaluation set drawn from the
 * same imagination — the circularity the whole method is built to avoid.
 *
 * ## Why rules rather than lexicon entries
 *
 * A synonym is a lexicon change: `antiderivative` *is* `integral`, one word for
 * one token, and the parser handles it with no help. These are different — they
 * restructure. `the reciprocal of x` is not a word meaning "one over"; it is a
 * phrase whose operand has to move. The lexicon cannot express that, and the
 * grammar should not grow a production for every English idiom.
 *
 * So they are rewrites: text in, canonical text out, offered as a suggestion and
 * compiled like anything the user typed. The compiler stays the source of truth.
 *
 * ## The held-out split
 *
 * Each rule is tagged `train` or `holdout`. Training data is generated from the
 * `train` rules only; the `holdout` ones are evaluated and never seen. If the
 * model repairs held-out patterns it learned the *class* of transformation; if
 * it only repairs trained ones it memorised.
 *
 * With no teacher model available, this split is the primary defence against
 * circularity and the experiment that decides whether the model ships. The
 * assignment is deliberately spread across shapes — reorderings, structural
 * rewrites and constants all appear in both groups — so the held-out set is a
 * fair sample rather than the leftovers.
 */

export type RuleGroup = 'train' | 'holdout';

export interface RewriteRule {
  readonly id: string;
  /**
   * Words to match, with `$1`/`$2` as slots.
   *
   * A slot before another literal binds the shortest run that lets the rest of
   * the pattern match; a trailing slot takes everything left. That keeps
   * `the quotient of a plus b and c` binding `$1` to `a plus b` rather than
   * swallowing the `and`.
   */
  readonly from: string;
  /** Canonical MathTyper English, referencing the same slots. */
  readonly to: string;
  /** Shown to the user as the reason. */
  readonly why: string;
  readonly group: RuleGroup;
  /**
   * A complete line the rule should fire on.
   *
   * Defaults to `from` with each slot filled by a variable, which is right for
   * most rules. Some rewrite a *fragment* that only compiles in context — `as $1
   * gets large` is not an expression by itself — and those need a real example,
   * or the test asserting that every rule produces compilable output would be
   * asserting something false.
   *
   * These are also the seeds the dataset generator paraphrases from, so an
   * example is a test, a piece of documentation, and training data at once.
   */
  readonly example?: string;
}

export const REWRITE_RULES: readonly RewriteRule[] = [
  // --- named operations that move their operand ----------------------------
  { id: 'square-of', from: 'the square of $1', to: '$1 squared', why: '“the square of x” is x squared', group: 'train' },
  { id: 'cube-of', from: 'the cube of $1', to: '$1 cubed', why: '“the cube of x” is x cubed', group: 'holdout' },
  { id: 'reciprocal', from: 'the reciprocal of $1', to: '1 over $1', why: 'a reciprocal is one over the value', group: 'train' },
  { id: 'inverse-of', from: 'the inverse of $1', to: '$1 inverse', why: 'the inverse is written after what it inverts', group: 'train' },
  { id: 'negation', from: 'the negation of $1', to: 'negative $1', why: 'a negation is a leading minus', group: 'holdout' },
  { id: 'modulus', from: 'the modulus of $1', to: 'absolute value of $1', why: 'modulus and absolute value are the same thing', group: 'train' },
  { id: 'conjugate-of', from: 'the conjugate of $1', to: '$1 conjugate', why: 'the conjugate is written after its operand', group: 'train' },
  { id: 'gradient-of', from: 'the gradient of $1', to: 'nabla $1', why: 'the gradient is ∇ applied to the field', group: 'holdout' },
  { id: 'factorial-of', from: 'the factorial of $1', to: '$1 factorial', why: 'a factorial follows its operand', group: 'train' },
  { id: 'exponential', from: 'the exponential of $1', to: 'exp of $1', why: 'the exponential function is exp', group: 'train' },
  { id: 'logarithm', from: 'the logarithm of $1', to: 'log of $1', why: 'the logarithm function is log', group: 'holdout' },
  { id: 'magnitude-of', from: 'the magnitude of $1', to: 'absolute value of $1', why: 'magnitude is written with bars', group: 'train' },
  { id: 'transpose-of', from: 'the transpose of $1', to: '$1 transpose', why: 'the transpose follows its matrix', group: 'holdout' },
  { id: 'determinant-of', from: 'the determinant $1', to: 'determinant of $1', why: 'the determinant needs “of”', group: 'train' },
  { id: 'cardinality-of', from: 'the cardinality $1', to: 'cardinality of $1', why: 'cardinality needs “of”', group: 'train' },

  // --- two-operand phrases -------------------------------------------------
  { id: 'quotient', from: 'the quotient of $1 and $2', to: '$1 over $2', why: 'a quotient is a division', group: 'train' },
  { id: 'product-of', from: 'the product of $1 and $2', to: '$1 times $2', why: 'a product is a multiplication', group: 'train' },
  { id: 'difference', from: 'the difference of $1 and $2', to: '$1 minus $2', why: 'a difference is a subtraction', group: 'holdout' },
  { id: 'sum-of-two', from: 'the sum of $1 and $2', to: '$1 plus $2', why: 'a sum of two things is an addition', group: 'train' },
  { id: 'ratio-of', from: 'the ratio of $1 to $2', to: '$1 over $2', why: 'a ratio is a division', group: 'holdout' },

  // --- imperative arithmetic ------------------------------------------------
  { id: 'add-to', from: 'add $1 to $2', to: '$2 plus $1', why: 'written as an addition', group: 'train' },
  { id: 'subtract-from', from: 'subtract $1 from $2', to: '$2 minus $1', why: 'written as a subtraction', group: 'train' },
  { id: 'multiply-by', from: 'multiply $1 by $2', to: '$1 times $2', why: 'written as a multiplication', group: 'holdout' },
  { id: 'divide-by', from: 'divide $1 by $2', to: '$1 over $2', why: 'written as a division', group: 'train' },
  { id: 'raise-to', from: 'raise $1 to the $2', to: '$1 to the power of $2', why: 'written as an exponent', group: 'train' },

  // --- exponent phrasings ---------------------------------------------------
  { id: 'second-power', from: '$1 to the second power', to: '$1 squared', why: 'the second power is a square', group: 'train' },
  { id: 'third-power', from: '$1 to the third power', to: '$1 cubed', why: 'the third power is a cube', group: 'holdout' },
  { id: 'all-squared', from: '$1 all squared', to: '$1 squared', why: '“all squared” squares the whole term', group: 'train' },
  { id: 'multiplied-itself', from: '$1 multiplied by itself', to: '$1 squared', why: 'a number times itself is its square', group: 'holdout' },
  { id: 'raised-bare', from: '$1 raised $2', to: '$1 to the power of $2', why: '“raised” needs “to the power of”', group: 'train' },

  // --- roots ----------------------------------------------------------------
  { id: 'third-root', from: 'the third root of $1', to: 'cube root of $1', why: 'the third root is the cube root', group: 'train' },
  { id: 'second-root', from: 'the second root of $1', to: 'square root of $1', why: 'the second root is the square root', group: 'holdout' },

  // --- application ----------------------------------------------------------
  { id: 'value-at', from: 'the value of $1 at $2', to: '$1 of $2', why: 'evaluating a function is application', group: 'train' },
  { id: 'evaluated-at', from: '$1 evaluated at $2', to: '$1 of $2', why: 'evaluating a function is application', group: 'train' },

  // --- named constants ------------------------------------------------------
  { id: 'identity-matrix', from: 'the identity matrix', to: 'I', why: 'the identity matrix is written I', group: 'train' },
  { id: 'zero-matrix', from: 'the zero matrix', to: '0', why: 'the zero matrix is written 0', group: 'holdout' },

  // --- set and relation phrasings ------------------------------------------
  { id: 'in-the-set', from: '$1 is in the set $2', to: '$1 is an element of $2', why: 'membership is written with ∈', group: 'train' },
  { id: 'element-missing-an', from: '$1 is element of $2', to: '$1 is an element of $2', why: 'the phrase needs “an”', group: 'train' },
  { id: 'geq-missing-to', from: '$1 is greater than or equal $2', to: '$1 greater than or equal to $2', why: 'the phrase needs “to”', group: 'holdout' },
  { id: 'leq-missing-to', from: '$1 is less than or equal $2', to: '$1 less than or equal to $2', why: 'the phrase needs “to”', group: 'train' },
  { id: 'set-containing', from: 'the set containing $1', to: 'set of $1', why: 'a set literal is written “set of”', group: 'train' },

  // --- calculus phrasings ---------------------------------------------------
  { id: 'integrate-wrt', from: 'integrate $1 with respect to $2', to: 'integral of $1 d$2', why: 'the differential names the variable', group: 'train', example: 'integrate x squared with respect to x' },
  { id: 'take-derivative', from: 'take the derivative of $1', to: 'derivative of $1', why: '“take” is not part of the notation', group: 'train' },
  { id: 'laplacian', from: 'the laplacian of $1', to: 'del squared $1', why: 'the Laplacian is ∇²', group: 'holdout' },
  { id: 'gets-large', from: 'as $1 gets large', to: 'as $1 approaches infinity', why: '“gets large” means the limit at infinity', group: 'holdout', example: 'limit of 1 over n as n gets large' },
];

/** The rules the dataset generator is allowed to see. */
export const TRAINING_RULES: readonly RewriteRule[] = REWRITE_RULES.filter((r) => r.group === 'train');

/** Never used to generate training data; the generalisation test. */
export const HELD_OUT_RULES: readonly RewriteRule[] = REWRITE_RULES.filter((r) => r.group === 'holdout');

/** The line a rule should fire on: its own example, or slots filled with variables. */
export function exampleFor(rule: RewriteRule): string {
  if (rule.example !== undefined) return rule.example;
  const names = ['x', 'y', 'z'];
  return rule.from.replace(/\$(\d+)/g, (_, n: string) => names[Number(n) - 1] ?? 'x');
}
