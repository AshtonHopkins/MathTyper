import type { Span } from './span.ts';

/**
 * The MathTyper AST.
 *
 * Design rules, held to throughout:
 *
 * 1. **Every node carries a `span`.** No exceptions. Synthesised nodes produced
 *    during error recovery use an empty span at the insertion point.
 * 2. **The union is discriminated by `kind`**, so `switch` statements over it
 *    are exhaustively checked by TypeScript. `assertNever` in `visitor.ts`
 *    turns a missing case into a compile error rather than a silent fallthrough.
 * 3. **Failure is representable, not exceptional.** `Incomplete` and `Error`
 *    are ordinary node kinds. The parser never throws; a half-typed expression
 *    produces a tree containing `Incomplete`, which the emitter renders as a
 *    placeholder so the live preview keeps working mid-keystroke.
 * 4. **Semantics, not presentation.** Nodes describe what the user meant
 *    (`Root` with an index, `Relation` with a chain of operators), never how it
 *    is typeset. All typesetting decisions belong to the LaTeX emitter, which
 *    is what makes the emitter independently testable and the AST reusable for
 *    future backends (MathML, computer algebra, speech).
 */
export type Node =
  // --- atoms ---------------------------------------------------------------
  | NumNode
  | IdentNode
  | GreekNode
  | ConstantNode
  | TextNode
  | RawLatexNode
  // --- structure -----------------------------------------------------------
  | GroupNode
  | ListNode
  // --- arithmetic ----------------------------------------------------------
  | BinaryNode
  | UnaryNode
  | FracNode
  | PowerNode
  | RootNode
  | SubscriptNode
  | FactorialNode
  | PrimeNode
  | AccentNode
  // --- functions & big operators -------------------------------------------
  | CallNode
  | BigOpNode
  | LimitNode
  | DerivativeNode
  | IntegralNode
  // --- containers ----------------------------------------------------------
  | DelimitedNode
  | MatrixNode
  | VectorNode
  | PiecewiseNode
  | BinomNode
  // --- sets, relations, logic ----------------------------------------------
  | SetNode
  | SetBuilderNode
  | RelationNode
  | LogicNode
  | QuantifierNode
  | ProbabilityNode
  // --- recovery ------------------------------------------------------------
  | IncompleteNode
  | ErrorNode;

export type NodeKind = Node['kind'];

interface Base<K extends string> {
  readonly kind: K;
  readonly span: Span;
}

// ---------------------------------------------------------------------------
// Atoms
// ---------------------------------------------------------------------------

/**
 * A numeric literal. `text` preserves the author's exact lexeme — `0.50` stays
 * `0.50`, `1e-3` stays `1e-3` — because silently renormalising a number is a
 * change to the document the user did not ask for.
 */
export interface NumNode extends Base<'Num'> {
  readonly text: string;
}

/** A variable. `name` may be multi-character (`x`, `dt`, `max`). */
export interface IdentNode extends Base<'Ident'> {
  readonly name: string;
}

export interface GreekNode extends Base<'Greek'> {
  /** Lowercase canonical name, e.g. `alpha`, `omega`. */
  readonly name: string;
  /** True for the uppercase form (`\Omega` rather than `\omega`). */
  readonly upper: boolean;
  /** True for the variant form (`\varepsilon` rather than `\epsilon`). */
  readonly variant: boolean;
}

export type ConstantName =
  | 'infinity'
  | 'pi'
  | 'e'
  | 'imaginary'
  | 'emptyset'
  | 'naturals'
  | 'integers'
  | 'rationals'
  | 'reals'
  | 'complexes'
  | 'true'
  | 'false'
  | 'nabla'
  | 'partial'
  | 'hbar'
  | 'ell'
  | 'dots';

export interface ConstantNode extends Base<'Constant'> {
  readonly name: ConstantName;
}

/** Literal prose inside mathematics, e.g. the condition text of a piecewise arm. */
export interface TextNode extends Base<'Text'> {
  readonly content: string;
}

/**
 * A `\command` the author wrote directly, passed through to the output untouched.
 *
 * This is a deliberate escape hatch. No natural-language vocabulary will ever
 * cover all of LaTeX, and a user who hits the edge should be able to keep
 * working instead of filing a feature request. The parser treats it as an
 * opaque atom, so it composes with everything else in the language.
 */
export interface RawLatexNode extends Base<'RawLatex'> {
  readonly latex: string;
}

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------

/**
 * Explicit user grouping. Kept as a distinct node rather than discarded so the
 * emitter can honour parentheses the author typed deliberately, and so
 * round-tripping AST → natural language → AST is stable.
 */
export interface GroupNode extends Base<'Group'> {
  readonly expr: Node;
}

