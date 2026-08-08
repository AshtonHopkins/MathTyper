import { describe, expect, it } from 'vitest';
import { DocumentCompiler } from '../src/core/pipeline/document.ts';
import { classifyLine, inlineMath } from '../src/core/document/classify.ts';
import { blockSignature, uncertainBlocks } from '../src/core/document/blocks.ts';
import { blocksToTex, escapeProse, summarise } from '../src/core/document/export.ts';
import { CORPUS } from './corpus.ts';
import { PROSE_CASES } from './eval/cases.ts';

const blocksOf = (source: string, resolutions = new Map<string, string>()) =>
  new DocumentCompiler().compile(source, resolutions).blocks;

describe('classification', () => {
  /**
   * The property that matters most, and it is asymmetric on purpose. Reading
   * someone's sentence as an equation silently corrupts their document; missing
   * an equation merely leaves it alone. Ties go to prose.
   */
  it('never reads prose as mathematics', () => {
    const wrong = PROSE_CASES.filter((text) => classifyLine(text).mode !== 'prose');
    expect(wrong).toEqual([]);
  });

  it('reads every corpus expression as mathematics', () => {
    const wrong = CORPUS.filter((entry) => classifyLine(entry.input).mode !== 'math');
    expect(wrong.map((e) => e.input)).toEqual([]);
  });

  /**
   * "Does it compile?" cannot be the classifier, and this is why: prose compiles
   * perfectly. Every unrecognised word becomes one variable per letter, so an
   * English sentence parses cleanly into a product of two dozen variables.
   */
  it('cannot rely on compilation, because prose compiles', () => {
    const compiler = new DocumentCompiler();
    const { lines } = compiler.compile('We now prove the theorem by induction');
    expect(lines[0]!.result.diagnostics.some((d) => d.severity === 'error')).toBe(false);
    expect(lines[0]!.result.latex).toMatch(/^[a-zA-Z]( [a-zA-Z])+$/);
  });

  it('explains itself', () => {
    expect(classifyLine('Therefore the sequence converges').reasons.length).toBeGreaterThan(0);
    expect(classifyLine('x squared plus 1').reasons.length).toBeGreaterThan(0);
  });
});

describe('stability while typing', () => {
  /**
   * The editor classifies every prefix of a line as it is typed, so the
   * classifier must not change its mind partway through a word. It used to:
   * `int`, `integ` and `integr` are all words the lexicon does not have, so the
   * line read as prose and the preview went blank in the middle of typing the
   * word that was about to make it work. An e2e test caught it, which is the
   * only place it could have shown up.
   *
   * The fix discounts a trailing fragment that could still become vocabulary —
   * `integ` is a prefix of `integral`, while `intergal` is a prefix of nothing
   * and still counts.
   */
  const COMPLETE = [
    'sum from i equals 1 to n of i squared',
    'integral from zero to infinity of x squared e to the minus x dx',
    'limit as x approaches 0 of sin x over x',
    'matrix [1, 2; 3, 4]',
    'partial derivative of f with respect to x',
    'probability of A given B',
    'for all epsilon > 0 there exists delta > 0',
  ];

  for (const full of COMPLETE) {
    it(`stays mathematics through every prefix of: ${full}`, () => {
      const prose: string[] = [];
      for (let i = 1; i <= full.length; i++) {
        const prefix = full.slice(0, i);
        if (prefix.trim().length === 0) continue;
        if (classifyLine(prefix).mode !== 'math') prose.push(prefix);
      }
      expect(prose).toEqual([]);
    });
  }

  /** A real misspelling is not a word in progress and must still be caught. */
  it('does not mistake a typo for an unfinished word', () => {
    expect(classifyLine('intergal from 0 to 1').reasons.join(' ')).not.toContain('half-typed');
  });
});

describe('blocks', () => {
  it('recognises headings at three levels', () => {
    const blocks = blocksOf('# One\n## Two\n### Three');
    expect(blocks.map((b) => b.kind)).toEqual(['Heading', 'Heading', 'Heading']);
    expect(blocks.map((b) => (b.kind === 'Heading' ? b.level : 0))).toEqual([1, 2, 3]);
    expect(blocks[0]!.kind === 'Heading' && blocks[0]!.text).toBe('One');
  });

  it('separates mathematics from prose in one document', () => {
    const blocks = blocksOf('# Convergence\n\nLet f be a continuous function\n\nintegral from 0 to 1 of f dx');
    expect(blocks.map((b) => b.kind)).toEqual(['Heading', 'Blank', 'Prose', 'Blank', 'Math']);
  });

  it('honours explicit markers over the classifier', () => {
    const forcedProse = blocksOf('> x squared plus 1');
    expect(forcedProse[0]!.kind).toBe('Prose');

    const forcedMath = blocksOf('$ We now prove the theorem');
    expect(forcedMath[0]!.kind).toBe('Math');
  });

  /**
   * A marker the user typed a moment ago must beat a choice they made last week,
   * or the marker would be useless.
   */
  it('lets a marker win over a recorded resolution', () => {
    const resolutions = new Map([[blockSignature('x squared plus 1'), 'prose']]);
    expect(blocksOf('$ x squared plus 1', resolutions)[0]!.kind).toBe('Math');
  });

  it('applies a recorded resolution to an unmarked line', () => {
    const source = 'x squared plus 1';
    expect(blocksOf(source)[0]!.kind).toBe('Math');

    const resolutions = new Map([[blockSignature(source), 'prose']]);
    const pinned = blocksOf(source, resolutions)[0]!;
    expect(pinned.kind).toBe('Prose');
    expect(pinned.kind === 'Prose' && pinned.pinned).toBe(true);
  });

  /** Signatures normalise variables, so one decision covers the pattern. */
  it('keys the decision by pattern, not by literal text', () => {
    expect(blockSignature('x squared plus 1')).toBe(blockSignature('y squared plus 1'));
  });

  it('surfaces only the close calls for review', () => {
    const blocks = blocksOf('x squared\nWe now prove the theorem by induction');
    // Both are decided with high confidence, so neither needs a second look.
    expect(uncertainBlocks(blocks)).toEqual([]);
  });
});

