/**
 * Browser persistence.
 *
 * Every read is defensive: `localStorage` throws in private-mode Safari, can be
 * disabled by policy, and may hold data written by an older version of the app.
 * None of those should stop the editor from opening, so each accessor falls
 * back to a sane default rather than propagating.
 */

const KEY_RESOLUTIONS = 'mathtyper.resolutions';
const KEY_DOCUMENT = 'mathtyper.document';
const KEY_HISTORY = 'mathtyper.history';
const KEY_THEME = 'mathtyper.theme';

export type Theme = 'light' | 'dark';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage full or blocked. The session still works; it just will not be
    // remembered, which is strictly better than failing the edit.
  }
}

// ---------------------------------------------------------------------------
// Ambiguity resolutions
// ---------------------------------------------------------------------------

/**
 * The user's recorded readings, keyed by pattern signature.
 *
 * Signatures rather than positions is what makes this worth persisting: a
 * choice about "sin x squared" applies to the same phrasing tomorrow, in a
 * different document, at a different offset.
 */
export function loadResolutions(): Map<string, string> {
  const raw = read(KEY_RESOLUTIONS);
  if (!raw) return new Map();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Map();
    const out = new Map<string, string>();
    for (const entry of parsed) {
      if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string') {
        out.set(entry[0], entry[1]);
      }
    }
    return out;
  } catch {
    return new Map();
  }
}

export function saveResolutions(resolutions: ReadonlyMap<string, string>): void {
  write(KEY_RESOLUTIONS, JSON.stringify([...resolutions]));
}

// ---------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------

export const loadDocument = (): string | null => read(KEY_DOCUMENT);

export const saveDocument = (source: string): void => write(KEY_DOCUMENT, source);

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export interface HistoryEntry {
  readonly source: string;
  readonly latex: string;
  readonly at: number;
}

const HISTORY_LIMIT = 50;

export function loadHistory(): HistoryEntry[] {
  const raw = read(KEY_HISTORY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is HistoryEntry =>
        typeof e === 'object' && e !== null &&
        typeof (e as HistoryEntry).source === 'string' &&
        typeof (e as HistoryEntry).latex === 'string',
    );
  } catch {
    return [];
  }
}

/**
 * Records a completed expression.
 *
 * De-duplicates against the most recent entry so that typing one expression
 * does not fill the list with every prefix of it — history is for expressions
 * the user finished, not for keystrokes.
 */
export function pushHistory(entry: HistoryEntry): HistoryEntry[] {
  const existing = loadHistory().filter((e) => e.source !== entry.source);
  const next = [entry, ...existing].slice(0, HISTORY_LIMIT);
  write(KEY_HISTORY, JSON.stringify(next));
  return next;
}

export function clearHistory(): void {
  write(KEY_HISTORY, '[]');
}

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

export function loadTheme(): Theme {
  const stored = read(KEY_THEME);
  if (stored === 'light' || stored === 'dark') return stored;
  try {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function saveTheme(theme: Theme): void {
  write(KEY_THEME, theme);
  document.documentElement.dataset['theme'] = theme;
}
