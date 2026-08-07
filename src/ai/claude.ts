import type { AiProvider, RepairRequest, Suggestion } from './types.ts';
import { MIN_CONFIDENCE } from './types.ts';

/**
 * Optional model-backed repair, reached through the local proxy.
 *
 * The browser never sees an API key. It calls `/api/ai/repair` on our own
 * origin; `tools/proxy/server.mjs` holds the key server-side and talks to
 * Anthropic. That is the only arrangement in which "bring your own key" is
 * honest — a key shipped in a bundle is a published key.
 *
 * The contract is deliberately narrow: the model returns **rewritten natural
 * language**, which is then compiled like anything the user typed. It cannot
 * return LaTeX, so it cannot bypass the parser, and every suggestion is
 * verifiable by reading the input it proposes rather than trusting its output.
 */

const ENDPOINT = '/api/ai/repair';
const TIMEOUT_MS = 8000;

interface ProxySuggestion {
  readonly replacement?: unknown;
  readonly label?: unknown;
  readonly rationale?: unknown;
  readonly confidence?: unknown;
}

export class ClaudeProvider implements AiProvider {
  readonly id = 'claude';
  readonly label = 'Claude';
  /**
   * Availability is decided by the proxy, not guessed here. The editor probes
   * once at startup; until it answers, the offline provider does the work.
   */
  available = false;

  async probe(): Promise<boolean> {
    try {
      const response = await fetch(`${ENDPOINT.replace('/repair', '')}/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(1500),
      });
      this.available = response.ok;
    } catch {
      this.available = false;
    }
    return this.available;
  }

  async repair(request: RepairRequest, signal: AbortSignal): Promise<Suggestion[]> {
    if (!this.available) return [];

    // Two independent reasons to stop: the caller aborted (the user typed
    // again), or the proxy is slow. Either should free the request.
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const composite = anySignal([signal, timeout]);

    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          source: request.source,
          diagnostics: request.diagnostics.map((d) => ({
            code: d.code,
            message: d.message,
            severity: d.severity,
          })),
          unknownWords: request.unknownWords,
        }),
        signal: composite,
      });

      if (!response.ok) return [];
      const payload: unknown = await response.json();
      return parseSuggestions(payload, request.source);
    } catch {
      // A failed suggestion request is not an error the user needs to see —
      // the deterministic output is already on screen and unaffected.
      return [];
    }
  }
}

function parseSuggestions(payload: unknown, source: string): Suggestion[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const list = (payload as { suggestions?: unknown }).suggestions;
  if (!Array.isArray(list)) return [];

  const out: Suggestion[] = [];
  for (const [index, raw] of list.entries()) {
    if (typeof raw !== 'object' || raw === null) continue;
    const item = raw as ProxySuggestion;
    const replacement = typeof item.replacement === 'string' ? item.replacement.trim() : '';

    // Reject anything that is not a usable rewrite. In particular a reply
    // containing a backslash is refused outright: the model was asked for
    // natural language, and LaTeX coming back means the contract was not
    // honoured — accepting it anyway would let the model route around the
    // compiler.
    if (replacement.length === 0 || replacement === source.trim()) continue;
    if (replacement.includes('\\')) continue;

    out.push({
      id: `claude-${index}`,
      replacement,
      label: typeof item.label === 'string' && item.label.length > 0 ? item.label : replacement,
      rationale:
        typeof item.rationale === 'string' ? item.rationale : 'Suggested rewrite.',
      confidence:
        typeof item.confidence === 'number' && item.confidence >= 0 && item.confidence <= 1
          ? item.confidence
          : 0.6,
      origin: 'model',
    });
  }

  return out.filter((s) => s.confidence >= MIN_CONFIDENCE).slice(0, 4);
}

/** `AbortSignal.any` with a fallback for browsers that lack it. */
function anySignal(signals: AbortSignal[]): AbortSignal {
  if ('any' in AbortSignal && typeof AbortSignal.any === 'function') {
    return AbortSignal.any(signals);
  }
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }
  return controller.signal;
}
