import type {
  AccentStyle,
  BigOpKind,
  ConstantName,
  DelimiterStyle,
  IntegralKind,
  MatrixDelimiter,
  Node,
  PiecewiseBranch,
  ProbabilityKind,
  QuantifierKind,
  RelationOp,
  LimitDirection,
} from '../ast/nodes.ts';
import { errorNode, ident, incomplete, num } from '../ast/nodes.ts';
import type { Span } from '../ast/span.ts';
import { joinSpan } from '../ast/span.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { diagnostic } from '../diagnostics.ts';
import type { AmbiguityRecord, ResolutionMap } from '../ambiguity/types.ts';
import { AmbiguityContext } from '../ambiguity/context.ts';
import type { Token, TokenType } from '../tokenizer/tokens.ts';
import { EXPRESSION_START } from '../tokenizer/tokens.ts';
import { LIMIT_STYLE_FUNCTIONS } from '../grammar/lexicon.ts';
import { scan } from '../tokenizer/scanner.ts';
import { normalize } from '../normalizer/normalize.ts';
import { TokenStream } from './stream.ts';

export interface ParseResult {
  readonly ast: Node;
  readonly diagnostics: readonly Diagnostic[];
  readonly ambiguities: readonly AmbiguityRecord[];
  readonly tokens: readonly Token[];
}

export interface ParseOptions {
  /** Previously recorded ambiguity decisions, keyed by signature. */
  readonly resolutions?: ResolutionMap;
}

/** Relation tokens mapped to AST operators. */
const RELATION_OPS: Partial<Record<TokenType, RelationOp>> = {
  eq: 'eq', ne: 'ne', lt: 'lt', gt: 'gt', le: 'le', ge: 'ge',
  approx: 'approx', equiv: 'equiv', sim: 'sim', cong: 'cong', propto: 'propto',
  in: 'in', notin: 'notin', subset: 'subset', subseteq: 'subseteq',
  supset: 'supset', supseteq: 'supseteq', divides: 'divides',
  perp: 'perp', parallel: 'parallel', to: 'to', mapsto: 'mapsto',
  setunion: 'union', setintersect: 'intersect', setminus: 'setminus',
};

const ACCENT_TOKENS: Partial<Record<TokenType, AccentStyle>> = {
  transpose: 'transpose',
  conjugate: 'conjugate',
};

/**
 * Recursive-descent parser with Pratt-style precedence climbing.
 *
 * Three invariants hold no matter what the input is, and the fuzz suite exists
 * to keep them true:
 *
 *   **It never throws.** Every failure becomes an `Incomplete` or `Error` node
 *   plus a diagnostic. A user mid-keystroke is the normal case, not an edge one.
 *
 *   **It always terminates.** Every loop either consumes a token or breaks;
 *   `guard()` catches any path that would otherwise spin.
 *
 *   **Spans nest.** A child's span never escapes its parent's, so every
 *   span-driven editor feature can trust the tree.
 */
class Parser {
  private readonly stream: TokenStream;
  private readonly diagnostics: Diagnostic[] = [];
  private readonly ambiguity: AmbiguityContext;
  /** Depth of enclosing integrals; controls whether `dx` is a differential. */
  private integralDepth = 0;
  /**
   * Non-zero while parsing the numerator of an explicit `fraction A over B`.
   *
   * Without this, "fraction one over two" would let the multiplicative level
   * consume `over` first, producing `frac(frac(1,2), ?)` — the keyword form
   * would be strictly worse than the bare one. Suppressing the infix reading
   * inside the numerator reserves the `over` for the construct that announced
   * it.
   */
  private suppressOver = 0;
  /**
   * Non-zero while parsing a bound, where `of` is structural rather than
   * function application. In "sum from 1 to n of i squared" the `of` introduces
   * the body; without this the bound `n` would swallow it and parse as `n(…)`.
   */
  private suppressOf = 0;

  constructor(source: string, tokens: readonly Token[], resolutions: ResolutionMap) {
    this.stream = new TokenStream(tokens);
    this.ambiguity = new AmbiguityContext(source, resolutions);
  }

  // -------------------------------------------------------------------------
  // Entry point
  // -------------------------------------------------------------------------

  parse(): { ast: Node; diagnostics: Diagnostic[]; ambiguities: readonly AmbiguityRecord[] } {
    if (this.stream.atEnd()) {
      return {
        ast: incomplete('an expression', { start: 0, end: 0 }),
        diagnostics: [],
        ambiguities: [],
      };
    }

    let ast = this.parseExpression();

    // Trailing input the grammar could not attach to anything. Rather than
    // discard it, wrap it so the text stays visible in the output and the
    // user can see exactly which words were not understood.
    if (!this.stream.atEnd()) {
      const start = this.stream.current.span.start;
      const parts: Node[] = [ast];
      const guard = this.guard();
      while (!this.stream.atEnd() && guard()) {
        const before = this.stream.position;
        const extra = this.parseExpression();
        parts.push(extra);
        if (this.stream.position === before) {
          const stray = this.stream.advance();
          this.report('error', 'unexpected-token', `Unexpected "${stray.text}".`, stray.span);
          parts.push(errorNode(`Unexpected "${stray.text}"`, stray.text, stray.span));
        }
      }
      if (parts.length > 1) {
        const span = joinSpan(ast.span, { start, end: this.stream.lastEnd });
        ast = { kind: 'List', items: parts, span };
      }
    }

    return { ast, diagnostics: this.diagnostics, ambiguities: this.ambiguity.all };
  }

  // -------------------------------------------------------------------------
  // Precedence chain, loosest binding first
  // -------------------------------------------------------------------------

  private parseExpression(): Node {
    if (this.stream.checkAny('forall', 'exists', 'existsunique', 'notexists')) {
      return this.parseQuantifier();
    }
    return this.parseIff();
  }

  private parseIff(): Node {
    let left = this.parseImplies();
    const guard = this.guard();
    while (this.stream.check('iff') && guard()) {
      this.stream.advance();
      const right = this.parseImplies();
      left = { kind: 'Logic', op: 'iff', operands: [left, right], span: joinSpan(left.span, right.span) };
    }
    return left;
  }

  private parseImplies(): Node {
    const left = this.parseOr();
    if (this.stream.check('implies')) {
      this.stream.advance();
      // Right-associative: `a => b => c` is `a => (b => c)`.
      const right = this.parseImplies();
      return { kind: 'Logic', op: 'implies', operands: [left, right], span: joinSpan(left.span, right.span) };
    }
    return left;
  }

  private parseOr(): Node {
    let left = this.parseAnd();
    const guard = this.guard();
    while (this.stream.checkAny('or', 'xor') && guard()) {
      const op = this.stream.advance().type === 'xor' ? 'xor' : 'or';
      const right = this.parseAnd();
      left = { kind: 'Logic', op, operands: [left, right], span: joinSpan(left.span, right.span) };
    }
    return left;
  }

  private parseAnd(): Node {
    let left = this.parseNot();
    const guard = this.guard();
    while (this.stream.check('and') && guard()) {
      this.stream.advance();
      const right = this.parseNot();
      left = { kind: 'Logic', op: 'and', operands: [left, right], span: joinSpan(left.span, right.span) };
    }
    return left;
  }

