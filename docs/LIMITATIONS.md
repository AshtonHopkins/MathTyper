# Limitations

An honest account of what does not work, what is untested, and where the design
will strain. Written to be useful to someone deciding whether to build on this.

## Untested paths

**The live Anthropic API call has never run.** `tools/proxy/server.mjs` boots,
serves `/health`, rejects unknown routes, short-circuits empty input, and its
request shape follows the current Messages API — but no `ANTHROPIC_API_KEY` was
available in the environment where this was built, so the actual
`messages.create` round trip is unexercised. The response-parsing code is
covered by unit tests against synthetic payloads; the wire call is not.

Everything else in the app works without it, and the offline provider is the
default, so this is a gap in an optional feature rather than a broken core.

**Playwright coverage is Chromium only.** Firefox and WebKit are configured out.
The app uses no exotic APIs, but "should work" is not "does work".

**No mobile testing.** The layout is responsive and collapses to a single column
under 900 px, but it has not been used on a real touch device. CodeMirror's
mobile behaviour in particular is unverified.

## Language gaps

**The vocabulary is finite and always will be.** Around 250 phrases cover the
notation in the brief, but mathematical English is unbounded. Anything outside
the lexicon degrades to a product of single-letter variables — visible and
non-destructive, but not what you meant. Adding a phrase is a one-line change;
that is the mitigation, not a fix.

**Multi-character variable names need quoting.** `xy` is x·y, because that is
what it means on paper. A variable actually named `xy` requires `"xy"`. This is
the right default for mathematics and the wrong one for anyone porting code-like
notation.

**No `\text` inside expressions except through quotes**, and no support for
units, chemistry notation, commutative diagrams, tensor index notation, or
proof environments.

**Nested piecewise and matrices of matrices** parse, but the emitter has not been
tuned for them and the output spacing is unlikely to be what you want.

**`d` as a variable collides with differentials.** `dx` inside an integral is a
differential; outside one it demotes to `d · x`. If you genuinely have a variable
`d` multiplied by `x` *inside* an integral, you must write `d times x`.

## Raw LaTeX passthrough is unvalidated by design

`\anything` is passed through untouched. That is the escape hatch that keeps
users from being boxed in by the vocabulary — and it means you can type
`\notacommand` and get an undefined control sequence.

The invariant the test suite enforces is precise: **everything MathTyper
*generates* renders.** What you write by hand is your own responsibility. The
renderer degrades gracefully (KaTeX runs with `throwOnError: false`) and shows
the error inline rather than blanking the pane, but the compiler does not check
it. A whitelist was considered and rejected: it would be permanently incomplete
and would defeat the point of an escape hatch.

## Ambiguity coverage is incomplete

Five ambiguity classes are detected. There are certainly more. In particular:

- **Relation chaining vs. logical grouping.** `a = b and c = d` parses as
  `(a=b) and (c=d)`, which is almost always right — but is not detected as a
  choice.
- **Function application vs. multiplication for single letters.** `f(x)` is
  application; `a(b+c)` is multiplication. The parser treats both as
  juxtaposition with a group, which emits correctly but does not distinguish
  them semantically.
- **Implicit multiplication across a relation** is not considered ambiguous at
  all.

The mechanism generalises — adding a class is a `choose()` call at the decision
point — but each one needs its own thought about what the sensible default is.

## Architectural strain

**`parser.ts` is 1,360 lines** and carries a documented exception to the
800-line module limit. The container grammars were extracted into
`constructs.ts` behind an explicit interface, which was a real seam. The
remaining size is the precedence chain plus the bounded-extent rule plus the
ambiguity sites, which are genuinely one mutually-recursive grammar over shared
state — splitting them would widen the context interface until it were the class
again. This is defensible today and would not survive doubling the grammar.

**The document model is line-based.** An expression cannot span lines. For a
mathematics editor that is a reasonable constraint; for a document editor it
would not be, and changing it means reworking the incremental cache.

**Ambiguity resolutions are global, not per-document.** Choosing `(sin x)²` once
applies everywhere, forever, across every document in that browser. That is
usually what you want and occasionally surprising. There is no UI to review or
clear them beyond clearing site data.

**No collaborative editing, no server-side persistence, no accounts.** State
lives in `localStorage`. Clearing site data loses your work.

## Output quality

**Emitted LaTeX is correct but not always idiomatic.** `\left(…\right)` is used
wherever parentheses are needed, which is always safe and occasionally heavier
than a human would write. Spacing follows simple rules rather than typographic
judgement.

**PDF export goes through the browser's print dialog.** This produces excellent
vector output — the mathematics stays selectable and sharp — but it is a print
dialog, not a silent download, and the exact result varies by browser.

## Performance caveats

**Bundle size is the clearest gap.** 268 kB gzipped of JavaScript, dominated by
KaTeX and CodeMirror. Nothing is code-split. The editor could be interactive
before the renderer loads; it currently is not. See
[PERFORMANCE.md](PERFORMANCE.md#bundle-size).

**Benchmarks are single-environment.** Node 24 on win32/x64, one machine. The
worker-round-trip figure in particular is Node's `worker_threads`, not a browser
`Worker` — they are comparable in shape but not identical. The conclusion (a
round trip costs more than the compile) has ~4× of headroom, so it is robust to
a fair amount of measurement error, but it has not been reproduced in a browser.

**Pathological input is bounded, not fast.** The parser's `guard()` caps loop
iterations at 10,000 and reports "too complex to parse". Deeply nested input
(thousands of parentheses) hits recursion limits in the recursive-descent
parser; it degrades to a diagnostic rather than a crash, but there is no
explicit depth limit and the failure mode is a caught `RangeError` rather than a
designed one.

## Things deliberately not built

- **Collaborative editing** — explicitly out of scope for this pass.
- **Local AI inference, voice input, handwriting** — architecture allows for
  them (the `AiProvider` interface is the seam), nothing is implemented.
- **A plugin system.** The lexicon is data and the emitter is a switch, so
  extension currently means editing source.
- **Computer algebra.** The AST is semantic enough to evaluate, and nothing does.
