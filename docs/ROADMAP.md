# Roadmap

Ordered by value per unit of risk. Each item says what it unblocks and what it
would cost, because "would be nice" is not a plan.

## Next

**A LaTeX reader.** The highest-value item on this list, and it pays twice.

As a feature it is the obvious missing door: paste the LaTeX you already have,
keep editing it in English. As infrastructure it is worth more — `latexToAst`
plus the existing `verbalize` direction turns any public LaTeX corpus into
training data, which is the only credible answer to the fact that the 122-case
evaluation set is one person's imagination rather than a user population.

It also closes a measured gap directly: `latex-input` is one of three categories
scoring **0%**, because `\int_0^1 x^2 dx` needs a reader that does not exist and
no amount of tuning the current rungs reaches it.

Cost is real — roughly 400 lines for the subset the AST already covers, and the
subset is the whole point; it does not need to read all of LaTeX to be useful.

**Grow the evaluation set from real use.** The local corpus records every
correction a user makes. Turning that into a contributable, reviewable export —
opt-in, pair by pair, off by default — replaces authored test data with observed
data. Every interpretation number in this project carries a caveat until it does.
See [LIMITATIONS.md](LIMITATIONS.md#interpretation-is-measured-and-the-number-is-not-flattering).

**Build for macOS and Linux.** The Tauri targets are declared and have never
been built. `window.print()` in particular is patchy on WebKitGTK, so PDF export
may simply not work there. Needs CI runners more than it needs code.

**Code-split KaTeX.** 271 kB gzipped, dominated by KaTeX and CodeMirror, none of
it split. Less urgent now the app ships as a desktop binary reading from local
disk, but it still costs parse time on every launch. Low risk, entirely
mechanical. See [PERFORMANCE.md](PERFORMANCE.md#bundle-size).

**Exercise the live Claude path.** The proxy is written and its shape follows
the current Messages API, but the wire call has never run —
[LIMITATIONS.md](LIMITATIONS.md#untested-paths). Needs a key and an afternoon.
Until then, model-backed suggestions are unproven in a way the offline ones are
not.

**Cross-browser e2e.** Firefox and WebKit projects in `playwright.config.ts`.
Cheap, and "should work" is not "does work".

**A resolutions panel.** Ambiguity choices are global and permanent with no way
to review or revoke them short of clearing site data. Users who make an early
wrong choice currently have no recourse they would ever discover.

## Soon

**More ambiguity classes.** Five are detected; several known cases are not —
relation chaining versus logical grouping, function application versus
multiplication for single letters. The mechanism generalises (a `choose()` call
at the decision point); each case needs its own thought about the right default.

**Grammar-aware completion.** Completions currently come from the lexicon,
filtered by prefix. They could come from the *parser state* — after `integral`,
offer `from` and `of`, not every phrase starting with "f". The parser already
knows what would be legal next; nothing surfaces it.

**Hover explanations.** Every AST node has a span, so hovering could show what
the parser understood at that position. This is the cheapest large step toward
the product's core promise: not just correct output, but *legible* reasoning.

**A structured export surface.** The AST is semantic enough for MathML, content
MathML, or speech output. The emitter is already a pure tree walk, so a second
backend is additive rather than invasive.

## Later

**Per-document resolutions.** Global is usually right and occasionally
surprising. Scoping needs a document identity concept the app does not have.

**Depth limits.** Deeply nested input degrades via a caught `RangeError` rather
than a designed limit. Bounded and non-crashing today, but the failure mode
should be intentional.

**Plugin system.** The lexicon is data and the emitter is a switch, so the seams
exist. Turning them into a supported extension point means committing to an API,
which is worth doing only once the notation set has stopped moving.

**Local inference.** The `AiProvider` interface is the seam and a WASM model
would slot in beside the heuristic. Worth doing when a small model can beat
edit-distance on this specific task — which it currently does not, for typos.

## Deliberately not planned

**Collaborative editing.** Out of scope for this pass by explicit decision. It
would mean a CRDT, a sync server, and a rework of the document model, and it is
orthogonal to whether the compiler is any good.

**Computer algebra.** The AST could support evaluation. Simplification and
solving are an entire second product, and shipping half of one would undermine
the trust the deterministic pipeline is built to earn.

**A LaTeX importer.** Parsing LaTeX back into the AST is a different compiler
with different failure modes. The escape hatch already covers "I need to drop
into LaTeX".

## What would make me rethink the architecture

Worth writing down, since these are the assumptions everything rests on:

- **A pipeline stage that costs more than ~30 µs.** The no-worker decision has
  ~4× of headroom; a genuinely expensive stage would spend it, and
  `npm run bench` would say so.
- **The grammar roughly doubling.** `parser.ts` carries a documented exception
  to the module-size rule. That is defensible now and would not survive twice
  the notation.
- **Expressions spanning lines.** The incremental cache assumes line
  independence. Multi-line constructs would mean a different unit of
  invalidation.
- **Needing more than one parse simultaneously.** The ambiguity design assumes
  re-parsing with a pinned choice is cheap. If it stopped being cheap, a parse
  forest would start to look reasonable.
