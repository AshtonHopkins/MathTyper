/**
 * A half-open source range `[start, end)` measured in UTF-16 code units, i.e.
 * JavaScript string indices, so a span can be handed straight to
 * `String.prototype.slice` or a CodeMirror decoration without conversion.
 *
 * Every token and every AST node carries one. Spans are the backbone of the
 * whole editor experience: error underlines, ambiguity chips, hover targets and
 * AST→source mapping all resolve through them. A node without an accurate span
 * is a bug even when its LaTeX output is correct.
 */
export interface Span {
  readonly start: number;
  readonly end: number;
}

export const span = (start: number, end: number): Span => ({ start, end });

/** The empty span at `offset`. Used for synthesised nodes during recovery. */
export const emptySpan = (offset: number): Span => ({ start: offset, end: offset });

/** Smallest span covering both inputs. */
export function joinSpan(a: Span, b: Span): Span {
  return { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) };
}

/** Smallest span covering every input; `fallback` is used when the list is empty. */
export function coverSpan(spans: readonly Span[], fallback: Span): Span {
  if (spans.length === 0) return fallback;
  let start = Infinity;
  let end = -Infinity;
  for (const s of spans) {
    if (s.start < start) start = s.start;
    if (s.end > end) end = s.end;
  }
  return { start, end };
}

export const spanLength = (s: Span): number => s.end - s.start;

export const isEmptySpan = (s: Span): boolean => s.end <= s.start;

/** True when `offset` falls inside `s`, treating the range as half-open. */
export const spanContains = (s: Span, offset: number): boolean =>
  offset >= s.start && offset < s.end;

/** True when `offset` touches `s`, including its closing edge (caret-friendly). */
export const spanTouches = (s: Span, offset: number): boolean =>
  offset >= s.start && offset <= s.end;

export const spansEqual = (a: Span, b: Span): boolean =>
  a.start === b.start && a.end === b.end;

export const sliceSpan = (source: string, s: Span): string => source.slice(s.start, s.end);
