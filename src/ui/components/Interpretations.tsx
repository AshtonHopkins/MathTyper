import { useMemo } from 'react';
import type { AmbiguityRecord } from '../../core/ambiguity/types.ts';
import { compileWithChoice } from '../../core/pipeline/compile.ts';
import { renderMath } from '../../render/katex.ts';

interface InterpretationsProps {
  readonly records: readonly AmbiguityRecord[];
  readonly source: string;
  readonly resolutions: ReadonlyMap<string, string>;
  onResolve(signature: string, choiceId: string): void;
}

/**
 * The ambiguity chooser — the product's promise that it never silently guesses.
 *
 * Two decisions shape this panel:
 *
 * **It is a panel, not a modal.** The compiler has already produced output
 * using a documented default, so nothing is blocked; the user can keep typing
 * and never look here. Interrupting a keystroke to ask a grammar question would
 * be worse than the guess.
 *
 * **Each option previews as real mathematics.** Deciding between "sin(x²)" and
 * "(sin x)²" from prose is work; deciding by looking at both is not. The
 * previews come from re-running the compiler with each choice pinned, which is
 * cheaper than the click that asked for them and needs no parse forest.
 */
export function Interpretations({
  records,
  source,
  resolutions,
  onResolve,
}: InterpretationsProps): React.JSX.Element | null {
  if (records.length === 0) return null;

  return (
    <>
      <h2 className="mt-label">
        Interpretations
        <span className="mt-label-count">{records.length}</span>
      </h2>
      <ul className="mt-list">
        {records.map((record) => (
          <li key={record.signature}>
            <AmbiguityCard
              record={record}
              source={source}
              resolutions={resolutions}
              onResolve={onResolve}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function AmbiguityCard({
  record,
  source,
  resolutions,
  onResolve,
}: {
  record: AmbiguityRecord;
  source: string;
  resolutions: ReadonlyMap<string, string>;
  onResolve(signature: string, choiceId: string): void;
}): React.JSX.Element {
  const previews = useMemo(
    () =>
      record.choices.map((choice) => {
        const compiled = compileWithChoice(source, record.signature, choice.id, { resolutions });
        return { choice, html: renderMath(compiled.latex, false).html };
      }),
    [record, source, resolutions],
  );

  const excerpt = source.slice(record.span.start, record.span.end).trim();

  return (
    <div className="mt-amb">
      <p className="mt-amb-question">
        {record.question} <span className="mt-amb-source">{excerpt}</span>
      </p>
      <div className="mt-amb-choices">
        {previews.map(({ choice, html }) => {
          const selected = record.selected === choice.id;
          return (
            <button
              key={choice.id}
              type="button"
              className="mt-choice"
              aria-pressed={selected}
              title={choice.description}
              onClick={() => onResolve(record.signature, choice.id)}
            >
              <span className="mt-choice-mark" aria-hidden="true">
                {selected ? '●' : '○'}
              </span>
              <span
                className="mt-choice-preview"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