/** Comma-separated items: function arguments, tuple elements, set contents. */
export interface ListNode extends Base<'List'> {
  readonly items: readonly Node[];
}

// ---------------------------------------------------------------------------
// Arithmetic
// ---------------------------------------------------------------------------

export type BinaryOp =
  | 'add'
  | 'sub'
  | 'mul' // explicit "times"  → \times
  | 'dot' // explicit "dot"    → \cdot
  | 'implicit' // juxtaposition     → (no symbol)
  | 'div' // explicit "divided by" as an inline slash
  | 'cross' // vector cross product
  | 'compose' // function composition
  | 'mod';

export interface BinaryNode extends Base<'Binary'> {
  readonly op: BinaryOp;
  readonly left: Node;
  readonly right: Node;
}

export type UnaryOp = 'neg' | 'pos' | 'plusminus' | 'minusplus';

export interface UnaryNode extends Base<'Unary'> {
  readonly op: UnaryOp;
  readonly operand: Node;
}

export interface FracNode extends Base<'Frac'> {
  readonly numerator: Node;
  readonly denominator: Node;
}

export interface PowerNode extends Base<'Power'> {
  readonly base: Node;
  readonly exponent: Node;
}

/** Square root when `index` is absent; nth root otherwise. */
export interface RootNode extends Base<'Root'> {
  readonly radicand: Node;
  readonly index?: Node;
}

export interface SubscriptNode extends Base<'Subscript'> {
  readonly base: Node;
  readonly subscript: Node;
}

export interface FactorialNode extends Base<'Factorial'> {
  readonly operand: Node;
}

/** `f'`, `f''`, `f'''` — `count` is the number of marks. */
export interface PrimeNode extends Base<'Prime'> {
  readonly operand: Node;
  readonly count: number;
}

export type AccentStyle =
  | 'hat'
  | 'bar'
  | 'vec'
  | 'tilde'
  | 'dot'
  | 'ddot'
  | 'transpose'
  | 'conjugate';

export interface AccentNode extends Base<'Accent'> {
  readonly style: AccentStyle;
  readonly operand: Node;
}

// ---------------------------------------------------------------------------
// Functions and big operators
// ---------------------------------------------------------------------------

/**
 * Function application: `sin x`, `log base 2 of n`, `gcd(a, b)`.
 *
 * `parenthesised` records whether the author wrote `f(x)` or `f x`, so the
 * emitter can reproduce their style instead of imposing one.
 */
export interface CallNode extends Base<'Call'> {
  readonly name: string;
  readonly args: readonly Node[];
  /** Subscript on the function itself, e.g. the `2` of `\log_2`. */
  readonly subscript?: Node;
  /** Exponent applied to the function, e.g. `\sin^2 x`. */
  readonly exponent?: Node;
  readonly parenthesised: boolean;
}

export type BigOpKind = 'sum' | 'prod' | 'coprod' | 'union' | 'intersection';

/**
 * A large operator with optional bounds. See `docs/PARSER.md` §"Bounded extent"
 * for how far the `body` is allowed to reach — the subtlest rule in the grammar.
 */
export interface BigOpNode extends Base<'BigOp'> {
  readonly op: BigOpKind;
  readonly lower?: Node;
  readonly upper?: Node;
  readonly body: Node;
}

export type IntegralKind = 'int' | 'iint' | 'iiint' | 'oint';

export interface IntegralNode extends Base<'Integral'> {
  readonly op: IntegralKind;
  readonly lower?: Node;
  readonly upper?: Node;
  readonly body: Node;
  /** The variable of integration: the `x` of `dx`. Absent in an indefinite sketch. */
  readonly differential?: Node;
}

export type LimitDirection = 'both' | 'above' | 'below';

export interface LimitNode extends Base<'Limit'> {
  readonly variable: Node;
  readonly target: Node;
  readonly direction: LimitDirection;
  readonly body: Node;
}

/**
 * Both ordinary and partial derivatives; `partial` selects `\partial` over `d`.
 * `order` defaults to 1 and may be a symbolic node (`n`) rather than a literal.
 */
export interface DerivativeNode extends Base<'Derivative'> {
  readonly partial: boolean;
  readonly expr: Node;
  readonly variable: Node;
  readonly order?: Node;
}

// ---------------------------------------------------------------------------
// Containers
// ---------------------------------------------------------------------------

export type DelimiterStyle =
  | 'abs'
  | 'norm'
  | 'floor'
  | 'ceil'
  | 'angle'
  | 'paren'
  | 'bracket'
  | 'brace';

export interface DelimitedNode extends Base<'Delimited'> {
  readonly style: DelimiterStyle;
  readonly expr: Node;
  /** Subscript outside the closing delimiter, e.g. the `2` of a 2-norm. */
  readonly subscript?: Node;
}

