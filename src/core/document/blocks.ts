import type { Span } from '../ast/span.ts';
import type { CompileResult } from '../pipeline/compile.ts';
import type { BlockMode, Classification, InlineMath } from './classify.ts';
import { classifyLine, inlineMath } from './classify.ts';
import { ambiguitySignature } from '../ambiguity/types.ts';
import type { ResolutionMap } from '../ambiguity/types.ts';

/**
 * A document is a sequence of blocks, not a sequence of expressions.
 *
 * Blocks are a *view over lines* rather than a replacement for them. The line
 * stays the unit of compilation and of caching, so a keystroke still costs one
 * line's compile regardless of document length; grouping happens afterwards and
 * costs nothing. That is why this file holds no cache of its own.
 *
 * Prose and mathematics are told apart by `classify.ts`, and the decision is
 * recorded as an ambiguity rather than taken silently — same machinery as
 * `sin x squared`, so the user gets a default, an explanation, and one click to
 * overrule it, with the choice remembered by pattern.
 */

export type BlockKind = 'Heading' | 'Math' | 'Prose' | 'Blank';

interface BlockBase<K extends BlockKind> {
  readonly kind: K;
  /** Index of the source line this block came from. */
  readonly line: number;
  readonly span: Span;
  readonly source: string;
}

export interface HeadingBlock extends BlockBase<'Heading'> {
  readonly level: 1 | 2 | 3;
  readonly text: string;
}

export interface MathBlock extends BlockBase<'Math'> {
  readonly result: CompileResult;
  readonly classification: Classification;
  /** True when the user pinned this line's mode rather than the classifier. */
  readonly pinned: boolean;
}

export interface ProseBlock extends BlockBase<'Prose'> {
  readonly text: string;
  readonly inline: readonly InlineMath[];
  readonly classification: Classification;
  readonly pinned: boolean;
}

export type BlankBlock = BlockBase<'Blank'>;

export type Block = HeadingBlock | MathBlock | ProseBlock | BlankBlock;

const HEADING = /^(#{1,3})\s+(.*)$/;

/** Explicit overrides, for when the classifier is wrong and the user knows it. */
const FORCE_MATH = /^\$\s+/;
const FORCE_PROSE = /^>\s+/;

export interface BlockInput {
  readonly line: number;
  readonly source: string;
  readonly offset: number;
  readonly result: CompileResult;
}

/**
 * Groups compiled lines into blocks.
 *
 * `resolutions` is consulted before the classifier so a recorded choice always
 * wins, and the signature is normalised the same way every other ambiguity is —
 * one decision covers the pattern rather than the literal text.
 */
export function toBlocks(
  lines: readonly BlockInput[],
  resolutions: ResolutionMap = new Map(),
): Block[] {
  return lines.map((line) => {
    const { source, offset } = line;
    const span = { start: offset, end: offset + source.length };
    const base = { line: line.line, span, source };

    if (source.trim().length === 0) {
      return { ...base, kind: 'Blank' } satisfies BlankBlock;
    }

    const heading = HEADING.exec(source);
    if (heading) {
      return {
        ...base,
        kind: 'Heading',
        level: heading[1]!.length as 1 | 2 | 3,
        text: heading[2] ?? '',
      } satisfies HeadingBlock;
    }

    // Explicit markers beat everything, including a recorded resolution: the
    // user typed them just now, and a marker that could be overruled by a choice
    // made last week would be useless.
    if (FORCE_MATH.test(source)) {
      return mathBlock(base, line, { mode: 'math', confidence: 1, reasons: ['forced with $'] }, true);
    }
    if (FORCE_PROSE.test(source)) {
      return proseBlock(base, source, { mode: 'prose', confidence: 1, reasons: ['forced with >'] }, true);
    }

    const signature = blockSignature(source);
    const pinned = resolutions.get(signature);
    const pinnedMode: BlockMode | undefined =
      pinned === 'math' || pinned === 'prose' ? pinned : undefined;
    const classification: Classification =
      pinnedMode === undefined
        ? classifyLine(source)
        : { mode: pinnedMode, confidence: 1, reasons: ['you chose this'] };

    return classification.mode === 'math'
      ? mathBlock(base, line, classification, pinnedMode !== undefined)
      : proseBlock(base, source, classification, pinnedMode !== undefined);
  });
}

const mathBlock = (
  base: { line: number; span: Span; source: string },
  line: BlockInput,
  classification: Classification,
  pinned: boolean,
): MathBlock => ({ ...base, kind: 'Math', result: line.result, classification, pinned });

const proseBlock = (
  base: { line: number; span: Span; source: string },
  source: string,
  classification: Classification,
  pinned: boolean,
): ProseBlock => {
  // Offsets stay relative to `text`, not to `source`. The renderer and the
  // exporter both slice `text`, so shifting these to source coordinates would
  // misalign every inline span by the width of a stripped `> ` marker.
  const text = source.replace(FORCE_PROSE, '');
  return {
    ...base,
    kind: 'Prose',
    text,
    inline: inlineMath(text),
    classification,
    pinned,
  };
};

/** The resolution key for "is this line mathematics?" */
export const blockSignature = (source: string): string =>
  ambiguitySignature('block-mode', source.replace(FORCE_MATH, '').replace(FORCE_PROSE, ''));

/**
 * Lines whose classification was close enough to be worth surfacing.
 *
 * Only low-confidence, unpinned decisions qualify. Offering to reconsider every
 * line would be noise; offering to reconsider the handful the classifier nearly
 * got wrong is the whole point of recording the decision instead of taking it.
 */
export const UNCERTAIN_BELOW = 0.35;

export function uncertainBlocks(blocks: readonly Block[]): Array<MathBlock | ProseBlock> {
  return blocks.filter(
    (b): b is MathBlock | ProseBlock =>
      (b.kind === 'Math' || b.kind === 'Prose') &&
      !b.pinned &&
      b.classification.confidence < UNCERTAIN_BELOW,
  );
}
