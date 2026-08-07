import type {
  BigOpKind,
  BinaryOp,
  ConstantName,
  DelimiterStyle,
  IntegralKind,
  LogicOp,
  MatrixDelimiter,
  Node,
  ProbabilityKind,
  QuantifierKind,
  RelationOp,
} from '../ast/nodes.ts';
import { assertNever } from '../ast/visitor.ts';
import { GREEK_NO_UPPERCASE, OPERATOR_NAME_FUNCTIONS, LIMIT_STYLE_FUNCTIONS } from '../grammar/lexicon.ts';

/**
 * AST → LaTeX.
 *
 * Two properties make this module worth isolating:
 *
 * **It is a pure function of the tree.** No source text, no diagnostics, no
 * options that change meaning. The same AST always produces byte-identical
 * output, which is what makes the golden corpus a real regression net rather
 * than a set of approximate expectations.
 *
 * **It decides parenthesisation from precedence, not from the input.** The
 * parser has already resolved what binds to what; the emitter's job is to write
 * LaTeX that reads back the same way. `emit(node, minPrec)` wraps a subtree
 * exactly when its precedence is looser than its position allows — never
 * "just in case", so `x + 1` does not come back as `\left(x\right) + 1`.
 */

// Precedence ladder, loosest to tightest. Mirrors the parser's chain; the two
// must agree or round-tripping breaks.
const PREC = {
  IFF: 1,
  IMPLIES: 2,
  OR: 3,
  AND: 4,
  NOT: 5,
  RELATION: 6,
  ADDITIVE: 10,
  MULTIPLICATIVE: 20,
  UNARY: 25,
  POWER: 30,
  POSTFIX: 40,
  ATOM: 100,
} as const;

const GREEK_UPPER_LATIN: Readonly<Record<string, string>> = {
  alpha: 'A', beta: 'B', epsilon: 'E', zeta: 'Z', eta: 'H', iota: 'I',
  kappa: 'K', mu: 'M', nu: 'N', omicron: 'O', rho: 'P', tau: 'T', chi: 'X',
};

const CONSTANTS: Readonly<Record<ConstantName, string>> = {
  infinity: '\\infty',
  pi: '\\pi',
  e: 'e',
  imaginary: 'i',
  emptyset: '\\emptyset',
  naturals: '\\mathbb{N}',
  integers: '\\mathbb{Z}',
  rationals: '\\mathbb{Q}',
  reals: '\\mathbb{R}',
  complexes: '\\mathbb{C}',
  true: '\\top',
  false: '\\bot',
  nabla: '\\nabla',
  partial: '\\partial',
  hbar: '\\hbar',
  ell: '\\ell',
  dots: '\\dots',
};

const RELATIONS: Readonly<Record<RelationOp, string>> = {
  eq: '=', ne: '\\neq', lt: '<', gt: '>', le: '\\leq', ge: '\\geq',
  approx: '\\approx', equiv: '\\equiv', sim: '\\sim', cong: '\\cong',
  propto: '\\propto', in: '\\in', notin: '\\notin',
  subset: '\\subset', subseteq: '\\subseteq',
  supset: '\\supset', supseteq: '\\supseteq',
  union: '\\cup', intersect: '\\cap', setminus: '\\setminus',
  to: '\\to', mapsto: '\\mapsto', divides: '\\mid',
  perp: '\\perp', parallel: '\\parallel',
};

const LOGIC: Readonly<Record<LogicOp, string>> = {
  and: '\\land', or: '\\lor', not: '\\lnot',
  implies: '\\implies', iff: '\\iff', xor: '\\oplus',
};

const BIG_OPS: Readonly<Record<BigOpKind, string>> = {
  sum: '\\sum', prod: '\\prod', coprod: '\\coprod',
  union: '\\bigcup', intersection: '\\bigcap',
};

const INTEGRALS: Readonly<Record<IntegralKind, string>> = {
  int: '\\int', iint: '\\iint', iiint: '\\iiint', oint: '\\oint',
};

