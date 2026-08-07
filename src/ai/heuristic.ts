import type { AiProvider, RepairRequest, Suggestion } from './types.ts';
import { MIN_CONFIDENCE } from './types.ts';
import { nearestWords } from './lexicon-match.ts';

/**
 * The default provider: offline, instant, no configuration, no network.
 *
 * Most "the compiler didn't understand me" moments are not deep language
 * problems — they are a typo, or a phrasing the lexicon spells slightly
 * differently. Nearest-match against the language's own vocabulary fixes those
 * in microseconds, with no API key and no round trip.
 *
 * That matters beyond convenience: it means the AI layer is never load-bearing.
 * A user who never configures a model still gets repair suggestions, so the
 * model is an upgrade rather than a dependency.
 */

export class HeuristicProvider implements AiProvider {
  readonly id = 'heuristic';
  readonly label = 'Offline suggestions';
  readonly available = true;

  repair(request: RepairRequest, _signal: AbortSignal): Promise<Suggestion[]> {
    const suggestions: Suggestion[] = [];
    const seen = new Set<string>();

    for (const word of request.unknownWords) {
      const lower = word.toLowerCase();
      for (const match of nearestWords(lower, 2)) {
        const replacement = request.source.replace(
          new RegExp(`\\b${escapeRegExp(word)}\\b`, 'i'),
          match.word,
        );
        if (replacement === request.source || seen.has(replacement)) continue;
        seen.add(replacement);

        suggestions.push({
          id: `heuristic-${lower}-${match.word}`,
          replacement,
          label: `“${word}” → “${match.word}”`,
          rationale: `“${match.word}” is in the language and is ${match.distance} character${match.distance === 1 ? '' : 's'} away.`,
          confidence: Math.max(MIN_CONFIDENCE, 0.95 - match.distance * 0.2),
          origin: 'heuristic',
        });
      }
    }

    // Structural repairs the validator already knows how to fix — an unclosed
    // bracket carries its own replacement text, so no guessing is involved.
    for (const diagnostic of request.diagnostics) {
      if (!diagnostic.fix) continue;
      const { span, replacement: insert, label } = diagnostic.fix;
      const replacement =
        request.source.slice(0, span.start) + insert + request.source.slice(span.end);
      if (replacement === request.source || seen.has(replacement)) continue;
      seen.add(replacement);

      suggestions.push({
        id: `fix-${diagnostic.code}-${span.start}`,
        replacement,
        label,
        rationale: diagnostic.message,
        span,
        confidence: 0.9,
        origin: 'heuristic',
      });
    }

    return Promise.resolve(
      suggestions.sort((a, b) => b.confidence - a.confidence).slice(0, 4),
    );
  }
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
