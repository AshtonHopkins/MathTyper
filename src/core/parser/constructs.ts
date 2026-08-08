import type {
  DelimiterStyle,
  MatrixDelimiter,
  Node,
  PiecewiseBranch,
  ProbabilityKind,
  QuantifierKind,
  RelationOp,
} from '../ast/nodes.ts';
import { incomplete } from '../ast/nodes.ts';
import type { TokenType } from '../tokenizer/tokens.ts';
import { EXPRESSION_START } from '../tokenizer/tokens.ts';
import type { ParserContext } from './context.ts';

/**
 * The container grammars: matrices, vectors, piecewise functions, sets,
 * quantifiers, probability operators and delimited forms.
 *
 * Each is a self-contained sub-grammar that parses its own brackets and
 * separators and treats the contents as opaque expressions. None of them
 * participates in operator precedence, which is why they live apart from the
 * precedence chain in `parser.ts`.
 *
 * Every function here obeys the same contract as the rest of the parser: it
 * never throws, always consumes at least one token when it can, and always
 * returns a node whose span covers what it consumed.
 */

/** Relation tokens that may appear directly after a quantified variable. */
const QUANTIFIER_RELATIONS: Partial<Record<TokenType, RelationOp>> = {
  eq: 'eq', ne: 'ne', lt: 'lt', gt: 'gt', le: 'le', ge: 'ge', in: 'in',
  subset: 'subset', subseteq: 'subseteq', notin: 'notin',
};

// ---------------------------------------------------------------------------
// Matrices and vectors
// ---------------------------------------------------------------------------

/** `matrix [1, 2; 3, 4]` or `matrix [[1, 2], [3, 4]]` */
export function parseMatrix(ctx: ParserContext): Node {
  const token = ctx.stream.advance();
  const start = token.span.start;
  const delimiter: MatrixDelimiter = 'bracket';

  const open = ctx.stream.match('lbracket', 'lparen', 'lbrace');
  if (!open) {
    const span = ctx.spanFrom(start);
    ctx.report('info', 'empty-matrix', 'A matrix needs rows, e.g. matrix [1, 2; 3, 4].', span);
    return { kind: 'Matrix', rows: [[incomplete('matrix rows', span)]], delimiter, span };
  }

  const closing: TokenType =
    open.type === 'lbracket' ? 'rbracket' : open.type === 'lparen' ? 'rparen' : 'rbrace';
  const closingText = open.type === 'lbracket' ? ']' : open.type === 'lparen' ? ')' : '}';

  const rows = parseMatrixRows(ctx, closing);
  ctx.expectClosing(closing, closingText);

  const span = ctx.spanFrom(start);
  if (rows.length === 0) {
    ctx.report('warning', 'empty-matrix', 'This matrix is empty.', span);
    return { kind: 'Matrix', rows: [[incomplete('matrix rows', span)]], delimiter, span };
  }
  return { kind: 'Matrix', rows, delimiter, span };
}

/** Rows separated by `;`, columns by `,`. Nested `[...]` rows also accepted. */
export function parseMatrixRows(ctx: ParserContext, closing: TokenType): Node[][] {
  const rows: Node[][] = [];
  let row: Node[] = [];
  const guard = ctx.guard();

  // `[[1, 2], [3, 4]]` — each element is itself a bracketed row.
  if (ctx.stream.check('lbracket')) {
    while (ctx.stream.check('lbracket') && guard()) {
      ctx.stream.advance();
      const inner: Node[] = [];
      if (!ctx.stream.check('rbracket')) {
        do {
          inner.push(ctx.parseExpression());
        } while (ctx.stream.match('comma') && guard());
      }
      ctx.expectClosing('rbracket', ']');
      rows.push(inner);
      if (!ctx.stream.match('comma', 'semicolon')) break;
    }
    return rows;
  }

  while (!ctx.stream.check(closing) && !ctx.stream.atEnd() && guard()) {
    const before = ctx.stream.position;
    row.push(ctx.parseExpression());
    // Defensive: if the expression grammar consumed nothing, stop rather than
    // spin. The guard would catch it, but breaking here keeps the tree tidy.
    if (ctx.stream.position === before) break;

    if (ctx.stream.match('semicolon')) {
      rows.push(row);
      row = [];
      continue;
    }
    if (ctx.stream.match('comma')) continue;
    break;
  }
  if (row.length > 0) rows.push(row);
  return rows;
}

