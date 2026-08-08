/**
 * The evaluation set: input that fails, paired with what should have happened.
 *
 * This is the measuring instrument for the whole interpretation effort, and it
 * is deliberately hand-authored. A generated evaluation set measures whether a
 * model learned the generator, which is a fact about the generator and not about
 * the language — so this file exists *before* `paraphrase()` and `corrupt()` do,
 * and must not be regenerated from them later.
 *
 * ## What `gold` means
 *
 * The canonical MathTyper English a correct repair should produce. Not LaTeX:
 * the architecture has the model propose input for the compiler, never output
 * from it, so the target is text the user could have typed themselves.
 *
 * `latex` is what `gold` actually compiles to, filled in by the compiler rather
 * than by hand and asserted in `eval.test.ts`. That assertion matters more than
 * it looks — an unreachable gold target would score every repair as a failure
 * forever, and the error would look like a model problem.
 *
 * ## Cases graduate; the set does not shrink
 *
 * Every entry here failed **when it was authored**. Some no longer do, because
 * the compiler learned the vocabulary — `antiderivative of f` is a lexicon entry
 * now, not a repair. Those cases stay in this file.
 *
 * Removing them would shrink the denominator and make the headline percentage
 * incomparable between phases, which is worse than useless in a measurement
 * whose whole job is tracking progress. The harness instead reports three
 * outcomes against a fixed denominator:
 *
 *   **compiles**  the compiler now reads it correctly, unaided
 *   **repaired**  the ladder proposed the gold reading
 *   **failing**   neither
 *
 * `resolved = compiles + repaired`, and that is the number to quote.
 * Graduated cases are also pinned in `corpus.ts`, so they cannot silently
 * regress back into being failures.
 *
 * ## Honest provenance
 *
 * These are authored, not harvested. The failure *modes* come from measurement
 * (`tools/eval/probe.ts` against the real compiler) but the individual phrasings
 * are written by hand, and that is a real limitation: they reflect one
 * imagination rather than a user population. Real inputs collected from actual
 * use are strictly better evidence, which is what the local corpus in milestone
 * 3 is for. Until then, treat these numbers as directional.
 *
 * Counting discipline: no near-duplicates padding the total. Each case is a
 * distinct failure, because twenty rephrasings of one bug measure that bug
 * twenty times and inflate confidence rather than coverage.
 */

export type Category =
  /** Misspelling near a real lexicon entry. Edit distance should own these. */
  | 'typo'
  /** A word valid only inside a phrase, used alone: `square` in `square root of`. */
  | 'orphan-phrase-word'
  /** A word the lexicon has genuinely never heard of. */
  | 'unknown-vocabulary'
  /** Real English, structured in a way the grammar does not accept. */
  | 'phrasing'
  /** Right words, order the grammar will not take. */
  | 'reordering'
  /** Structural words omitted: `from`, `of`, `dx`. */
  | 'dropped-word'
  /** Dictated or spoken-aloud forms. */
  | 'spoken'
  /** Half-remembered LaTeX typed straight in. */
  | 'latex-input'
  /** Shorthand: `deriv`, `wrt`, `inf`. */
  | 'abbreviation'
  /** Words run together: `xsquared`. */
  | 'run-together'
  /** Wrong function word: `with respect of x`. */
  | 'preposition';

export interface EvalCase {
  /** What the user typed. */
  readonly input: string;
  /** Canonical MathTyper English a correct repair should produce. */
  readonly gold: string;
  readonly category: Category;
  /** Why this case earns its place, when that is not obvious. */
  readonly note?: string;
}

