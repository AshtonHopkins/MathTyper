import type {
  AccentStyle,
  BigOpKind,
  ConstantName,
  DelimiterStyle,
  IntegralKind,
  LogicOp,
  Node,
  QuantifierKind,
  RelationOp,
} from '../ast/nodes.ts';
import { assertNever } from '../ast/visitor.ts';

/**
 * AST → canonical MathTyper English. The inverse of `latex/emit.ts`.
 *
 * Three uses, and the second is the one that justifies the file:
 *
 * 1. **Training data.** Every pair the dataset generator produces is a
 *    paraphrase of what this returns, so this defines the target the model is
 *    taught to produce.
 * 2. **The round-trip property test.** Generate a random AST, verbalize it,
 *    parse it back, assert the trees match. That closes a real gap — the
 *    original plan promised exactly this test and shipped token-soup fuzzing
 *    instead, so the grammar has never been checked for the property that
 *    matters most: that everything the language can *represent* is something it
 *    can also *read*.
 * 3. **Accessibility.** A screen reader saying "the integral from zero to
 *    infinity of x squared" is strictly better than one spelling out LaTeX.
 *
 * ## Canonical, not natural
 *
 * The output is deliberately the one blessed phrasing per construct, never a
 * synonym and never elided. `x^2` is always `x squared`, never `x to the power
 * of 2`. Variety belongs in `paraphrase.ts`, which builds on this; mixing the
 * two here would make the round-trip test non-deterministic and the training
 * target ambiguous.
 *
 * ## Parenthesised where the parser needs it
 *
 * Round-tripping only holds if the text re-parses to the same tree, and English
 * has no precedence. `(a plus b) times c` needs its parentheses or it comes back
 * as `a plus (b times c)`. So this brackets by the same precedence ladder the
 * emitter uses rather than trusting word order.
 */

/** Precedence, loosest first — mirrors `latex/emit.ts` and the parser. */
const PREC = {
  LOWEST: 0,
  QUANTIFIER: 1,
  IFF: 2,
  IMPLIES: 3,
  OR: 4,
  AND: 5,
  NOT: 6,
  RELATION: 7,
  ADDITIVE: 8,
  MULTIPLICATIVE: 9,
  UNARY: 10,
  POWER: 11,
  POSTFIX: 12,
  ATOM: 13,
} as const;

export function verbalize(node: Node): string {
  return say(node, PREC.LOWEST, true);
}

/**
 * `tail` means nothing follows this subtree in the emitted text.
 *
 * Precedence alone cannot decide how far a big operator reaches, because the
 * question is not "how tightly does this bind" but "is there anything after it
 * to swallow". `x = ∑…` has the sum in a tight position and nothing following,
 * so the wide `of` form is safe; `∑… + 1` has the same precedence and is not.
 * Without this distinction the narrow form pulled a leading `negative` into the
 * upper bound and turned `∑_x^0 -α` into `∑_x^{0-α}`.
 */
