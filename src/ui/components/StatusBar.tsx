import type { Diagnostic } from '../../core/diagnostics.ts';

interface StatusBarProps {
  readonly elapsedMs: number;
  readonly nodes: number;
  readonly tokens: number;
  readonly diagnostics: readonly Diagnostic[];
  readonly ambiguities: number;
  readonly partial: boolean;
  readonly cacheHits: number;
  readonly lines: number;
}

/**
 * Real measurements, not reassurance.
 *
 * Sub-30ms response is an explicit requirement of this product, so the tool
 * publishes its own compile time and invites the user to hold it to it. Node
 * and token counts are there for the same reason: they make it obvious that
 * something structural is happening, not a language model guessing.
 */
export function StatusBar({
  elapsedMs,
  nodes,
  tokens,
  diagnostics,
  ambiguities,
  partial,
  cacheHits,
  lines,
}: StatusBarProps): React.JSX.Element {
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = diagnostics.filter((d) => d.severity === 'warning').length;

  const state =
    errors > 0 ? { label: 'not understood', cls: 'mt-status-err' }
    : partial ? { label: 'incomplete', cls: 'mt-status-warn' }
    : { label: 'parsed', cls: 'mt-status-ok' };

  return (
    <footer className="mt-statusbar">
      <span className={state.cls}>{state.label}</span>
      <span>{formatMs(elapsedMs)}</span>
      <span>
        {tokens} tokens · {nodes} nodes
      </span>
      {errors > 0 && <span className="mt-status-err">{plural(errors, 'error')}</span>}
      {warnings > 0 && <span className="mt-status-warn">{plural(warnings, 'warning')}</span>}
      {ambiguities > 0 && (
        <span className="mt-status-warn">{plural(ambiguities, 'interpretation')} to confirm</span>
      )}
      {/* Only meaningful once the document is long enough for incrementality
          to be doing work; on one line it would just be noise. */}
      {lines > 1 && (
        <span>
          {lines} lines · {cacheHits} cached
        </span>
      )}
      <span className="mt-status-spacer" />
      <span>deterministic · no network</span>
    </footer>
  );
}

/**
 * Sub-millisecond compiles are the normal case, so the format has to show them
 * honestly rather than rounding everything to "0 ms".
 */
function formatMs(ms: number): string {
  if (ms < 1) return `${ms.toFixed(2)} ms`;
  if (ms < 10) return `${ms.toFixed(1)} ms`;
  return `${Math.round(ms)} ms`;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
