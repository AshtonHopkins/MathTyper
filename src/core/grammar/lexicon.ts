import type { TokenType } from '../tokenizer/tokens.ts';

/**
 * The vocabulary of MathTyper's input language.
 *
 * This file *is* the language specification's source of truth; `docs/LANGUAGE.md`
 * is generated prose about what lives here. Adding a phrasing is a one-line
 * change with no parser edit, which is the property that lets the language grow
 * without the grammar growing.
 *
 * Matching is **longest-phrase-first**, so `to the power of` is consumed before
 * `to the`, and `less than or equal to` before `less than`. Order within this
 * array does not matter; length does. See `normalizer/trie.ts`.
 */
export interface PhraseEntry {
  /** Space-separated lowercase words, matched against the scanned word stream. */
  readonly phrase: string;
  readonly type: TokenType;
  readonly value?: string;
  readonly upper?: boolean;
  readonly variant?: boolean;
}

const p = (phrase: string, type: TokenType, value?: string): PhraseEntry =>
  value === undefined ? { phrase, type } : { phrase, type, value };

// ---------------------------------------------------------------------------
// Filler
// ---------------------------------------------------------------------------

/**
 * Words removed before parsing. Only `the` qualifies: every other English
 * filler word doubles as a plausible variable name (`a`, `an`, `is`), and
 * dropping those would silently corrupt real expressions. Multi-word phrases
 * that legitimately contain `the` (`to the power of`) match first, so this
 * never eats a meaningful word.
 */
export const FILLER_WORDS: ReadonlySet<string> = new Set(['the']);

// ---------------------------------------------------------------------------
// Phrases
// ---------------------------------------------------------------------------

