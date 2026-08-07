import type { Node } from '../ast/nodes.ts';
import { walk } from '../ast/visitor.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { diagnostic } from '../diagnostics.ts';

/**
 * Semantic checks that run after parsing.
 *
 * The parser reports what it could not *read*; the validator reports what it
 * read but which does not make sense — a matrix with uneven rows, a division by
 * a literal zero, an empty set-builder. Keeping the two apart means the parser
 * stays focused on grammar and these rules can be extended without touching it.
 *
 * Like everything else in the pipeline, this never throws and never rewrites
 * the tree. It only describes.
 */
export function validate(ast: Node): Diagnostic[] {
  const out: Diagnostic[] = [];

  walk(ast, (node) => {
    switch (node.kind) {
      case 'Matrix': {
        const widths = node.rows.map((r) => r.length);
        const first = widths[0] ?? 0;
        if (widths.some((w) => w !== first)) {
          out.push(
            diagnostic(
              'warning',
              'ragged-matrix',
              `Rows have different lengths (${widths.join(', ')}). Every row needs the same number of entries.`,
              node.span,
            ),
          );
        }
        if (node.rows.length === 0 || first === 0) {
          out.push(diagnostic('warning', 'empty-matrix', 'This matrix has no entries.', node.span));
        }
        break;
      }

      case 'Frac': {
        if (node.denominator.kind === 'Num' && Number(node.denominator.text) === 0) {
          out.push(
            diagnostic('warning', 'division-by-zero', 'This divides by zero.', node.denominator.span),
          );
        }
        break;
      }

      case 'Integral': {
        // Reported as info, not a warning: an integral without its differential
        // is the normal state of a half-typed expression, and nagging about it
        // on every keystroke would train the user to ignore diagnostics.
        if (node.differential === undefined && node.body.kind !== 'Incomplete') {
          out.push(
            diagnostic(
              'info',
              'missing-differential',
              'Adding a differential such as "dx" makes this integral unambiguous.',
              node.span,
            ),
          );
        }
        break;
      }

      case 'Vector': {
        if (node.elements.length === 0) {
          out.push(diagnostic('warning', 'empty-matrix', 'This vector has no elements.', node.span));
        }
        break;
      }

      case 'Set': {
        if (node.elements.length === 0) {
          out.push(diagnostic('info', 'empty-expression', 'This is the empty set.', node.span));
        }
        break;
      }

      default:
        break;
    }
    return true;
  });

  return out;
}
