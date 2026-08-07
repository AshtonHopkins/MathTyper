import { useCallback, useEffect, useRef, useState } from 'react';
import type { Diagnostic } from '../core/diagnostics.ts';
import type { Suggestion } from '../ai/index.ts';
import {
  RepairService,
  REPAIR_DEBOUNCE_MS,
  needsRepair,
  needsRepairWhenSettled,
  recordCorrection,
  unknownVocabulary,
} from '../ai/index.ts';

interface SuggestionState {
  readonly suggestions: readonly Suggestion[];
  readonly pending: boolean;
  readonly modelAvailable: boolean;
  /**
   * Records that `before` was fixed by `after`, so the next identical failure
   * can be answered from the user's own history rather than guessed at again.
   */
  remember(before: string, after: string, origin: 'edit' | 'accepted-suggestion'): void;
}

type StoredState = Omit<SuggestionState, 'remember'>;

const EMPTY: StoredState = { suggestions: [], pending: false, modelAvailable: false };

/**
 * Repair suggestions, kept strictly off the typing path.
 *
 * Three properties matter here, and all three are about staying out of the way:
 *
 * **It only runs when the compiler failed.** `needsRepair` gates on hard errors
 * and unknown vocabulary — never on a partial parse, which is what every line
 * looks like while it is being typed.
 *
 * **It aborts on the next keystroke.** An in-flight request for text the user
 * has already replaced is worse than no request: it answers a question nobody
 * is asking any more.
 *
 * **It never blocks anything.** The rendered mathematics and the LaTeX are
 * already on screen before this hook does anything at all.
 */
export function useSuggestions(
  source: string,
  diagnostics: readonly Diagnostic[],
  partial: boolean,
): SuggestionState {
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
    const unknownWords = unknownVocabulary(source);

    // Two questions, deliberately different. The loose one decides whether to
    // start the timer at all; the strict one decides whether to show a spinner.
    // An incomplete expression is worth helping with *after* typing stops, but
    // showing "thinking…" on every keystroke of every half-typed line is how a
    // panel earns being ignored.
    const worthWaitingFor = needsRepairWhenSettled(diagnostics, unknownWords, partial);
    const alreadyFailing = needsRepair(diagnostics, unknownWords);

    if (source.trim().length === 0 || !worthWaitingFor) {
      setState((previous) =>
        previous.suggestions.length === 0 && !previous.pending
          ? previous
          : { ...previous, suggestions: [], pending: false },
      );
      return;
    }

    const controller = new AbortController();
    if (alreadyFailing) setState((previous) => ({ ...previous, pending: true }));

    const timer = setTimeout(() => {
      void service.current
        ?.repair({ source, diagnostics, unknownWords }, controller.signal)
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
  }, [source, diagnostics, partial]);

  return { ...state, remember };
}
