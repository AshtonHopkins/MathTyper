import type { Span } from '../ast/span.ts';

/**
 * The parser's input vocabulary.
 *
 * These are *semantic* token types, not lexical ones: by the time the parser
 * sees a stream, `to the power of`, `raised to`, `^` and `**` have all become
 * the single type `power`. Collapsing synonyms in the normalizer is what keeps
 * the grammar small — the parser has roughly 60 cases to handle while the
 * language accepts several hundred surface phrasings.
 *
 * String literals rather than a numeric enum: token dumps stay readable in test
 * failures and debugger views, and V8 compares interned literals by pointer, so
 * the cost is nil.
 */
export type TokenType =
  // --- atoms ---------------------------------------------------------------
  | 'num'
  | 'ident'
  | 'greek'
  | 'constant'
  | 'func'
  | 'text'
  | 'rawlatex'

  // --- arithmetic ----------------------------------------------------------
  | 'plus'
  | 'minus'
  | 'times'
  | 'cdot'
  | 'cross'
  | 'divide'
  | 'mod'
  | 'plusminus'
  | 'minusplus'
  | 'power'
  | 'subscript'
  | 'compose'

  // --- postfix -------------------------------------------------------------
  | 'squared'
  | 'cubed'
  | 'factorial'
  | 'prime'
  | 'inverse'
  | 'transpose'
  | 'conjugate'
  | 'accent'
  | 'dots'

  // --- roots and fractions -------------------------------------------------
  | 'sqrt'
  | 'nthroot'
  | 'frac'
  | 'over'
  | 'choose'

  // --- relations -----------------------------------------------------------
  | 'eq'
  | 'ne'
  | 'lt'
  | 'gt'
  | 'le'
  | 'ge'
  | 'approx'
  | 'equiv'
  | 'sim'
  | 'cong'
  | 'propto'
  | 'divides'
  | 'perp'
  | 'parallel'
  | 'to'
  | 'mapsto'

  // --- sets ----------------------------------------------------------------
  | 'in'
  | 'notin'
  | 'subset'
  | 'subseteq'
  | 'supset'
  | 'supseteq'
  | 'setunion'
  | 'setintersect'
  | 'setminus'
  | 'setof'
  | 'suchthat'

  // --- logic ---------------------------------------------------------------
  | 'and'
  | 'or'
  | 'not'
  | 'xor'
  | 'implies'
  | 'iff'
  | 'forall'
  | 'exists'
  | 'existsunique'
  | 'notexists'

  // --- big operators and calculus ------------------------------------------
  | 'bigop'
  | 'integral'
  | 'limit'
  | 'derivative'
  | 'partialderiv'
  | 'differential'
  | 'from'
  | 'upto'
  | 'as'
  | 'approaches'
  | 'fromabove'
  | 'frombelow'
  | 'wrt'
  | 'of'
  | 'base'

  // --- containers ----------------------------------------------------------
  | 'matrix'
  | 'vector'
  | 'piecewise'
  | 'abs'
  | 'norm'
  | 'floor'
  | 'ceil'
  | 'if'
  | 'otherwise'
  | 'row'

  // --- probability ---------------------------------------------------------
  | 'probability'
  | 'given'

  // --- delimiters and punctuation ------------------------------------------
  | 'lparen'
  | 'rparen'
  | 'lbracket'
  | 'rbracket'
  | 'lbrace'
  | 'rbrace'
  | 'langle'
  | 'rangle'
  | 'pipe'
  | 'comma'
  | 'semicolon'
  | 'colon'

  // --- control -------------------------------------------------------------
  | 'eof'
  | 'unknown';

export interface Token {
  readonly type: TokenType;
  /** The exact source text this token came from, for diagnostics and echo. */
  readonly text: string;
  readonly span: Span;
  /**
   * Canonical payload, meaning depends on `type`:
   * `num` → the literal, `ident`/`greek`/`func`/`constant` → canonical name,
   * `bigop`/`integral`/`probability` → operator key, `differential` → variable.
   */
  readonly value?: string;
  /** Uppercase form of a Greek letter (`\Omega` vs `\omega`). */
  readonly upper?: boolean;
  /** Variant form of a Greek letter (`\varphi` vs `\phi`). */
  readonly variant?: boolean;
  /**
   * True when this token came from an English phrase rather than a symbol.
   *
   * It matters for exponentiation. Someone typing `e^i\pi` is writing LaTeX,
   * where `^` takes exactly one token. Someone saying "e to the i pi" is
   * speaking, and speech scopes the exponent over the whole following term.
   * Honouring both readings requires knowing which one was written.
   */
  readonly verbal?: boolean;
}

export const EOF_TOKEN = (offset: number): Token => ({
  type: 'eof',
  text: '',
  span: { start: offset, end: offset },
});

/**
 * Types that can *begin* an expression. Used by error recovery to decide where
 * it is safe to resynchronise after an unparseable region, and by the
 * juxtaposition rule to decide whether an implicit multiplication can continue.
 */
export const EXPRESSION_START: ReadonlySet<TokenType> = new Set<TokenType>([
  'num',
  'ident',
  'greek',
  'constant',
  'func',
  'text',
  'rawlatex',
  'minus',
  'plus',
  'plusminus',
  'minusplus',
  'not',
  'sqrt',
  'nthroot',
  'frac',
  'bigop',
  'integral',
  'limit',
  'derivative',
  'partialderiv',
  'matrix',
  'vector',
  'piecewise',
  'abs',
  'norm',
  'floor',
  'ceil',
  'setof',
  'probability',
  'forall',
  'exists',
  'existsunique',
  'notexists',
  'lparen',
  'lbracket',
  'lbrace',
  'langle',
  'pipe',
]);

/**
 * Types that terminate a big operator's body under the bounded-extent rule.
 * See `docs/PARSER.md` §"Bounded extent".
 */
export const BODY_TERMINATORS: ReadonlySet<TokenType> = new Set<TokenType>([
  'eof',
  'rparen',
  'rbracket',
  'rbrace',
  'rangle',
  'comma',
  'semicolon',
  'differential',
  'if',
  'otherwise',
  'suchthat',
  'given',
]);

export const isRelationToken = (t: TokenType): boolean =>
  t === 'eq' ||
  t === 'ne' ||
  t === 'lt' ||
  t === 'gt' ||
  t === 'le' ||
  t === 'ge' ||
  t === 'approx' ||
  t === 'equiv' ||
  t === 'sim' ||
  t === 'cong' ||
  t === 'propto' ||
  t === 'in' ||
  t === 'notin' ||
  t === 'subset' ||
  t === 'subseteq' ||
  t === 'supset' ||
  t === 'supseteq' ||
  t === 'divides' ||
  t === 'perp' ||
  t === 'parallel' ||
  t === 'to' ||
  t === 'mapsto';