const MATRIX_ENV: Readonly<Record<MatrixDelimiter, string>> = {
  bracket: 'bmatrix', paren: 'pmatrix', brace: 'Bmatrix',
  bar: 'vmatrix', doublebar: 'Vmatrix', none: 'matrix',
};

const DELIMITERS: Readonly<Record<DelimiterStyle, readonly [string, string]>> = {
  abs: ['\\lvert', '\\rvert'],
  norm: ['\\lVert', '\\rVert'],
  floor: ['\\lfloor', '\\rfloor'],
  ceil: ['\\lceil', '\\rceil'],
  angle: ['\\langle', '\\rangle'],
  paren: ['(', ')'],
  bracket: ['[', ']'],
  brace: ['\\{', '\\}'],
};

const QUANTIFIERS: Readonly<Record<QuantifierKind, string>> = {
  forall: '\\forall', exists: '\\exists', existsUnique: '\\exists!', notexists: '\\nexists',
};

const PROBABILITY: Readonly<Record<ProbabilityKind, { head: string; open: string; close: string }>> = {
  P: { head: 'P', open: '(', close: ')' },
  E: { head: '\\mathbb{E}', open: '[', close: ']' },
  Var: { head: '\\operatorname{Var}', open: '(', close: ')' },
  Cov: { head: '\\operatorname{Cov}', open: '(', close: ')' },
  Corr: { head: '\\operatorname{Corr}', open: '(', close: ')' },
};

/** The placeholder rendered where the user has not finished typing. */
export const INCOMPLETE_LATEX = '\\square';

// ---------------------------------------------------------------------------

/** Emits LaTeX for a complete tree. */
export function toLatex(node: Node): string {
  return emit(node, 0).trim();
}

function precedenceOf(node: Node): number {
  switch (node.kind) {
    case 'Logic':
      switch (node.op) {
        case 'iff': return PREC.IFF;
        case 'implies': return PREC.IMPLIES;
        case 'or': case 'xor': return PREC.OR;
        case 'and': return PREC.AND;
        case 'not': return PREC.NOT;
        default: return PREC.AND;
      }
    case 'Relation':
      return PREC.RELATION;
    case 'Quantifier':
      return PREC.IFF;
    case 'Binary':
      switch (node.op) {
        case 'add': case 'sub': return PREC.ADDITIVE;
        default: return PREC.MULTIPLICATIVE;
      }
    case 'Unary':
      return PREC.UNARY;
    case 'Power':
      return PREC.POWER;
    case 'Subscript':
    case 'Factorial':
    case 'Prime':
    case 'Accent':
      return PREC.POSTFIX;
    // Big operators trail off to the right, so anything following them binds
    // looser than it looks — treat them as additive to force parentheses when
    // they appear inside a tighter position.
    case 'BigOp':
    case 'Integral':
    case 'Limit':
      return PREC.ADDITIVE;
    case 'Call':
      return node.parenthesised ? PREC.ATOM : PREC.POWER;
    default:
      return PREC.ATOM;
  }
}

/** Wraps in sized parentheses when the node binds looser than its position allows. */
function emit(node: Node, minPrec: number): string {
  const latex = render(node);
  return precedenceOf(node) < minPrec ? `\\left(${latex}\\right)` : latex;
}

/**
 * A superscript/subscript argument needs no braces when it is a single
 * character or a single LaTeX command. `x^2` and `\int_0^\infty` read better
 * than `x^{2}` and `\int_{0}^{\infty}`, and both render identically.
 */
function script(latex: string): string {
  if (latex.length === 1) return latex;
  if (/^\\[a-zA-Z]+$/.test(latex)) return latex;
  return `{${latex}}`;
}

/** True when `latex` would collide with a preceding LaTeX command name. */
const startsWithLetter = (latex: string): boolean => /^[a-zA-Z]/.test(latex);

