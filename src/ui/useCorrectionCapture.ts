import { useEffect, useRef } from 'react';
import { compile } from '../core/pipeline/compile.ts';
import { needsRepair, unknownVocabulary } from '../ai/index.ts';
import type { Block } from '../core/document/blocks.ts';

/**
 * Learns from what the user fixes, without asking them anything.
 *
 * Someone types a line the compiler cannot read, edits it until it works, and
 * that before/after pair is a labelled example nobody had to annotate. It is the
 * only evidence available about how *this* person writes mathematics, as opposed
 * to how the language was designed to be written — and it is produced as a side
 * effect of ordinary use.
 *
 * Captured at line granularity rather than document granularity, because a
 * document-level pair would carry every unrelated paragraph along with the fix
 * and retrieve nothing useful later.
 *
 * The store is local, permanently: see `ai/corpus.ts`.
 */

/** Long enough that a half-typed line is not mistaken for a finished one. */
const SETTLE_MS = 1200;

interface Failing {
  readonly text: string;
  readonly at: number;
}

const failsToParse = (text: string): boolean => {
  if (text.trim().length === 0) return false;
  const { diagnostics } = compile(text);
  return needsRepair(diagnostics, unknownVocabulary(text));
};

export function useCorrectionCapture(
  blocks: readonly Block[],
  remember: (before: string, after: string, origin: 'edit' | 'accepted-suggestion') => void,
): void {
  // Lines seen failing, keyed by position. Positions shift when lines are added
  // above, which is why a match is also accepted from the line either side.
  const failing = useRef<Map<number, Failing>>(new Map());

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = new Map<number, Failing>();

      for (const block of blocks) {
        if (block.kind !== 'Math') continue;
        const text = block.source;

        if (failsToParse(text)) {
          // Keep the original sighting so the recorded `before` is what the user
          // first had trouble with, not their second attempt at it.
          const previous = failing.current.get(block.line);
          next.set(block.line, previous ?? { text, at: Date.now() });
          continue;
        }

        // This line is clean. If it — or a neighbour, since an inserted line
        // shifts everything below it — was failing, that is a correction.
        const candidate =
          failing.current.get(block.line) ??
          failing.current.get(block.line - 1) ??
          failing.current.get(block.line + 1);

        if (candidate !== undefined && candidate.text !== text) {
          remember(candidate.text, text, 'edit');
        }
      }

      failing.current = next;
    }, SETTLE_MS);

    return () => clearTimeout(timer);
  }, [blocks, remember]);
}