export const EVAL_CASES: readonly EvalCase[] = [
  // --- typos: near-misses of real vocabulary --------------------------------
  { input: 'intergal from 0 to 1 of x squared dx', gold: 'integral from 0 to 1 of x squared dx', category: 'typo' },
  { input: 'sqaure root of x', gold: 'square root of x', category: 'typo' },
  { input: 'dervative of f with respect to x', gold: 'derivative of f with respect to x', category: 'typo' },
  { input: 'x squarred', gold: 'x squared', category: 'typo' },
  { input: 'sumation from i equals 1 to n of i', gold: 'sum from i equals 1 to n of i', category: 'typo' },
  { input: 'limt as x approaches 0 of sin x over x', gold: 'limit as x approaches 0 of sin x over x', category: 'typo' },
  { input: 'alhpa plus beta', gold: 'alpha plus beta', category: 'typo' },
  { input: 'x cubd', gold: 'x cubed', category: 'typo' },
  { input: 'thet plus phi', gold: 'theta plus phi', category: 'typo' },
  { input: 'matirx [1, 2; 3, 4]', gold: 'matrix [1, 2; 3, 4]', category: 'typo' },
  { input: 'absolute vaule of x', gold: 'absolute value of x', category: 'typo' },
  { input: 'x facotrial', gold: 'x factorial', category: 'typo' },
  { input: 'produt from i equals 1 to n of i', gold: 'product from i equals 1 to n of i', category: 'typo' },
  { input: 'lmit as n approaches infinity of 1 over n', gold: 'limit as n approaches infinity of 1 over n', category: 'typo' },
  { input: 'partail derivative of f with respect to x', gold: 'partial derivative of f with respect to x', category: 'typo' },
  { input: 'x is an elemnt of R', gold: 'x is an element of R', category: 'typo' },
  { input: 'for al x greater than 0', gold: 'for all x greater than 0', category: 'typo' },
  { input: 'probabilty of A given B', gold: 'probability of A given B', category: 'typo' },
  { input: 'x transpsoe', gold: 'x transpose', category: 'typo' },
  { input: 'determinat of A', gold: 'determinant of A', category: 'typo' },

  // --- orphan phrase words: known to a dictionary, meaningless alone --------
  { input: 'the square of x', gold: 'x squared', category: 'orphan-phrase-word', note: '`square` lives only in `square root of`.' },
  { input: 'x to the second power', gold: 'x squared', category: 'orphan-phrase-word', note: '`second` and `power` are both phrase-internal.' },
  { input: 'the sum of the first n integers', gold: 'sum from i equals 1 to n of i', category: 'orphan-phrase-word' },
  { input: 'x all squared', gold: 'x squared', category: 'orphan-phrase-word', note: '`all` lives only in `for all`.' },
  { input: 'the value of x at 0', gold: 'x of 0', category: 'orphan-phrase-word' },
  { input: 'the third root of x', gold: 'cube root of x', category: 'orphan-phrase-word' },
  { input: 'the determinant A', gold: 'determinant of A', category: 'orphan-phrase-word' },
  { input: 'the magnitude x', gold: 'magnitude of x', category: 'orphan-phrase-word' },
  { input: 'the cardinality S', gold: 'cardinality of S', category: 'orphan-phrase-word' },
  { input: 'x raised 2', gold: 'x to the power of 2', category: 'orphan-phrase-word' },
  { input: 'the identity matrix', gold: 'I', category: 'orphan-phrase-word' },
  { input: 'the real numbers', gold: 'reals', category: 'orphan-phrase-word', note: 'Gold was plain `R`; ℝ is the conventional notation and the compiler already produced it.' },
  { input: 'the natural numbers', gold: 'naturals', category: 'orphan-phrase-word' },
  { input: 'the complex numbers', gold: 'complexes', category: 'orphan-phrase-word' },

  // --- genuinely unknown vocabulary ----------------------------------------
  { input: 'antiderivative of f', gold: 'integral of f', category: 'unknown-vocabulary' },
  { input: 'the reciprocal of x', gold: '1 over x', category: 'unknown-vocabulary' },
  { input: 'the inverse of f', gold: 'f inverse', category: 'unknown-vocabulary' },
  { input: 'the negation of x', gold: 'negative x', category: 'unknown-vocabulary' },
  { input: 'the modulus of z', gold: 'absolute value of z', category: 'unknown-vocabulary' },
  { input: 'the conjugate of z', gold: 'z conjugate', category: 'unknown-vocabulary' },
  { input: 'the gradient of f', gold: 'nabla f', category: 'unknown-vocabulary' },
  { input: 'the factorial of n', gold: 'n factorial', category: 'unknown-vocabulary' },
  { input: 'the exponential of x', gold: 'exp of x', category: 'unknown-vocabulary' },
  { input: 'the logarithm of x', gold: 'log of x', category: 'unknown-vocabulary' },
  { input: 'the quotient of a and b', gold: 'a over b', category: 'unknown-vocabulary' },
  { input: 'the product of a and b', gold: 'a times b', category: 'unknown-vocabulary' },
  { input: 'the difference of a and b', gold: 'a minus b', category: 'unknown-vocabulary' },

  // --- phrasing: real English, wrong shape for the grammar ------------------
  { input: 'add 1 to x squared', gold: 'x squared plus 1', category: 'phrasing' },
  { input: 'subtract 1 from x', gold: 'x minus 1', category: 'phrasing' },
  { input: 'x squared plus 1 all over 2', gold: 'fraction x squared plus 1 over 2', category: 'phrasing' },
  { input: 'the quantity x plus 1 squared', gold: '(x plus 1) squared', category: 'phrasing' },
  { input: 'take the derivative of f', gold: 'derivative of f with respect to x', category: 'phrasing' },
  { input: 'differentiate f with respect to x', gold: 'derivative of f with respect to x', category: 'phrasing' },
  { input: 'integrate x squared with respect to x', gold: 'integral of x squared dx', category: 'phrasing' },
  { input: 'raise x to the 3', gold: 'x to the power of 3', category: 'phrasing' },
  { input: 'x multiplied by itself', gold: 'x squared', category: 'phrasing' },
  { input: 'the set containing 1 2 and 3', gold: 'set of 1, 2, 3', category: 'phrasing' },
  { input: 'x is in the set R', gold: 'x is an element of R', category: 'phrasing' },
  { input: 'x is greater than or equal 0', gold: 'x greater than or equal to 0', category: 'phrasing' },
  { input: 'f evaluated at x', gold: 'f of x', category: 'phrasing' },
  { input: 'the vector 1 2 3', gold: 'vector [1, 2, 3]', category: 'phrasing' },
  { input: 'limit of 1 over n as n gets large', gold: 'limit as n approaches infinity of 1 over n', category: 'phrasing' },

  // --- reordering: right words, order the grammar will not take -------------
  { input: 'the integral of x squared from 0 to 1', gold: 'integral from 0 to 1 of x squared', category: 'reordering' },
  { input: 'the integral of f dx from a to b', gold: 'integral from a to b of f dx', category: 'reordering' },
  { input: 'the sum of i squared for i from 1 to n', gold: 'sum from i equals 1 to n of i squared', category: 'reordering' },
  { input: 'the sum of i from i equals 1 to n', gold: 'sum from i equals 1 to n of i', category: 'reordering' },
  { input: 'derivative with respect to x of x cubed', gold: 'derivative of x cubed with respect to x', category: 'reordering' },
  { input: 'the product of i for i from 1 to n', gold: 'product from i equals 1 to n of i', category: 'reordering' },
  { input: 'of x squared the integral from 0 to 1', gold: 'integral from 0 to 1 of x squared', category: 'reordering' },
  { input: 'x squared integral from 0 to 1', gold: 'integral from 0 to 1 of x squared', category: 'reordering' },
  { input: 'from 1 to n sum of i squared', gold: 'sum from 1 to n of i squared', category: 'reordering' },

  // --- dropped structural words --------------------------------------------
  { input: 'integral 0 to 1 x squared dx', gold: 'integral from 0 to 1 of x squared dx', category: 'dropped-word' },
  { input: 'sum i equals 1 to n i squared', gold: 'sum from i equals 1 to n of i squared', category: 'dropped-word' },
  { input: 'limit x approaches 0 sin x over x', gold: 'limit as x approaches 0 of sin x over x', category: 'dropped-word' },
  { input: 'derivative f x', gold: 'derivative of f with respect to x', category: 'dropped-word' },
  { input: 'integral 0 infinity e to the minus x dx', gold: 'integral from 0 to infinity of e to the minus x dx', category: 'dropped-word' },
  { input: 'product i equals 1 n i', gold: 'product from i equals 1 to n of i', category: 'dropped-word' },
  { input: 'partial derivative f x', gold: 'partial derivative of f with respect to x', category: 'dropped-word' },

  // --- spoken and dictated forms -------------------------------------------
  { input: 'eks squared plus why squared', gold: 'x squared plus y squared', category: 'spoken' },
  { input: 'sine of theta', gold: 'sin of theta', category: 'spoken' },
  { input: 'cosine of theta', gold: 'cos of theta', category: 'spoken' },
  { input: 'tangent of theta', gold: 'tan of theta', category: 'spoken' },
  { input: 'open paren x plus 1 close paren squared', gold: '(x plus 1) squared', category: 'spoken' },
  { input: 'the quantity x plus 1 all over 2', gold: 'fraction x plus 1 over 2', category: 'spoken' },
  { input: 'ex to the power of two', gold: 'x to the power of 2', category: 'spoken' },
  { input: 'why sub one', gold: 'y sub 1', category: 'spoken' },
  { input: 'zee squared', gold: 'z squared', category: 'spoken' },
  { input: 'pie times r squared', gold: 'pi times r squared', category: 'spoken' },
  { input: 'd by d x of f', gold: 'derivative of f with respect to x', category: 'spoken' },

  // --- half-remembered LaTeX typed as input --------------------------------
  { input: '\\int_0^1 x^2 dx', gold: 'integral from 0 to 1 of x squared dx', category: 'latex-input' },
  { input: '\\frac{a}{b}', gold: 'fraction a over b', category: 'latex-input' },
  { input: '\\sqrt{x+1}', gold: 'square root of (x plus 1)', category: 'latex-input' },
  { input: '\\sum_{i=1}^n i^2', gold: 'sum from i equals 1 to n of i squared', category: 'latex-input' },
  { input: '\\lim_{x \\to 0} f(x)', gold: 'limit as x approaches 0 of f of x', category: 'latex-input' },
  { input: 'x_{i+1}', gold: 'x sub (i plus 1)', category: 'latex-input' },
  { input: '\\prod_{k=1}^n k', gold: 'product from k equals 1 to n of k', category: 'latex-input' },
  { input: '\\partial f / \\partial x', gold: 'partial derivative of f with respect to x', category: 'latex-input' },

  // --- abbreviations --------------------------------------------------------
  { input: 'deriv of f wrt x', gold: 'derivative of f with respect to x', category: 'abbreviation' },
  { input: 'int from 0 to inf of e to the minus x dx', gold: 'integral from 0 to infinity of e to the minus x dx', category: 'abbreviation' },
  { input: 'x sq', gold: 'x squared', category: 'abbreviation' },
  { input: 'x sq plus y sq', gold: 'x squared plus y squared', category: 'abbreviation' },
  { input: 'abs of x', gold: 'absolute value of x', category: 'abbreviation' },
  { input: 'prob of A', gold: 'probability of A', category: 'abbreviation', note: 'Graduated: `prob of` is a lexicon entry now.' },
  { input: 'deriv of f w.r.t. x', gold: 'derivative of f with respect to x', category: 'abbreviation' },

  // --- run-together words ---------------------------------------------------
  { input: 'xsquared plus 1', gold: 'x squared plus 1', category: 'run-together' },
  { input: 'squareroot of x', gold: 'square root of x', category: 'run-together' },
  { input: 'sinx', gold: 'sin x', category: 'run-together' },
  { input: 'cosx plus sinx', gold: 'cos x plus sin x', category: 'run-together' },
  { input: 'xcubed', gold: 'x cubed', category: 'run-together' },
  { input: 'logx', gold: 'log x', category: 'run-together' },
  {
    input: 'squareroot of xsquared plus ysquared',
    gold: 'square root of (x squared plus y squared)',
    category: 'run-together',
    note: 'Roots default to narrow extent, so the norm needs explicit grouping — the bare form would mean √(x²) + y².',
  },
  { input: 'alphaplusbeta', gold: 'alpha plus beta', category: 'run-together' },

  // --- wrong prepositions and near-miss grammar ----------------------------
  { input: 'derivative of f with respect of x', gold: 'derivative of f with respect to x', category: 'preposition' },
  { input: 'sum for i equals 1 to n of i', gold: 'sum from i equals 1 to n of i', category: 'preposition' },
  { input: 'limit when x approaches 0 of x', gold: 'limit as x approaches 0 of x', category: 'preposition' },
  { input: 'x raise to the power 2', gold: 'x to the power of 2', category: 'preposition' },
  { input: 'integral in 0 to 1 of x dx', gold: 'integral from 0 to 1 of x dx', category: 'preposition' },
  { input: 'sum over i equals 1 to n of i', gold: 'sum from i equals 1 to n of i', category: 'preposition' },
  { input: 'limit as x tends 0 of x', gold: 'limit as x approaches 0 of x', category: 'preposition' },
  { input: 'x is element of R', gold: 'x is an element of R', category: 'preposition' },
  { input: 'derivative for f with respect to x', gold: 'derivative of f with respect to x', category: 'preposition' },
  { input: 'square root for x', gold: 'square root of x', category: 'preposition' },
];

/**
 * Prose that must be classified as prose rather than repaired into mathematics.
 *
 * These matter as much as the repairs. The compiler currently reads every one of
 * them as a product of single-letter variables, so document mode cannot use
 * "does it compile cleanly" as its classifier — prose compiles perfectly, into
 * nonsense. A false positive here silently turns someone's sentence into an
 * equation, which is more alarming than any missed repair.
 */
export const PROSE_CASES: readonly string[] = [
  'Let f be a continuous function on the interval',
  'We now prove the theorem by induction',
  'Therefore the sequence converges',
  'This is left as an exercise for the reader',
  'Assume without loss of generality',
  'The proof proceeds in three steps',
  'Note that the converse does not hold',
  'It follows immediately from the lemma',
  'Suppose for contradiction that no such element exists',
  'The remaining case is handled similarly',
  'We conclude the argument here',
  'Observe that both sides are non-negative',
  'By symmetry the other case follows',
  'This completes the proof',
  'Recall the definition given earlier',
  'The following result is standard',
];