function render(node: Node): string {
  switch (node.kind) {
    // --- atoms -------------------------------------------------------------
    case 'Num':
      return node.text;

    case 'Ident':
      return node.name.length === 1 ? node.name : `\\mathrm{${node.name}}`;

    case 'Greek': {
      if (node.upper) {
        const latin = GREEK_UPPER_LATIN[node.name];
        // Several uppercase Greek letters are typeset with Latin glyphs and
        // have no LaTeX command; emitting `\Alpha` would be a hard error.
        if (latin !== undefined || GREEK_NO_UPPERCASE.has(node.name)) {
          return latin ?? node.name.charAt(0).toUpperCase();
        }
        return `\\${node.name.charAt(0).toUpperCase()}${node.name.slice(1)}`;
      }
      return node.variant ? `\\var${node.name}` : `\\${node.name}`;
    }

    case 'Constant':
      return CONSTANTS[node.name];

    case 'Text':
      return `\\text{${escapeText(node.content)}}`;

    case 'RawLatex':
      return node.latex;

    // --- structure ---------------------------------------------------------
    case 'Group':
      return `\\left(${emit(node.expr, 0)}\\right)`;

    case 'List':
      return node.items.map((item) => emit(item, PREC.RELATION)).join(', ');

    // --- arithmetic --------------------------------------------------------
    case 'Binary':
      return renderBinary(node.op, node.left, node.right);

    case 'Unary': {
      const symbol =
        node.op === 'neg' ? '-' : node.op === 'pos' ? '+' : node.op === 'plusminus' ? '\\pm ' : '\\mp ';
      return `${symbol}${emit(node.operand, PREC.MULTIPLICATIVE)}`;
    }

    case 'Frac':
      return `\\frac{${emit(node.numerator, 0)}}{${emit(node.denominator, 0)}}`;

    case 'Power':
      return `${emit(node.base, PREC.POSTFIX)}^${script(emit(node.exponent, 0))}`;

    case 'Root':
      return node.index === undefined
        ? `\\sqrt{${emit(node.radicand, 0)}}`
        : `\\sqrt[${emit(node.index, 0)}]{${emit(node.radicand, 0)}}`;

    case 'Subscript':
      return `${emit(node.base, PREC.POSTFIX)}_${script(emit(node.subscript, 0))}`;

    case 'Factorial':
      return `${emit(node.operand, PREC.POSTFIX)}!`;

    case 'Prime':
      return `${emit(node.operand, PREC.POSTFIX)}${"'".repeat(Math.max(1, node.count))}`;

    case 'Accent': {
      const inner = emit(node.operand, 0);
      switch (node.style) {
        case 'hat': return `\\hat{${inner}}`;
        case 'bar': return `\\bar{${inner}}`;
        case 'vec': return `\\vec{${inner}}`;
        case 'tilde': return `\\tilde{${inner}}`;
        case 'dot': return `\\dot{${inner}}`;
        case 'ddot': return `\\ddot{${inner}}`;
        case 'transpose': return `${emit(node.operand, PREC.POSTFIX)}^{\\mathsf{T}}`;
        case 'conjugate': return `\\overline{${inner}}`;
      }
      return inner;
    }

    // --- functions ---------------------------------------------------------
    case 'Call': {
      const head = OPERATOR_NAME_FUNCTIONS.has(node.name)
        ? `\\operatorname{${node.name}}`
        : `\\${node.name}`;
      const sub = node.subscript ? `_${script(emit(node.subscript, 0))}` : '';
      const sup = node.exponent ? `^${script(emit(node.exponent, 0))}` : '';
      const limits = LIMIT_STYLE_FUNCTIONS.has(node.name) && node.subscript ? '\\limits' : '';

      if (node.parenthesised) {
        const args = node.args.map((a) => emit(a, 0)).join(', ');
        return `${head}${limits}${sub}${sup}\\left(${args}\\right)`;
      }
      const args = node.args.map((a) => emit(a, PREC.POWER)).join(', ');
      // A space keeps `\sin x` from lexing as `\sinx`, and `\log_2 n` from
      // running the argument into the subscript.
      const gap = args.length > 0 ? ' ' : '';
      return `${head}${limits}${sub}${sup}${gap}${args}`;
    }

    // --- big operators -----------------------------------------------------
    case 'BigOp': {
      const bounds = renderBounds(node.lower, node.upper);
      return `${BIG_OPS[node.op]}${bounds} ${emit(node.body, PREC.MULTIPLICATIVE)}`;
    }

    case 'Integral': {
      const bounds = renderBounds(node.lower, node.upper);
      const body = emit(node.body, PREC.MULTIPLICATIVE);
      // `\,` is the conventional thin space before the differential.
      const d = node.differential ? `\\,d${emit(node.differential, PREC.POSTFIX)}` : '';
      return `${INTEGRALS[node.op]}${bounds} ${body}${d}`;
    }

    case 'Limit': {
      const arrow = node.direction === 'above' ? '^{+}' : node.direction === 'below' ? '^{-}' : '';
      const target = `${emit(node.target, 0)}${arrow}`;
      return `\\lim_{${emit(node.variable, 0)} \\to ${target}} ${emit(node.body, PREC.MULTIPLICATIVE)}`;
    }

    case 'Derivative': {
      const d = node.partial ? '\\partial' : 'd';
      const order = node.order ? `^${script(emit(node.order, 0))}` : '';
      const variable = emit(node.variable, PREC.POSTFIX);
      // `dx` is set solid; `\partial x` needs the space to terminate the command.
      const denominator = node.partial ? `${d} ${variable}${order}` : `${d}${variable}${order}`;
      // `\frac{df}{dx}` when the target is a bare symbol, otherwise the
      // operator form `\frac{d}{dx}(...)`, which stays correct for any body.
      if (isAtomic(node.expr)) {
        return `\\frac{${d}${order} ${emit(node.expr, PREC.POSTFIX)}}{${denominator}}`;
      }
      return `\\frac{${d}${order}}{${denominator}}\\left(${emit(node.expr, 0)}\\right)`;
    }

    // --- containers --------------------------------------------------------
    case 'Delimited': {
      const pair = DELIMITERS[node.style];
      const sub = node.subscript ? `_${script(emit(node.subscript, 0))}` : '';
      const inner = emit(node.expr, 0);
      // `\lvert` followed directly by a letter would lex as `\lvertx`.
      const gap = pair[0].endsWith('\\{') === false && /[a-zA-Z]$/.test(pair[0]) && startsWithLetter(inner) ? ' ' : '';
      return `\\left${pair[0]}${gap}${inner}\\right${pair[1]}${sub}`;
    }

    case 'Matrix': {
      const env = MATRIX_ENV[node.delimiter];
      const body = node.rows.map((row) => row.map((cell) => emit(cell, 0)).join(' & ')).join(' \\\\ ');
      return `\\begin{${env}}${body}\\end{${env}}`;
    }

    case 'Vector': {
      const env = MATRIX_ENV[node.delimiter];
      const cells = node.elements.map((e) => emit(e, 0));
      const body = node.orientation === 'row' ? cells.join(' & ') : cells.join(' \\\\ ');
      return `\\begin{${env}}${body}\\end{${env}}`;
    }

    case 'Piecewise': {
      const rows = node.branches.map((branch) => {
        const value = emit(branch.value, 0);
        const condition = branch.condition
          ? `\\text{if } ${emit(branch.condition, 0)}`
          : '\\text{otherwise}';
        return `${value} & ${condition}`;
      });
      return `\\begin{cases}${rows.join(' \\\\ ')}\\end{cases}`;
    }

    case 'Binom':
      return `\\binom{${emit(node.n, 0)}}{${emit(node.k, 0)}}`;

    // --- sets and logic ----------------------------------------------------
    case 'Set':
      return `\\left\\{${node.elements.map((e) => emit(e, PREC.RELATION)).join(', ')}\\right\\}`;

    case 'SetBuilder':
      return `\\left\\{${emit(node.variable, 0)} \\mid ${emit(node.predicate, 0)}\\right\\}`;

    case 'Relation': {
      const parts: string[] = [emit(node.operands[0] ?? node, PREC.ADDITIVE)];
      for (let i = 0; i < node.ops.length; i++) {
        const op = node.ops[i];
        const operand = node.operands[i + 1];
        if (op === undefined || operand === undefined) continue;
        parts.push(RELATIONS[op], emit(operand, PREC.ADDITIVE));
      }
      return parts.join(' ');
    }

    case 'Logic': {
      if (node.op === 'not') {
        const operand = node.operands[0];
        return `\\lnot ${operand ? emit(operand, PREC.NOT) : INCOMPLETE_LATEX}`;
      }
      const prec = precedenceOf(node);
      return node.operands.map((o) => emit(o, prec + 1)).join(` ${LOGIC[node.op]} `);
    }

    case 'Quantifier': {
      const head = QUANTIFIERS[node.quantifier];
      const variable = emit(node.variable, PREC.POSTFIX);
      const domain = node.domain ? ` \\in ${emit(node.domain, PREC.RELATION)}` : '';
      return `${head} ${variable}${domain},\\; ${emit(node.body, PREC.IFF)}`;
    }

    case 'Probability': {
      const style = PROBABILITY[node.operator];
      const event = emit(node.event, 0);
      const body = node.given ? `${event} \\mid ${emit(node.given, 0)}` : event;
      return `${style.head}\\left${style.open}${body}\\right${style.close}`;
    }

    // --- recovery ----------------------------------------------------------
    case 'Incomplete':
      // A visible box keeps the preview meaningful while the user is still
      // typing, instead of the output vanishing on every partial keystroke.
      return node.partial ? `${emit(node.partial, 0)}${INCOMPLETE_LATEX}` : INCOMPLETE_LATEX;

    case 'Error':
      return `\\textcolor{#c0392b}{\\text{${escapeText(node.raw)}}}`;

    default:
      return assertNever(node);
  }
}