function say(node: Node, minPrec: number, tail = false): string {
  switch (node.kind) {
    // --- atoms ---------------------------------------------------------------
    case 'Num':
      return node.text;

    case 'Ident':
      return node.name;

    case 'Greek':
      // `upper` is how the scanner marks capitals, and `variant` marks the
      // alternate glyph — both have to survive or the round trip loses them.
      return `${node.upper ? 'capital ' : ''}${node.variant ? 'var' : ''}${node.name}`;

    case 'Constant':
      return CONSTANTS[node.name];

    case 'Text':
      return `"${node.content}"`;

    case 'RawLatex':
      return node.latex;

    // --- structure -----------------------------------------------------------
    case 'Group':
      return `(${say(node.expr, PREC.LOWEST)})`;

    case 'List':
      return node.items.map((item) => say(item, PREC.RELATION)).join(', ');

    // --- arithmetic ----------------------------------------------------------
    case 'Binary': {
      if (node.op === 'implicit') {
        return wrap(
          `${say(node.left, PREC.MULTIPLICATIVE)} ${say(node.right, PREC.UNARY)}`,
          PREC.MULTIPLICATIVE,
          minPrec,
        );
      }
      /**
       * Bracketing mirrors `renderBinary` in the emitter exactly, and the
       * asymmetry is the point. `add`, `mul` and `dot` are associative, so the
       * right operand may sit at the same precedence — bracketing it would
       * insert a `Group` node that the round trip then reports as a changed
       * meaning. `sub` and `div` are not, so their right operand binds tighter.
       */
      const prec = node.op === 'add' || node.op === 'sub' ? PREC.ADDITIVE : PREC.MULTIPLICATIVE;
      const rightPrec =
        node.op === 'sub' || node.op === 'div' || node.op === 'mod' ? prec + 1 : prec;
      return wrap(
        `${say(node.left, prec)} ${BINARY[node.op]} ${say(node.right, rightPrec, tail)}`,
        prec,
        minPrec,
      );
    }

    case 'Unary':
      return wrap(`${UNARY[node.op]} ${say(node.operand, PREC.UNARY, tail)}`, PREC.UNARY, minPrec);

    /**
     * Two forms, chosen the same way the big operators choose their `of`.
     *
     * `fraction A over B` widens both sides to full expressions, which is what
     * you want when nothing follows — but in `α/x⁰ + ∞` that width swallows the
     * `+ ∞` into the denominator. The bare `A over B` binds tightly and leaves
     * it alone, which is exactly the reading `a plus b over c` has in the corpus.
     */
    case 'Frac': {
      if (tail) {
        return wrap(
          `fraction ${say(node.numerator, PREC.LOWEST, false)} over ` +
            `${say(node.denominator, PREC.ADDITIVE, true)}`,
          PREC.MULTIPLICATIVE,
          minPrec,
        );
      }
      return wrap(
        `${say(node.numerator, PREC.POSTFIX, false)} over ` +
          `${say(node.denominator, PREC.UNARY, false)}`,
        PREC.MULTIPLICATIVE,
        minPrec,
      );
    }

    case 'Power': {
      const exponent = node.exponent;
      if (exponent.kind === 'Num' && exponent.text === '2') {
        return wrap(`${say(node.base, PREC.POSTFIX)} squared`, PREC.POSTFIX, minPrec);
      }
      if (exponent.kind === 'Num' && exponent.text === '3') {
        return wrap(`${say(node.base, PREC.POSTFIX)} cubed`, PREC.POSTFIX, minPrec);
      }
      return wrap(
        `${say(node.base, PREC.POSTFIX)} to the power of ${say(exponent, PREC.POWER)}`,
        PREC.POWER,
        minPrec,
      );
    }

    case 'Root':
      return node.index === undefined
        ? wrap(`square root of ${say(node.radicand, PREC.UNARY)}`, PREC.POSTFIX, minPrec)
        : wrap(
            `${ordinal(node.index)} root of ${say(node.radicand, PREC.UNARY)}`,
            PREC.POSTFIX,
            minPrec,
          );

    case 'Subscript':
      return wrap(
        `${say(node.base, PREC.POSTFIX)} sub ${say(node.subscript, PREC.ATOM)}`,
        PREC.POSTFIX,
        minPrec,
      );

    case 'Factorial':
      return wrap(`${say(node.operand, PREC.POSTFIX)} factorial`, PREC.POSTFIX, minPrec);

    case 'Prime':
      return wrap(
        `${say(node.operand, PREC.POSTFIX)} ${PRIMES[node.count] ?? 'prime'}`,
        PREC.POSTFIX,
        minPrec,
      );

    case 'Accent':
      return wrap(
        `${say(node.operand, PREC.POSTFIX)} ${ACCENTS[node.style]}`,
        PREC.POSTFIX,
        minPrec,
      );

    // --- functions and big operators -----------------------------------------
    case 'Call': {
      const base = node.subscript === undefined
        ? node.name
        : `${node.name} base ${say(node.subscript, PREC.ATOM)}`;

      /**
       * `parenthesised` records whether the author wrote brackets, and it has
       * to survive: `sin x!` and `sin(x!)` are different trees and different
       * mathematics. Always adding `of (…)` silently turned every bare
       * application into a bracketed one.
       */
      const call = node.parenthesised
        ? `${base} of (${node.args.map((arg) => say(arg, PREC.RELATION)).join(', ')})`
        : `${base} ${node.args.map((arg) => say(arg, PREC.MULTIPLICATIVE)).join(', ')}`;

      const prec = node.parenthesised ? PREC.ATOM : PREC.POWER;
      return node.exponent === undefined
        ? wrap(call, prec, minPrec)
        : wrap(`(${call}) to the power of ${say(node.exponent, PREC.POWER)}`, PREC.POWER, minPrec);
    }

    /**
     * The `of` is what sets how far a big operator reaches, so it is chosen by
     * position rather than always written.
     *
     * With `of`, the body is a full additive expression; without it, one
     * multiplicative term. So `∑(i²) + 1` — a sum whose body stops before the
     * `+ 1` — is only expressible *without* `of`, and emitting it unconditionally
     * produced `∑(i² + 1)`, which is different mathematics. Saying `of` only
     * when the operator sits in a loose position is the same bounded-extent rule
     * the parser applies, read backwards.
     */
    case 'BigOp': {
      const wide = tail || minPrec < PREC.ADDITIVE;
      const body = say(node.body, wide ? PREC.ADDITIVE : PREC.UNARY, wide);
      return wrap(
        `${BIG_OPS[node.op]}${bounds(node.lower, node.upper)}${wide ? ' of ' : ' '}${body}`,
        PREC.ADDITIVE,
        minPrec,
      );
    }

    case 'Integral': {
      const wide = tail || minPrec < PREC.ADDITIVE;
      const differential =
        node.differential === undefined ? '' : ` d${say(node.differential, PREC.ATOM)}`;
      const body = say(node.body, wide ? PREC.ADDITIVE : PREC.UNARY, wide && node.differential === undefined);
      return wrap(
        `${INTEGRALS[node.op]}${bounds(node.lower, node.upper)}${wide ? ' of ' : ' '}` +
          `${body}${differential}`,
        PREC.ADDITIVE,
        minPrec,
      );
    }

    case 'Limit': {
      const direction =
        node.direction === 'above' ? ' from above'
        : node.direction === 'below' ? ' from below'
        : '';
      return wrap(
        `limit as ${say(node.variable, PREC.ATOM)} approaches ` +
          `${say(node.target, PREC.ADDITIVE)}${direction} of ${say(node.body, PREC.ADDITIVE)}`,
        PREC.ADDITIVE,
        minPrec,
      );
    }

    case 'Derivative': {
      const head = node.partial ? 'partial derivative' : 'derivative';
      const order = node.order === undefined ? '' : `${ordinal(node.order)} `;
      return wrap(
        `${order}${head} of ${say(node.expr, PREC.ADDITIVE)} ` +
          `with respect to ${say(node.variable, PREC.ATOM)}`,
        PREC.ADDITIVE,
        minPrec,
      );
    }

    // --- containers ----------------------------------------------------------
    case 'Delimited': {
      const inner = say(node.expr, PREC.LOWEST);
      /**
       * Symbolic bars rather than `absolute value of …`.
       *
       * The word form takes a *tight* operand, so `absolute value of 0 plus
       * alpha` reads as `|0| + α` — the bars close before the `plus`. The
       * symbolic form is delimited on both sides and cannot lose its contents,
       * which is what round-tripping requires.
       */
      /**
       * Bars for absolute value, words for the rest.
       *
       * `absolute value of 0 plus alpha` takes a *tight* operand, so the bars
       * close before the `plus` and the reading changes. `|0 plus alpha|` is
       * delimited on both sides and cannot lose its contents.
       *
       * `norm` would benefit from the same treatment, but `||x||` does not parse
       * correctly today — it yields a nested norm with a hole. Recorded in
       * `docs/LIMITATIONS.md`; until it is fixed the word form is the only
       * reliable one, and the generator keeps norm operands atomic to match.
       */
      const said =
        node.style === 'paren' ? `(${inner})`
        : node.style === 'bracket' ? `[${inner}]`
        : node.style === 'brace' ? `{${inner}}`
        : node.style === 'abs' ? `|${inner}|`
        : `${DELIMITERS[node.style]} of ${say(node.expr, PREC.UNARY)}`;
      return node.subscript === undefined
        ? said
        : wrap(`${said} sub ${say(node.subscript, PREC.ATOM)}`, PREC.POSTFIX, minPrec);
    }

    case 'Matrix':
      return `matrix [${node.rows
        .map((row) => row.map((cell) => say(cell, PREC.RELATION)).join(', '))
        .join('; ')}]`;

    case 'Vector':
      return `${node.orientation === 'row' ? 'row ' : ''}vector [${node.elements
        .map((element) => say(element, PREC.RELATION))
        .join(', ')}]`;

    case 'Piecewise':
      return `piecewise ${node.branches
        .map((branch) =>
          branch.condition === undefined
            ? `${say(branch.value, PREC.RELATION)} otherwise`
            : `${say(branch.value, PREC.RELATION)} if ${say(branch.condition, PREC.RELATION)}`,
        )
        .join('; ')}`;

    case 'Binom':
      return wrap(
        `${say(node.n, PREC.MULTIPLICATIVE)} choose ${say(node.k, PREC.MULTIPLICATIVE)}`,
        PREC.ADDITIVE,
        minPrec,
      );

    // --- sets, relations, logic ----------------------------------------------
    case 'Set':
      return `set of ${node.elements.map((e) => say(e, PREC.RELATION)).join(', ')}`;

    case 'SetBuilder':
      return `set of all ${say(node.variable, PREC.ATOM)} such that ` +
        `${say(node.predicate, PREC.RELATION)}`;

    case 'Relation': {
      let out = say(node.operands[0]!, PREC.ADDITIVE);
      for (const [index, op] of node.ops.entries()) {
        const last = index === node.ops.length - 1;
        out += ` ${RELATIONS[op]} ${say(node.operands[index + 1]!, PREC.ADDITIVE, last && tail)}`;
      }
      return wrap(out, PREC.RELATION, minPrec);
    }

    case 'Logic': {
      if (node.op === 'not') {
        return wrap(`not ${say(node.operands[0]!, PREC.NOT)}`, PREC.NOT, minPrec);
      }
      const prec = LOGIC_PREC[node.op];
      return wrap(
        node.operands
          .map((operand, i) => say(operand, prec + 1, i === node.operands.length - 1 && tail))
          .join(` ${LOGIC[node.op]} `),
        prec,
        minPrec,
      );
    }

    case 'Quantifier': {
      const domain =
        node.domain === undefined ? '' : ` in ${say(node.domain, PREC.ADDITIVE)}`;
      return wrap(
        `${QUANTIFIERS[node.quantifier]} ${say(node.variable, PREC.ATOM)}${domain}, ` +
          `${say(node.body, PREC.LOWEST)}`,
        PREC.QUANTIFIER,
        minPrec,
      );
    }

    case 'Probability': {
      const event = say(node.event, PREC.LOWEST);
      const body = node.given === undefined ? event : `${event} given ${say(node.given, PREC.LOWEST)}`;
      return `${PROBABILITY[node.operator]} of ${body}`;
    }

    // --- recovery ------------------------------------------------------------
    //
    // Verbalizing a hole is meaningless, and the generator never produces one.
    // Returning the placeholder rather than throwing keeps this total, matching
    // every other stage in the pipeline.
    case 'Incomplete':
      return node.partial === undefined ? '?' : `${say(node.partial, minPrec)} ?`;

    case 'Error':
      return node.raw;

    default:
      return assertNever(node);
  }
}

