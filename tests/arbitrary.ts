import fc from 'fast-check';
import type { Node } from '../src/core/ast/nodes.ts';
import type { Span } from '../src/core/ast/span.ts';

/**
 * Random syntax trees, for the round-trip property.
 *
 * Generating *trees* rather than text is what makes the round-trip test
 * meaningful. Token soup — which the fuzz suite already does — proves the parser
 * survives nonsense. This proves something stronger: that everything the
 * language can **represent** is something it can also **read back**. A construct
 * the AST supports but the grammar cannot express is a hole nobody would ever
 * find by typing, because you would have to already know it was there.
 *
 * ## Two tiers, because the grammar has two
 *
 * **Tight** constructs appear anywhere: atoms, powers, roots, subscripts,
 * postfix operators, applications, delimited forms, matrices.
 *
 * **Loose** ones trail off to the right and can only sit where nothing follows
 * them — big operators, integrals, limits, derivatives, binomials, relations,
 * logic. `∑ᵢ xᵢ + 1` is a sum of `xᵢ` plus one, not a sum of `xᵢ + 1`, and the
 * only way to write the second is with the `of` that widens it.
 *
 * A loose construct in a tight position needs brackets, and brackets introduce a
 * `Group` node the generator has no way to produce. Generating those shapes
 * would test expressions nobody can type, so the tiers are kept apart.
 *
 * ## Spans are fake, and that is fine
 *
 * Every node gets `{ start: 0, end: 0 }`. Verbalized text re-parsed has entirely
 * different offsets by construction, so the round trip compares emitted LaTeX
 * rather than spans. Span correctness is covered by `checkSpanNesting` over real
 * input in the fuzz suite.
 *
 * ## Shapes the AST admits and the grammar cannot build
 *
 * Findings, not omissions — this test discovered each one, and they are recorded
 * in `docs/LIMITATIONS.md`:
 *
 * - **`Binary(div)`.** Both `x divided by y` and `x / y` build a `Frac`, so
 *   nothing anyone can type produces this node. A dead shape in the union.
 * - **A script-carrying base under another script.** `Power(Power(a, b), c)`
 *   needs brackets, and the emitter braces a script-carrying base while leaving
 *   a `Group` unbraced, so the two render differently.
 * - **A fraction inside a fraction.** `fraction A over B` reserves its own
 *   `over` — the parser keeps a `suppressOver` counter for exactly this.
 * - **Nested delimited forms.** `absolute value of norm of x` re-parses with
 *   the inner one lost; nesting needs the symbolic `|…|`.
 * - **A sign on a product.** `Unary(neg, Binary(dot, a, b))` emits as
 *   `-a \cdot b`, which reads back as `(-a)·b` — the same value, a different
 *   tree. Unary minus binds tighter than multiplication in the parser, so only
 *   brackets separate the two.
 * - **A power inside juxtaposition.** `e^i π` needs the symbolic `^`; the verbal
 *   `to the power of` scopes over the whole following term.
 *
 * `Incomplete` and `Error` are excluded for a different reason: they exist
 * because parsing failed, so no text that parses can produce them. `Text` and
 * `RawLatex` are passthrough escape hatches whose purpose is to survive
 * uninterpreted.
 */

const SPAN: Span = { start: 0, end: 0 };

const IDENTIFIERS = ['x', 'y', 'z', 'a', 'b', 'n', 'k', 'f', 'g'];
const GREEK = ['alpha', 'beta', 'gamma', 'theta', 'lambda', 'mu', 'sigma', 'phi'];
const NUMBERS = ['0', '1', '2', '3', '7', '10', '42', '3.5'];
const FUNCTIONS = ['sin', 'cos', 'tan', 'log', 'ln', 'exp'];

const ident = (name: string): Node => ({ kind: 'Ident', name, span: SPAN });
const num = (text: string): Node => ({ kind: 'Num', text, span: SPAN });