function renderBinary(op: BinaryOp, left: Node, right: Node): string {
  switch (op) {
    case 'add':
      return `${emit(left, PREC.ADDITIVE)} + ${emit(right, PREC.ADDITIVE)}`;
    case 'sub':
      return `${emit(left, PREC.ADDITIVE)} - ${emit(right, PREC.MULTIPLICATIVE)}`;
    case 'mul':
      return `${emit(left, PREC.MULTIPLICATIVE)} \\times ${emit(right, PREC.MULTIPLICATIVE)}`;
    case 'dot':
      return `${emit(left, PREC.MULTIPLICATIVE)} \\cdot ${emit(right, PREC.MULTIPLICATIVE)}`;
    case 'cross':
      return `${emit(left, PREC.MULTIPLICATIVE)} \\times ${emit(right, PREC.MULTIPLICATIVE)}`;
    case 'div':
      return `${emit(left, PREC.MULTIPLICATIVE)} / ${emit(right, PREC.UNARY)}`;
    case 'mod':
      return `${emit(left, PREC.MULTIPLICATIVE)} \\bmod ${emit(right, PREC.UNARY)}`;
    case 'compose':
      return `${emit(left, PREC.MULTIPLICATIVE)} \\circ ${emit(right, PREC.MULTIPLICATIVE)}`;
    case 'implicit': {
      const l = emit(left, PREC.MULTIPLICATIVE);
      const r = emit(right, PREC.MULTIPLICATIVE);
      // `2 · 3` must not be emitted as `23`. Any other juxtaposition is safe
      // with a space, which LaTeX collapses to the correct thin gap.
      const needsDot = /\d$/.test(l) && /^\d/.test(r);
      return needsDot ? `${l} \\cdot ${r}` : `${l} ${r}`;
    }
    default:
      return `${emit(left, PREC.MULTIPLICATIVE)} ${emit(right, PREC.MULTIPLICATIVE)}`;
  }
}

function renderBounds(lower: Node | undefined, upper: Node | undefined): string {
  const sub = lower ? `_${script(emit(lower, 0))}` : '';
  const sup = upper ? `^${script(emit(upper, 0))}` : '';
  return `${sub}${sup}`;
}

const isAtomic = (node: Node): boolean =>
  node.kind === 'Ident' ||
  node.kind === 'Greek' ||
  node.kind === 'Constant' ||
  node.kind === 'Num' ||
  (node.kind === 'Call' && node.parenthesised) ||
  node.kind === 'Subscript';

/** Escapes the characters that are special inside `\text{...}`. */
function escapeText(content: string): string {
  return content.replace(/([\\{}$&#^_~%])/g, '\\$1');
}
