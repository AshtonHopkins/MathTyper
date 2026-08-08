# Architecture

## The premise

MathTyper is a compiler. Text goes in, a syntax tree comes out, LaTeX is derived
from the tree. Nothing is generated, guessed, or retrieved. That single decision
is the source of every property the product claims — determinism, speed,
explainability, and the ability to say honestly when it does not understand
something.

The inverse design — asking a language model to write LaTeX — would be far less
code and considerably worse. It could not tell you *why* it produced an output,
could not guarantee the same input twice gives the same result, could not run
offline, and could not distinguish "I read this as sin(x²)" from "I guessed".

## The pipeline

```
  source text
      │
      ▼
┌─────────────┐   Where does one lexeme end?  No mathematics here.
│   scanner   │   → RawToken { kind, text, span }
└─────────────┘
      │
      ▼
┌─────────────┐   Assign meaning. Fold synonyms via a phrase trie:
│ normalizer  │   "to the power of" / "raised to" / "^" / "**" → one token.
└─────────────┘   → Token { type, value, span }
      │
      ▼
┌─────────────┐   Recursive descent + Pratt precedence climbing.
│   parser    │   Records ambiguity. Never throws.
└─────────────┘   → AST + Diagnostic[] + AmbiguityRecord[]
      │
      ▼
┌─────────────┐   Semantic checks: ragged matrices, division by zero,
│  validator  │   missing differentials. Describes; never rewrites.
└─────────────┘   → Diagnostic[]
      │
      ▼
┌─────────────┐   Pure function of the tree. Precedence-aware
│   emitter   │   parenthesisation. Byte-identical for identical trees.
└─────────────┘   → LaTeX string
      │
      ▼
┌─────────────┐   KaTeX, cached by output LaTeX, trust: false.
│  renderer   │
└─────────────┘
```

Each stage is **total**: it accepts any input and produces a result. Failure is
represented as data (`Incomplete` and `Error` nodes, plus diagnostics), never as
a thrown exception. This is not defensive programming — it is the only way a
live editor can work, because a half-typed expression is the *normal* state of
the document, not an edge case.

## Layout

```
src/core/          pure TypeScript — no DOM, no React, no KaTeX
  tokenizer/       scanner + token vocabulary
  normalizer/      phrase trie, synonym folding
  grammar/         the lexicon — the language, as data
  parser/          precedence chain, constructs, recovery, ambiguity
  ast/             node types, spans, traversal, structural equality
  validator/       semantic diagnostics
  latex/           AST → LaTeX
  pipeline/        compile(), incremental document compiler
  ambiguity/       records, signatures, resolution
src/ai/            provider interface, offline heuristic, Claude adapter
src/editor/        CodeMirror setup, decorations, completions
src/render/        KaTeX wrapper + cache
src/ui/            React shell, panels, storage, export
tools/proxy/       optional AI key proxy (dev only)
bench/             performance harness
tests/             corpus, property, fuzz, architecture
e2e/               Playwright + screenshot capture
```

### The layering rule

`src/core/**` imports nothing outside itself. No React, no KaTeX, no CodeMirror,
no `window`, no `document`. This is enforced twice:

- **ESLint** (`eslint.config.js`) — a `no-restricted-imports` boundary.
- **`tests/architecture.test.ts`** — reads the source directly, so it also
  catches dynamic `import()`, bare global access, and new sibling directories
  that lint has not been told about.

Two mechanisms because they fail differently, and a boundary that is only
documented is not a boundary. The practical consequence: `src/core` runs
unmodified in Node (the benchmark and the entire test suite import it directly),
and could be published as a standalone package without touching a line.

## Key decisions

Each of these has an ADR in [`adr/`](adr/) with the full reasoning.

### A hand-written parser, not a generated one

Tree-sitter and Lezer are excellent, and both were the wrong choice here. The
two hardest requirements are **error recovery** and **ambiguity detection with
alternative parses**, and generated parsers make both awkward — recovery becomes
error productions in the grammar, and ambiguity becomes a conflict to be
suppressed rather than a feature to be surfaced.

Natural-language mathematics is also context-sensitive in ways a declarative CFG
fights: `squared` is postfix, `of` changes how far an operator's body reaches,
integral bodies terminate at their differential, and `sin x squared` is
genuinely ambiguous rather than accidentally so.

### One package with enforced layers, not a monorepo

A monorepo would express the module boundaries more literally, at the cost of
cross-package build ordering — which is the main threat to "clone it and it
runs". Enforced layering inside one package buys the same architectural
guarantee with none of that risk. [ADR-0001](adr/0001-layering.md).

### No Web Worker — decided by measurement

A full compile is ~18 µs at p95. A `postMessage` round trip is ~46 µs at p50.
Moving compilation off the main thread would make the editor **slower** while
adding a second code path. The benchmark that says so is committed and
rerunnable. [ADR-0003](adr/0003-no-worker.md), [PERFORMANCE.md](PERFORMANCE.md).

### Ambiguity is data, not a modal

The parser proceeds with a documented default and *records* the alternatives.
Nothing blocks; the preview is always on screen. Resolutions are keyed by a
normalised pattern signature rather than a source offset, so a choice survives
edits and generalises to the same pattern elsewhere.
[ADR-0002](adr/0002-ambiguity.md).

### AI is a suggestion layer, never an output layer

Providers return rewritten *input*, which is then compiled like anything typed
by hand. A provider cannot put LaTeX on screen that the parser did not produce.
The offline provider is the default, so the model is an upgrade rather than a
dependency. [ADR-0004](adr/0004-ai-boundary.md).

## Incrementality

The document is a list of lines; each line is an independent expression,
memoised by content hash. A keystroke recompiles exactly one line, so cost is
O(1) in document length rather than O(n).

Worth being honest about the size of the win: at ~7 µs per compile, a 100-line
document would recompile fully in under a millisecond anyway. The cache is not
what makes the editor fast — it is what keeps it fast as documents grow past
what anyone has currently tried.

Spans arrive relative to their line and are translated into document
coordinates on the way out, so every span-driven feature (squiggles, ambiguity
marks, syntax colour) works identically in a multi-line file.

## How the editor uses the compiler

Syntax highlighting is driven by **the parser's own token stream**, not by a
second approximate grammar written in regexes. A word is coloured as a keyword
if and only if the parser treated it as one. This matters more than it sounds:
a highlighter that drifts from the grammar tells the user a comforting lie about
what their text means, and they will believe it right up until the output
disagrees.

The same principle covers autocomplete — suggestions come from the lexicon, so
the editor can only ever offer phrasings that actually parse.

## Testing strategy

| Layer | What it proves |
|---|---|
| Golden corpus (131 pairs) | Exact LaTeX for known input, byte for byte |
| KaTeX validation | Every corpus output actually *renders* — not just that the characters match |
| Fuzz (structured + unicode) | Never throws, always terminates, spans nest, output always renders |
| Prefix fuzz | Every prefix of a long expression behaves — what typing actually does |
| Property | Determinism; cache correctness under edits |
| Architecture | The `src/core` purity boundary holds |
| E2E (Playwright) | The compiler is actually wired to the screen, against the production build |

The KaTeX validation pass is the one that has earned its keep most often. The
emitter can produce a string that looks plausible in a diff and that KaTeX
rejects — a double superscript, a command run into its argument, an undefined
control sequence. Rendering every corpus entry for real is the only way to know
the output is *valid* rather than merely expected. Three genuine bugs were
caught this way; all three are documented in the commit history.
