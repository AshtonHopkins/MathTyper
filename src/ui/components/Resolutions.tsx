import { useMemo, useState } from 'react';

interface ResolutionsProps {
  readonly resolutions: ReadonlyMap<string, string>;
  onForget(signature: string): void;
  onForgetAll(): void;
}

/**
 * Every reading the user has pinned, and a way to take it back.
 *
 * Recorded choices were previously write-only: a signature went into storage and
 * the only way out was clearing site data. That was already a documented gap,
 * and document mode made it urgent — the ¶ / ∑ toggle on each block is one click
 * away, so a mis-click silently teaches the app that a pattern is prose, and it
 * stays taught.
 *
 * The panel is collapsed by default because it is for repair rather than for
 * routine use, and it stays out of sight entirely until there is something in
 * it. Decisions are grouped by kind so `block-mode` entries — the numerous ones —
 * do not bury a rarer choice about how `sin x squared` reads.
 */
export function Resolutions({
  resolutions,
  onForget,
  onForgetAll,
}: ResolutionsProps): React.JSX.Element | null {
  const [open, setOpen] = useState(false);

  const entries = useMemo(
    () =>
      [...resolutions.entries()]
        .map(([signature, choice]) => ({ signature, choice, ...describe(signature) }))
        .sort((a, b) => a.kind.localeCompare(b.kind) || a.pattern.localeCompare(b.pattern)),
    [resolutions],
  );

  if (entries.length === 0) return null;

  return (
    <section className="mt-resolutions">
      <h2 className="mt-label">
        <button
          type="button"
          className="mt-disclosure"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <span className={`mt-disclosure-caret${open ? ' is-open' : ''}`} aria-hidden="true">
            ▸
          </span>
          Your choices
          <span className="mt-label-count">{entries.length}</span>
        </button>
      </h2>

      {open && (
        <div className="mt-resolution-list">
          {entries.map((entry) => (
            <div className="mt-resolution" key={entry.signature}>
              <div className="mt-resolution-text">
                <code className="mt-resolution-pattern">{entry.pattern}</code>
                <span className="mt-resolution-choice">
                  {LABELS[entry.kind] ?? entry.kind} → <strong>{entry.choice}</strong>
                </span>
              </div>
              <button
                type="button"
                className="mt-btn mt-btn--ghost mt-btn--small"
                onClick={() => onForget(entry.signature)}
                aria-label={`Forget the choice for ${entry.pattern}`}
              >
                Forget
              </button>
            </div>
          ))}

          <button type="button" className="mt-btn mt-btn--small" onClick={onForgetAll}>
            Forget all {entries.length}
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * Signatures are `kind:normalised text`, with variables already replaced by `_`.
 * Splitting on the first colon only, because the text can contain one.
 */
function describe(signature: string): { kind: string; pattern: string } {
  const colon = signature.indexOf(':');
  if (colon < 0) return { kind: 'unknown', pattern: signature };
  return { kind: signature.slice(0, colon), pattern: signature.slice(colon + 1) };
}

/**
 * Keyed loosely rather than by `AmbiguityKind`: a signature read back from
 * storage was written by whichever version of the app the user last ran, so its
 * kind may no longer be one we know. Falling back to the raw kind is better than
 * hiding an entry the user cannot otherwise revoke.
 */
const LABELS: Readonly<Record<string, string>> = {
  'function-postfix': 'exponent on a function',
  'function-juxtaposition': 'function argument extent',
  'division-juxtaposition': 'what the division covers',
  'bigop-extent': 'how far the operator reaches',
  'root-extent': 'how far the root reaches',
  'power-chain': 'stacked exponents',
  'differential-binding': 'which differential',
  'block-mode': 'read this line as',
};