/** Brackets only where the parser would otherwise regroup. */
const wrap = (text: string, prec: number, minPrec: number): string =>
  prec < minPrec ? `(${text})` : text;

/**
 * `from … to …`, at relation precedence.
 *
 * A bound may be a full relation — `sum from i equals 1 to n` is the ordinary
 * way to write it — because the parser's bounded lookahead sees the `of` that
 * always follows and lets the bound widen. Bracketing at multiplicative
 * precedence produced `sum from (i equals 1) to n`, which parses to a `Group`
 * and emits `\sum_{\left(i = 1\right)}`.
 */
function bounds(lower: Node | undefined, upper: Node | undefined): string {
  if (lower === undefined && upper === undefined) return '';
  const from = lower === undefined ? '' : ` from ${say(lower, PREC.RELATION)}`;
  const to = upper === undefined ? '' : ` to ${say(upper, PREC.RELATION)}`;
  return `${from}${to}`;
}

/**
 * `second`, `third`, … for root indices and derivative orders.
 *
 * Falls back to `nth` for anything that is not a small literal, which is what
 * the lexicon accepts — `nth root of` and `nth derivative of` are real phrases.
 */
function ordinal(node: Node): string {
  if (node.kind !== 'Num') return 'nth';
  return ORDINALS[node.text] ?? 'nth';
}