describe('the document result', () => {
  it('keeps prose out of the LaTeX output', () => {
    const result = new DocumentCompiler().compile('Let f be continuous\nx squared');
    expect(result.latexLines).toEqual(['x^2']);
  });

  /**
   * Prose parses as a product of variables, which produces a shattered-word
   * diagnostic for every word. Underlining an entire sentence would be worse
   * than useless, so prose diagnostics never reach the editor.
   */
  it('does not underline prose', () => {
    const result = new DocumentCompiler().compile('We now prove the theorem by induction');
    expect(result.diagnostics).toEqual([]);
  });

  it('does not call a document partial because of its prose', () => {
    expect(new DocumentCompiler().compile('Consider the following\nx squared').partial).toBe(false);
  });

  it('still compiles every line, so switching a block costs nothing', () => {
    const result = new DocumentCompiler().compile('Let f be continuous');
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]!.result.latex.length).toBeGreaterThan(0);
  });
});

describe('inline mathematics inside prose', () => {
  it('finds dollar-delimited spans', () => {
    expect(inlineMath('Let $f$ be continuous').map((m) => m.text)).toEqual(['f']);
  });

  it('finds relations and intervals', () => {
    expect(inlineMath('for x > 0 we have').map((m) => m.text)).toEqual(['x > 0']);
    expect(inlineMath('on the interval [0, 1] it holds').map((m) => m.text)).toEqual(['[0, 1]']);
  });

  it('does not double-match overlapping spans', () => {
    expect(inlineMath('given $x > 0$ then')).toHaveLength(1);
  });

  it('stays quiet on ordinary sentences', () => {
    expect(inlineMath('We now prove the theorem by induction')).toEqual([]);
  });

  /**
   * Offsets are relative to the block's `text`, which has any `> ` marker
   * stripped — not to the original source line. Both the renderer and the
   * exporter slice `text`, so shifting these into source coordinates misaligned
   * every inline span by the width of the marker. The tests passed anyway,
   * because nothing asserted that a span actually points at its own mathematics.
   */
  it('indexes inline spans against the stripped text, not the raw line', () => {
    const block = blocksOf('> Let $x sub 1$ be the first term')[0]!;
    expect(block.kind).toBe('Prose');
    if (block.kind !== 'Prose') return;

    const span = block.inline[0];
    expect(span).toBeDefined();
    expect(block.text.slice(span!.start, span!.end)).toBe('$x sub 1$');
  });

  it('keeps the surrounding words intact around an inline span', () => {
    const source = '> Let $x$ be given';
    const tex = blocksToTex(blocksOf(source), source);
    expect(tex).toContain('Let $x$ be given');
  });
});

describe('LaTeX export', () => {
  const document = [
    '# Convergence',
    '',
    'Let f be a continuous function',
    '',
    'integral from 0 to 1 of f dx',
  ].join('\n');

  it('emits sections, paragraphs and display mathematics', () => {
    const tex = blocksToTex(blocksOf(document), document);
    expect(tex).toContain('\\section{Convergence}');
    expect(tex).toContain('Let f be a continuous function');
    expect(tex).toContain('\\[\n  \\int_0^1 f\\,dx\n\\]');
    expect(tex).toContain('\\begin{document}');
    expect(tex).toContain('\\end{document}');
  });

  /**
   * LaTeX takes `%` as a comment marker, so an unescaped percent sign silently
   * truncates the rest of the line — the worst possible failure for a document
   * someone intends to submit.
   */
  it('escapes prose that would otherwise be LaTeX syntax', () => {
    expect(escapeProse('50% of cases & more_stuff')).toBe('50\\% of cases \\& more\\_stuff');
    const tex = blocksToTex(blocksOf('> Around 50% of cases'), 'Around 50% of cases');
    expect(tex).toContain('50\\%');
  });

  it('does not escape the mathematics inside prose', () => {
    const source = '> Let $x sub 1$ be given';
    const tex = blocksToTex(blocksOf(source), source);
    expect(tex).toContain('$x_1$');
    expect(tex).not.toContain('x\\_1');
  });

  it('joins consecutive prose lines into one paragraph', () => {
    const source = '> first line\n> second line';
    const tex = blocksToTex(blocksOf(source), source);
    expect(tex).toContain('first line\nsecond line');
  });

  it('adds a title only when asked', () => {
    expect(blocksToTex(blocksOf('x squared'), 'x squared')).not.toContain('\\maketitle');
    expect(blocksToTex(blocksOf('x squared'), 'x squared', { title: 'Notes' })).toContain(
      '\\title{Notes}',
    );
  });

  it('summarises what the classifier decided', () => {
    expect(summarise(blocksOf(document))).toEqual({ headings: 1, maths: 1, prose: 1 });
  });
});