export type MatrixDelimiter = 'bracket' | 'paren' | 'brace' | 'bar' | 'doublebar' | 'none';

export interface MatrixNode extends Base<'Matrix'> {
  readonly rows: readonly (readonly Node[])[];
  readonly delimiter: MatrixDelimiter;
}

export interface VectorNode extends Base<'Vector'> {
  readonly elements: readonly Node[];
  readonly orientation: 'row' | 'column';
  readonly delimiter: MatrixDelimiter;
}

export interface PiecewiseBranch {
  readonly value: Node;
  /** Absent on a trailing "otherwise" arm. */
  readonly condition?: Node;
  readonly span: Span;
}

export interface PiecewiseNode extends Base<'Piecewise'> {
  readonly branches: readonly PiecewiseBranch[];
}

/** Binomial coefficient / "n choose k". */
export interface BinomNode extends Base<'Binom'> {
  readonly n: Node;
  readonly k: Node;
}

// ---------------------------------------------------------------------------
// Sets, relations, logic
// ---------------------------------------------------------------------------

export interface SetNode extends Base<'Set'> {
  readonly elements: readonly Node[];
}

/** `{ x : x > 0 }` — set-builder notation. */
export interface SetBuilderNode extends Base<'SetBuilder'> {
  readonly variable: Node;
  readonly predicate: Node;
}

export type RelationOp =
  | 'eq'
  | 'ne'
  | 'lt'
  | 'gt'
  | 'le'
  | 'ge'
  | 'approx'
  | 'equiv'
  | 'sim'
  | 'propto'
  | 'in'
  | 'notin'
  | 'subset'
  | 'subseteq'
  | 'supset'
  | 'supseteq'
  | 'union'
  | 'intersect'
  | 'setminus'
  | 'to'
  | 'mapsto'
  | 'divides'
  | 'perp'
  | 'parallel'
  | 'cong';

/**
 * A relation *chain*, so `0 < x < 1` is one node with three operands and two
 * operators rather than a nested tree that implies `(0 < x) < 1`. Chained
 * comparison is how mathematicians actually write, and flattening it here keeps
 * the emitter and any future evaluator honest about what was meant.
 */
export interface RelationNode extends Base<'Relation'> {
  readonly operands: readonly Node[];
  readonly ops: readonly RelationOp[];
}

export type LogicOp = 'and' | 'or' | 'not' | 'implies' | 'iff' | 'xor';

export interface LogicNode extends Base<'Logic'> {
  readonly op: LogicOp;
  readonly operands: readonly Node[];
}

export type QuantifierKind = 'forall' | 'exists' | 'existsUnique' | 'notexists';

export interface QuantifierNode extends Base<'Quantifier'> {
  readonly quantifier: QuantifierKind;
  readonly variable: Node;
  /** The `S` of "for all x in S". */
  readonly domain?: Node;
  readonly body: Node;
}

export type ProbabilityKind = 'P' | 'E' | 'Var' | 'Cov' | 'Corr' | 'SD';

export interface ProbabilityNode extends Base<'Probability'> {
  readonly operator: ProbabilityKind;
  readonly event: Node;
  /** The `B` of "probability of A given B". */
  readonly given?: Node;
}

// ---------------------------------------------------------------------------
// Recovery
// ---------------------------------------------------------------------------

/**
 * A hole where the parser knows what should come next but the author has not
 * typed it yet. This is the normal state of a document mid-keystroke — typing
 * "integral from" passes through `Incomplete` on every character — so it is a
 * first-class node, not an error. The emitter renders it as a visible
 * placeholder box, which keeps the live preview meaningful while typing.
 */
export interface IncompleteNode extends Base<'Incomplete'> {
  /** Human-readable description of what is missing, e.g. "an upper bound". */
  readonly expected: string;
  /** Whatever was parsed before the input ran out, when anything was. */
  readonly partial?: Node;
}

/** Input the parser could not interpret at all. Preserved verbatim. */
export interface ErrorNode extends Base<'Error'> {
  readonly message: string;
  readonly raw: string;
}

// ---------------------------------------------------------------------------
// Constructors for the nodes the parser synthesises most often
// ---------------------------------------------------------------------------

export const num = (text: string, span: Span): NumNode => ({ kind: 'Num', text, span });

export const ident = (name: string, span: Span): IdentNode => ({ kind: 'Ident', name, span });

export const incomplete = (expected: string, span: Span, partial?: Node): IncompleteNode =>
  partial === undefined
    ? { kind: 'Incomplete', expected, span }
    : { kind: 'Incomplete', expected, span, partial };

export const errorNode = (message: string, raw: string, span: Span): ErrorNode => ({
  kind: 'Error',
  message,
  raw,
  span,
});
