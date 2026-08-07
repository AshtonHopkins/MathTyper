# Contributing

## Setup

```bash
npm install
npm run dev
```

Node 20+. No other services.

## The loop

```bash
npm run typecheck   # strict TS: noUncheckedIndexedAccess, verbatimModuleSyntax
npm run lint        # includes the src/core layering rule
npm test            # 400 tests: corpus, property, fuzz, architecture
npm run e2e         # 11 Playwright tests against the production build
npm run bench       # performance, if you touched the pipeline
```

All five should pass before a commit.

## Adding notation

This is the common case, and it should be small. Work outward from the lexicon —
if a change requires touching the parser, ask first whether the language could
express it with vocabulary instead.

### 1. A new phrasing for something that already works

One line in [`src/core/grammar/lexicon.ts`](../src/core/grammar/lexicon.ts):

```ts
p('is congruent to', 'cong'),
```

Add a corpus entry, run the tests. Done — no parser change, no emitter change.

**Watch for phrase shadowing.** Matching is longest-first, so a new short phrase
cannot break a longer one — but a new *long* phrase can capture words a shorter
one needed. `p('to the', 'power')` is why `from … to the n` needs the
bound-position reinterpretation in `parseBounds`. If your phrase contains a word
that is structural elsewhere (`of`, `to`, `from`, `as`), check the constructs
that rely on seeing it.

### 2. A new construct

1. **AST node** in `ast/nodes.ts` — add to the `Node` union and define the
   interface. Every node needs a `span`.
2. **Children** in `ast/visitor.ts` `childrenOf()`. This is the single place
   that knows the tree's shape; `walk`, the validator, span checks and structural
   equality all route through it.
3. **Tokens** in `tokenizer/tokens.ts` if new token types are needed.
4. **Lexicon** entries.
5. **Parser** — a `parseX()` in `parser.ts`, or `constructs.ts` if it is a
   self-contained container grammar that only calls back into `parseExpression`.
6. **Emitter** case in `latex/emit.ts`. TypeScript will fail the build until you
   add it: the `switch` is exhaustive and `assertNever` turns a missing case into
   a compile error.
7. **Corpus entries** in `tests/corpus.ts` — at least one for the happy path and
   one for the partial form.

Step 6 is why the emitter cannot silently forget a node kind.

### 3. Golden corpus discipline

Entries are checked **byte for byte** and each is also rendered through KaTeX
for real. If a change alters existing output, that is a decision to make
deliberately: update the expectation *and say why in the commit*. A corpus diff
nobody explained is a regression nobody noticed.

Add a `note` when the case is not self-evident — the note is printed in the test
name, so a failure explains itself:

```ts
{
  input: 'e^i pi',
  latex: 'e^i \\pi',
  note: 'Symbolic exponent takes exactly one token, as in LaTeX.',
},
```

## The layering rule

`src/core/**` imports nothing outside itself — no React, no KaTeX, no
CodeMirror, no `window`, no `document`. Enforced by ESLint *and* by
`tests/architecture.test.ts`, which reads the source directly and so also
catches dynamic imports and bare global access.

If you need browser behaviour in core, you have found a design problem, not a
lint problem. The usual fix is to return data and let the UI layer act on it.

## Testing philosophy

**Test the invariant, not the example.** The corpus pins known outputs; the
fuzzer defends the properties that no fixed corpus can cover. New grammar
should come with both.

**Run the fuzzer with new seeds after grammar changes:**

```bash
FUZZ_SEED=random npm test
```

The default seed is fixed so failures are reproducible and CI does not go red
for reasons nobody can re-create. New seeds are how the double-superscript and
`\operatorname` bugs were found — neither was reachable from the corpus.

**Prefer a failing test that describes the bug** to a fix that describes itself.

## Style

- Comments explain *why*, not *what*. If a line needs a comment to say what it
  does, rename something instead.
- Comment the non-obvious decision, especially where the obvious choice is
  wrong. The counters in the parser and the allow-list in the emitter are both
  documented at their definitions for exactly this reason.
- Match the surrounding code's density and idiom.
- No `any`. `noUncheckedIndexedAccess` is on; the `TokenStream` abstraction
  exists so parser code never indexes a raw array.

## Commits

Small, one concern each, and the message explains the reasoning rather than
restating the diff. Where a change was driven by a measurement or a failing
test, say so — that is the part a future reader cannot reconstruct.

## Architecture decisions

Anything that changes the shape of the system gets an ADR in
[`docs/adr/`](adr/). Record what was decided, what the alternatives were, and
what would make you revisit it.