export const PHRASES: readonly PhraseEntry[] = [
  // --- exponentiation ------------------------------------------------------
  p('to the power of', 'power'),
  p('to the power', 'power'),
  p('raised to the power of', 'power'),
  p('raised to the power', 'power'),
  p('raised to', 'power'),
  p('to the', 'power'),
  p('squared', 'squared'),
  p('cubed', 'cubed'),

  // --- subscripts ----------------------------------------------------------
  p('sub', 'subscript'),
  p('subscript', 'subscript'),
  p('underscore', 'subscript'),
  p('index', 'subscript'),

  // --- roots ---------------------------------------------------------------
  p('square root of', 'sqrt'),
  p('square root', 'sqrt'),
  p('sqrt of', 'sqrt'),
  p('sqrt', 'sqrt'),
  p('root of', 'sqrt'),
  p('cube root of', 'nthroot', '3'),
  p('cube root', 'nthroot', '3'),
  p('fourth root of', 'nthroot', '4'),
  p('fifth root of', 'nthroot', '5'),
  p('sixth root of', 'nthroot', '6'),
  p('seventh root of', 'nthroot', '7'),
  p('eighth root of', 'nthroot', '8'),
  p('ninth root of', 'nthroot', '9'),
  p('tenth root of', 'nthroot', '10'),
  p('nth root of', 'nthroot', 'n'),

  // --- fractions -----------------------------------------------------------
  p('fraction', 'frac'),
  p('frac', 'frac'),
  p('over', 'over'),
  p('divided by', 'divide'),
  p('divide by', 'divide'),

  // --- arithmetic ----------------------------------------------------------
  p('plus or minus', 'plusminus'),
  p('minus or plus', 'minusplus'),
  p('plus', 'plus'),
  p('minus', 'minus'),
  p('negative', 'minus'),
  p('times', 'times'),
  p('multiplied by', 'times'),
  p('dot product', 'cdot'),
  p('dot', 'cdot'),
  p('cross product', 'cross'),
  p('cross', 'cross'),
  p('modulo', 'mod'),
  p('mod', 'mod'),
  p('composed with', 'compose'),
  p('compose', 'compose'),

  // --- postfix operators ---------------------------------------------------
  p('factorial', 'factorial'),
  p('double prime', 'prime', '2'),
  p('triple prime', 'prime', '3'),
  p('prime', 'prime', '1'),
  p('inverse', 'inverse'),
  p('transposed', 'transpose'),
  p('transpose', 'transpose'),
  p('complex conjugate', 'conjugate'),
  p('conjugate', 'conjugate'),
  p('hat', 'accent', 'hat'),
  p('bar', 'accent', 'bar'),
  p('tilde', 'accent', 'tilde'),
  p('double dot', 'accent', 'ddot'),

  // --- relations -----------------------------------------------------------
  p('is equal to', 'eq'),
  p('equals', 'eq'),
  p('equal to', 'eq'),
  p('is not equal to', 'ne'),
  p('does not equal', 'ne'),
  p('not equal to', 'ne'),
  p('is less than or equal to', 'le'),
  p('less than or equal to', 'le'),
  p('less than or equal', 'le'),
  p('at most', 'le'),
  p('no more than', 'le'),
  p('is greater than or equal to', 'ge'),
  p('greater than or equal to', 'ge'),
  p('greater than or equal', 'ge'),
  p('at least', 'ge'),
  p('no less than', 'ge'),
  p('is less than', 'lt'),
  p('less than', 'lt'),
  p('is greater than', 'gt'),
  p('greater than', 'gt'),
  p('is approximately equal to', 'approx'),
  p('approximately equal to', 'approx'),
  p('approximately', 'approx'),
  p('approx', 'approx'),
  p('is equivalent to', 'equiv'),
  p('equivalent to', 'equiv'),
  p('is congruent to', 'cong'),
  p('congruent to', 'cong'),
  p('is similar to', 'sim'),
  p('similar to', 'sim'),
  p('is proportional to', 'propto'),
  p('proportional to', 'propto'),
  p('divides', 'divides'),
  p('is perpendicular to', 'perp'),
  p('perpendicular to', 'perp'),
  p('perp', 'perp'),
  p('is parallel to', 'parallel'),
  p('parallel to', 'parallel'),
  p('maps to', 'mapsto'),

  // --- sets ----------------------------------------------------------------
  p('is an element of', 'in'),
  p('is a member of', 'in'),
  p('is not an element of', 'notin'),
  p('is not in', 'notin'),
  p('not an element of', 'notin'),
  p('element of', 'in'),
  p('member of', 'in'),
  p('belongs to', 'in'),
  p('not in', 'notin'),
  p('is in', 'in'),
  p('in', 'in'),
  p('is a proper subset of', 'subset'),
  p('is a subset of', 'subseteq'),
  p('proper subset of', 'subset'),
  p('subset or equal to', 'subseteq'),
  p('subset of', 'subseteq'),
  p('subset', 'subseteq'),
  p('is a superset of', 'supseteq'),
  p('proper superset of', 'supset'),
  p('superset of', 'supseteq'),
  p('superset', 'supseteq'),
  p('set minus', 'setminus'),
  p('without', 'setminus'),
  p('union', 'setunion'),
  p('intersected with', 'setintersect'),
  p('intersection', 'setintersect'),
  p('intersect', 'setintersect'),
  p('set of all', 'setof'),
  p('set of', 'setof'),
  p('set', 'setof'),
  p('such that', 'suchthat'),
  p('where', 'suchthat'),
  p('cardinality of', 'abs'),

  // --- logic ---------------------------------------------------------------
  p('if and only if', 'iff'),
  p('iff', 'iff'),
  p('implies that', 'implies'),
  p('implies', 'implies'),
  p('and', 'and'),
  p('or', 'or'),
  p('xor', 'xor'),
  p('not', 'not'),
  p('for all', 'forall'),
  p('for every', 'forall'),
  p('for each', 'forall'),
  p('for any', 'forall'),
  p('there exists exactly one', 'existsunique'),
  p('there exists a unique', 'existsunique'),
  p('there exists exactly', 'existsunique'),
  p('there does not exist', 'notexists'),
  p('there is no', 'notexists'),
  p('there exists a', 'exists'),
  p('there exists an', 'exists'),
  p('there exists', 'exists'),
  p('there is a', 'exists'),
  p('there is an', 'exists'),
  p('exists', 'exists'),

  // --- big operators -------------------------------------------------------
  // NOTE: none of these swallow a trailing "of". The parser needs to see `of`
  // as its own token because its presence widens how far the operator's body
  // extends — see docs/PARSER.md §"Bounded extent". Same reasoning keeps `as`
  // separate from `limit`.
  p('summation', 'bigop', 'sum'),
  p('sum', 'bigop', 'sum'),
  p('product', 'bigop', 'prod'),
  p('coproduct', 'bigop', 'coprod'),
  p('double integral', 'integral', 'iint'),
  p('doubleintegral', 'integral', 'iint'),
  p('triple integral', 'integral', 'iiint'),
  p('tripleintegral', 'integral', 'iiint'),
  p('contour integral', 'integral', 'oint'),
  p('contourintegral', 'integral', 'oint'),
  p('line integral', 'integral', 'oint'),
  p('integral', 'integral', 'int'),
  // Synonyms measured from real failures rather than invented. Each was a case
  // in the evaluation set that no amount of edit distance could reach, because
  // the words are nowhere near the ones the lexicon knew.
  p('antiderivative of', 'integral', 'int'),
  p('antiderivative', 'integral', 'int'),
  p('indefinite integral of', 'integral', 'int'),
  p('indefinite integral', 'integral', 'int'),
  p('integrate', 'integral', 'int'),
  p('int', 'integral', 'int'),

  // --- bounds --------------------------------------------------------------
  p('from', 'from'),
  p('up to', 'upto'),
  p('to', 'upto'),
  p('until', 'upto'),
  p('through', 'upto'),
  p('of', 'of'),
  p('base', 'base'),

  // --- limits --------------------------------------------------------------
  p('limit', 'limit'),
  p('lim', 'limit'),
  p('as', 'as'),
  p('approaches', 'approaches'),
  p('tends to', 'approaches'),
  p('goes to', 'approaches'),
  p('from the right', 'fromabove'),
  p('from above', 'fromabove'),
  p('from the positive side', 'fromabove'),
  p('from the left', 'frombelow'),
  p('from below', 'frombelow'),
  p('from the negative side', 'frombelow'),

  // --- derivatives ---------------------------------------------------------
  p('second partial derivative of', 'partialderiv', '2'),
  p('third partial derivative of', 'partialderiv', '3'),
  p('nth partial derivative of', 'partialderiv', 'n'),
  p('partial derivative of', 'partialderiv', '1'),
  p('partial derivative', 'partialderiv', '1'),
  p('second derivative of', 'derivative', '2'),
  p('third derivative of', 'derivative', '3'),
  p('fourth derivative of', 'derivative', '4'),
  p('nth derivative of', 'derivative', 'n'),
  p('derivative of', 'derivative', '1'),
  p('derivative', 'derivative', '1'),
  p('deriv of', 'derivative', '1'),
  p('deriv', 'derivative', '1'),
  p('differentiate', 'derivative', '1'),
  p('with respect to', 'wrt'),
  p('wrt', 'wrt'),
  // `w.r.t.` deliberately absent: the trie matches whole words and the scanner
  // emits each `.` as its own token, so no phrase entry can ever match it.
  // Punctuated abbreviations belong to the rewrite layer.

  // The operator form, where the variable comes first: `d by dt of x`. The
  // parser reads the differential that follows as the variable, so one node
  // covers both this and `derivative of x with respect to t`.
  p('d by', 'derivative', '1'),
  p('d over', 'derivative', '1'),
  p('little d by', 'derivative', '1'),

  // --- containers ----------------------------------------------------------
  p('column vector', 'vector', 'column'),
  p('row vector', 'vector', 'row'),
  p('vector', 'vector', 'column'),
  p('identity matrix', 'matrix', 'identity'),
  p('matrix', 'matrix', 'bracket'),
  p('determinant of', 'func', 'det'),

  // Vector calculus written out in words. `curl`, `div` and `grad` were already
  // recognised as bare function names; the spelled-out forms people actually
  // type were not, and fell through to a product of single letters.
  p('divergence of', 'func', 'div'),
  p('divergence', 'func', 'div'),
  p('the divergence of', 'func', 'div'),
  p('curl of', 'func', 'curl'),
  // `laplacian of` is deliberately absent. Routing it through `func` renders
  // `\operatorname{laplacian}` — upright text where the convention is ∇² — and a
  // wrong-looking output is worse than a missing one. It needs `\nabla^2`
  // applied to an operand, which is a restructuring and belongs to the rewrite
  // layer. `del squared phi` already produces the right thing today.
  p('trace of', 'func', 'tr'),
  p('rank of', 'func', 'rank'),
  p('piecewise', 'piecewise'),
  p('cases', 'piecewise'),
  p('otherwise', 'otherwise'),
  p('else', 'otherwise'),
  p('if', 'if'),
  p('absolute value of', 'abs'),
  p('absolute value', 'abs'),
  p('magnitude of', 'abs'),
  p('norm of', 'norm'),
  p('norm', 'norm'),
  p('floor of', 'floor'),
  p('floor', 'floor'),
  p('ceiling of', 'ceil'),
  p('ceiling', 'ceil'),
  p('choose', 'choose'),
  p('dots', 'dots'),
  p('ellipsis', 'dots'),
  p('and so on', 'dots'),

  // --- probability ---------------------------------------------------------
  p('probability of', 'probability', 'P'),
  p('probability', 'probability', 'P'),
  p('expected value of', 'probability', 'E'),
  p('expected value', 'probability', 'E'),
  p('expectation of', 'probability', 'E'),
  p('expectation', 'probability', 'E'),
  p('variance of', 'probability', 'Var'),
  p('variance', 'probability', 'Var'),
  p('covariance of', 'probability', 'Cov'),
  p('covariance', 'probability', 'Cov'),
  p('correlation of', 'probability', 'Corr'),
  p('correlation', 'probability', 'Corr'),

  // Statistics vocabulary the corpus never exercised, because the corpus was
  // written from calculus and linear algebra. Probing the fields the evaluation
  // data will come from found these missing rather than wrong.
  p('standard deviation of', 'probability', 'SD'),
  p('standard deviation', 'probability', 'SD'),
  p('std dev of', 'probability', 'SD'),
  p('stdev of', 'probability', 'SD'),
  p('prob of', 'probability', 'P'),
  p('prob', 'probability', 'P'),
  p('exp value of', 'probability', 'E'),
  p('var of', 'probability', 'Var'),
  p('cov of', 'probability', 'Cov'),
  p('corr of', 'probability', 'Corr'),
  p('given that', 'given'),
  p('conditioned on', 'given'),
  p('given', 'given'),

  // --- constants -----------------------------------------------------------
  p('infinity', 'constant', 'infinity'),
  p('infinite', 'constant', 'infinity'),
  p('inf', 'constant', 'infinity'),
  p('pi', 'constant', 'pi'),
  p('empty set', 'constant', 'emptyset'),
  p('emptyset', 'constant', 'emptyset'),
  p('null set', 'constant', 'emptyset'),
  p('natural numbers', 'constant', 'naturals'),
  p('naturals', 'constant', 'naturals'),
  p('integers', 'constant', 'integers'),
  p('rational numbers', 'constant', 'rationals'),
  p('rationals', 'constant', 'rationals'),
  p('real numbers', 'constant', 'reals'),
  p('reals', 'constant', 'reals'),
  p('complex numbers', 'constant', 'complexes'),
  p('complexes', 'constant', 'complexes'),
  p('nabla', 'constant', 'nabla'),
  p('del', 'constant', 'nabla'),
  p('gradient', 'constant', 'nabla'),
  p('partial', 'constant', 'partial'),
  p('hbar', 'constant', 'hbar'),
  p('ell', 'constant', 'ell'),
  p('true', 'constant', 'true'),
  p('false', 'constant', 'false'),
];

