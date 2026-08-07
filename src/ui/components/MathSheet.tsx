import { useMemo } from 'react';
import { renderMath } from '../../render/katex.ts';

interface MathSheetProps {
  readonly latex: string;
  readonly empty: boolean;
}

/**
 * The rendered mathematics, on paper.
 *
 * The sheet keeps its paper colouring in both themes on purpose: mathematical
 * notation was cut for dark ink on light paper, and a page that stays a page
 * makes the output feel like a document rather than another panel of the app.
 *
 * `dangerouslySetInnerHTML` is how KaTeX is designed to be used — it returns a
 * complete HTML string. The input is safe on both ends: the LaTeX is generated
 * by our own emitter, and KaTeX runs with `trust: false`, which disables the
 * commands (`\href`, `\htmlClass`, `\includegraphics`) that could inject
 * anything into the page.
 */
export function MathSheet({ latex, empty }: MathSheetProps): React.JSX.Element {
  const rendered = useMemo(() => renderMath(latex, true), [latex]);

  if (empty) {
    return (
      <div className="mt-sheet">
        <p className="mt-sheet-empty">Start typing and the mathematics appears here.</p>
      </div>
    );
  }

  if (rendered.error) {
    return (
      <div className="mt-sheet">
        <p className="mt-sheet-empty">{rendered.error}</p>
      </div>
    );
  }

  return (
    <div className="mt-sheet" role="img" aria-label={`Rendered mathematics: ${latex}`}>
      <div dangerouslySetInnerHTML={{ __html: rendered.html }} />
    </div>
  );
}
