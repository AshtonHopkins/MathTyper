import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Suggestion } from '../ai/index.ts';
import { RepairService, REPAIR_DEBOUNCE_MS, recordCorrection } from '../ai/index.ts';
import { firstRepairTarget } from '../ai/target.ts';
import type { Block } from '../core/document/blocks.ts';

interface SuggestionState {
  readonly suggestions: readonly Suggestion[];
  readonly pending: boolean;
  readonly modelAvailable: boolean;
  /** Line index the suggestions apply to; absent when there is nothing to fix. */
  readonly line: number | undefined;
  /**
   * Records that `before` was fixed by `after`, so the next identical failure
   * can be answered from the user's own history rather than guessed at again.
   */
  remember(before: string, after: string, origin: 'edit' | 'accepted-suggestion'): void;
}

type StoredState = Omit<SuggestionState, 'remember' | 'line'>;

const EMPTY: StoredState = { suggestions: [], pending: false, modelAvailable: false };

/**
 * Repair suggestions, kept strictly off the typing path.
 *
 * Four properties matter here, and all four are about staying out of the way:
 *
 * **It only looks at mathematics.** Prose compiles like everything else — into a
 * product of single-letter variables — so running repair over a whole document
 * meant the panel offered to "fix" ordinary sentences, turning `line` into
 * `nine` and `real` into `reals`. Suggesting corruption of someone's prose is
 * the worst thing this layer can do, so it now works one mathematics block at a
 * time and never sees a paragraph.
 *
 * **It only runs when the compiler failed.** Never on a partial parse
 * mid-keystroke, which is what every line looks like while it is being typed.
 *
 * **It aborts on the next keystroke.** An in-flight request for text the user
 * has already replaced is worse than no request: it answers a question nobody is
 * asking any more.
 *
 * **It never blocks anything.** The rendered mathematics and the LaTeX are
 * already on screen before this hook does anything at all.
 */
export function useSuggestions(blocks: readonly Block[]): SuggestionState {
  const [state, setState] = useState<StoredState>(EMPTY);
  const service = useRef<RepairService>(null);
  service.current ??= new RepairService();

  const remember = useCallback(
    (before: string, after: string, origin: 'edit' | 'accepted-suggestion') => {
      if (before.trim().length === 0 || before === after) return;
      recordCorrection({ before, after, at: Date.now(), origin });
      service.current?.refreshCorpus();
    },
    [],
  );

  const target = useMemo(() => firstRepairTarget(blocks), [blocks]);

  // Ask the proxy once whether model suggestions exist. Without it the offline
  // provider does everything and the UI never mentions a model.
  useEffect(() => {
    let cancelled = false;
    void service.current?.probe().then((available) => {
      if (!cancelled) setState((previous) => ({ ...previous, modelAvailable: available }));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (target === undefined || target.source.trim().length === 0) {
      setState((previous) =>
        previous.suggestions.length === 0 && !previous.pending
          ? previous
          : { ...previous, suggestions: [], pending: false },
      );
      return;
    }

    const controller = new AbortController();

    // A spinner only for a hard failure. An incomplete expression is worth
    // helping with after typing stops, but showing "thinking…" on every
    // keystroke of every half-typed line is how a panel earns being ignored.
    if (target.hardFailure) setState((previous) => ({ ...previous, pending: true }));

    const timer = setTimeout(() => {
      void service.current
        ?.repair(
          {
            source: target.source,
            diagnostics: target.diagnostics,
            unknownWords: target.unknownWords,
          },
          controller.signal,
        )
        .then((suggestions) => {
          if (controller.signal.aborted) return;
          setState((previous) => ({ ...previous, suggestions, pending: false }));
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setState((previous) => ({ ...previous, suggestions: [], pending: false }));
          }
        });
    }, REPAIR_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [target]);

  return { ...state, line: target?.line, remember };
}