/** `vector [1, 2, 3]`, `row vector [1, 2, 3]` */
export function parseVector(ctx: ParserContext): Node {
  const token = ctx.stream.advance();
  const start = token.span.start;
  const orientation = token.value === 'row' ? 'row' : 'column';

  const open = ctx.stream.match('lbracket', 'lparen');
  if (!open) {
    const span = ctx.spanFrom(start);
    ctx.report('info', 'missing-operand', 'A vector needs elements, e.g. vector [1, 2, 3].', span);
    return {
      kind: 'Vector',
      elements: [incomplete('vector elements', span)],
      orientation,
      delimiter: 'bracket',
      span,
    };
  }

  const closing: TokenType = open.type === 'lbracket' ? 'rbracket' : 'rparen';
  const closingText = open.type === 'lbracket' ? ']' : ')';

  const elements: Node[] = [];
  const guard = ctx.guard();
  if (!ctx.stream.check(closing)) {
    do {
      elements.push(ctx.parseExpression());
    } while (ctx.stream.match('comma', 'semicolon') && guard());
  }
  ctx.expectClosing(closing, closingText);

  const span = ctx.spanFrom(start);
  return {
    kind: 'Vector',
    elements: elements.length > 0 ? elements : [incomplete('vector elements', span)],
    orientation,
    delimiter: open.type === 'lbracket' ? 'bracket' : 'paren',
    span,
  };
}

// ---------------------------------------------------------------------------
// Piecewise
// ---------------------------------------------------------------------------

/** `piecewise x if x > 0; -x otherwise` */
export function parsePiecewise(ctx: ParserContext): Node {
  const token = ctx.stream.advance();
  const start = token.span.start;
  const branches: PiecewiseBranch[] = [];
  const guard = ctx.guard();

  ctx.stream.match('of');
  ctx.stream.match('lbrace');

  while (!ctx.stream.atEnd() && guard()) {
    if (!EXPRESSION_START.has(ctx.stream.current.type)) break;
    const branchStart = ctx.stream.current.span.start;
    const value = ctx.parseAdditive();

    let condition: Node | undefined;
    if (ctx.stream.match('if')) {
      condition = ctx.parseExpression();
    } else if (ctx.stream.match('otherwise')) {
      condition = undefined;
    }

    branches.push({
      value,
      ...(condition ? { condition } : {}),
      span: { start: branchStart, end: ctx.stream.lastEnd },
    });

    if (!ctx.stream.match('semicolon', 'comma')) break;
  }

  ctx.stream.match('rbrace');
  const span = ctx.spanFrom(start);

  if (branches.length === 0) {
    ctx.report('info', 'missing-body', 'Add branches, e.g. piecewise x if x > 0; -x otherwise.', span);
    return { kind: 'Piecewise', branches: [{ value: incomplete('a branch', span), span }], span };
  }
  return { kind: 'Piecewise', branches, span };
}

// ---------------------------------------------------------------------------
// Delimited forms
// ---------------------------------------------------------------------------

/** `absolute value of x`, `norm of v`, `floor of x`, `ceiling of x` */
export function parsePrefixDelimited(ctx: ParserContext): Node {
  const token = ctx.stream.advance();
  const start = token.span.start;
  const style: DelimiterStyle =
    token.type === 'abs' ? 'abs'
    : token.type === 'norm' ? 'norm'
    : token.type === 'floor' ? 'floor'
    : 'ceil';

  ctx.stream.match('of');

  // `norm of |v|` and `norm ||v||` are both natural; unwrap the inner bars so
  // the style named by the keyword wins over the one implied by the brackets.
  if (ctx.stream.check('pipe') || ctx.stream.check('norm')) {
    const inner = parseBarDelimited(ctx);
    return {
      kind: 'Delimited',
      style,
      expr: inner.kind === 'Delimited' ? inner.expr : inner,
      span: ctx.spanFrom(start),
    };
  }

  const expr = EXPRESSION_START.has(ctx.stream.current.type)
    ? ctx.parseCallArgument()
    : incomplete('an expression', { start: ctx.stream.lastEnd, end: ctx.stream.lastEnd });

  let subscript: Node | undefined;
  if (style === 'norm' && ctx.stream.check('subscript')) {
    ctx.stream.advance();
    subscript = ctx.parseTightOperand('a norm index');
  }

  const span = ctx.spanFrom(start);
  return subscript === undefined
    ? { kind: 'Delimited', style, expr, span }
    : { kind: 'Delimited', style, expr, subscript, span };
}

/** `|x|` and `‖v‖` */
export function parseBarDelimited(ctx: ParserContext): Node {
  const open = ctx.stream.advance();
  const start = open.span.start;
  const style: DelimiterStyle = open.type === 'norm' ? 'norm' : 'abs';

  ctx.enterBar();
  const expr = EXPRESSION_START.has(ctx.stream.current.type)
    ? ctx.parseExpression()
    : incomplete('an expression', { start: ctx.stream.lastEnd, end: ctx.stream.lastEnd });
  ctx.exitBar();

  if (!ctx.stream.match(open.type === 'norm' ? 'norm' : 'pipe')) {
    ctx.report('warning', 'unclosed-delimiter', 'This bar is never closed.', open.span);
  }
  return { kind: 'Delimited', style, expr, span: ctx.spanFrom(start) };
}

