import type { Node } from '../ast/nodes.ts';
import { isPartial } from '../ast/visitor.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { sortDiagnostics } from '../diagnostics.ts';
import type { AmbiguityRecord, ResolutionMap } from '../ambiguity/types.ts';
import { parse } from '../parser/parser.ts';
import { validate } from '../validator/validate.ts';
import { checkVocabulary } from '../validator/lexical.ts';
import { toLatex } from '../latex/emit.ts';
import type { Token } from '../tokenizer/tokens.ts';

export interface CompileResult {
  readonly source: string;
  readonly ast: Node;
  readonly latex: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly ambiguities: readonly AmbiguityRecord[];
  readonly tokens: readonly Token[];
  /** True when the tree contains a hole or an unparseable region. */
  readonly partial: boolean;
  /** Wall-clock milliseconds for this compile, for the latency budget. */
  readonly elapsedMs: number;
}

export interface CompileOptions {
  readonly resolutions?: ResolutionMap;
}

/**
 * The whole compiler, end to end: text in, LaTeX out.
 *
 * Total by construction — every stage below is total, so this is too. There is
 * no input for which the editor fails to produce something renderable, which is
 * what lets the preview update on every keystroke without a try/catch around it.
 */
export function compile(source: string, options: CompileOptions = {}): CompileResult {
  const started = now();

  const { ast, diagnostics: parseDiagnostics, ambiguities, tokens } = parse(source, {
    ...(options.resolutions ? { resolutions: options.resolutions } : {}),
  });
  const semanticDiagnostics = validate(ast);
  const lexicalDiagnostics = checkVocabulary(tokens);
  const latex = toLatex(ast);

  return {
    source,
    ast,
    latex,
    diagnostics: sortDiagnostics([
      ...parseDiagnostics,
      ...semanticDiagnostics,
      ...lexicalDiagnostics,
    ]),
    ambiguities,
    tokens,
    partial: isPartial(ast),
    elapsedMs: now() - started,
  };
}

/**
 * Compiles the same source under a forced choice at one ambiguity site.
 *
 * This is how the chooser previews alternatives: rather than maintaining a
 * parse forest, it simply re-runs the compiler with that signature pinned. A
 * compile is well under a millisecond, so producing a live preview per option
 * costs less than the click that requested it.
 */
export function compileWithChoice(
  source: string,
  signature: string,
  choiceId: string,
  options: CompileOptions = {},
): CompileResult {
  const resolutions = new Map(options.resolutions ?? []);
  resolutions.set(signature, choiceId);
  return compile(source, { resolutions });
}

const now = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
