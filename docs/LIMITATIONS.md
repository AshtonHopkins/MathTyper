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

**The desktop build is verified on Windows only.** The binary compiles, launches,
sets its window title through the IPC bridge, and runs in 33 MB — measured. macOS
and Linux targets are declared in `tauri.conf.json` and have never been built,
so the `dmg`, `appimage` and `deb` bundles are aspirational.

**`exportPdf()` uses `window.print()`**, which is solid on WebView2 and WKWebView
and patchy on WebKitGTK. Untested on Linux, where it may simply do nothing.

**The native file layer has no end-to-end test.** Open, save, save-as and the
dirty marker are exercised by hand, not by Playwright — driving a native file
dialog needs a different harness than the browser suite. The browser fallback
paths are covered; the desktop ones are not.

**No mobile testing.** The layout is responsive and collapses to a single column
under 900 px, but it has not been used on a real touch device. CodeMirror's
mobile behaviour in particular is unverified.

## Interpretation is measured, and the number is not flattering

**73% of realistic failures are still not repaired.** Against 122 hand-written
failing inputs, the full ladder recovers the gold reading in 33 of them — 27.0%.
The measurement is in `npm run eval` and the set is in `tests/eval/cases.ts`.

Where it stands by category, and the shape is the point:

| | |
|---|---|
| typos | 85% — edit distance does its job |
| reordering, preposition, dropped-word, phrasing | 13–33%, all of it from retrieval |
| unknown vocabulary, abbreviation, half-remembered LaTeX | **0%** |

The zeros are structural. `deriv of f wrt x` needs three substitutions from a
vocabulary the app does not have; `\int_0^1 x^2 dx` needs a LaTeX reader that
does not exist. No amount of tuning the current rungs reaches them.

**22 of 122 failures still never reach the repair layer.** They parse cleanly
into something wrong, so no diagnostic fires. Adding shattered-word detection
took the gate's recall on misread input from 31% to 75% and the settled gate took
gated cases from 32 to 22, but the residue is real: `x sq` is two letters and
genuinely ambiguous, and half-remembered LaTeX does not shatter at all.

**The evaluation set is authored, not harvested.** The failure *modes* come from
probing the real compiler, but the individual phrasings are one person's
imagination rather than a user population. Treat 27.0% as directional. The local
corpus exists to replace it with real data; until it has, every interpretation
number in this project carries that caveat.

**Retrieval only knows what you have already corrected.** It starts empty and
useless. The leave-one-out measurement seeds it with 121 unrelated corrections,
which is pessimistic in one way — a real user repeats their own phrasings — and
optimistic in another, since a real corpus will not be uniformly on-topic.

## Document mode

**77% on broken mathematics.** Correct expressions classify at 100% and prose at
100% with zero sentences read as mathematics, but a line whose only mathematical
word is the misspelled one — `x squarred` — has no operator left to count and
falls to prose. The mitigation would be stickiness (a line that was mathematics
stays mathematics while being edited) rather than a better lexical score. Not
built.

**Document mode can hide a broken line from the repair layer.** The two
interact, and the interaction costs something. Prose is never a repair
candidate — it must not be, or the suggestion panel offers to turn `line` into
`nine` — but a short badly-broken expression classifies as prose. `dervative of
f` is three words, one misspelled, with no operator left to count: it is broken,
repairable, and invisible to the layer that could fix it. Adding one
mathematical word (`with respect to x`) restores it. Stickiness would fix this
properly; a better lexical score would not.

**Inline mathematics detection is deliberately timid.** Only `$…$`, simple
relations like `x > 0`, and bracketed pairs like `[0, 1]` are found inside a
sentence. `Let f be continuous` leaves `f` as prose. A false positive italicises
a word mid-sentence for no reason, so the threshold is set to miss rather than
over-reach.

**Nested structure is not modelled.** No lists, no tables, no theorem
environments, no figures, no citations, no cross-references. A `Block` union
exists and an `Environment` arm is declared, but only headings, prose and display
mathematics are implemented.

## The AST is more expressive than the grammar

The round-trip property test — random tree → canonical English → parse → compare
— found seven shapes the AST can hold that nothing anyone can type will produce.
None is a crash; each is a place where the union and the grammar have drifted
apart, and each was invisible until a generator went looking.

| Shape | Why it is unreachable |
|---|---|
| `Binary(div)` | Both `x divided by y` and `x / y` build a `Frac`. Nothing produces this node — it is dead. |
| `Power(Power(a,b), c)` | Needs brackets, and the emitter braces a script-carrying base while leaving a `Group` unbraced, so the two render differently. |
| `Frac` inside a `Frac` numerator | `fraction A over B` reserves its own `over`; the parser keeps a `suppressOver` counter for exactly this. |
| `Binary(implicit, Power(…), …)` | `e^i π` needs the symbolic `^`. The verbal `to the power of` scopes over the whole following term. |
| Postfix on a loose construct | `Factorial(Derivative(…))` — `derivative of x with respect to y factorial` attaches the factorial to `y`. |
| `Unary(neg, Binary(dot,…))` | Emits `-a \cdot b`, which reads back as `(-a)·b`. Same value, different tree. |
| Nested `Delimited` | `absolute value of norm of x` re-parses with the inner one lost. |

**And one outright bug: `||x||` does not parse.** The bare symbolic norm yields a
nested norm containing a hole — `||alpha||` becomes `\lVert\alpha\lVert\square
\rVert\rVert` instead of `\lVert\alpha\rVert`. `norm of x` works. Not yet fixed;
`verbalize` uses the word form to route around it.

The round trip also found four genuine parser and verbalizer bugs that *were*
fixed, including one introduced in this same phase: `x dot negative y` was read
as an accent, because the check for "is there an operand after the dot" reused a
predicate that deliberately excludes a leading sign — correct for juxtaposition,
wrong for an explicit operator.

## Language gaps

**The vocabulary is finite and always will be.** Around 250 phrases cover the
notation in the brief, but mathematical English is unbounded. Anything outside
the lexicon degrades to a product of single-letter variables — visible and
non-destructive, but not what you meant. Adding a phrase is a one-line change;
that is the mitigation, not a fix.

**91 words exist only inside a phrase.** `square` is meaningful in `square root
of` and meaningless alone, and until this phase the app treated it as known
vocabulary while silently parsing it as `s·q·u·a·r·e`. That specific failure is
now detected, but the underlying asymmetry remains: the lexicon has no notion of
a word being valid only in context.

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