  private parseNot(): Node {
    if (this.stream.check('not')) {
      const start = this.stream.advance().span.start;
      const operand = this.parseNot();
      return { kind: 'Logic', op: 'not', operands: [operand], span: this.spanFrom(start) };
    }
    return this.parseRelation();
  }

  /**
   * Relations are collected into a flat chain, so `0 < x < 1` is one node with
   * three operands rather than a tree implying `(0 < x) < 1`.
   */
  private parseRelation(): Node {
    const first = this.parseAdditive();
    if (RELATION_OPS[this.stream.current.type] === undefined) return first;
    return this.continueRelation(first);
  }

  private continueRelation(first: Node): Node {
    const operands: Node[] = [first];
    const ops: RelationOp[] = [];
    const guard = this.guard();

    while (guard()) {
      const op = RELATION_OPS[this.stream.current.type];
      if (op === undefined) break;
      this.stream.advance();
      ops.push(op);
      operands.push(this.parseAdditive());
    }

    const last = operands[operands.length - 1];
    return {
      kind: 'Relation',
      operands,
      ops,
      span: joinSpan(first.span, last ? last.span : first.span),
    };
  }

  private parseAdditive(): Node {
    let left = this.parseChoose();
    const guard = this.guard();
    while (this.stream.checkAny('plus', 'minus', 'plusminus', 'minusplus') && guard()) {
      const opToken = this.stream.advance();
      const right = this.parseChoose();
      const op =
        opToken.type === 'plus' ? 'add'
        : opToken.type === 'minus' ? 'sub'
        : opToken.type === 'plusminus' ? 'add'
        : 'sub';
      if (opToken.type === 'plusminus' || opToken.type === 'minusplus') {
        // `a ± b` is a unary sign on the right operand, not a binary add.
        const sign: Node = {
          kind: 'Unary',
          op: opToken.type === 'plusminus' ? 'plusminus' : 'minusplus',
          operand: right,
          span: joinSpan(opToken.span, right.span),
        };
        left = { kind: 'Binary', op: 'add', left, right: sign, span: joinSpan(left.span, sign.span) };
      } else {
        left = { kind: 'Binary', op, left, right, span: joinSpan(left.span, right.span) };
      }
    }
    return left;
  }

  private parseChoose(): Node {
    const left = this.parseMultiplicative();
    if (this.stream.check('choose')) {
      this.stream.advance();
      const k = this.parseMultiplicative();
      return { kind: 'Binom', n: left, k, span: joinSpan(left.span, k.span) };
    }
    return left;
  }

  /**
   * Multiplication, division and juxtaposition, all left-associative at one
   * level. That makes `a / b c` parse as `(a/b)·c`, which follows the usual
   * left-to-right reading — but enough people read it as `a/(b·c)` that the
   * alternative is registered as an ambiguity rather than assumed away.
   */
  private parseMultiplicative(): Node {
    let left = this.parseUnary();
    const guard = this.guard();

    while (guard()) {
      const type = this.stream.current.type;

      if (type === 'times' || type === 'cdot' || type === 'cross' || type === 'mod' || type === 'compose') {
        this.stream.advance();
        const right = this.parseUnary();
        const op = type === 'times' ? 'mul' : type === 'cdot' ? 'dot' : type === 'cross' ? 'cross' : type === 'mod' ? 'mod' : 'compose';
        left = { kind: 'Binary', op, left, right, span: joinSpan(left.span, right.span) };
        continue;
      }

      if (type === 'over' && this.suppressOver > 0) break;

      if (type === 'divide' || type === 'over') {
        const opToken = this.stream.advance();
        const right = this.parseUnary();
        let denominator = right;

        // `a / b c` — does the juxtaposed factor belong under the bar?
        if (this.canStartJuxtaposition()) {
          const extentStart = opToken.span.end;
          const probe = this.stream.position;
          const extra = this.parseJuxtaposedRun(right);
          const span = { start: left.span.start, end: this.stream.lastEnd };
          const choice = this.ambiguity.choose(
            'division-juxtaposition',
            span,
            'What goes in the denominator?',
            [
              { id: 'narrow', label: 'Only the first factor', description: 'Divide, then multiply — the left-to-right reading.' },
              { id: 'wide', label: 'The whole product', description: 'Everything after the division sits under the bar.' },
            ],
            'narrow',
          );
          if (choice === 'wide') {
            denominator = extra;
          } else {
            this.stream.seek(probe);
            void extentStart;
          }
        }

        left = {
          kind: 'Frac',
          numerator: left,
          denominator,
          span: joinSpan(left.span, denominator.span),
        };
        continue;
      }

      if (this.canStartJuxtaposition()) {
        const right = this.parseUnary();
        left = { kind: 'Binary', op: 'implicit', left, right, span: joinSpan(left.span, right.span) };
        continue;
      }

      break;
    }
    return left;
  }

  /** Keeps absorbing juxtaposed factors, starting from an already-parsed one. */
  private parseJuxtaposedRun(first: Node): Node {
    let node = first;
    const guard = this.guard();
    while (this.canStartJuxtaposition() && guard()) {
      const right = this.parseUnary();
      node = { kind: 'Binary', op: 'implicit', left: node, right, span: joinSpan(node.span, right.span) };
    }
    return node;
  }

  /**
   * Whether the next token may begin an implicitly-multiplied factor.
   *
   * `minus`/`plus` are excluded even though they can start an expression: in
   * `a - b` the sign is a binary operator, and treating it as the start of a
   * new factor would turn every subtraction into a product.
   */
  private canStartJuxtaposition(): boolean {
    const type = this.stream.current.type;
    if (type === 'minus' || type === 'plus' || type === 'plusminus' || type === 'minusplus') return false;
    if (type === 'differential' && this.integralDepth > 0) return false;
    return EXPRESSION_START.has(type);
  }

  private parseUnary(): Node {
    const type = this.stream.current.type;
    if (type === 'minus' || type === 'plus' || type === 'plusminus' || type === 'minusplus') {
      const opToken = this.stream.advance();
      const operand = this.parseUnary();
      const op =
        opToken.type === 'minus' ? 'neg'
        : opToken.type === 'plus' ? 'pos'
        : opToken.type === 'plusminus' ? 'plusminus'
        : 'minusplus';
      return { kind: 'Unary', op, operand, span: joinSpan(opToken.span, operand.span) };
    }
    return this.parsePower();
  }

  /**
   * Right-associative exponentiation, with the exponent's reach depending on
   * how the operator was written.
   *
   * `e^i\pi` is LaTeX, where `^` takes exactly one token: the result is
   * `e^i · π`. "e to the i pi" is English, where the exponent naturally covers
   * the whole following term: the result is `e^{iπ}`. Both readings are
   * correct for their notation, and the token records which one was used.
   */
  private parsePower(): Node {
    const base = this.parsePostfix();
    if (this.stream.check('power')) {
      const opToken = this.stream.advance();
      const exponent = opToken.verbal === true ? this.parseVerbalExponent() : this.parseExponent();
      return { kind: 'Power', base, exponent, span: joinSpan(base.span, exponent.span) };
    }
    return base;
  }