// ---------------------------------------------------------------------------
// Number words
// ---------------------------------------------------------------------------

export const NUMBER_WORDS: Readonly<Record<string, string>> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15',
  sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20',
  thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70',
  eighty: '80', ninety: '90', hundred: '100', thousand: '1000', million: '1000000',
};

// ---------------------------------------------------------------------------
// Functions
// ---------------------------------------------------------------------------

/**
 * Recognised function names. Membership decides whether `sin x` parses as a
 * call or as `s · i · n · x`, so this set is load-bearing for correctness, not
 * just convenience.
 */
export const FUNCTIONS: ReadonlySet<string> = new Set([
  'sin', 'cos', 'tan', 'sec', 'csc', 'cot',
  'arcsin', 'arccos', 'arctan', 'arcsec', 'arccsc', 'arccot',
  'asin', 'acos', 'atan',
  'sinh', 'cosh', 'tanh', 'sech', 'csch', 'coth',
  'arsinh', 'arcosh', 'artanh',
  'log', 'ln', 'lg', 'exp',
  'min', 'max', 'inf', 'sup', 'argmin', 'argmax',
  'gcd', 'lcm',
  'det', 'tr', 'trace', 'rank', 'dim', 'ker', 'im', 'span', 'proj', 'adj',
  'deg', 'sgn', 'sign', 'arg', 'erf', 'gamma',
  'curl', 'div', 'grad',
]);

