import type { Token, TokenType } from '../tokenizer/tokens.ts';
import { EOF_TOKEN } from '../tokenizer/tokens.ts';

/**
 * Cursor over the normalized token stream.
 *
 * Reads past the end return a synthetic `eof` token rather than `undefined`.
 * That single decision removes null checks from every parse function, which
 * matters under `noUncheckedIndexedAccess`: the parser is a few thousand lines
 * of lookahead, and each optional unwrap would be a place to get recovery
 * subtly wrong.
 */
export class TokenStream {
  private pos = 0;

  constructor(private readonly tokens: readonly Token[]) {}

  get position(): number {
    return this.pos;
  }

  /** Restores a previously saved position. Used to unwind speculative parses. */
  seek(position: number): void {
    this.pos = Math.max(0, Math.min(position, this.tokens.length));
  }

  peek(offset = 0): Token {
    const index = this.pos + offset;
    const token = this.tokens[index];
    if (token) return token;
    const last = this.tokens[this.tokens.length - 1];
    return last ?? EOF_TOKEN(0);
  }

  get current(): Token {
    return this.peek(0);
  }

  check(type: TokenType): boolean {
    return this.peek().type === type;
  }

  checkAny(...types: readonly TokenType[]): boolean {
    const t = this.peek().type;
    return types.includes(t);
  }

  checkAt(offset: number, type: TokenType): boolean {
    return this.peek(offset).type === type;
  }

  atEnd(): boolean {
    return this.peek().type === 'eof';
  }

  advance(): Token {
    const token = this.peek();
    if (token.type !== 'eof') this.pos++;
    return token;
  }

  /** Consumes and returns the token when it matches; otherwise returns null. */
  match(...types: readonly TokenType[]): Token | null {
    if (types.includes(this.peek().type)) return this.advance();
    return null;
  }

  /** Offset just past the last consumed token — where a synthetic node belongs. */
  get lastEnd(): number {
    const prev = this.tokens[this.pos - 1];
    return prev ? prev.span.end : this.peek().span.start;
  }
}