  /** An exponent written in words: absorbs juxtaposed factors, stops at `+`/`-`. */
  private parseVerbalExponent(): Node {
    const first = this.parseExponent();
    if (!this.canStartJuxtaposition() || this.stream.check('func')) return first;
    return this.parseJuxtaposedRun(first);
  }

  /**
   * The operand of `^`. Deliberately tighter than a full expression: `x^2n`
   * means `(x²)·n`, matching how LaTeX's `x^2n` typesets. Signs are allowed so
   * that `e to the minus x` reaches `e^{-x}`, and a nested `^` recurses so
   * `2^2^3` is right-associative.
   */
  private parseExponent(): Node {
    const type = this.stream.current.type;
    if (type === 'minus' || type === 'plus' || type === 'plusminus' || type === 'minusplus') {
      const opToken = this.stream.advance();
      const operand = this.parseExponent();
      const op =
        opToken.type === 'minus' ? 'neg'
        : opToken.type === 'plus' ? 'pos'
        : opToken.type === 'plusminus' ? 'plusminus'
        : 'minusplus';
      return { kind: 'Unary', op, operand, span: joinSpan(opToken.span, operand.span) };
    }
    const base = this.parsePostfix();
    if (this.stream.check('power')) {
      this.stream.advance();
      const exponent = this.parseExponent();
      return { kind: 'Power', base, exponent, span: joinSpan(base.span, exponent.span) };
    }
    return base;
  }

  private parsePostfix(): Node {
    let expr = this.parsePrimary();
    const guard = this.guard();

    while (guard()) {
      const token = this.stream.current;

      switch (token.type) {
        case 'squared':
          this.stream.advance();
          expr = { kind: 'Power', base: expr, exponent: num('2', token.span), span: this.spanFrom(expr.span.start) };
          continue;

        case 'cubed':
          this.stream.advance();
          expr = { kind: 'Power', base: expr, exponent: num('3', token.span), span: this.spanFrom(expr.span.start) };
          continue;

        case 'factorial':
          this.stream.advance();
          expr = { kind: 'Factorial', operand: expr, span: this.spanFrom(expr.span.start) };
          continue;

        case 'prime': {
          this.stream.advance();
          const count = Number(token.value ?? '1') || 1;
          expr =
            expr.kind === 'Prime'
              ? { kind: 'Prime', operand: expr.operand, count: expr.count + count, span: this.spanFrom(expr.span.start) }
              : { kind: 'Prime', operand: expr, count, span: this.spanFrom(expr.span.start) };
          continue;
        }

        case 'inverse':
          this.stream.advance();
          expr = {
            kind: 'Power',
            base: expr,
            exponent: { kind: 'Unary', op: 'neg', operand: num('1', token.span), span: token.span },
            span: this.spanFrom(expr.span.start),
          };
          continue;

        case 'transpose':
        case 'conjugate': {
          this.stream.advance();
          const style = ACCENT_TOKENS[token.type];
          if (style) expr = { kind: 'Accent', style, operand: expr, span: this.spanFrom(expr.span.start) };
          continue;
        }

        case 'accent': {
          this.stream.advance();
          const style = (token.value ?? 'hat') as AccentStyle;
          expr = { kind: 'Accent', style, operand: expr, span: this.spanFrom(expr.span.start) };
          continue;
        }

        case 'subscript': {
          this.stream.advance();
          const subscript = this.parseTightOperand('a subscript');
          expr = { kind: 'Subscript', base: expr, subscript, span: this.spanFrom(expr.span.start) };
          continue;
        }

        // `f of x`, `capital gamma of n` — application written in words. Known
        // function names consume their own `of` in parseCall; this handles the
        // case where the thing being applied is an ordinary symbol.
        case 'of': {
          if (this.suppressOf > 0) return expr;
          this.stream.advance();
          const argument = this.parseTightOperand('an argument');
          const group: Node = { kind: 'Group', expr: argument, span: argument.span };
          expr = {
            kind: 'Binary',
            op: 'implicit',
            left: expr,
            right: group,
            span: this.spanFrom(expr.span.start),
          };
          continue;
        }

        default:
          return expr;
      }
    }
    return expr;
  }

  // -------------------------------------------------------------------------
  // Primary expressions
  // -------------------------------------------------------------------------

