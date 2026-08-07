import { Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { StateEffect, StateField } from '@codemirror/state';
import type { Extension, Range } from '@codemirror/state';
import type { Token, TokenType } from '../core/tokenizer/tokens.ts';
import type { Diagnostic } from '../core/diagnostics.ts';
import type { AmbiguityRecord } from '../core/ambiguity/types.ts';

/**
 * Editor decorations driven by the compiler's own output.
 *
 * Highlighting here is not a second, approximate grammar written in regexes —
 * it is the exact token stream the parser consumed. A word is coloured as a
 * keyword if and only if the parser treated it as one, so the editor cannot
 * tell the user a comforting lie about what their text means. That is the whole
 * reason the tokenizer returns spans.
 */

export interface EditorAnnotations {
  readonly tokens: readonly Token[];
  readonly diagnostics: readonly Diagnostic[];
  readonly ambiguities: readonly AmbiguityRecord[];
}

const EMPTY: EditorAnnotations = { tokens: [], diagnostics: [], ambiguities: [] };

export const setAnnotations = StateEffect.define<EditorAnnotations>();

const annotationsField = StateField.define<EditorAnnotations>({
  create: () => EMPTY,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setAnnotations)) return effect.value;
    }
    // Between compiles the old spans no longer line up with the text, so they
    // are dropped rather than left to drift onto the wrong words.
    return tr.docChanged ? EMPTY : value;
  },
});

/** Token types that read as structural vocabulary rather than as values. */
const KEYWORD_TOKENS: ReadonlySet<TokenType> = new Set<TokenType>([
  'bigop', 'integral', 'limit', 'derivative', 'partialderiv', 'differential',
  'from', 'upto', 'of', 'as', 'approaches', 'wrt', 'base',
  'fromabove', 'frombelow', 'matrix', 'vector', 'piecewise', 'if', 'otherwise',
  'setof', 'suchthat', 'given', 'probability', 'sqrt', 'nthroot', 'frac', 'over',
  'abs', 'norm', 'floor', 'ceil', 'choose', 'row',
  'forall', 'exists', 'existsunique', 'notexists',
]);

const OPERATOR_TOKENS: ReadonlySet<TokenType> = new Set<TokenType>([
  'plus', 'minus', 'times', 'cdot', 'cross', 'divide', 'mod', 'plusminus',
  'minusplus', 'power', 'subscript', 'compose', 'squared', 'cubed', 'factorial',
  'prime', 'inverse', 'transpose', 'conjugate', 'accent',
  'eq', 'ne', 'lt', 'gt', 'le', 'ge', 'approx', 'equiv', 'sim', 'cong',
  'propto', 'divides', 'perp', 'parallel', 'to', 'mapsto',
  'in', 'notin', 'subset', 'subseteq', 'supset', 'supseteq',
  'setunion', 'setintersect', 'setminus',
  'and', 'or', 'not', 'xor', 'implies', 'iff',
]);

function classFor(type: TokenType): string | null {
  if (type === 'num') return 'mt-tok-number';
  if (type === 'func') return 'mt-tok-function';
  if (type === 'greek' || type === 'constant') return 'mt-tok-symbol';
  if (type === 'rawlatex') return 'mt-tok-raw';
  if (type === 'text') return 'mt-tok-text';
  if (type === 'unknown') return 'mt-tok-unknown';
  if (KEYWORD_TOKENS.has(type)) return 'mt-tok-keyword';
  if (OPERATOR_TOKENS.has(type)) return 'mt-tok-operator';
  return null;
}

const MARKS: Readonly<Record<string, Decoration>> = {
  'mt-tok-number': Decoration.mark({ class: 'mt-tok-number' }),
  'mt-tok-function': Decoration.mark({ class: 'mt-tok-function' }),
  'mt-tok-symbol': Decoration.mark({ class: 'mt-tok-symbol' }),
  'mt-tok-keyword': Decoration.mark({ class: 'mt-tok-keyword' }),
  'mt-tok-operator': Decoration.mark({ class: 'mt-tok-operator' }),
  'mt-tok-raw': Decoration.mark({ class: 'mt-tok-raw' }),
  'mt-tok-text': Decoration.mark({ class: 'mt-tok-text' }),
  'mt-tok-unknown': Decoration.mark({ class: 'mt-tok-unknown' }),
};

const DIAGNOSTIC_MARKS = {
  error: Decoration.mark({ class: 'mt-diag-error' }),
  warning: Decoration.mark({ class: 'mt-diag-warning' }),
  info: Decoration.mark({ class: 'mt-diag-info' }),
} as const;

const AMBIGUITY_MARK = Decoration.mark({ class: 'mt-ambiguous' });

/**
 * Builds the decoration set.
 *
 * The three layers — tokens, ambiguity marks, diagnostics — overlap and
 * interleave by position, so they cannot be added through a `RangeSetBuilder`:
 * that requires every range to arrive in globally ascending order, and appending
 * one sorted layer after another violates it as soon as a diagnostic starts
 * before the last token ended. (It throws "Ranges must be added sorted by
 * `from` position", which took down the whole editor.)
 *
 * `Decoration.set(ranges, true)` accepts an unsorted array and sorts it,
 * including the `startSide` tie-breaking that keeps overlapping marks stable.
 */
function buildDecorations(state: EditorAnnotations, docLength: number): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const clamp = (n: number): number => Math.max(0, Math.min(n, docLength));

  const add = (from: number, to: number, decoration: Decoration | undefined): void => {
    const start = clamp(from);
    const end = clamp(to);
    // Zero-width spans mark a position rather than a range. They belong in the
    // issues list, where there is room to say what is missing.
    if (decoration && end > start) ranges.push(decoration.range(start, end));
  };

  for (const token of state.tokens) {
    if (token.type === 'eof') continue;
    const cls = classFor(token.type);
    if (cls) add(token.span.start, token.span.end, MARKS[cls]);
  }

  for (const record of state.ambiguities) {
    add(record.span.start, record.span.end, AMBIGUITY_MARK);
  }

  for (const diagnostic of state.diagnostics) {
    add(diagnostic.span.start, diagnostic.span.end, DIAGNOSTIC_MARKS[diagnostic.severity]);
  }

  return Decoration.set(ranges, true);
}

const decorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    if (!tr.docChanged && !tr.effects.some((e) => e.is(setAnnotations))) return value;
    const annotations = tr.state.field(annotationsField);
    return buildDecorations(annotations, tr.state.doc.length);
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const annotationExtension: Extension = [annotationsField, decorationsField];

export const readAnnotations = (view: EditorView): EditorAnnotations =>
  view.state.field(annotationsField, false) ?? EMPTY;
