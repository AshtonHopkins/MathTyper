import type { Diagnostic } from '../../core/diagnostics.ts';

interface IssueListProps {
  readonly diagnostics: readonly Diagnostic[];
  readonly source: string;
}

/**
 * What the compiler could not make sense of.
 *
 * Nothing is rendered when there is nothing to say — an empty "0 issues" panel
 * is a permanent reminder of a problem the user does not have, and it costs
 * screen space that the editor can use.
 */
export function IssueList({ diagnostics, source }: IssueListProps): React.JSX.Element | null {
  if (diagnostics.length === 0) return null;

  return (
    <>
      <h2 className="mt-label">
        Issues
        <span className="mt-label-count">{diagnostics.length}</span>
      </h2>
      <ul className="mt-list">
        {diagnostics.map((diagnostic, index) => {
          const excerpt = source.slice(diagnostic.span.start, diagnostic.span.end).trim();
          return (
            <li
              key={`${diagnostic.code}-${diagnostic.span.start}-${index}`}
              className={`mt-item mt-item--${diagnostic.severity}`}
            >
              <span className="mt-item-code">{diagnostic.code}</span>
              <span>
                {diagnostic.message}
                {excerpt.length > 0 && <> — “{excerpt}”</>}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
