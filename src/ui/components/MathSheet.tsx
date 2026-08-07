import { useMemo } from 'react';
import { renderMath } from '../../render/katex.ts';

interface MathSheetProps {
  /** One entry per non-empty line of the document, in order. */
  readonly latexLines: readonly string[];
}

/**
 * The rendered mathematics, on paper.
 *
 * The sheet keeps its paper colouring in both themes on purpose: mathematical
 * notation was cut for dark ink on light paper, and a page that stays a page
 * makes the output feel like a document rather than another panel of the app.
 *
 * `dangerouslySetInnerHTML` is how KaTeX is designed to be used — it returns a
 * complete HTML string. The input is safe on both ends: the LaTeX comes from
 * our own emitter, and KaTeX runs with `trust: false`, which disables the
 * commands (`\href`, `\htmlClass`, `\includegraphics`) that could inject
 * anything into the page.
 */
export function MathSheet({ latexLines }: MathSheetProps): React.JSX.Element {
  const rendered = useMemo(
    () => latexLines.map((latex) => ({ latex, ...renderMath(latex, true) })),
    [latexLines],
  );

  if (rendered.length === 0) {
    return (
      <div className="mt-sheet">
        <p className="mt-sheet-empty">Start typing and the mathematics appears here.</p>
      </div>
    );
  }

  return (
    <div className="mt-sheet">
      <div className="mt-sheet-lines">
        {rendered.map((line, index) =>
          line.error ? (
            <p className="mt-sheet-empty" key={`${index}-error`}>
              {line.error}
            </p>
          ) : (
            <div
              key={`${index}-${line.latex}`}
              role="img"
              aria-label={`Rendered mathematics: ${line.latex}`}
              dangerouslySetInnerHTML={{ __html: line.html }}
            />
          ),
        )}
      </div>
    </div>
  );
}