/** `(a)` groups; `(a, b)` is a tuple. */
export function parseParenthesised(ctx: ParserContext): Node {
  const open = ctx.stream.advance();
  const start = open.span.start;

  if (ctx.stream.check('rparen')) {
    ctx.stream.advance();
    const span = ctx.spanFrom(start);
    ctx.report('warning', 'empty-expression', 'These parentheses are empty.', span);
    return { kind: 'Group', expr: incomplete('an expression', span), span };
  }

  const first = ctx.parseExpression();
  if (ctx.stream.check('comma')) {
    const items = [first];
    const guard = ctx.guard();
    while (ctx.stream.match('comma') && guard()) {
      items.push(ctx.parseExpression());
    }
    ctx.expectClosing('rparen', ')');
    return { kind: 'List', items, span: ctx.spanFrom(start) };
  }

  ctx.expectClosing('rparen', ')');
  return { kind: 'Group', expr: first, span: ctx.spanFrom(start) };
}

/** `[1, 2, 3]` is a vector; `[1, 2; 3, 4]` a matrix; `[x]` a bracketed group. */
export function parseBracketed(ctx: ParserContext): Node {
  const open = ctx.stream.advance();
  const start = open.span.start;

  if (ctx.stream.match('rbracket')) {
    const span = ctx.spanFrom(start);
    return { kind: 'Vector', elements: [], orientation: 'column', delimiter: 'bracket', span };
  }

  const rows = parseMatrixRows(ctx, 'rbracket');
  ctx.expectClosing('rbracket', ']');
  const span = ctx.spanFrom(start);

  if (rows.length > 1) return { kind: 'Matrix', rows, delimiter: 'bracket', span };

  const only = rows[0] ?? [];
  if (only.length === 1) {
    const single = only[0];
    if (single) return { kind: 'Delimited', style: 'bracket', expr: single, span };
  }
  return { kind: 'Vector', elements: only, orientation: 'row', delimiter: 'bracket', span };
}

/** `<u, v>` — inner product / angle brackets. */
export function parseAngled(ctx: ParserContext): Node {
  const open = ctx.stream.advance();
  const start = open.span.start;
  const items: Node[] = [];
  const guard = ctx.guard();

  if (!ctx.stream.check('rangle')) {
    do {
      items.push(ctx.parseExpression());
    } while (ctx.stream.match('comma') && guard());
  }
  ctx.stream.match('rangle');

  const span = ctx.spanFrom(start);
  const expr: Node = items.length === 1 && items[0] ? items[0] : { kind: 'List', items, span };
  return { kind: 'Delimited', style: 'angle', expr, span };
}

// ---------------------------------------------------------------------------
// Sets
// ---------------------------------------------------------------------------

/** `set of all x such that x > 0`, `set {1, 2, 3}` */
export function parseSetOf(ctx: ParserContext): Node {
  const token = ctx.stream.advance();
  const start = token.span.start;

  if (ctx.stream.check('lbrace')) return parseBraced(ctx);

  ctx.stream.match('of');
  const first = EXPRESSION_START.has(ctx.stream.current.type)
    ? ctx.parseAdditive()
    : incomplete('set contents', { start: ctx.stream.lastEnd, end: ctx.stream.lastEnd });

  if (ctx.stream.match('suchthat', 'colon', 'pipe')) {
    const predicate = ctx.parseExpression();
    return { kind: 'SetBuilder', variable: first, predicate, span: ctx.spanFrom(start) };
  }

  const elements = [first];
  const guard = ctx.guard();
  while (ctx.stream.match('comma') && guard()) {
    elements.push(ctx.parseAdditive());
  }
  return { kind: 'Set', elements, span: ctx.spanFrom(start) };
}

/** `{1, 2, 3}` roster notation, or `{x : x > 0}` set-builder. */
export function parseBraced(ctx: ParserContext): Node {
  const open = ctx.stream.advance();
  const start = open.span.start;

  if (ctx.stream.match('rbrace')) {
    return { kind: 'Set', elements: [], span: ctx.spanFrom(start) };
  }

  const first = ctx.parseAdditive();

  if (ctx.stream.match('colon', 'pipe', 'suchthat')) {
    const predicate = ctx.parseExpression();
    ctx.expectClosing('rbrace', '}');
    return { kind: 'SetBuilder', variable: first, predicate, span: ctx.spanFrom(start) };
  }

  const elements = [first];
  const guard = ctx.guard();
  while (ctx.stream.match('comma') && guard()) {
    if (ctx.stream.check('rbrace')) break;
    elements.push(ctx.parseAdditive());
  }
  ctx.expectClosing('rbrace', '}');
  return { kind: 'Set', elements, span: ctx.spanFrom(start) };
}