const ORDINALS: Readonly<Record<string, string>> = {
  '2': 'second', '3': 'cube', '4': 'fourth', '5': 'fifth',
  '6': 'sixth', '7': 'seventh', '8': 'eighth', '9': 'ninth', '10': 'tenth',
};

const PRIMES: Readonly<Record<number, string>> = {
  1: 'prime', 2: 'double prime', 3: 'triple prime',
};

const BINARY: Readonly<Record<string, string>> = {
  add: 'plus', sub: 'minus', mul: 'times', dot: 'dot', div: 'divided by',
  cross: 'cross', compose: 'composed with', mod: 'mod',
};

const UNARY: Readonly<Record<string, string>> = {
  neg: 'negative', pos: 'plus', plusminus: 'plus or minus', minusplus: 'minus or plus',
};

const ACCENTS: Readonly<Record<AccentStyle, string>> = {
  hat: 'hat', bar: 'bar', vec: 'vector', tilde: 'tilde', dot: 'dot',
  ddot: 'double dot', transpose: 'transpose', conjugate: 'conjugate',
};

const CONSTANTS: Readonly<Record<ConstantName, string>> = {
  infinity: 'infinity', pi: 'pi', e: 'e', imaginary: 'i', emptyset: 'empty set',
  naturals: 'natural numbers', integers: 'integers', rationals: 'rational numbers',
  reals: 'real numbers', complexes: 'complex numbers', true: 'true', false: 'false',
  nabla: 'nabla', partial: 'partial', hbar: 'hbar', ell: 'ell', dots: 'dots',
};

