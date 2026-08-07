import type { Suggestion } from '../../ai/index.ts';

interface SuggestionsProps {
  readonly suggestions: readonly Suggestion[];
  readonly pending: boolean;
  onApply(replacement: string): void;
}

/**
 * Proposed repairs for input the compiler could not read.
 *
 * Every suggestion is *rewritten input*, not output — accepting one replaces
 * the text in the editor and it compiles like anything else. Nothing here can
 * put LaTeX on screen that the parser did not produce, which is what keeps the
 * result explainable no matter where the suggestion came from.
 *
 * Each is labelled with its origin. "Offline" means nearest-match against the
 * language's own vocabulary and is verifiable by inspection; "Claude" means a
 * model proposed it. Telling the two apart is the difference between a
 * suggestion the user can check and one they have to trust.
 */
export function Suggestions({
  suggestions,
  pending,
  onApply,
}: SuggestionsProps): React.JSX.Element | null {
  if (suggestions.length === 0 && !pending) return null;

  return (
    <>
      <h2 className="mt-label">
        Did you mean
        {pending && <span className="mt-label-count">thinking…</span>}
      </h2>
      <ul className="mt-list">
        {suggestions.map((suggestion) => (
          <li key={suggestion.id}>
            <button
              type="button"
              className="mt-suggestion"
              onClick={() => onApply(suggestion.replacement)}
              title={suggestion.rationale}
            >
              <span className="mt-suggestion-label">{suggestion.label}</span>
              <span className="mt-suggestion-text">{suggestion.replacement}</span>
              <span className="mt-suggestion-origin">
                {suggestion.origin === 'model' ? 'Claude' : 'offline'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