const atom: fc.Arbitrary<Node> = fc.oneof(
  fc.constantFrom(...IDENTIFIERS).map(ident),
  fc.constantFrom(...NUMBERS).map(num),
  fc.constantFrom(...GREEK).map(
    (name): Node => ({ kind: 'Greek', name, upper: false, variant: false, span: SPAN }),
  ),
  fc.constantFrom('infinity', 'pi', 'e').map(
    (name): Node => ({ kind: 'Constant', name: name as 'pi', span: SPAN }),
  ),
);

/** A bound, index or differential: atoms only, so bounds stay unambiguous. */
const simple: fc.Arbitrary<Node> = fc.oneof(
  fc.constantFrom(...IDENTIFIERS).map(ident),
  fc.constantFrom(...NUMBERS).map(num),
);

/** Bases that do not already carry a script — see the header. */
const scriptFree: fc.Arbitrary<Node> = fc.oneof(
  fc.constantFrom(...IDENTIFIERS).map(ident),
  fc.constantFrom(...NUMBERS).map(num),
  fc.constantFrom(...GREEK).map(
    (name): Node => ({ kind: 'Greek', name, upper: false, variant: false, span: SPAN }),
  ),
);

/**
 * What can sit inside `absolute value of …`.
 *
 * Never another delimited form: `absolute value of norm of x` is ambiguous and
 * re-parses with the inner one lost. Nested bars need the symbolic `|…|`.
 */
const delimitable: fc.Arbitrary<Node> = fc.oneof(
  atom,
  fc
    .tuple(fc.constantFrom('add' as const, 'sub' as const), atom, atom)
    .map(([op, left, right]): Node => ({ kind: 'Binary', op, left, right, span: SPAN })),
  fc
    .tuple(scriptFree, simple)
    .map(([base, exponent]): Node => ({ kind: 'Power', base, exponent, span: SPAN })),
);

/** Constructs that can appear in any position without needing brackets. */
export const { tight } = fc.letrec<{ tight: Node }>((tie) => ({
  tight: fc.oneof(
    { maxDepth: 3, depthSize: 'small' },
    atom,
    fc
      .tuple(
        fc.constantFrom('add' as const, 'sub' as const, 'mul' as const, 'dot' as const),
        tie('tight'),
        tie('tight'),
      )
      .map(([op, left, right]): Node => ({ kind: 'Binary', op, left, right, span: SPAN })),
    fc
      .tuple(fc.constantFrom('neg' as const, 'plusminus' as const), atom)
      .map(([op, operand]): Node => ({ kind: 'Unary', op, operand, span: SPAN })),
    fc
      .tuple(scriptFree, simple)
      .map(([base, exponent]): Node => ({ kind: 'Power', base, exponent, span: SPAN })),
    atom.map((radicand): Node => ({ kind: 'Root', radicand, span: SPAN })),
    fc
      .tuple(atom, simple)
      .map(([base, subscript]): Node => ({ kind: 'Subscript', base, subscript, span: SPAN })),
    scriptFree.map((operand): Node => ({ kind: 'Factorial', operand, span: SPAN })),
    fc
      .tuple(atom, fc.constantFrom(1, 2, 3))
      .map(([operand, count]): Node => ({ kind: 'Prime', operand, count, span: SPAN })),
    fc
      .tuple(atom, fc.constantFrom('hat' as const, 'bar' as const, 'tilde' as const))
      .map(([operand, style]): Node => ({ kind: 'Accent', operand, style, span: SPAN })),
    fc
      .tuple(fc.constantFrom(...FUNCTIONS), tie('tight'))
      .map(([name, arg]): Node => ({
        kind: 'Call', name, args: [arg], parenthesised: true, span: SPAN,
      })),
    // `abs` takes a compound operand because `|…|` is delimited on both sides.
    // `norm` and `floor` use the word form, which takes a tight operand only.
    fc
      .tuple(fc.constant('abs' as const), delimitable)
      .map(([style, expr]): Node => ({ kind: 'Delimited', style, expr, span: SPAN })),
    fc
      .tuple(fc.constantFrom('norm' as const, 'floor' as const, 'ceil' as const), atom)
      .map(([style, expr]): Node => ({ kind: 'Delimited', style, expr, span: SPAN })),
    fc
      .array(simple, { minLength: 2, maxLength: 4 })
      .map((elements): Node => ({
        kind: 'Vector', elements, orientation: 'column', delimiter: 'bracket', span: SPAN,
      })),
    fc
      .tuple(fc.integer({ min: 2, max: 3 }), fc.integer({ min: 2, max: 3 }))
      .chain(([rows, cols]) =>
        fc.array(simple, { minLength: rows * cols, maxLength: rows * cols }).map((cells): Node => ({
          kind: 'Matrix',
          rows: Array.from({ length: rows }, (_, r) => cells.slice(r * cols, (r + 1) * cols)),
          delimiter: 'bracket',
          span: SPAN,
        })),
      ),
  ),
}));