  private parsePrimary(): Node {
    const token = this.stream.current;

    switch (token.type) {
      case 'num':
        this.stream.advance();
        return num(token.value ?? token.text, token.span);

      case 'ident':
        this.stream.advance();
        return ident(token.value ?? token.text, token.span);

      case 'greek':
        this.stream.advance();
        return {
          kind: 'Greek',
          name: token.value ?? token.text,
          upper: token.upper === true,
          variant: token.variant === true,
          span: token.span,
        };

      case 'constant':
        this.stream.advance();
        return { kind: 'Constant', name: (token.value ?? 'infinity') as ConstantName, span: token.span };

      case 'dots':
        this.stream.advance();
        return { kind: 'Constant', name: 'dots', span: token.span };

      case 'text':
        this.stream.advance();
        return { kind: 'Text', content: token.value ?? token.text, span: token.span };

      case 'rawlatex':
        this.stream.advance();
        return { kind: 'RawLatex', latex: token.value ?? token.text, span: token.span };

      case 'func':
        return this.parseCall();

      case 'sqrt':
      case 'nthroot':
        return this.parseRoot();

      case 'frac':
        return this.parseExplicitFraction();

      case 'bigop':
        return this.parseBigOp();

      case 'integral':
        return this.parseIntegral();

      case 'limit':
        return this.parseLimit();

      case 'derivative':
      case 'partialderiv':
        return this.parseDerivative();

      case 'matrix':
        return this.parseMatrix();

      case 'vector':
        return this.parseVector();

      case 'piecewise':
        return this.parsePiecewise();

      case 'abs':
      case 'norm':
      case 'floor':
      case 'ceil':
        return this.parsePrefixDelimited();

      case 'setof':
        return this.parseSetOf();

      case 'probability':
        return this.parseProbability();

      case 'forall':
      case 'exists':
      case 'existsunique':
      case 'notexists':
        return this.parseQuantifier();

      case 'lparen':
        return this.parseParenthesised();

      case 'lbracket':
        return this.parseBracketed();

      case 'lbrace':
        return this.parseBraced();

      case 'langle':
        return this.parseAngled();

      case 'pipe':
        return this.parseBarDelimited();

      // `dx` outside an integral is just `d` times `x`. Emitting the
      // differential token unconditionally keeps the normalizer context-free;
      // demoting it here keeps ordinary algebra correct.
      case 'differential': {
        this.stream.advance();
        const letter = token.value ?? 'x';
        const dSpan: Span = { start: token.span.start, end: token.span.start + 1 };
        const vSpan: Span = { start: token.span.start + 1, end: token.span.end };
        return {
          kind: 'Binary',
          op: 'implicit',
          left: ident('d', dSpan),
          right: ident(letter, vSpan),
          span: token.span,
        };
      }

      // A bare `to` outside a bounds context is the arrow relation.
      case 'upto': {
        this.stream.advance();
        const right = this.parseAdditive();
        return { kind: 'Relation', operands: [incomplete('a left operand', token.span), right], ops: ['to'], span: this.spanFrom(token.span.start) };
      }

      case 'eof':
        return incomplete('an expression', { start: this.stream.lastEnd, end: this.stream.lastEnd });

      default: {
        // Unknown or misplaced token. Consume it so the parser always makes
        // progress, and keep the text so the user can see what was rejected.
        this.stream.advance();
        this.report('error', 'unexpected-token', `"${token.text}" does not fit here.`, token.span);
        return errorNode(`Unexpected "${token.text}"`, token.text, token.span);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Functions
  // -------------------------------------------------------------------------

  private parseCall(): Node {
    const token = this.stream.advance();
    const name = token.value ?? token.text;
    const start = token.span.start;

    let subscript: Node | undefined;
    let exponent: Node | undefined;

    // `log base 2 of n`, `log_2 n`
    if (this.stream.check('base') || this.stream.check('subscript')) {
      this.stream.advance();
      subscript = this.parseTightOperand('a base');
    }
    // `sin^2 x` — the exponent binds to the function, not to the argument.
    if (this.stream.check('power')) {
      this.stream.advance();
      exponent = this.parseTightOperand('an exponent');
    }
    if (this.stream.check('squared')) {
      exponent = num('2', this.stream.advance().span);
    } else if (this.stream.check('cubed')) {
      exponent = num('3', this.stream.advance().span);
    }
    // `max over i` style limits, e.g. `max_{i} a_i`
    if (subscript === undefined && LIMIT_STYLE_FUNCTIONS.has(name) && this.stream.check('subscript')) {
      this.stream.advance();
      subscript = this.parseTightOperand('an index');
    }

    this.stream.match('of');

    if (this.stream.check('lparen')) {
      const args = this.parseParenArgumentList();
      return this.buildCall(name, args, subscript, exponent, true, this.spanFrom(start));
    }

    if (!EXPRESSION_START.has(this.stream.current.type)) {
      const hole = incomplete(`an argument for ${name}`, { start: this.stream.lastEnd, end: this.stream.lastEnd });
      this.report('info', 'missing-operand', `${name} is missing its argument.`, hole.span);
      return this.buildCall(name, [hole], subscript, exponent, false, this.spanFrom(start));
    }

    const arg = this.parseCallArgument();
    const span = this.spanFrom(start);

    // "sin x squared" — the classic. Default to sin(x²), matching how `\sin x^2`
    // is universally read, but record the alternative so the user can flip it.
    if (arg.kind === 'Power') {
      const choice = this.ambiguity.choose(
        'function-postfix',
        span,
        `Does the exponent apply to the argument or to ${name} itself?`,
        [
          { id: 'inner', label: `${name}(argument^n)`, description: 'The exponent applies to the argument.' },
          { id: 'outer', label: `${name}(argument)^n`, description: `The exponent applies to the whole ${name} value.` },
        ],
        'inner',
      );
      if (choice === 'outer') {
        const inner = this.buildCall(name, [arg.base], subscript, exponent, false, joinSpan({ start, end: start }, arg.base.span));
        return { kind: 'Power', base: inner, exponent: arg.exponent, span };
      }
    }

    // "sin 2x" — is `x` inside the function or multiplied by it?
    if (arg.kind === 'Binary' && arg.op === 'implicit') {
      const choice = this.ambiguity.choose(
        'function-juxtaposition',
        span,
        `How much of the product is ${name} applied to?`,
        [
          { id: 'wide', label: `${name}(whole product)`, description: 'All juxtaposed factors are the argument.' },
          { id: 'narrow', label: `${name}(first factor) × rest`, description: `Only the first factor is inside ${name}.` },
        ],
        'wide',
      );
      if (choice === 'narrow') {
        const inner = this.buildCall(name, [arg.left], subscript, exponent, false, joinSpan({ start, end: start }, arg.left.span));
        return { kind: 'Binary', op: 'implicit', left: inner, right: arg.right, span };
      }
    }

    return this.buildCall(name, [arg], subscript, exponent, false, span);
  }

  private buildCall(
    name: string,
    args: readonly Node[],
    subscript: Node | undefined,
    exponent: Node | undefined,
    parenthesised: boolean,
    span: Span,
  ): Node {
    const base = { kind: 'Call' as const, name, args, parenthesised, span };
    if (subscript !== undefined && exponent !== undefined) return { ...base, subscript, exponent };
    if (subscript !== undefined) return { ...base, subscript };
    if (exponent !== undefined) return { ...base, exponent };
    return base;
  }

  /**
   * The argument of an un-parenthesised function call.
   *
   * Binds tighter than `+` (so `sin x + 1` is `sin(x) + 1`) but absorbs
   * juxtaposed factors (so `sin 2x` is `sin(2x)`), stopping at another function
   * name so `sin x cos y` is a product of two calls rather than nesting.
   */
  private parseCallArgument(): Node {
    let node = this.parseUnary();
    const guard = this.guard();
    while (this.canStartJuxtaposition() && !this.stream.check('func') && guard()) {
      const right = this.parseUnary();
      node = { kind: 'Binary', op: 'implicit', left: node, right, span: joinSpan(node.span, right.span) };
    }
    return node;
  }

  private parseParenArgumentList(): Node[] {
    this.stream.advance(); // '('
    const args: Node[] = [];
    if (!this.stream.check('rparen')) {
      const guard = this.guard();
      do {
        args.push(this.parseExpression());
      } while (this.stream.match('comma') && guard());
    }
    this.expectClosing('rparen', ')');
    return args.length > 0 ? args : [incomplete('an argument', { start: this.stream.lastEnd, end: this.stream.lastEnd })];
  }

  // -------------------------------------------------------------------------
  // Roots and fractions
  // -------------------------------------------------------------------------

  private parseRoot(): Node {
    const token = this.stream.advance();
    const start = token.span.start;

    let index: Node | undefined;
    if (token.type === 'nthroot') {
      const raw = token.value ?? '2';
      index = /^\d+$/.test(raw) ? num(raw, token.span) : ident(raw, token.span);
    }

    this.stream.match('of');
    const radicand = this.parseRootOperand();
    const span = this.spanFrom(start);
    return index === undefined
      ? { kind: 'Root', radicand, span }
      : { kind: 'Root', radicand, index, span };
  }

  /**
   * How far a root reaches.
   *
   * `\sqrt x + 1` is read as `√x + 1` on paper, so that is the default — but
   * spoken as "the square root of x plus one" many people mean `√(x+1)`. The
   * alternative is registered rather than assumed, exactly as for big operators.
   */
  private parseRootOperand(): Node {
    if (!EXPRESSION_START.has(this.stream.current.type)) {
      const hole = incomplete('a radicand', { start: this.stream.lastEnd, end: this.stream.lastEnd });
      this.report('info', 'missing-operand', 'The root has nothing under it yet.', hole.span);
      return hole;
    }

    const bodyStart = this.stream.current.span.start;
    const term = this.parseCallArgument();

    if (this.stream.checkAny('plus', 'minus')) {
      const probe = this.stream.position;
      const wide = this.continueAdditive(term);
      const span = { start: bodyStart, end: this.stream.lastEnd };
      const choice = this.ambiguity.choose(
        'root-extent',
        span,
        'How far does the root extend?',
        [
          { id: 'narrow', label: 'Just the first term', description: 'The following terms sit outside the radical.' },
          { id: 'wide', label: 'The whole sum', description: 'Everything up to the next boundary is under the radical.' },
        ],
        'narrow',
      );
      if (choice === 'wide') return wide;
      this.stream.seek(probe);
    }

    return term;
  }

  /** `fraction A over B` — the keyword widens both sides to full expressions. */
  private parseExplicitFraction(): Node {
    const token = this.stream.advance();
    const start = token.span.start;
    this.stream.match('of');

    this.suppressOver++;
    const numerator = this.stream.checkAny('over', 'eof')
      ? incomplete('a numerator', { start: this.stream.lastEnd, end: this.stream.lastEnd })
      : this.parseAdditive();
    this.suppressOver--;

    if (!this.stream.match('over', 'divide')) {
      const span = this.spanFrom(start);
      this.report('info', 'missing-operand', 'This fraction has no "over" yet.', span);
      return { kind: 'Frac', numerator, denominator: incomplete('a denominator', { start: span.end, end: span.end }), span };
    }

    const denominator = EXPRESSION_START.has(this.stream.current.type)
      ? this.parseAdditive()
      : incomplete('a denominator', { start: this.stream.lastEnd, end: this.stream.lastEnd });

    return { kind: 'Frac', numerator, denominator, span: this.spanFrom(start) };
  }

  // -------------------------------------------------------------------------
  // Big operators
  // -------------------------------------------------------------------------

  private parseBigOp(): Node {
    const token = this.stream.advance();
    const start = token.span.start;
    const op = (token.value ?? 'sum') as BigOpKind;

    const bounds = this.parseBounds();
    const explicitOf = this.stream.match('of') !== null;
    const body = this.parseOperatorBody(explicitOf, start, `the ${op}`);

    const span = this.spanFrom(start);
    return {
      kind: 'BigOp',
      op,
      ...(bounds.lower ? { lower: bounds.lower } : {}),
      ...(bounds.upper ? { upper: bounds.upper } : {}),
      body,
      span,
    };
  }

  private parseIntegral(): Node {
    const token = this.stream.advance();
    const start = token.span.start;
    const op = (token.value ?? 'int') as IntegralKind;

    const bounds = this.parseBounds();
    const explicitOf = this.stream.match('of') !== null;

    this.integralDepth++;
    const body = this.parseOperatorBody(explicitOf, start, 'the integral');
    const differential = this.tryParseDifferential();
    this.integralDepth--;

    if (differential === undefined) {
      this.report(
        'info',
        'missing-differential',
        'This integral has no differential yet (e.g. "dx").',
        { start: this.stream.lastEnd, end: this.stream.lastEnd },
      );
    }

    const span = this.spanFrom(start);
    return {
      kind: 'Integral',
      op,
      ...(bounds.lower ? { lower: bounds.lower } : {}),
      ...(bounds.upper ? { upper: bounds.upper } : {}),
      body,
      ...(differential ? { differential } : {}),
      span,
    };
  }

  /**
   * `from A to B`, or `_A ^B`. Returns whatever is present; a missing half
   * becomes an `Incomplete` so `integral from` still renders something.
   */
  private parseBounds(): { lower?: Node; upper?: Node } {
    let lower: Node | undefined;
    let upper: Node | undefined;

    if (this.stream.match('from')) {
      lower = EXPRESSION_START.has(this.stream.current.type)
        ? this.parseBoundExpression()
        : incomplete('a lower bound', { start: this.stream.lastEnd, end: this.stream.lastEnd });

      // `from 0 to the n`: the lexicon folds "to the" into an exponent, but in
      // a bounds position it can only mean the upper limit. Reinterpret rather
      // than force the user to phrase it differently.
      if (this.stream.check('upto') || this.stream.check('to') || this.stream.check('power') || this.stream.check('approaches')) {
        this.stream.advance();
        upper = EXPRESSION_START.has(this.stream.current.type)
          ? this.parseBoundExpression()
          : incomplete('an upper bound', { start: this.stream.lastEnd, end: this.stream.lastEnd });
      } else {
        upper = incomplete('an upper bound', { start: this.stream.lastEnd, end: this.stream.lastEnd });
        this.report('info', 'missing-bound', 'This operator has no upper bound yet.', upper.span);
      }
      return { lower, upper };
    }

    if (this.stream.check('subscript')) {
      this.stream.advance();
      lower = this.parseTightOperand('a lower bound');
    }
    if (this.stream.check('power')) {
      this.stream.advance();
      upper = this.parseTightOperand('an upper bound');
    }
    if (this.stream.check('upto')) {
      this.stream.advance();
      upper = this.parseBoundExpression();
    }

    return { ...(lower ? { lower } : {}), ...(upper ? { upper } : {}) };
  }

  /** A bound such as `i = 1`; stops naturally at `to`, which is not an operator. */
  private parseBoundExpression(): Node {
    this.suppressOf++;
    try {
      return this.parseRelation();
    } finally {
      this.suppressOf--;
    }
  }

  /**
   * How far a big operator's body reaches — the subtlest rule in the grammar.
   *
   * With an explicit `of`, the body runs to the end of an additive expression:
   * "sum from i=1 to n of i squared plus 1" reads as Σ(i² + 1), because saying
   * "of" is how a speaker signals scope.
   *
   * Without `of`, the body is a single multiplicative term, matching how
   * `\sum_{i=1}^n i^2 + 1` is read on paper — the `+ 1` sits outside. When a
   * `+` or `-` actually follows, the alternative is registered as an ambiguity
   * rather than silently chosen.
   */
  private parseOperatorBody(explicitOf: boolean, _start: number, label: string): Node {
    if (!EXPRESSION_START.has(this.stream.current.type)) {
      const hole = incomplete(`a body for ${label}`, { start: this.stream.lastEnd, end: this.stream.lastEnd });
      this.report('info', 'missing-body', `${label} has no body yet.`, hole.span);
      return hole;
    }

    if (explicitOf) return this.parseAdditive();

    const bodyStart = this.stream.current.span.start;
    const term = this.parseMultiplicative();

    if (this.stream.checkAny('plus', 'minus')) {
      const probe = this.stream.position;
      const wide = this.continueAdditive(term);
      const span = { start: bodyStart, end: this.stream.lastEnd };
      const choice = this.ambiguity.choose(
        'bigop-extent',
        span,
        `How far does ${label} extend?`,
        [
          { id: 'narrow', label: 'Just the first term', description: 'The following terms sit outside the operator.' },
          { id: 'wide', label: 'The whole sum', description: 'Everything up to the next boundary is inside.' },
        ],
        'narrow',
      );
      if (choice === 'wide') return wide;
      this.stream.seek(probe);
    }

    return term;
  }

  /** Continues an additive chain from an already-parsed left operand. */
  private continueAdditive(left: Node): Node {
    let node = left;
    const guard = this.guard();
    while (this.stream.checkAny('plus', 'minus') && guard()) {
      const opToken = this.stream.advance();
      const right = this.parseChoose();
      node = {
        kind: 'Binary',
        op: opToken.type === 'plus' ? 'add' : 'sub',
        left: node,
        right,
        span: joinSpan(node.span, right.span),
      };
    }
    return node;
  }

  /** `dx`, or `d theta` written as two words. */
  private tryParseDifferential(): Node | undefined {
    if (this.stream.check('differential')) {
      const token = this.stream.advance();
      const letter = token.value ?? 'x';
      return ident(letter, { start: token.span.start + 1, end: token.span.end });
    }
    // `d` followed immediately by a variable.
    const first = this.stream.current;
    if (first.type === 'ident' && (first.value ?? first.text) === 'd') {
      const next = this.stream.peek(1);
      if (next.type === 'ident' || next.type === 'greek') {
        this.stream.advance();
        const varToken = this.stream.advance();
        return varToken.type === 'greek'
          ? {
              kind: 'Greek',
              name: varToken.value ?? varToken.text,
              upper: varToken.upper === true,
              variant: varToken.variant === true,
              span: varToken.span,
            }
          : ident(varToken.value ?? varToken.text, varToken.span);
      }
    }
    return undefined;
  }

  // -------------------------------------------------------------------------
  // Limits and derivatives
  // -------------------------------------------------------------------------

  private parseLimit(): Node {
    const token = this.stream.advance();
    const start = token.span.start;

    // Two orders are accepted: "limit as x approaches 0 of f(x)" and
    // "limit of f(x) as x approaches 0". Both are natural; neither is preferred.
    let body: Node | undefined;
    if (!this.stream.check('as')) {
      this.stream.match('of');
      if (EXPRESSION_START.has(this.stream.current.type)) {
        body = this.parseMultiplicative();
      }
    }

    let variable: Node = incomplete('a variable', { start: this.stream.lastEnd, end: this.stream.lastEnd });
    let target: Node = incomplete('a target', { start: this.stream.lastEnd, end: this.stream.lastEnd });
    let direction: LimitDirection = 'both';

    if (this.stream.match('as')) {
      variable = this.parseTightOperand('a variable');
      if (this.stream.match('approaches', 'upto', 'to', 'in')) {
        target = EXPRESSION_START.has(this.stream.current.type)
          ? this.parseBoundExpression()
          : incomplete('a target', { start: this.stream.lastEnd, end: this.stream.lastEnd });
      } else {
        this.report('info', 'missing-bound', 'This limit has no target yet.', target.span);
      }
      if (this.stream.match('fromabove')) direction = 'above';
      else if (this.stream.match('frombelow')) direction = 'below';
    } else if (body === undefined) {
      this.report('info', 'missing-variable', 'This limit has no variable yet.', variable.span);
    }

    if (body === undefined) {
      const explicitOf = this.stream.match('of') !== null;
      body = this.parseOperatorBody(explicitOf, start, 'the limit');
    }

    return { kind: 'Limit', variable, target, direction, body, span: this.spanFrom(start) };
  }

  private parseDerivative(): Node {
    const token = this.stream.advance();
    const start = token.span.start;
    const partial = token.type === 'partialderiv';

    const rawOrder = token.value ?? '1';
    const order: Node | undefined =
      rawOrder === '1'
        ? undefined
        : /^\d+$/.test(rawOrder)
          ? num(rawOrder, token.span)
          : ident(rawOrder, token.span);

    this.stream.match('of');

    const expr = EXPRESSION_START.has(this.stream.current.type)
      ? this.parseAdditive()
      : incomplete('an expression to differentiate', { start: this.stream.lastEnd, end: this.stream.lastEnd });

    let variable: Node;
    if (this.stream.match('wrt')) {
      variable = this.parseTightOperand('a variable');
    } else {
      variable = incomplete('a variable', { start: this.stream.lastEnd, end: this.stream.lastEnd });
      this.report('info', 'missing-variable', 'Add "with respect to x" to finish this derivative.', variable.span);
    }

    const span = this.spanFrom(start);
    return order === undefined
      ? { kind: 'Derivative', partial, expr, variable, span }
      : { kind: 'Derivative', partial, expr, variable, order, span };
  }

  // -------------------------------------------------------------------------
  // Containers
  // -------------------------------------------------------------------------

  private parseMatrix(): Node {
    const token = this.stream.advance();
    const start = token.span.start;
    const delimiter: MatrixDelimiter = 'bracket';

    const open = this.stream.match('lbracket', 'lparen', 'lbrace');
    if (!open) {
      const span = this.spanFrom(start);
      this.report('info', 'empty-matrix', 'A matrix needs rows, e.g. matrix [1, 2; 3, 4].', span);
      return { kind: 'Matrix', rows: [[incomplete('matrix rows', span)]], delimiter, span };
    }
    const closing: TokenType = open.type === 'lbracket' ? 'rbracket' : open.type === 'lparen' ? 'rparen' : 'rbrace';
    const closingText = open.type === 'lbracket' ? ']' : open.type === 'lparen' ? ')' : '}';

    const rows = this.parseMatrixRows(closing);
    this.expectClosing(closing, closingText);

    const span = this.spanFrom(start);
    if (rows.length === 0) {
      this.report('warning', 'empty-matrix', 'This matrix is empty.', span);
      return { kind: 'Matrix', rows: [[incomplete('matrix rows', span)]], delimiter, span };
    }
    return { kind: 'Matrix', rows, delimiter, span };
  }

  /** Rows separated by `;`, columns by `,`. Nested `[...]` rows also accepted. */
  private parseMatrixRows(closing: TokenType): Node[][] {
    const rows: Node[][] = [];
    let row: Node[] = [];
    const guard = this.guard();

    // `[[1,2],[3,4]]` — each element is itself a bracketed row.
    if (this.stream.check('lbracket')) {
      while (this.stream.check('lbracket') && guard()) {
        this.stream.advance();
        const inner: Node[] = [];
        if (!this.stream.check('rbracket')) {
          do {
            inner.push(this.parseExpression());
          } while (this.stream.match('comma') && guard());
        }
        this.expectClosing('rbracket', ']');
        rows.push(inner);
        if (!this.stream.match('comma', 'semicolon')) break;
      }
      return rows;
    }

    while (!this.stream.check(closing) && !this.stream.atEnd() && guard()) {
      const before = this.stream.position;
      row.push(this.parseExpression());
      if (this.stream.position === before) break;

      if (this.stream.match('semicolon')) {
        rows.push(row);
        row = [];
        continue;
      }
      if (this.stream.match('comma')) continue;
      break;
    }
    if (row.length > 0) rows.push(row);
    return rows;
  }

  private parseVector(): Node {
    const token = this.stream.advance();
    const start = token.span.start;
    const orientation = token.value === 'row' ? 'row' : 'column';

    const open = this.stream.match('lbracket', 'lparen');
    if (!open) {
      const span = this.spanFrom(start);
      this.report('info', 'missing-operand', 'A vector needs elements, e.g. vector [1, 2, 3].', span);
      return { kind: 'Vector', elements: [incomplete('vector elements', span)], orientation, delimiter: 'bracket', span };
    }
    const closing: TokenType = open.type === 'lbracket' ? 'rbracket' : 'rparen';
    const closingText = open.type === 'lbracket' ? ']' : ')';

    const elements: Node[] = [];
    const guard = this.guard();
    if (!this.stream.check(closing)) {
      do {
        elements.push(this.parseExpression());
      } while (this.stream.match('comma', 'semicolon') && guard());
    }
    this.expectClosing(closing, closingText);

    const span = this.spanFrom(start);
    return {
      kind: 'Vector',
      elements: elements.length > 0 ? elements : [incomplete('vector elements', span)],
      orientation,
      delimiter: open.type === 'lbracket' ? 'bracket' : 'paren',
      span,
    };
  }

  /** `piecewise x if x > 0; -x otherwise` */
  private parsePiecewise(): Node {
    const token = this.stream.advance();
    const start = token.span.start;
    const branches: PiecewiseBranch[] = [];
    const guard = this.guard();

    this.stream.match('of');
    this.stream.match('lbrace');

    while (!this.stream.atEnd() && guard()) {
      if (!EXPRESSION_START.has(this.stream.current.type)) break;
      const branchStart = this.stream.current.span.start;
      const value = this.parseAdditive();

      let condition: Node | undefined;
      if (this.stream.match('if')) {
        condition = this.parseExpression();
      } else if (this.stream.match('otherwise')) {
        condition = undefined;
      }

      branches.push({
        value,
        ...(condition ? { condition } : {}),
        span: { start: branchStart, end: this.stream.lastEnd },
      });

      if (!this.stream.match('semicolon', 'comma')) break;
    }

    this.stream.match('rbrace');
    const span = this.spanFrom(start);

    if (branches.length === 0) {
      this.report('info', 'missing-body', 'Add branches, e.g. piecewise x if x > 0; -x otherwise.', span);
      return { kind: 'Piecewise', branches: [{ value: incomplete('a branch', span), span }], span };
    }
    return { kind: 'Piecewise', branches, span };
  }

  /** `absolute value of x`, `norm of v`, `floor of x`, `ceiling of x` */
  private parsePrefixDelimited(): Node {
    const token = this.stream.advance();
    const start = token.span.start;
    const style: DelimiterStyle =
      token.type === 'abs' ? 'abs' : token.type === 'norm' ? 'norm' : token.type === 'floor' ? 'floor' : 'ceil';

    this.stream.match('of');

    // `norm of v` may be written with explicit bars: `norm |v|` or `||v||`.
    if (this.stream.check('pipe') || this.stream.check('norm')) {
      const inner = this.parseBarDelimited();
      return { kind: 'Delimited', style, expr: inner.kind === 'Delimited' ? inner.expr : inner, span: this.spanFrom(start) };
    }

    const expr = EXPRESSION_START.has(this.stream.current.type)
      ? this.parseCallArgument()
      : incomplete('an expression', { start: this.stream.lastEnd, end: this.stream.lastEnd });

    let subscript: Node | undefined;
    if (style === 'norm' && this.stream.check('subscript')) {
      this.stream.advance();
      subscript = this.parseTightOperand('a norm index');
    }

    const span = this.spanFrom(start);
    return subscript === undefined
      ? { kind: 'Delimited', style, expr, span }
      : { kind: 'Delimited', style, expr, subscript, span };
  }

  private parseBarDelimited(): Node {
    const open = this.stream.advance();
    const start = open.span.start;
    const style: DelimiterStyle = open.type === 'norm' ? 'norm' : 'abs';

    const expr = EXPRESSION_START.has(this.stream.current.type)
      ? this.parseExpression()
      : incomplete('an expression', { start: this.stream.lastEnd, end: this.stream.lastEnd });

    if (!this.stream.match(open.type === 'norm' ? 'norm' : 'pipe')) {
      this.report('warning', 'unclosed-delimiter', 'This bar is never closed.', open.span);
    }
    return { kind: 'Delimited', style, expr, span: this.spanFrom(start) };
  }

  // -------------------------------------------------------------------------
  // Sets, quantifiers, probability
  // -------------------------------------------------------------------------

  /** `set of all x such that x > 0`, or `set {1, 2, 3}` */
  private parseSetOf(): Node {
    const token = this.stream.advance();
    const start = token.span.start;

    if (this.stream.check('lbrace')) {
      const inner = this.parseBraced();
      return inner;
    }

    this.stream.match('of');
    const first = EXPRESSION_START.has(this.stream.current.type)
      ? this.parseAdditive()
      : incomplete('set contents', { start: this.stream.lastEnd, end: this.stream.lastEnd });

    if (this.stream.match('suchthat', 'colon', 'pipe')) {
      const predicate = this.parseExpression();
      return { kind: 'SetBuilder', variable: first, predicate, span: this.spanFrom(start) };
    }

    const elements = [first];
    const guard = this.guard();
    while (this.stream.match('comma') && guard()) {
      elements.push(this.parseAdditive());
    }
    return { kind: 'Set', elements, span: this.spanFrom(start) };
  }

  private parseBraced(): Node {
    const open = this.stream.advance();
    const start = open.span.start;

    if (this.stream.match('rbrace')) {
      return { kind: 'Set', elements: [], span: this.spanFrom(start) };
    }

    const first = this.parseAdditive();

    // `{ x : x > 0 }` / `{ x | x > 0 }` — set-builder.
    if (this.stream.match('colon', 'pipe', 'suchthat')) {
      const predicate = this.parseExpression();
      this.expectClosing('rbrace', '}');
      return { kind: 'SetBuilder', variable: first, predicate, span: this.spanFrom(start) };
    }

    const elements = [first];
    const guard = this.guard();
    while (this.stream.match('comma') && guard()) {
      if (this.stream.check('rbrace')) break;
      elements.push(this.parseAdditive());
    }
    this.expectClosing('rbrace', '}');
    return { kind: 'Set', elements, span: this.spanFrom(start) };
  }

  private parseQuantifier(): Node {
    const token = this.stream.advance();
    const start = token.span.start;
    const quantifier: QuantifierKind =
      token.type === 'forall' ? 'forall'
      : token.type === 'existsunique' ? 'existsUnique'
      : token.type === 'notexists' ? 'notexists'
      : 'exists';

    const variable = this.parseTightOperand('a variable');

    let domain: Node | undefined;
    if (this.stream.match('in')) {
      domain = this.parseChoose();
    }

    let body: Node;
    if (this.stream.match('comma', 'colon', 'suchthat', 'semicolon')) {
      body = EXPRESSION_START.has(this.stream.current.type)
        ? this.parseExpression()
        : incomplete('a statement', { start: this.stream.lastEnd, end: this.stream.lastEnd });
    } else if (RELATION_OPS[this.stream.current.type] !== undefined) {
      // "for all x > 0" — the constraint is the statement.
      body = this.continueRelation(variable);
    } else if (EXPRESSION_START.has(this.stream.current.type)) {
      body = this.parseExpression();
    } else {
      body = incomplete('a statement', { start: this.stream.lastEnd, end: this.stream.lastEnd });
      this.report('info', 'missing-body', 'This quantifier has no statement yet.', body.span);
    }

    const span = this.spanFrom(start);
    return quantifier === 'forall' || quantifier === 'exists' || quantifier === 'existsUnique' || quantifier === 'notexists'
      ? domain === undefined
        ? { kind: 'Quantifier', quantifier, variable, body, span }
        : { kind: 'Quantifier', quantifier, variable, domain, body, span }
      : { kind: 'Quantifier', quantifier, variable, body, span };
  }

  private parseProbability(): Node {
    const token = this.stream.advance();
    const start = token.span.start;
    const operator = (token.value ?? 'P') as ProbabilityKind;

    this.stream.match('of');

    const event = EXPRESSION_START.has(this.stream.current.type)
      ? this.parseRelation()
      : incomplete('an event', { start: this.stream.lastEnd, end: this.stream.lastEnd });

    let given: Node | undefined;
    if (this.stream.match('given')) {
      given = EXPRESSION_START.has(this.stream.current.type)
        ? this.parseRelation()
        : incomplete('a condition', { start: this.stream.lastEnd, end: this.stream.lastEnd });
    }

    const span = this.spanFrom(start);
    return given === undefined
      ? { kind: 'Probability', operator, event, span }
      : { kind: 'Probability', operator, event, given, span };
  }

  // -------------------------------------------------------------------------
  // Bracketed forms
  // -------------------------------------------------------------------------

  private parseParenthesised(): Node {
    const open = this.stream.advance();
    const start = open.span.start;

    if (this.stream.check('rparen')) {
      this.stream.advance();
      const span = this.spanFrom(start);
      this.report('warning', 'empty-expression', 'These parentheses are empty.', span);
      return { kind: 'Group', expr: incomplete('an expression', span), span };
    }

    const first = this.parseExpression();
    if (this.stream.check('comma')) {
      const items = [first];
      const guard = this.guard();
      while (this.stream.match('comma') && guard()) {
        items.push(this.parseExpression());
      }
      this.expectClosing('rparen', ')');
      return { kind: 'List', items, span: this.spanFrom(start) };
    }

    this.expectClosing('rparen', ')');
    return { kind: 'Group', expr: first, span: this.spanFrom(start) };
  }

  /** `[1, 2, 3]` is a vector; `[1, 2; 3, 4]` is a matrix; `[x]` is a group. */
  private parseBracketed(): Node {
    const open = this.stream.advance();
    const start = open.span.start;

    if (this.stream.match('rbracket')) {
      const span = this.spanFrom(start);
      return { kind: 'Vector', elements: [], orientation: 'column', delimiter: 'bracket', span };
    }

    const rows = this.parseMatrixRows('rbracket');
    this.expectClosing('rbracket', ']');
    const span = this.spanFrom(start);

    if (rows.length > 1) {
      return { kind: 'Matrix', rows, delimiter: 'bracket', span };
    }
    const only = rows[0] ?? [];
    if (only.length === 1) {
      const single = only[0];
      if (single) return { kind: 'Delimited', style: 'bracket', expr: single, span };
    }
    return { kind: 'Vector', elements: only, orientation: 'row', delimiter: 'bracket', span };
  }

  private parseAngled(): Node {
    const open = this.stream.advance();
    const start = open.span.start;
    const items: Node[] = [];
    const guard = this.guard();

    if (!this.stream.check('rangle')) {
      do {
        items.push(this.parseExpression());
      } while (this.stream.match('comma') && guard());
    }
    this.stream.match('rangle');

    const span = this.spanFrom(start);
    const expr: Node =
      items.length === 1 && items[0]
        ? items[0]
        : { kind: 'List', items, span };
    return { kind: 'Delimited', style: 'angle', expr, span };
  }

  // -------------------------------------------------------------------------
  // Shared helpers
  // -------------------------------------------------------------------------

  /**
   * A single tight operand: an atom plus its postfix operators, with no
   * juxtaposition. Used wherever a slot takes exactly one thing — subscripts,
   * bounds, differentials — so `x sub i plus 1` is `x_i + 1`, not `x_{i+1}`.
   */
  private parseTightOperand(what: string): Node {
    if (!EXPRESSION_START.has(this.stream.current.type)) {
      const hole = incomplete(what, { start: this.stream.lastEnd, end: this.stream.lastEnd });
      this.report('info', 'missing-operand', `Expected ${what}.`, hole.span);
      return hole;
    }
    if (this.stream.checkAny('minus', 'plus', 'plusminus', 'minusplus')) {
      const opToken = this.stream.advance();
      const operand = this.parseTightOperand(what);
      const op =
        opToken.type === 'minus' ? 'neg'
        : opToken.type === 'plus' ? 'pos'
        : opToken.type === 'plusminus' ? 'plusminus'
        : 'minusplus';
      return { kind: 'Unary', op, operand, span: joinSpan(opToken.span, operand.span) };
    }
    // A tight slot never takes function application: in "log base 2 of n" the
    // `of` belongs to the call, not to the base.
    this.suppressOf++;
    try {
      return this.parsePostfix();
    } finally {
      this.suppressOf--;
    }
  }

  private expectClosing(type: TokenType, text: string): void {
    if (this.stream.match(type)) return;
    const span = { start: this.stream.lastEnd, end: this.stream.lastEnd };
    this.report('warning', 'unclosed-delimiter', `Missing "${text}".`, span, {
      label: `Insert "${text}"`,
      replacement: text,
      span,
    });
  }

  private spanFrom(start: number): Span {
    return { start, end: Math.max(start, this.stream.lastEnd) };
  }

  private report(
    severity: Diagnostic['severity'],
    code: Diagnostic['code'],
    message: string,
    span: Span,
    fix?: Diagnostic['fix'],
  ): void {
    this.diagnostics.push(diagnostic(severity, code, message, span, fix));
  }

  /**
   * Termination guard for parse loops.
   *
   * Every loop in this file calls the returned function in its condition. It
   * trips only if a loop runs more times than there are tokens, which can
   * happen only if some path failed to consume input — a bug, but one that
   * would otherwise hang the editor. Failing closed keeps a parser bug a
   * rendering glitch instead of a frozen tab.
   */
  private guard(): () => boolean {
    let iterations = 0;
    const limit = 10_000;
    return () => {
      iterations++;
      if (iterations > limit) {
        this.report('error', 'unexpected-token', 'Expression is too complex to parse.', {
          start: this.stream.current.span.start,
          end: this.stream.current.span.end,
        });
        return false;
      }
      return true;
    };
  }
}

/**
 * Compiles source text to an AST.
 *
 * Total: any string produces a result. Failures are carried in `diagnostics`
 * and as `Incomplete`/`Error` nodes in the tree, never as thrown exceptions.
 */
export function parse(source: string, options: ParseOptions = {}): ParseResult {
  const tokens = normalize(scan(source));
  const parser = new Parser(source, tokens, options.resolutions ?? new Map());
  const { ast, diagnostics, ambiguities } = parser.parse();
  return { ast, diagnostics, ambiguities, tokens };
}
