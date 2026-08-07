import type { Diagnostic } from '../diagnostics.ts';
import type { AmbiguityRecord, ResolutionMap } from '../ambiguity/types.ts';
import type { Token } from '../tokenizer/tokens.ts';
import type { CompileResult } from './compile.ts';
import { compile } from './compile.ts';
import type { Block } from '../document/blocks.ts';
import { toBlocks } from '../document/blocks.ts';

/**
 * Multi-line documents, compiled incrementally.
 *
 * Each line is an independent expression, so editing one line can only change
 * that line's output. The compiler memoises per line by content, which makes a
 * keystroke cost one line's compile no matter how long the document is —
 * O(1) in document length rather than O(n).
 *
 * Worth being honest about the scale of the win: a single compile is ~9 µs
 * (see docs/PERFORMANCE.md), so a 100-line document would recompile fully in
 * under a millisecond even without this. The cache is not what makes the editor
 * fast; it is what keeps it fast as documents grow past what anyone has
 * currently tried.
 */

export interface CompiledLine {
  readonly index: number;
  readonly source: string;
  /** Absolute offset of this line's first character in the document. */
  readonly offset: number;
  /** Compile result, with spans relative to the line. */
  readonly result: CompileResult;
  readonly fromCache: boolean;
}

export interface DocumentResult {
  readonly source: string;
  readonly lines: readonly CompiledLine[];
  /**
   * The document as headings, mathematics and prose.
   *
   * A view over `lines`, not a replacement: the line stays the unit of
   * compilation and caching, so grouping is free and a keystroke still costs one
   * compile no matter how long the document grows.
   */
  readonly blocks: readonly Block[];
  /** Each mathematics line's LaTeX, in order. */
  readonly latexLines: readonly string[];
  /** All diagnostics, with spans mapped into document coordinates. */
  readonly diagnostics: readonly Diagnostic[];
  readonly ambiguities: readonly AmbiguityRecord[];
  readonly tokens: readonly Token[];
  readonly partial: boolean;
  readonly elapsedMs: number;
  readonly cacheHits: number;
  readonly cacheMisses: number;
}

/** Generous enough for any real document; bounded so it cannot grow forever. */
const CACHE_LIMIT = 500;

const NO_RESOLUTIONS: ResolutionMap = new Map();

export class DocumentCompiler {
  private cache = new Map<string, CompileResult>();
  private lastResolutions: Map<string, string> = new Map();

  compile(source: string, resolutions: ResolutionMap = NO_RESOLUTIONS): DocumentResult {
    const started = now();

    // A changed resolution can change any line's reading, so the whole cache is
    // dropped. This happens on a click, not on a keystroke, so the cost is
    // invisible — and correctness here is worth more than a partial
    // invalidation scheme that could serve a stale interpretation.
    //
    // Compared by *content*, not identity. Identity would be faster, but it
    // makes the cache silently useless for any caller that rebuilds an equal
    // map each call — which is exactly what a default `new Map()` argument
    // does. Resolution maps hold a handful of entries, so the comparison is
    // free and the behaviour stops depending on how the caller happens to
    // manage object identity.
    if (!this.sameResolutions(resolutions)) {
      this.cache.clear();
      this.lastResolutions = new Map(resolutions);
    }

    const rawLines = source.split('\n');
    const lines: CompiledLine[] = [];
    const diagnostics: Diagnostic[] = [];
    const ambiguities: AmbiguityRecord[] = [];
    const tokens: Token[] = [];
    const latexLines: string[] = [];

    let offset = 0;
    let cacheHits = 0;
    let cacheMisses = 0;
    let partial = false;

    for (let index = 0; index < rawLines.length; index++) {
      const text = rawLines[index] ?? '';

      let result = this.cache.get(text);
      const fromCache = result !== undefined;
      if (result === undefined) {
        result = compile(text, { resolutions });
        this.remember(text, result);
        cacheMisses++;
      } else {
        cacheHits++;
      }

      lines.push({ index, source: text, offset, result, fromCache });
      offset += text.length + 1; // +1 for the newline
    }

    const blocks = toBlocks(
      lines.map((l) => ({ line: l.index, source: l.source, offset: l.offset, result: l.result })),
      resolutions,
    );

    // Only mathematics contributes LaTeX and partiality. A prose line compiles
    // like everything else — into a product of single-letter variables — so
    // counting it here would fill the output with nonsense and mark a finished
    // document as half-typed.
    for (const block of blocks) {
      if (block.kind !== 'Math') continue;
      latexLines.push(block.result.latex);
      if (block.result.partial) partial = true;
    }

    // Spans arrive relative to the line; the editor needs them relative to the
    // document, so every one is shifted by its line's start offset. Prose is
    // skipped: its diagnostics are all artefacts of reading English as algebra,
    // and underlining every word of a sentence would be worse than useless.
    for (const line of lines) {
      const isProse = blocks[line.index]?.kind !== 'Math';
      if (isProse) continue;
      for (const d of line.result.diagnostics) diagnostics.push(shiftDiagnostic(d, line.offset));
      for (const a of line.result.ambiguities) ambiguities.push(shiftAmbiguity(a, line.offset));
      for (const t of line.result.tokens) {
        if (t.type !== 'eof') tokens.push(shiftToken(t, line.offset));
      }
    }

    return {
      source,
      lines,
      blocks,
      latexLines,
      diagnostics,
      ambiguities,
      tokens,
      partial,
      elapsedMs: now() - started,
      cacheHits,
      cacheMisses,
    };
  }

  private sameResolutions(next: ResolutionMap): boolean {
    const previous = this.lastResolutions;
    if (previous.size !== next.size) return false;
    for (const [key, value] of next) {
      if (previous.get(key) !== value) return false;
    }
    return true;
  }

  private remember(text: string, result: CompileResult): void {
    if (this.cache.size >= CACHE_LIMIT) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    this.cache.set(text, result);
  }

  clear(): void {
    this.cache.clear();
    this.lastResolutions = new Map();
  }

  get size(): number {
    return this.cache.size;
  }
}

const shiftDiagnostic = (d: Diagnostic, by: number): Diagnostic =>
  by === 0
    ? d
    : {
        ...d,
        span: { start: d.span.start + by, end: d.span.end + by },
        ...(d.fix
          ? { fix: { ...d.fix, span: { start: d.fix.span.start + by, end: d.fix.span.end + by } } }
          : {}),
      };

const shiftAmbiguity = (a: AmbiguityRecord, by: number): AmbiguityRecord =>
  by === 0 ? a : { ...a, span: { start: a.span.start + by, end: a.span.end + by } };

const shiftToken = (t: Token, by: number): Token =>
  by === 0 ? t : { ...t, span: { start: t.span.start + by, end: t.span.end + by } };

const now = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
