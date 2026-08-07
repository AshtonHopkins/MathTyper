import { useMemo } from 'react';
import { renderMath } from '../../render/katex.ts';
import { compile } from '../../core/pipeline/compile.ts';
import type { Block, ProseBlock } from '../../core/document/blocks.ts';
import { blockSignature } from '../../core/document/blocks.ts';

interface DocumentSheetProps {
  readonly blocks: readonly Block[];
  /** Flips one line between mathematics and prose, and remembers the choice. */
  readonly onSetMode: (signature: string, mode: 'math' | 'prose') => void;
}

/**
 * The document, as it will look on paper.
 *
 * The sheet keeps its paper colouring in both themes on purpose: mathematical
 * notation was cut for dark ink on light paper, and a page that stays a page
 * makes the output feel like a document rather than another panel of the app.
 *
 * Every mathematics and prose block carries a control to overrule the
 * classifier. It is deliberately always present rather than appearing on hover
 * for low-confidence lines only: a user who disagrees needs to find the switch
 * without first guessing that the app was unsure.
 *
 * `dangerouslySetInnerHTML` is how KaTeX is designed to be used — it returns a
 * complete HTML string. The input is safe on both ends: the LaTeX comes from our
 * own emitter, and KaTeX runs with `trust: false`, which disables the commands
 * (`\href`, `\htmlClass`, `\includegraphics`) that could inject anything.
 */
export function DocumentSheet({ blocks, onSetMode }: DocumentSheetProps): React.JSX.Element {
  const visible = useMemo(() => blocks.filter((b) => b.kind !== 'Blank'), [blocks]);

  if (visible.length === 0) {
    return (
      <div className="mt-sheet">
        <p className="mt-sheet-empty">Start typing and the document appears here.</p>
      </div>
    );
  }

  return (
    <div className="mt-sheet">
      <article className="mt-doc">
        {blocks.map((block) => {
          switch (block.kind) {
            case 'Blank':
              return null;

            case 'Heading': {
              const Tag = (['h2', 'h3', 'h4'] as const)[block.level - 1] ?? 'h4';
              return (
                <Tag key={block.line} className={`mt-doc-h mt-doc-h${block.level}`}>
                  {block.text}
                </Tag>
              );
            }

            case 'Math':
              return (
                <MathBlockView
                  key={block.line}
                  latex={block.result.latex}
                  source={block.source}
                  uncertain={!block.pinned && block.classification.confidence < 0.35}
                  why={block.classification.reasons.join('; ')}
                  onSetMode={onSetMode}
                />
              );

            case 'Prose':
              return (
                <ProseBlockView
                  key={block.line}
                  block={block}
                  uncertain={!block.pinned && block.classification.confidence < 0.35}
                  onSetMode={onSetMode}
                />
              );
          }
        })}
      </article>
    </div>
  );
}

interface MathBlockViewProps {
  readonly latex: string;
  readonly source: string;
  readonly uncertain: boolean;
  readonly why: string;
  readonly onSetMode: (signature: string, mode: 'math' | 'prose') => void;
}

function MathBlockView({
  latex,
  source,
  uncertain,
  why,
  onSetMode,
}: MathBlockViewProps): React.JSX.Element {
  const rendered = useMemo(() => renderMath(latex, true), [latex]);

  return (
    <div className={`mt-doc-block mt-doc-math${uncertain ? ' is-uncertain' : ''}`}>
      {rendered.error ? (
        <p className="mt-sheet-empty">{rendered.error}</p>
      ) : (
        <div
          role="img"
          aria-label={`Rendered mathematics: ${latex}`}
          dangerouslySetInnerHTML={{ __html: rendered.html }}
        />
      )}
      <button
        type="button"
        className="mt-block-toggle"
        title={`Read as prose instead${why ? ` — currently mathematics because ${why}` : ''}`}
        aria-label="Treat this line as prose"
        onClick={() => onSetMode(blockSignature(source), 'prose')}
      >
        ¶
      </button>
    </div>
  );
}

interface ProseBlockViewProps {
  readonly block: ProseBlock;
  readonly uncertain: boolean;
  readonly onSetMode: (signature: string, mode: 'math' | 'prose') => void;
}

/**
 * Prose with its inline mathematics typeset in place.
 *
 * Built by walking the detected spans rather than by replacing text, so the
 * surrounding words are never re-scanned and a variable named `f` inside a
 * sentence cannot accidentally match somewhere else.
 */
function ProseBlockView({ block, uncertain, onSetMode }: ProseBlockViewProps): React.JSX.Element {
  const parts = useMemo(() => {
    const out: React.ReactNode[] = [];
    let cursor = 0;

    block.inline.forEach((span, index) => {
      if (span.start > cursor) out.push(block.text.slice(cursor, span.start));
      const { html, error } = renderMath(compile(span.text).latex, false);
      out.push(
        error ? (
          <span key={`m${index}`}>{span.text}</span>
        ) : (
          <span
            key={`m${index}`}
            className="mt-doc-inline"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ),
      );
      cursor = span.end;
    });

    if (cursor < block.text.length) out.push(block.text.slice(cursor));
    return out;
  }, [block.text, block.inline]);

  return (
    <div className={`mt-doc-block mt-doc-prose${uncertain ? ' is-uncertain' : ''}`}>
      <p>{parts}</p>
      <button
        type="button"
        className="mt-block-toggle"
        title={`Read as mathematics instead — currently prose because ${block.classification.reasons.join('; ')}`}
        aria-label="Treat this line as mathematics"
        onClick={() => onSetMode(blockSignature(block.source), 'math')}
      >
        ∑
      </button>
    </div>
  );
}