/**
 * Fraction sides.
 *
 * Not another fraction, and nothing loose: `fraction A over B` reserves its own
 * `over`, and a loose construct on either side would need brackets.
 */
const fracSide: fc.Arbitrary<Node> = fc.oneof(
  atom,
  fc
    .tuple(fc.constantFrom('add' as const, 'mul' as const), atom, atom)
    .map(([op, left, right]): Node => ({ kind: 'Binary', op, left, right, span: SPAN })),
  fc
    .tuple(scriptFree, simple)
    .map(([base, exponent]): Node => ({ kind: 'Power', base, exponent, span: SPAN })),
);

/**
 * The full generator: tight constructs, plus loose ones at the top level.
 *
 * A loose construct's *sub*-expressions are tight, which is what keeps the
 * result writable — a sum's body is the last thing on the line, but a sum nested
 * inside a product would need brackets.
 */
export const arbitraryNode: fc.Arbitrary<Node> = fc.oneof(
  tight,
  fc
    .tuple(fracSide, fracSide)
    .map(([numerator, denominator]): Node => ({
      kind: 'Frac', numerator, denominator, span: SPAN,
    })),
  fc
    .tuple(fc.constantFrom('sum' as const, 'prod' as const), simple, simple, tight)
    .map(([op, lower, upper, body]): Node => ({
      kind: 'BigOp', op, lower, upper, body, span: SPAN,
    })),
  fc
    .tuple(simple, simple, tight, fc.constantFrom(...IDENTIFIERS).map(ident))
    .map(([lower, upper, body, differential]): Node => ({
      kind: 'Integral', op: 'int', lower, upper, body, differential, span: SPAN,
    })),
  fc
    .tuple(simple, simple, tight)
    .map(([variable, target, body]): Node => ({
      kind: 'Limit', variable, target, direction: 'both', body, span: SPAN,
    })),
  fc
    .tuple(tight, simple)
    .map(([expr, variable]): Node => ({
      kind: 'Derivative', partial: false, expr, variable, span: SPAN,
    })),
  fc.tuple(simple, simple).map(([n, k]): Node => ({ kind: 'Binom', n, k, span: SPAN })),
  fc
    .tuple(
      fc.constantFrom('eq' as const, 'lt' as const, 'le' as const, 'in' as const),
      tight,
      tight,
    )
    .map(([op, left, right]): Node => ({
      kind: 'Relation', operands: [left, right], ops: [op], span: SPAN,
    })),
  fc
    .tuple(fc.constantFrom('and' as const, 'or' as const, 'implies' as const), tight, tight)
    .map(([op, left, right]): Node => ({
      kind: 'Logic', op, operands: [left, right], span: SPAN,
    })),
);

/**
 * Arithmetic only.
 *
 * Useful when isolating a failure: a property that holds here but not over the
 * full generator points at one of the richer constructs rather than at
 * precedence or bracketing.
 */
export const arbitraryArithmetic: fc.Arbitrary<Node> = fc.letrec<{ node: Node }>((tie) => ({
  node: fc.oneof(
    { maxDepth: 3, depthSize: 'small' },
    atom,
    fc
      .tuple(
        fc.constantFrom('add' as const, 'sub' as const, 'mul' as const),
        tie('node'),
        tie('node'),
      )
      .map(([op, left, right]): Node => ({ kind: 'Binary', op, left, right, span: SPAN })),
    fc
      .tuple(scriptFree, simple)
      .map(([base, exponent]): Node => ({ kind: 'Power', base, exponent, span: SPAN })),
  ),
})).node;
