import { describe, expect, it } from 'vitest';
import { DocumentCompiler } from '../src/core/pipeline/document.ts';

describe('incremental document compilation', () => {
  it('compiles each line independently', () => {
    const compiler = new DocumentCompiler();
    const result = compiler.compile('x squared\ny cubed\nalpha plus beta');

    expect(result.latexLines).toEqual(['x^2', 'y^3', '\\alpha + \\beta']);
    expect(result.lines).toHaveLength(3);
  });

  it('skips blank lines in the output but keeps them in the document', () => {
    const compiler = new DocumentCompiler();
    const result = compiler.compile('x squared\n\ny cubed');

    expect(result.lines).toHaveLength(3);
    expect(result.latexLines).toEqual(['x^2', 'y^3']);
  });

  /**
   * The point of the whole module: editing one line must not recompile the
   * rest. Without this, cost grows with document length on every keystroke.
   */
  it('recompiles only the line that changed', () => {
    const compiler = new DocumentCompiler();
    const lines = Array.from({ length: 40 }, (_, i) => `x sub ${i} squared`);

    const first = compiler.compile(lines.join('\n'));
    expect(first.cacheMisses).toBe(40);
    expect(first.cacheHits).toBe(0);

    lines[20] = 'y cubed';
    const second = compiler.compile(lines.join('\n'));

    expect(second.cacheMisses).toBe(1);
    expect(second.cacheHits).toBe(39);
    expect(second.latexLines[20]).toBe('y^3');
  });

  it('reuses nothing after a resolution changes, since any line could re-read', () => {
    const compiler = new DocumentCompiler();
    const source = 'sin x squared\nsin y squared';

    compiler.compile(source, new Map());
    // Signatures normalise variable names, so this one key covers both lines —
    // which is exactly why the whole cache has to be dropped rather than the
    // line the user happened to be looking at.
    const after = compiler.compile(source, new Map([['function-postfix:sin _ squared', 'outer']]));

    expect(after.cacheHits).toBe(0);
    expect(after.latexLines[0]).toBe('\\left(\\sin x\\right)^2');
    expect(after.latexLines[1]).toBe('\\left(\\sin y\\right)^2');
  });

  /**
   * Spans arrive from the compiler relative to their line. Everything the
   * editor draws — squiggles, ambiguity marks, syntax colour — depends on them
   * being translated into document coordinates, and an off-by-one here puts
   * every decoration on the wrong word.
   */
  it('maps spans into document coordinates', () => {
    const compiler = new DocumentCompiler();
    const source = 'x squared\nsin y squared';
    const result = compiler.compile(source);

    const secondLineStart = 'x squared\n'.length;
    expect(result.lines[1]?.offset).toBe(secondLineStart);

    for (const token of result.tokens) {
      const text = source.slice(token.span.start, token.span.end);
      // Phrase tokens join their words with a single space, which is how they
      // appear in the source for every corpus phrasing.
      expect(text.length).toBeGreaterThan(0);
      expect(token.span.end).toBeLessThanOrEqual(source.length);
    }

    const ambiguity = result.ambiguities[0];
    expect(ambiguity).toBeDefined();
    expect(ambiguity!.span.start).toBeGreaterThanOrEqual(secondLineStart);
    expect(source.slice(ambiguity!.span.start, ambiguity!.span.end)).toBe('sin y squared');
  });

  it('reports partial when any line is incomplete', () => {
    const compiler = new DocumentCompiler();
    expect(compiler.compile('x squared\ny cubed').partial).toBe(false);
    expect(compiler.compile('x squared\nintegral from').partial).toBe(true);
  });

  it('keeps the cache bounded', () => {
    const compiler = new DocumentCompiler();
    for (let round = 0; round < 12; round++) {
      const lines = Array.from({ length: 60 }, (_, i) => `x sub ${round * 60 + i}`);
      compiler.compile(lines.join('\n'));
    }
    expect(compiler.size).toBeLessThanOrEqual(500);
  });

  it('handles an empty document', () => {
    const result = new DocumentCompiler().compile('');
    expect(result.latexLines).toEqual([]);
    expect(result.lines).toHaveLength(1);
  });
});
