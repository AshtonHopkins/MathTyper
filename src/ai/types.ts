import type { Diagnostic } from '../core/diagnostics.ts';
import type { Span } from '../core/ast/span.ts';

/**
 * The AI boundary.
 *
 * Three rules define this layer, and each one is a deliberate constraint rather
 * than a limitation:
 *
 * **AI never produces LaTeX.** A suggestion is *rewritten natural language*
 * that goes back through the same compiler as anything the user types. If a
 * model could emit LaTeX directly, the compiler would stop being the source of
 * truth and the output would stop being explainable — the whole premise of the
 * product. The parser stays authoritative; the model only ever proposes new
 * input for it.
 *
 * **AI is never in the render path.** It is consulted only after the
 * deterministic pipeline has already produced output and failed to understand
 * something. The preview is already on screen before a request is even made.
 *
 * **AI never applies itself.** Suggestions are offered; the user accepts them.
 * An editor that silently rewrites what you typed is not trustworthy, however
 * good its guesses are.
 */

export interface RepairRequest {
  /** The line that failed to parse, exactly as typed. */
  readonly source: string;
  readonly diagnostics: readonly Diagnostic[];
  /** Words the tokenizer could not place, for a targeted repair. */
  readonly unknownWords: readonly string[];
}

export interface Suggestion {
  readonly id: string;
  /**
   * Replacement text in MathTyper's input language — never LaTeX.
   * It is compiled like anything else, so an accepted suggestion cannot smuggle
   * output past the parser.
   */
  readonly replacement: string;
  /** Short label for the button, e.g. `"integral" → "integral"`. */
  readonly label: string;
  /** One line on why this is being offered. */
  readonly rationale: string;
  /** The region being replaced; absent means the whole line. */
  readonly span?: Span;
  /** 0–1. Below `MIN_CONFIDENCE` the suggestion is not shown. */
  readonly confidence: number;
  readonly origin: 'heuristic' | 'model';
}

export interface AiProvider {
  readonly id: string;
  readonly label: string;
  /** True when the provider can do anything useful in this environment. */
  readonly available: boolean;
  /**
   * Proposes repairs. Must honour `signal` — the editor aborts on the next
   * keystroke, and a provider that ignores that will deliver answers about text
   * the user has already moved on from.
   */
  repair(request: RepairRequest, signal: AbortSignal): Promise<Suggestion[]>;
}

/** Suggestions below this are noise and are discarded before display. */
export const MIN_CONFIDENCE = 0.4;

/** How long to wait after typing stops before asking for help. */
export const REPAIR_DEBOUNCE_MS = 600;