/**
 * Function names that LaTeX/KaTeX provides as built-in commands.
 *
 * The emitter uses this as an allow-list: a name in here becomes `\sin`, and
 * **everything else** becomes `\operatorname{...}`. The inversion matters. The
 * obvious alternative — listing the names that need `\operatorname` — fails
 * open: adding `im` to FUNCTIONS silently emits `\im`, which is not a command,
 * and KaTeX rejects the whole expression. The fuzzer found exactly that.
 *
 * With an allow-list, an unlisted name degrades to valid-if-verbose output
 * instead of breaking the render.
 */
export const KATEX_BUILTIN_FUNCTIONS: ReadonlySet<string> = new Set([
  'arcsin', 'arccos', 'arctan', 'arg', 'cos', 'cosh', 'cot', 'coth', 'csc',
  'deg', 'det', 'dim', 'exp', 'gcd', 'hom', 'inf', 'ker', 'lg', 'lim',
  'liminf', 'limsup', 'ln', 'log', 'max', 'min', 'sec', 'sin', 'sinh',
  'sup', 'tan', 'tanh',
]);

/** Functions conventionally typeset with limits above and below (`\max_{x}`). */
export const LIMIT_STYLE_FUNCTIONS: ReadonlySet<string> = new Set([
  'min', 'max', 'inf', 'sup', 'argmin', 'argmax',
]);

