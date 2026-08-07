import type { Span } from '../ast/span.ts';

/**
 * Stage 1 of the pipeline: pure lexical scanning, with no knowledge of
 * mathematics. It answers only "where does one lexeme end and the next begin",
 * producing words, numbers, symbols and string literals with exact spans.
 *
 * All meaning is assigned later, by the normalizer. Keeping the split here
 * means the scanner never needs to change when the language gains vocabulary —
 * adding "integral" or "eigenvalue" touches the lexicon, not this file.
 */
export type RawKind = 'word' | 'number' | 'symbol' | 'string' | 'latex';

export interface RawToken {
  readonly kind: RawKind;
  /** Source text exactly as written. */
  readonly text: string;
  /** Lowercased text for `word`; identical to `text` otherwise. */
  readonly lower: string;
  readonly span: Span;
}

/**
 * Unicode a user can paste or type directly. Mapped to the ASCII spelling the
 * normalizer already understands, so `α ≤ ∞` and `alpha <= infinity` take the
 * same path through the rest of the compiler.
 */
const UNICODE_ALIASES: Readonly<Record<string, string>> = {
  '×': '*',
  '÷': '/',
  '·': 'cdot',
  '−': '-',
  '–': '-',
  '—': '-',
  '≤': '<=',
  '≥': '>=',
  '≠': '!=',
  '≈': 'approx',
  '≡': 'equiv',
  '≅': 'cong',
  '∼': 'sim',
  '∝': 'propto',
  '∞': 'infinity',
  '√': 'sqrt',
  '∑': 'sum',
  '∏': 'product',
  '∫': 'integral',
  '∬': 'doubleintegral',
  '∭': 'tripleintegral',
  '∮': 'contourintegral',
  '∂': 'partial',
  '∇': 'nabla',
  '∈': 'in',
  '∉': 'notin',
  '⊂': 'subset',
  '⊆': 'subseteq',
  '⊃': 'supset',
  '⊇': 'supseteq',
  '∪': 'union',
  '∩': 'intersection',
  '∅': 'emptyset',
  '∀': 'forall',
  '∃': 'exists',
  '∧': 'and',
  '∨': 'or',
  '¬': 'not',
  '→': '->',
  '↦': '|->',
  '⇒': '=>',
  '⇔': '<=>',
  '±': '+-',
  '∓': '-+',
  '⊥': 'perp',
  '∥': 'parallel',
  '∘': 'compose',
  'ℕ': 'naturals',
  'ℤ': 'integers',
  'ℚ': 'rationals',
  'ℝ': 'reals',
  'ℂ': 'complexes',
  'ℏ': 'hbar',
  'ℓ': 'ell',
  '…': 'dots',
  '⋯': 'dots',
};

/** Greek code points, mapped to their canonical English name. */
const GREEK_CHARS: Readonly<Record<string, string>> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta',
  η: 'eta', θ: 'theta', ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu',
  ν: 'nu', ξ: 'xi', ο: 'omicron', π: 'pi', ρ: 'rho', σ: 'sigma',
  τ: 'tau', υ: 'upsilon', φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
  Γ: 'Gamma', Δ: 'Delta', Θ: 'Theta', Λ: 'Lambda', Ξ: 'Xi', Π: 'Pi',
  Σ: 'Sigma', Υ: 'Upsilon', Φ: 'Phi', Ψ: 'Psi', Ω: 'Omega',
};

/** Multi-character operators, longest first so `<=>` wins over `<=` and `<`. */
const SYMBOL_OPERATORS: readonly string[] = [
  '<=>', '|->', '<->', '**', '<=', '>=', '!=', '==', '->', '=>', '+-', '-+', '||',
];

const isDigit = (c: string): boolean => c >= '0' && c <= '9';
const isLetter = (c: string): boolean => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
const isSpace = (c: string): boolean => c === ' ' || c === '\t' || c === '\r' || c === '\n';

/**
 * Scans `source` into raw lexemes.
 *
 * Total by construction: every input character lands in exactly one token, so
 * the concatenation of all token spans covers the input minus whitespace. The
 * fuzz suite asserts this, which is what guarantees the scanner cannot silently
 * swallow characters no matter how strange the input.
 */
export function scan(source: string): RawToken[] {
  const tokens: RawToken[] = [];
  let i = 0;

  const push = (kind: RawKind, text: string, start: number, lower?: string): void => {
    tokens.push({ kind, text, lower: lower ?? text.toLowerCase(), span: { start, end: i } });
  };

  while (i < source.length) {
    const start = i;
    const c = source[i] as string;

    if (isSpace(c)) {
      i++;
      continue;
    }

    // Comment to end of line: lets the language spec show annotated examples.
    if (c === '#') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }

    // "quoted text" — an escape hatch for multi-character identifiers and prose.
    if (c === '"') {
      i++;
      let content = '';
      while (i < source.length && source[i] !== '"') {
        content += source[i];
        i++;
      }
      if (i < source.length) i++; // closing quote
      push('string', content, start, content);
      continue;
    }

    // \command — raw LaTeX passthrough, so the user is never boxed in by the
    // language's vocabulary. Deliberately minimal: the parser treats it as an
    // opaque atom and the emitter prints it verbatim.
    if (c === '\\') {
      i++;
      while (i < source.length && isLetter(source[i] as string)) i++;
      const text = source.slice(start, i);
      // A lone backslash is not a command. Passing it through as raw LaTeX
      // would emit invalid output and break the preview, so it becomes an
      // ordinary unknown symbol and takes the normal error path.
      push(text.length > 1 ? 'latex' : 'symbol', text, start, text);
      continue;
    }

    // Numbers: 12, 3.5, .5, 1e-3, 6.02e23
    if (isDigit(c) || (c === '.' && isDigit(source[i + 1] ?? ''))) {
      while (i < source.length && isDigit(source[i] as string)) i++;
      if (source[i] === '.' && isDigit(source[i + 1] ?? '')) {
        i++;
        while (i < source.length && isDigit(source[i] as string)) i++;
      }
      // Exponent, only when digits actually follow, so `2e` stays `2 · e`.
      if (source[i] === 'e' || source[i] === 'E') {
        const save = i;
        let j = i + 1;
        if (source[j] === '+' || source[j] === '-') j++;
        if (isDigit(source[j] ?? '')) {
          i = j;
          while (i < source.length && isDigit(source[i] as string)) i++;
        } else {
          i = save;
        }
      }
      push('number', source.slice(start, i), start);
      continue;
    }

    if (isLetter(c)) {
      while (i < source.length && isLetter(source[i] as string)) i++;
      push('word', source.slice(start, i), start);
      continue;
    }

    // A Greek code point becomes a word carrying its English name, so
    // downstream stages never need to know it was typed as Unicode.
    const greek = GREEK_CHARS[c];
    if (greek !== undefined) {
      i++;
      push('word', c, start, greek);
      continue;
    }

    const alias = UNICODE_ALIASES[c];
    if (alias !== undefined) {
      i++;
      // Aliases that spell out to words re-enter as words; the rest are symbols.
      push(isLetter(alias[0] ?? '') ? 'word' : 'symbol', c, start, alias);
      continue;
    }

    const multi = SYMBOL_OPERATORS.find((op) => source.startsWith(op, i));
    if (multi !== undefined) {
      i += multi.length;
      push('symbol', multi, start);
      continue;
    }

    i++;
    push('symbol', c, start);
  }

  return tokens;
}

export { GREEK_CHARS, UNICODE_ALIASES };
