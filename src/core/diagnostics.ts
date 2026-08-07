import type { Span } from './ast/span.ts';

/**
 * Everything the compiler wants to tell the user, from any stage.
 *
 * Diagnostics are *data*, never exceptions. A half-typed expression produces
 * `info`-level diagnostics on every keystroke; if those threw, the editor would
 * be unusable. Severity drives presentation only — the pipeline always returns
 * a tree and always returns LaTeX.
 */
export type Severity = 'error' | 'warning' | 'info';

/**
 * Stable machine-readable codes. Tests assert on these rather than on message
 * text, so wording can be improved without breaking the suite.
 */
export type DiagnosticCode =
  | 'unexpected-token'
  | 'unclosed-delimiter'
  | 'unmatched-delimiter'
  | 'missing-operand'
  | 'missing-bound'
  | 'missing-body'
  | 'missing-differential'
  | 'missing-variable'
  | 'empty-expression'
  | 'ragged-matrix'
  | 'empty-matrix'
  | 'unknown-word'
  | 'unknown-function'
  | 'shattered-word'
  | 'division-by-zero'
  | 'ambiguous'
  | 'deprecated-phrasing';

export interface Diagnostic {
  readonly severity: Severity;
  readonly code: DiagnosticCode;
  readonly message: string;
  readonly span: Span;
  /** Optional concrete fix the editor can apply with one click. */
  readonly fix?: DiagnosticFix;
}

export interface DiagnosticFix {
  readonly label: string;
  /** Replacement text for `span`. */
  readonly replacement: string;
  readonly span: Span;
}

export const diagnostic = (
  severity: Severity,
  code: DiagnosticCode,
  message: string,
  span: Span,
  fix?: DiagnosticFix,
): Diagnostic => (fix === undefined ? { severity, code, message, span } : { severity, code, message, span, fix });

export const hasErrors = (ds: readonly Diagnostic[]): boolean =>
  ds.some((d) => d.severity === 'error');

/** Sorted by position, then by severity, for stable display order. */
export function sortDiagnostics(ds: readonly Diagnostic[]): Diagnostic[] {
  const rank: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  return [...ds].sort(
    (a, b) => a.span.start - b.span.start || rank[a.severity] - rank[b.severity],
  );
}
