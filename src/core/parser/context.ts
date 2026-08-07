import type { Node } from '../ast/nodes.ts';
import type { Span } from '../ast/span.ts';
import type { Diagnostic } from '../diagnostics.ts';
import type { TokenType } from '../tokenizer/tokens.ts';
import type { TokenStream } from './stream.ts';

/**
 * The surface the container grammars need from the main parser.
 *
 * Matrices, sets, piecewise functions, quantifiers and delimited forms are
 * self-contained sub-grammars: each parses its own brackets and separators, and
 * everything between them is "an expression, whatever that means". They do not
 * participate in the precedence chain at all.
 *
 * Expressing that as an explicit interface rather than more methods on one
 * class keeps the dependency one-directional — `constructs.ts` may call back
 * into the expression grammar, but the expression grammar knows nothing about
 * matrix rows. It also keeps each file small enough to hold in your head, which
 * `tests/architecture.test.ts` enforces.
 */
export interface ParserContext {
  readonly stream: TokenStream;

  report(
    severity: Diagnostic['severity'],
    code: Diagnostic['code'],
    message: string,
    span: Span,
    fix?: Diagnostic['fix'],
  ): void;

  /** Loop-termination guard; see `Parser.guard`. */
  guard(): () => boolean;

  /** Span from `start` to the end of the last consumed token. */
  spanFrom(start: number): Span;

  /** Consumes the closing delimiter, or reports a fixable diagnostic. */
  expectClosing(type: TokenType, text: string): void;

  // --- entry points into the precedence chain ------------------------------
  parseExpression(): Node;
  parseAdditive(): Node;
  parseChoose(): Node;
  parseRelation(): Node;
  parseCallArgument(): Node;
  parseTightOperand(what: string): Node;
  continueRelation(first: Node): Node;

  /**
   * Bars are their own closing delimiter, so while inside one a `|` must
   * terminate rather than open a nested group.
   */
  enterBar(): void;
  exitBar(): void;
}
