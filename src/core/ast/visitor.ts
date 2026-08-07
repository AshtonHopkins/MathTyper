import type { Node } from './nodes.ts';
import type { Span } from './span.ts';
import { spanTouches, spanLength } from './span.ts';

/**
 * Compile-time exhaustiveness guard. Every `switch` over `Node['kind']` ends
 * with `default: return assertNever(node)`, so adding a node kind without
 * handling it in the emitter or validator is a type error rather than a
 * runtime surprise in front of a user.
 */
export function assertNever(value: never, context = 'node'): never {
  throw new Error(
    `Unhandled ${context}: ${JSON.stringify((value as { kind?: unknown })?.kind ?? value)}`,
  );
}

/**
 * Direct children of a node, in source order.
 *
 * This is the single place that knows the shape of the tree. `walk`, the
 * validator, span-coverage checks and the ambiguity signature all route through
 * it, so a new node kind needs its children declared exactly once.
 */
export function childrenOf(node: Node): Node[] {
  switch (node.kind) {
    case 'Num':
    case 'Ident':
    case 'Greek':
    case 'Constant':
    case 'Text':
    case 'RawLatex':
    case 'Error':
      return [];

    case 'Incomplete':
      return node.partial ? [node.partial] : [];

    case 'Group':
      return [node.expr];

    case 'List':
      return [...node.items];

    case 'Binary':
      return [node.left, node.right];

    case 'Unary':
      return [node.operand];

    case 'Frac':
      return [node.numerator, node.denominator];

    case 'Power':
      return [node.base, node.exponent];

    case 'Root':
      return node.index ? [node.index, node.radicand] : [node.radicand];

    case 'Subscript':
      return [node.base, node.subscript];

    case 'Factorial':
    case 'Prime':
    case 'Accent':
      return [node.operand];

    case 'Call':
      return [
        ...(node.subscript ? [node.subscript] : []),
        ...(node.exponent ? [node.exponent] : []),
        ...node.args,
      ];

    case 'BigOp':
      return [
        ...(node.lower ? [node.lower] : []),
        ...(node.upper ? [node.upper] : []),
        node.body,
      ];

    case 'Integral':
      return [
        ...(node.lower ? [node.lower] : []),
        ...(node.upper ? [node.upper] : []),
        node.body,
        ...(node.differential ? [node.differential] : []),
      ];

    case 'Limit':
      return [node.variable, node.target, node.body];

    case 'Derivative':
      return [...(node.order ? [node.order] : []), node.expr, node.variable];

    case 'Delimited':
      return [node.expr, ...(node.subscript ? [node.subscript] : [])];

    case 'Matrix':
      return node.rows.flatMap((row) => [...row]);

    case 'Vector':
      return [...node.elements];

    case 'Piecewise':
      return node.branches.flatMap((b) => (b.condition ? [b.value, b.condition] : [b.value]));

    case 'Binom':
      return [node.n, node.k];

    case 'Set':
      return [...node.elements];

    case 'SetBuilder':
      return [node.variable, node.predicate];

    case 'Relation':
      return [...node.operands];

    case 'Logic':
      return [...node.operands];

    case 'Quantifier':
      return [node.variable, ...(node.domain ? [node.domain] : []), node.body];

    case 'Probability':
      return [node.event, ...(node.given ? [node.given] : [])];

    default:
      return assertNever(node);
  }
}

/** Pre-order traversal. Return `false` from `visit` to skip a subtree. */
export function walk(root: Node, visit: (node: Node, parent: Node | null) => boolean | void): void {
  const stack: Array<{ node: Node; parent: Node | null }> = [{ node: root, parent: null }];
  while (stack.length > 0) {
    const entry = stack.pop();
    if (!entry) break;
    if (visit(entry.node, entry.parent) === false) continue;
    const kids = childrenOf(entry.node);
    for (let i = kids.length - 1; i >= 0; i--) {
      const child = kids[i];
      if (child) stack.push({ node: child, parent: entry.node });
    }
  }
}

/** Every node in the tree, pre-order. */
export function flatten(root: Node): Node[] {
  const out: Node[] = [];
  walk(root, (n) => {
    out.push(n);
  });
  return out;
}

export function countNodes(root: Node): number {
  let n = 0;
  walk(root, () => {
    n++;
  });
  return n;
}

export function someNode(root: Node, predicate: (node: Node) => boolean): boolean {
  let found = false;
  walk(root, (n) => {
    if (found) return false;
    if (predicate(n)) found = true;
    return !found;
  });
  return found;
}

/** True when the tree contains a hole or an unparseable region. */
export const isPartial = (root: Node): boolean =>
  someNode(root, (n) => n.kind === 'Incomplete' || n.kind === 'Error');

/**
 * The most specific node whose span touches `offset` — what the caret is
 * "inside". Ties are broken toward the narrower span, so clicking inside `x^2`
 * selects the exponent rather than the whole power.
 */
export function nodeAt(root: Node, offset: number): Node | null {
  let best: Node | null = null;
  walk(root, (n) => {
    if (!spanTouches(n.span, offset)) return false;
    if (best === null || spanLength(n.span) <= spanLength(best.span)) best = n;
    return true;
  });
  return best;
}

/** Every node whose span touches `offset`, outermost first. */
export function nodePathAt(root: Node, offset: number): Node[] {
  const path: Node[] = [];
  walk(root, (n) => {
    if (!spanTouches(n.span, offset)) return false;
    path.push(n);
    return true;
  });
  return path;
}

/**
 * Structural equality ignoring spans.
 *
 * This is what the round-trip property test asserts: an AST rendered to natural
 * language and parsed back must be *structurally* identical. Spans legitimately
 * differ because the regenerated text is not the original text, so comparing
 * them would make the property untestable rather than stricter.
 */
export function nodesEqual(a: Node, b: Node): boolean {
  if (a.kind !== b.kind) return false;

  const scalarsA = scalarFields(a);
  const scalarsB = scalarFields(b);
  const keys = new Set([...Object.keys(scalarsA), ...Object.keys(scalarsB)]);
  for (const key of keys) {
    if (scalarsA[key] !== scalarsB[key]) return false;
  }

  const kidsA = childrenOf(a);
  const kidsB = childrenOf(b);
  if (kidsA.length !== kidsB.length) return false;
  for (let i = 0; i < kidsA.length; i++) {
    const ka = kidsA[i];
    const kb = kidsB[i];
    if (!ka || !kb || !nodesEqual(ka, kb)) return false;
  }
  return true;
}

/** Own properties that are primitives — i.e. everything except `span` and children. */
function scalarFields(node: Node): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'span') continue;
    const t = typeof value;
    if (t === 'string' || t === 'number' || t === 'boolean') {
      out[key] = value as string | number | boolean;
    }
  }
  return out;
}

/**
 * Checks the invariant that a child's span never escapes its parent's.
 *
 * Violations are invisible in LaTeX output but corrupt every span-driven
 * feature — underlines land on the wrong text, ambiguity chips attach to the
 * wrong words. The fuzz suite asserts this over random input, which is the only
 * practical way to keep it true across a hand-written parser's recovery paths.
 */
export function checkSpanNesting(root: Node): Array<{ parent: Node; child: Node }> {
  const violations: Array<{ parent: Node; child: Node }> = [];
  walk(root, (node, parent) => {
    if (parent && !containsSpan(parent.span, node.span)) {
      violations.push({ parent, child: node });
    }
  });
  return violations;
}

const containsSpan = (outer: Span, inner: Span): boolean =>
  inner.start >= outer.start && inner.end <= outer.end;
