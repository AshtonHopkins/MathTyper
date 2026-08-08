/**
 * The golden corpus: the primary regression net for the compiler.
 *
 * Each entry pins one input phrasing to the exact LaTeX it must produce. These
 * are checked byte-for-byte, which is only meaningful because the emitter is a
 * pure function of the AST — the same tree always produces the same string.
 *
 * When a change here is intentional, update the expectation and say why in the
 * commit. When it is not, the suite has just caught a regression.
 *
 * Conventions asserted throughout, each documented in `docs/LANGUAGE.md`:
 *   - a function's argument binds tighter than `+` but absorbs juxtaposition
 *   - `\sqrt x + 1`-style narrow extent is the default for roots and big ops
 *   - verbal "to the power of" scopes over a term; symbolic `^` takes one token
 */
export interface CorpusEntry {
  readonly input: string;
  readonly latex: string;
  /** Why this case exists, when it is not obvious. */
  readonly note?: string;
}

export const CORPUS: readonly CorpusEntry[] = [
  // --- the reference example ------------------------------------------------
  {
    input: 'integral from zero to infinity of x squared e to the minus x dx',
    latex: '\\int_0^\\infty x^2 e^{-x}\\,dx',
    note: 'The headline example from the product brief.',
  },

  // --- numbers and variables ------------------------------------------------
  { input: '42', latex: '42' },
  { input: '3.14', latex: '3.14' },
  { input: 'x', latex: 'x' },
  { input: 'seventeen', latex: '17' },
  { input: 'R', latex: 'R', note: 'Case is preserved; R and r are different variables.' },
  { input: 'xy', latex: 'x y', note: 'Multi-letter words split into a product, as read on paper.' },

  // --- arithmetic -----------------------------------------------------------
  { input: '1 plus 2', latex: '1 + 2' },
  { input: 'a minus b', latex: 'a - b' },
  { input: 'a times b', latex: 'a \\times b' },
  { input: 'a dot b', latex: 'a \\cdot b' },
  { input: '2 x', latex: '2 x' },
  { input: 'a minus (b plus c)', latex: 'a - \\left(b + c\\right)' },
  { input: 'a plus b plus c', latex: 'a + b + c' },
  { input: 'a minus b minus c', latex: 'a - b - c' },
  { input: '2 times 3', latex: '2 \\times 3' },
  {
    input: 'x plus or minus y',
    latex: 'x \\pm y',
    note: 'The sign is the operator here, not a plus applied to a signed operand.',
  },
  { input: 'a mod b', latex: 'a \\bmod b' },

  // --- fractions ------------------------------------------------------------
  { input: 'a over b', latex: '\\frac{a}{b}' },
  { input: 'fraction one over two', latex: '\\frac{1}{2}' },
  {
    input: 'fraction x plus 1 over x minus 1',
    latex: '\\frac{x + 1}{x - 1}',
    note: 'The "fraction" keyword widens both sides to full expressions.',
  },
  { input: 'a plus b over c', latex: 'a + \\frac{b}{c}', note: 'Bare "over" binds tightly.' },
  { input: 'x divided by y', latex: '\\frac{x}{y}' },

  // --- powers and roots -----------------------------------------------------
  { input: 'x squared', latex: 'x^2' },
  { input: 'x cubed', latex: 'x^3' },
  { input: 'x to the power of n', latex: 'x^n' },
  { input: 'x raised to the power of n plus 1', latex: 'x^n + 1' },
  { input: 'x^2', latex: 'x^2' },
  { input: '2^n', latex: '2^n' },
  { input: 'e to the i pi', latex: 'e^{i \\pi}', note: 'Verbal exponent scopes over the whole term.' },
  { input: 'e^i pi', latex: 'e^i \\pi', note: 'Symbolic exponent takes exactly one token, as in LaTeX.' },
  { input: 'minus x squared', latex: '-x^2', note: 'Power binds tighter than unary minus.' },
  { input: '(a plus b) squared', latex: '\\left(a + b\\right)^2' },
  { input: 'square root of x', latex: '\\sqrt{x}' },
  { input: 'square root of (x plus 1)', latex: '\\sqrt{x + 1}' },
  { input: 'cube root of x', latex: '\\sqrt[3]{x}' },
  { input: 'fourth root of x', latex: '\\sqrt[4]{x}' },
  { input: 'nth root of x', latex: '\\sqrt[n]{x}' },

  // --- subscripts -----------------------------------------------------------
  { input: 'x sub i', latex: 'x_i' },
  { input: 'x sub i plus 1', latex: 'x_i + 1', note: 'A subscript takes exactly one tight operand.' },
  {
    input: 'x sub (i plus 1)',
    latex: 'x_{i + 1}',
    note: 'The brace already groups, so the typed parentheses are not typeset.',
  },
  {
    input: 'square root of (b squared minus 4 a c)',
    latex: '\\sqrt{b^2 - 4 a c}',
    note: 'Same rule under a radical — the user typed brackets to group, not to see.',
  },
  { input: 'a sub 1 plus a sub 2', latex: 'a_1 + a_2' },

  // --- Greek ----------------------------------------------------------------
  { input: 'alpha', latex: '\\alpha' },
  { input: 'alpha plus beta', latex: '\\alpha + \\beta' },
  { input: 'capital gamma', latex: '\\Gamma' },
  { input: 'capital omega', latex: '\\Omega' },
  { input: 'capital alpha', latex: 'A', note: 'Uppercase alpha is a Latin A; \\Alpha does not exist.' },
  { input: 'varepsilon', latex: '\\varepsilon' },
  { input: 'theta', latex: '\\theta' },
  { input: 'pi', latex: '\\pi' },

  // --- functions ------------------------------------------------------------
  { input: 'sin x', latex: '\\sin x' },
  { input: 'sin(x)', latex: '\\sin\\left(x\\right)' },
  { input: 'sin x plus 1', latex: '\\sin x + 1', note: 'The argument binds tighter than "+".' },
  { input: 'sin 2x', latex: '\\sin 2 x', note: 'The argument absorbs juxtaposed factors.' },
  { input: 'sin x cos y', latex: '\\sin x \\cos y', note: 'But stops at the next function name.' },
  { input: 'log base 2 of n', latex: '\\log_2 n' },
  { input: 'ln x', latex: '\\ln x' },
  { input: 'gcd(a, b)', latex: '\\gcd\\left(a, b\\right)' },
  { input: 'rank A', latex: '\\operatorname{rank} A' },
  { input: 'f of x', latex: 'f \\left(x\\right)', note: 'Application written in words.' },
  { input: 'f prime of x', latex: "f' \\left(x\\right)" },
  { input: 'f double prime', latex: "f''" },

  // --- big operators --------------------------------------------------------
  { input: 'sum from i equals 1 to n of i squared', latex: '\\sum_{i = 1}^n i^2' },
  {
    input: 'sum from i equals 1 to n of i squared plus 1',
    latex: '\\sum_{i = 1}^n \\left(i^2 + 1\\right)',
    note: 'Saying "of" is how a speaker signals scope, so the body widens.',
  },
  {
    input: 'sum from i equals 1 to n i squared plus 1',
    latex: '\\sum_{i = 1}^n i^2 + 1',
    note: 'Without "of" the body is one term, as `\\sum i^2 + 1` reads on paper.',
  },
  { input: 'product from k equals 1 to n of k', latex: '\\prod_{k = 1}^n k' },
  { input: 'sum of a sub i', latex: '\\sum a_i' },

  // --- integrals ------------------------------------------------------------
  { input: 'integral of x dx', latex: '\\int x\\,dx' },
  { input: 'integral from 0 to 1 of x dx', latex: '\\int_0^1 x\\,dx' },
  { input: 'integral from a to b of f dx', latex: '\\int_a^b f\\,dx' },
  { input: 'double integral of f dx', latex: '\\iint f\\,dx' },
  { input: 'contour integral of f dz', latex: '\\oint f\\,dz' },
  { input: 'integral of sin x dx', latex: '\\int \\sin x\\,dx' },

  // --- limits ---------------------------------------------------------------
  { input: 'limit as x approaches 0 of sin x over x', latex: '\\lim_{x \\to 0} \\frac{\\sin x}{x}' },
  { input: 'limit as n approaches infinity of a sub n', latex: '\\lim_{n \\to \\infty} a_n' },
  {
    input: 'limit as x approaches 0 from the right of f',
    latex: '\\lim_{x \\to 0^{+}} f',
  },

  // --- derivatives ----------------------------------------------------------
  { input: 'derivative of f with respect to x', latex: '\\frac{df}{dx}' },
  { input: 'second derivative of f with respect to x', latex: '\\frac{d^2 f}{dx^2}' },
  {
    input: 'derivative of x cubed with respect to x',
    latex: '\\frac{d}{dx}\\left(x^3\\right)',
    note: 'Operator form when the body is not a bare symbol.',
  },
  { input: 'partial derivative of f with respect to x', latex: '\\frac{\\partial f}{\\partial x}' },
  {
    input: 'second partial derivative of u with respect to t',
    latex: '\\frac{\\partial^2 u}{\\partial t^2}',
  },

  // --- matrices and vectors -------------------------------------------------
  { input: 'matrix [1, 2; 3, 4]', latex: '\\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix}' },
  { input: 'matrix [[1, 2], [3, 4]]', latex: '\\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix}' },
  { input: 'vector [1, 2, 3]', latex: '\\begin{bmatrix}1 \\\\ 2 \\\\ 3\\end{bmatrix}' },
  { input: 'row vector [1, 2, 3]', latex: '\\begin{bmatrix}1 & 2 & 3\\end{bmatrix}' },
  { input: 'A transpose', latex: 'A^{\\mathsf{T}}' },
  { input: 'A inverse', latex: 'A^{-1}' },
  { input: 'determinant of A', latex: '\\det A' },

  // --- delimiters -----------------------------------------------------------
  { input: 'absolute value of x', latex: '\\left\\lvert x\\right\\rvert' },
  { input: 'absolute value of x minus 1', latex: '\\left\\lvert x\\right\\rvert - 1' },
  { input: 'norm of v', latex: '\\left\\lVert v\\right\\rVert' },
  { input: 'floor of x', latex: '\\left\\lfloor x\\right\\rfloor' },
  { input: 'ceiling of x', latex: '\\left\\lceil x\\right\\rceil' },
  { input: '|x|', latex: '\\left\\lvert x\\right\\rvert' },

  // --- relations and logic --------------------------------------------------
  { input: 'x equals y', latex: 'x = y' },
  { input: 'x is less than y', latex: 'x < y' },
  { input: 'x less than or equal to y', latex: 'x \\leq y' },
  { input: '0 < x < 1', latex: '0 < x < 1', note: 'Chained relations stay flat.' },
  { input: 'x is not equal to y', latex: 'x \\neq y' },
  { input: 'a approximately equal to b', latex: 'a \\approx b' },
  { input: 'P and Q', latex: 'P \\land Q' },
  { input: 'P or Q', latex: 'P \\lor Q' },
  { input: 'not P', latex: '\\lnot P' },
  { input: 'P implies Q', latex: 'P \\implies Q' },
  { input: 'P if and only if Q', latex: 'P \\iff Q' },

  // --- sets -----------------------------------------------------------------
  { input: 'x is an element of S', latex: 'x \\in S' },
  { input: 'A is a subset of B', latex: 'A \\subseteq B' },
  { input: 'A union B', latex: 'A \\cup B' },
  { input: 'A intersect B', latex: 'A \\cap B' },
  { input: '{1, 2, 3}', latex: '\\left\\{1, 2, 3\\right\\}' },
  { input: 'set of all x such that x > 0', latex: '\\left\\{x \\mid x > 0\\right\\}' },
  { input: 'empty set', latex: '\\emptyset' },
  { input: 'real numbers', latex: '\\mathbb{R}' },

  // --- quantifiers ----------------------------------------------------------
  { input: 'for all x in R, x squared >= 0', latex: '\\forall x \\in R,\\; x^2 \\geq 0' },
  { input: 'there exists x such that x > 0', latex: '\\exists x,\\; x > 0' },

  // --- probability ----------------------------------------------------------
  { input: 'probability of A', latex: 'P\\left(A\\right)' },
  { input: 'probability of A given B', latex: 'P\\left(A \\mid B\\right)' },
  { input: 'expected value of X', latex: '\\mathbb{E}\\left[X\\right]' },
  { input: 'variance of X', latex: '\\operatorname{Var}\\left(X\\right)' },

  // --- piecewise ------------------------------------------------------------
  {
    input: 'piecewise x if x > 0; -x otherwise',
    latex: '\\begin{cases}x & \\text{if } x > 0 \\\\ -x & \\text{otherwise}\\end{cases}',
  },

  // --- misc -----------------------------------------------------------------
  { input: 'n factorial', latex: 'n!' },
  { input: 'n choose k', latex: '\\binom{n}{k}' },
  { input: 'x hat', latex: '\\hat{x}' },
  { input: 'x bar', latex: '\\bar{x}' },
  { input: 'infinity', latex: '\\infty' },
  { input: '\\aleph', latex: '\\aleph', note: 'Raw LaTeX passthrough escape hatch.' },

  // --- unicode input --------------------------------------------------------
  { input: 'α + β', latex: '\\alpha + \\beta' },
  { input: 'x ≤ y', latex: 'x \\leq y' },
  { input: '∫ x dx', latex: '\\int x\\,dx' },
  { input: 'x ∈ ℝ', latex: 'x \\in \\mathbb{R}' },

  // --- phrasings that already work, pinned so they keep working --------------
  //
  // These were authored as evaluation cases on the assumption that they failed.
  // They did not: `tools/eval/selfcheck.ts` found 18 of 140 already producing
  // the correct reading, which says the lexicon reaches further than its own
  // documentation suggests. Repair cases they are not — regression coverage
  // they very much are, since nothing else pinned them.
  { input: 'the root of x', latex: '\\sqrt{x}' },
  { input: 'the summation from i equals 1 to n of i', latex: '\\sum_{i = 1}^n i' },
  { input: 'x squared multiplied by y', latex: 'x^2 \\times y' },
  { input: 'x squared over y squared', latex: '\\frac{x^2}{y^2}' },
  { input: 'one divided by x squared', latex: '\\frac{1}{x^2}' },
  { input: 'A is a subset of B', latex: 'A \\subseteq B' },
  { input: 'the n choose k', latex: '\\binom{n}{k}' },
  { input: 'e raised to the x', latex: 'e^x' },
  { input: 'the limit of f as x approaches a', latex: '\\lim_{x \\to a} f' },
  {
    input: 'square root x plus 1',
    latex: '\\sqrt{x} + 1',
    note: 'The "of" is optional; extent stays narrow either way.',
  },
  { input: 'absolute value x', latex: '\\left\\lvert x\\right\\rvert' },
  { input: 'probability A given B', latex: 'P\\left(A \\mid B\\right)' },
  { input: 'the square root of two', latex: '\\sqrt{2}' },
  { input: '\\alpha + \\beta', latex: '\\alpha + \\beta', note: 'Raw LaTeX for Greek, mixed with a parsed operator.' },
  { input: '|x|', latex: '\\left\\lvert x\\right\\rvert' },
  { input: 'lim as n goes to inf of 1 over n', latex: '\\lim_{n \\to \\infty} \\frac{1}{n}' },
  { input: 'sum from i=1 to n of i', latex: '\\sum_{i = 1}^n i', note: 'Symbolic "=" in a bound, not just the word.' },
  { input: 'det A', latex: '\\det A' },

  // --- statistics and physics, added with the fields the evaluation data
  //     will come from ---------------------------------------------------
  //
  // Four of these were silent wrong answers before, not gaps: they compiled,
  // rendered, and meant something nobody wrote. Pinned so they stay fixed.
  {
    input: 'covariance of X and Y',
    latex: '\\operatorname{Cov}\\left(X, Y\\right)',
    note: 'Was Cov(X) ∧ Y — `and` bound as logical conjunction inside a two-place operator.',
  },
  { input: 'correlation of X and Y', latex: '\\operatorname{Corr}\\left(X, Y\\right)' },
  { input: 'covariance of X, Y', latex: '\\operatorname{Cov}\\left(X, Y\\right)' },
  {
    input: 'probability of A and B',
    latex: 'P\\left(A \\land B\\right)',
    note: 'Was P(A) ∧ B. A one-place operator takes a whole expression, so the conjunction belongs inside.',
  },
  {
    input: 'x dot',
    latex: '\\dot{x}',
    note: 'Was x · □. `dot` is the multiplication operator; with nothing to multiply it is Newton’s derivative.',
  },
  { input: 'x dot y', latex: 'x \\cdot y', note: 'Still a product — something follows.' },
  { input: 'theta dot', latex: '\\dot{\\theta}' },
  { input: 'x double dot', latex: '\\ddot{x}' },
  {
    input: 'd by dt of x',
    latex: '\\frac{dx}{dt}',
    note: 'The operator form names its variable first; was read as a product of letters.',
  },
  { input: 'd by dx of x squared', latex: '\\frac{d}{dx}\\left(x^2\\right)' },
  { input: 'standard deviation of X', latex: '\\operatorname{SD}\\left(X\\right)' },
  { input: 'divergence of F', latex: '\\operatorname{div} F' },
  { input: 'curl of F', latex: '\\operatorname{curl} F' },
  { input: 'trace of A', latex: '\\operatorname{tr} A' },
  { input: 'prob of A given B', latex: 'P\\left(A \\mid B\\right)' },
  { input: 'expectation of X plus Y', latex: '\\mathbb{E}\\left[X + Y\\right]' },

  // --- graduated from the evaluation set -----------------------------------
  //
  // These were repair cases until the lexicon learned the words. Pinned here so
  // the vocabulary cannot quietly regress — without this the eval set would
  // simply start reporting them as repair failures again, which reads as a model
  // problem rather than as the regression it would actually be.
  { input: 'antiderivative of f', latex: '\\int f' },
  { input: 'differentiate f with respect to x', latex: '\\frac{df}{dx}' },
  { input: 'deriv of f wrt x', latex: '\\frac{df}{dx}' },
  { input: 'int from 0 to inf of e to the minus x dx', latex: '\\int_0^\\infty e^{-x}\\,dx' },
  { input: 'prob of A', latex: 'P\\left(A\\right)' },
  {
    input: 'the real numbers',
    latex: '\\mathbb{R}',
    note: 'Graduated after the eval gold was corrected — it asked for plain `R`, and ℝ is the notation.',
  },
  { input: 'the natural numbers', latex: '\\mathbb{N}' },
  { input: 'the complex numbers', latex: '\\mathbb{C}' },
];

/**
 * Inputs that must survive without crashing but whose exact output is allowed
 * to change as recovery improves. Asserted for totality, not for equality.
 */
export const RECOVERY_INPUTS: readonly string[] = [
  '',
  ' ',
  'integral from',
  'integral from 0',
  'integral from 0 to',
  'fraction',
  'fraction x over',
  'sum from',
  'limit',
  'limit as',
  'limit as x approaches',
  'matrix',
  'matrix [',
  'matrix [1, 2;',
  'vector',
  'sqrt',
  'square root of',
  'derivative of',
  'derivative of f with respect to',
  'for all',
  'there exists',
  'probability of',
  'piecewise',
  'set of',
  '(',
  '((((',
  ')',
  '{',
  '|',
  'x +',
  'x + +',
  '+ + +',
  'x sub',
  'x to the power of',
  'log base',
  '((()))',
  '[1, 2;',
  'sin',
  'sin(',
  '"unterminated',
  '\\',
  '###',
  'x ^^^ y',
];