// ---------------------------------------------------------------------------
// Greek
// ---------------------------------------------------------------------------

export const GREEK_LOWER: ReadonlySet<string> = new Set([
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta',
  'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'omicron', 'pi', 'rho',
  'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega',
]);

/** Greek letters LaTeX renders with a Latin glyph, so an uppercase form is meaningless. */
export const GREEK_NO_UPPERCASE: ReadonlySet<string> = new Set([
  'alpha', 'beta', 'epsilon', 'zeta', 'eta', 'iota', 'kappa', 'mu',
  'nu', 'omicron', 'rho', 'tau', 'chi',
]);

export const GREEK_VARIANTS: ReadonlySet<string> = new Set([
  'epsilon', 'theta', 'phi', 'pi', 'rho', 'sigma',
]);

/** Prefix words that promote the following Greek letter to its uppercase form. */
export const UPPERCASE_PREFIXES: ReadonlySet<string> = new Set([
  'capital', 'uppercase', 'upper', 'big',
]);

export const VARIANT_PREFIX = 'var';

// ---------------------------------------------------------------------------
// Symbols
// ---------------------------------------------------------------------------

/** Single- and multi-character operators, mapped straight to token types. */
export const SYMBOLS: Readonly<Record<string, TokenType>> = {
  '+': 'plus',
  '-': 'minus',
  '*': 'times',
  '/': 'divide',
  '^': 'power',
  '_': 'subscript',
  '!': 'factorial',
  '=': 'eq',
  '<': 'lt',
  '>': 'gt',
  '(': 'lparen',
  ')': 'rparen',
  '[': 'lbracket',
  ']': 'rbracket',
  '{': 'lbrace',
  '}': 'rbrace',
  ',': 'comma',
  ';': 'semicolon',
  ':': 'colon',
  '|': 'pipe',
  "'": 'prime',
  '**': 'power',
  '<=': 'le',
  '>=': 'ge',
  '!=': 'ne',
  '==': 'eq',
  '->': 'to',
  '=>': 'implies',
  '<=>': 'iff',
  '<->': 'iff',
  '|->': 'mapsto',
  '+-': 'plusminus',
  '-+': 'minusplus',
  '||': 'norm',
};

// ---------------------------------------------------------------------------
// Derived vocabulary
// ---------------------------------------------------------------------------

/**
 * Every single word the language knows, including words that only ever appear
 * inside a longer phrase.
 *
 * Those are the interesting ones: `all` is meaningful in `for all` and
 * meaningless alone, so seeing it stand by itself is evidence about what the
 * author meant. Two very different checks need exactly this set — shattered-word
 * detection in `validator/lexical.ts` and run-together splitting in
 * `rewrite/engine.ts` — so it is derived once here rather than rebuilt in each.
 *
 * Greek names are deliberately included: `alphaplusbeta` has to split.
 */
export const LEXICON_WORDS: ReadonlySet<string> = (() => {
  const words = new Set<string>();
  for (const phrase of PHRASES) for (const word of phrase.phrase.split(' ')) words.add(word);
  for (const fn of FUNCTIONS) words.add(fn);
  for (const greek of GREEK_LOWER) words.add(greek);
  for (const numberWord of Object.keys(NUMBER_WORDS)) words.add(numberWord);
  return words;
})();