const BIG_OPS: Readonly<Record<BigOpKind, string>> = {
  sum: 'sum', prod: 'product', coprod: 'coproduct',
  union: 'union', intersection: 'intersection',
};

const INTEGRALS: Readonly<Record<IntegralKind, string>> = {
  int: 'integral', iint: 'double integral', iiint: 'triple integral', oint: 'contour integral',
};

const DELIMITERS: Readonly<Record<DelimiterStyle, string>> = {
  abs: 'absolute value', norm: 'norm', floor: 'floor', ceil: 'ceiling',
  angle: 'angle bracket', paren: '', bracket: '', brace: '',
};

const RELATIONS: Readonly<Record<RelationOp, string>> = {
  eq: 'equals', ne: 'is not equal to', lt: 'less than', gt: 'greater than',
  le: 'less than or equal to', ge: 'greater than or equal to',
  approx: 'approximately equal to', equiv: 'is equivalent to', sim: 'is similar to',
  propto: 'is proportional to', in: 'is an element of', notin: 'is not an element of',
  subset: 'proper subset of', subseteq: 'subset of', supset: 'proper superset of',
  supseteq: 'superset of', union: 'union', intersect: 'intersection',
  setminus: 'set minus', to: 'to', mapsto: 'maps to', divides: 'divides',
  perp: 'is perpendicular to', parallel: 'is parallel to', cong: 'is congruent to',
};

const LOGIC: Readonly<Record<LogicOp, string>> = {
  and: 'and', or: 'or', not: 'not', implies: 'implies', iff: 'if and only if', xor: 'xor',
};

const LOGIC_PREC: Readonly<Record<LogicOp, number>> = {
  iff: PREC.IFF, implies: PREC.IMPLIES, or: PREC.OR, xor: PREC.OR,
  and: PREC.AND, not: PREC.NOT,
};

const QUANTIFIERS: Readonly<Record<QuantifierKind, string>> = {
  forall: 'for all', exists: 'there exists', existsUnique: 'there exists exactly one',
  notexists: 'there does not exist',
};

const PROBABILITY: Readonly<Record<string, string>> = {
  P: 'probability', E: 'expectation', Var: 'variance',
  Cov: 'covariance', Corr: 'correlation', SD: 'standard deviation',
};