// ---------------------------------------------------------------------------
// Quantifiers and probability
// ---------------------------------------------------------------------------

/** `for all x in R, x squared >= 0` */
export function parseQuantifier(ctx: ParserContext): Node {
  const token = ctx.stream.advance();
  const start = token.span.start;
  const quantifier: QuantifierKind =
    token.type === 'forall' ? 'forall'
    : token.type === 'existsunique' ? 'existsUnique'
    : token.type === 'notexists' ? 'notexists'
    : 'exists';

  const variable = ctx.parseTightOperand('a variable');

  let domain: Node | undefined;
  if (ctx.stream.match('in')) {
    domain = ctx.parseChoose();
  }

  let body: Node;
  if (ctx.stream.match('comma', 'colon', 'suchthat', 'semicolon')) {
    body = EXPRESSION_START.has(ctx.stream.current.type)
      ? ctx.parseExpression()
      : incomplete('a statement', { start: ctx.stream.lastEnd, end: ctx.stream.lastEnd });
  } else if (QUANTIFIER_RELATIONS[ctx.stream.current.type] !== undefined) {
    // "for all x > 0" — the constraint is itself the statement.
    body = ctx.continueRelation(variable);
  } else if (EXPRESSION_START.has(ctx.stream.current.type)) {
    body = ctx.parseExpression();
  } else {
    body = incomplete('a statement', { start: ctx.stream.lastEnd, end: ctx.stream.lastEnd });
    ctx.report('info', 'missing-body', 'This quantifier has no statement yet.', body.span);
  }

  const span = ctx.spanFrom(start);
  return domain === undefined
    ? { kind: 'Quantifier', quantifier, variable, body, span }
    : { kind: 'Quantifier', quantifier, variable, domain, body, span };
}

/**
 * Operators taking two separate arguments rather than one event.
 *
 * This distinction is why `and` cannot be handled uniformly. `probability of A
 * and B` is the probability of a *conjunction* and must stay a `Logic` node;
 * `covariance of X and Y` is a two-place function and `X ∧ Y` is meaningless in
 * it. Scoping the separator to these two operators keeps both readings correct.
 */
const TWO_PLACE: ReadonlySet<ProbabilityKind> = new Set<ProbabilityKind>(['Cov', 'Corr']);

/** `probability of A given B`, `expected value of X`, `covariance of X and Y` */
export function parseProbability(ctx: ParserContext): Node {
  const token = ctx.stream.advance();
  const start = token.span.start;
  const operator = (token.value ?? 'P') as ProbabilityKind;

  ctx.stream.match('of');

  const twoPlace = TWO_PLACE.has(operator);

  // How far the event reaches depends on the operator, and both readings were
  // wrong before this. A one-place operator takes a full expression, so
  // `probability of A and B` is the probability of a conjunction — parsing it at
  // relation level left the `and` outside the parentheses and produced
  // `P(A) ∧ B`. A two-place operator stops at relation level precisely so the
  // `and` survives to be read as a separator below.
  let event = EXPRESSION_START.has(ctx.stream.current.type)
    ? twoPlace
      ? ctx.parseRelation()
      : ctx.parseExpression()
    : incomplete('an event', { start: ctx.stream.lastEnd, end: ctx.stream.lastEnd });

  // A second argument for the two-place operators. `and` and `,` both separate,
  // because both are how people write it. Measured before this existed:
  // `covariance of X and Y` emitted `\operatorname{Cov}(X) \land Y`, which
  // compiles, renders, and means something nobody wrote.
  if (twoPlace && (ctx.stream.check('and') || ctx.stream.check('comma'))) {
    ctx.stream.advance();
    const second = EXPRESSION_START.has(ctx.stream.current.type)
      ? ctx.parseRelation()
      : incomplete('a second variable', { start: ctx.stream.lastEnd, end: ctx.stream.lastEnd });
    event = {
      kind: 'List',
      items: [event, second],
      span: { start: event.span.start, end: second.span.end },
    };
  }

  let given: Node | undefined;
  if (ctx.stream.match('given')) {
    given = EXPRESSION_START.has(ctx.stream.current.type)
      ? ctx.parseRelation()
      : incomplete('a condition', { start: ctx.stream.lastEnd, end: ctx.stream.lastEnd });
  }

  const span = ctx.spanFrom(start);
  return given === undefined
    ? { kind: 'Probability', operator, event, span }
    : { kind: 'Probability', operator, event, given, span };
}
