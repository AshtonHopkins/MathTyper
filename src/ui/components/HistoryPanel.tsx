import type { HistoryEntry } from '../storage.ts';

interface HistoryPanelProps {
  readonly entries: readonly HistoryEntry[];
  onPick(source: string): void;
}

/**
 * Expressions finished earlier in this browser.
 *
 * Only complete parses are recorded, and only after the user has stopped
 * typing — history should hold results, not the keystrokes that led to them.
 * Clicking one loads it back into the editor as ordinary text, so it can be
 * edited rather than merely re-read.
 */
export function HistoryPanel({ entries, onPick }: HistoryPanelProps): React.JSX.Element | null {
  if (entries.length === 0) return null;

  return (
    <>
      <h2 className="mt-label">
        Recent
        <span className="mt-label-count">{entries.length}</span>
      </h2>
      <ul className="mt-list mt-history">
        {entries.slice(0, 8).map((entry) => (
          <li key={`${entry.at}-${entry.source}`}>
            <button type="button" className="mt-history-item" onClick={() => onPick(entry.source)}>
              {entry.source}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
