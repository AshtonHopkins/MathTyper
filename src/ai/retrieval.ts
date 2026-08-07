import type { AiProvider, RepairRequest, Suggestion } from './types.ts';
import { hitToSuggestion, loadCorpus, retrieve } from './corpus.ts';
import type { CorrectionPair } from './corpus.ts';

/**
 * Rung three of the ladder: has this been fixed before?
 *
 * Sits between edit distance and any model, and it is placed there on evidence.
 * The measured baseline shows the offline matcher repairing 85% of typos and
 * effectively nothing else — reordering and phrasing score zero, and must,
 * because edit distance cannot move a word. Those failures are not random: they
 * are systematic phrasings a person repeats. `the integral of X from A to B` is
 * one shape covering many instances.
 *
 * So a store of what this user actually corrected is exact where the matcher is
 * structurally blind, costs microseconds, needs no training, and improves with
 * use. Whatever a model eventually adds, it should be asked only for what this
 * rung could not answer.
 */
export class RetrievalProvider implements AiProvider {
  readonly id = 'retrieval';
  readonly label = 'Your past corrections';

  private corpus: CorrectionPair[];

  constructor(corpus?: readonly CorrectionPair[]) {
    this.corpus = corpus === undefined ? loadCorpus() : [...corpus];
  }

  /** Useless with nothing recorded, which is exactly how it starts. */
  get available(): boolean {
    return this.corpus.length > 0;
  }

  /** Called after a correction is recorded so the next repair sees it. */
  refresh(corpus?: readonly CorrectionPair[]): void {
    this.corpus = corpus === undefined ? loadCorpus() : [...corpus];
  }

  repair(request: RepairRequest, _signal: AbortSignal): Promise<Suggestion[]> {
    const hits = retrieve(request.source, this.corpus);
    return Promise.resolve(
      hits
        // An exact echo of what was typed is not a repair.
        .filter((hit) => hit.pair.after !== request.source)
        .map(hitToSuggestion),
    );
  }
}
