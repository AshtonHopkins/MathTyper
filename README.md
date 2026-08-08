# MathTyper

Write mathematics in plain English. Get valid LaTeX, live.

```
# Convergence

Let f be a continuous function on the interval

integral from zero to infinity of x squared e to the minus x dx
```

```latex
\section{Convergence}
Let $f$ be a continuous function on the interval $[0,1]$
\[
  \int_0^\infty x^2 e^{-x}\,dx
\]
```

![The editor, dark theme](docs/images/editor-dark.png)

---

## What this is

**A compiler, not a language model.** Every character you type goes through a
real pipeline — scanner, normalizer, recursive-descent parser, semantic
validator, LaTeX emitter — and the output is a pure function of the syntax tree.
Type the same thing twice, get the same LaTeX twice. Nothing is generated; it is
*derived*, and you can point at the rule that produced it.

That is the whole design premise, and everything else follows from it:

| | |
|---|---|
| **Fast** | Full compile p95 **18 µs** against a 30 ms target — about 1,600× under. Every prefix of every line compiles; there is no debounce in the render path. |
| **Local** | No network, no API key, no account, no telemetry. A 5.2 MB binary in ~30 MB of memory. |
| **Documents, not just expressions** | Headings, prose and mathematics on one page, exported as a real `.tex` file. |
| **Honest about ambiguity** | `sin x squared` has two readings. It shows you both, rendered, and remembers which you picked. |
| **Never breaks** | Half-typed input still renders. `integral from` produces `\int_\square^\square \square`, not an error. |

Interpretation is a **ladder** — deterministic compile, then typo repair, then
retrieval from your own past corrections — and every rung is measured against a
hand-written set of 122 real failures. A suggestion is always *rewritten English*
that goes back through the same compiler, never LaTeX, and never applied without
you accepting it. See [ADR-0006](docs/adr/0006-interpretation-ladder.md).

---

## Run it

**Desktop** — requires Node 20+ and a [Rust toolchain](https://rustup.rs).

```bash
git clone <this repo>
cd MathTyper
npm install
npm run tauri:dev      # native window, hot reload
npm run tauri:build    # installer into src-tauri/target/release/bundle/
```

**In a browser** — Node 20+ only, no Rust. Everything works except native file
open/save.

```bash
npm run dev            # http://localhost:5173
```

Either way there is no API key, no service and no configuration.

| Command | What it does |
|---|---|
| `npm run tauri:dev` | Desktop app with hot reload |
| `npm run tauri:build` | Platform installer |
| `npm run dev` | Browser dev server |
| `npm test` | 533 unit, golden-corpus, property, fuzz and architecture tests |
| `npm run e2e` | 19 Playwright tests against the production build |
| `npm run eval` | Measures repair accuracy against the 122-case evaluation set |
| `npm run bench` | Re-runs the performance measurements below |
| `npm run typecheck` / `npm run lint` | Strict TypeScript, ESLint with the layering rule |
| `npm run proxy` | Optional AI key proxy — see [below](#when-it-does-not-understand-you) |

### Writing a document

| You type | You get |
|---|---|
| `# Heading` | A section |
| A sentence | A paragraph, with any `$x$` typeset inline |
| An expression | Display mathematics |
| `> …` / `$ …` | Forces a line to prose / mathematics |

Prose and mathematics are told apart automatically — 100% on both the 149-entry
corpus and the prose set, with **zero** sentences read as mathematics. When it is
unsure it marks the line, and one click on any block changes its mind for good.
See [ADR-0007](docs/adr/0007-document-mode.md).

---

## What it understands

Arithmetic, fractions, exponents, roots, subscripts, Greek letters, functions,
limits, sums, products, integrals, derivatives and partials, vectors, matrices,
piecewise functions, absolute values and norms, sets and set-builder notation,
probability, logic and quantifiers, and linear-algebra notation.

A few examples — the full specification is in [docs/LANGUAGE.md](docs/LANGUAGE.md):

| You type | You get |
|---|---|
| `x squared plus y squared equals z squared` | `x^2 + y^2 = z^2` |
| `sum from i equals 1 to n of i squared` | `\sum_{i = 1}^n i^2` |
| `limit as x approaches 0 of sin x over x` | `\lim_{x \to 0} \frac{\sin x}{x}` |
| `partial derivative of f with respect to x` | `\frac{\partial f}{\partial x}` |
| `matrix [1, 2; 3, 4]` | `\begin{bmatrix}1 & 2 \\ 3 & 4\end{bmatrix}` |
| `for all x in R, x squared >= 0` | `\forall x \in R,\; x^2 \geq 0` |
| `piecewise x if x > 0; -x otherwise` | `\begin{cases}x & \text{if } x > 0 \\ -x & \text{otherwise}\end{cases}` |

Multiple synonyms work everywhere: `to the power of`, `raised to`, `^` and `**`
are the same operator; `less than or equal to`, `at most` and `<=` are the same
relation. Unicode works too — `α + β`, `∫ x dx`, `x ≤ y`.

![Multiple lines, light theme](docs/images/multiline.png)

---

## Ambiguity, handled honestly

`sin x squared` can mean `sin(x²)` or `(sin x)²`. Most tools pick one and say
nothing. MathTyper picks the conventional reading, **tells you it did**, and
shows the alternative as rendered mathematics so you can choose by looking
rather than by reading a description.

![The ambiguity chooser](docs/images/ambiguity.png)

Your choice is stored against a *pattern signature*, not a cursor position — so
it survives edits, and choosing once for `sin x squared` also settles
`sin y squared`.

---

## Error recovery

There is no invalid state. Every prefix of every expression compiles, because
the parser represents holes (`Incomplete`) as ordinary tree nodes rather than as
exceptions:

![Recovering from incomplete input](docs/images/recovery.png)

The fuzz suite asserts this over random input and over *every prefix* of a set
of long expressions: the parser never throws, always terminates, and always
produces spans that nest correctly.

---

## Measured performance

Run `npm run bench` to reproduce. On Node 24 / win32-x64, over a 149-expression
corpus:

| Stage | p50 | p95 | p99 |
|---|---|---|---|
| scan | 1 µs | 2 µs | 4 µs |
| + normalize | 2 µs | 3 µs | 5 µs |
| + parse | 2 µs | 6 µs | 13 µs |
| + validate | 2 µs | 6 µs | 9 µs |
| **full compile** | **7 µs** | **18 µs** | **35 µs** |
| KaTeX render (uncached) | 30 µs | 95 µs | 179 µs |
| Web Worker round trip | 46 µs | 87 µs | 292 µs |

That last row is why there is no Web Worker: **compiling is ~2.6× faster than the
cost of shipping the work to a worker and back.** Moving it off the main thread
could only add latency. The full reasoning is in
[docs/PERFORMANCE.md](docs/PERFORMANCE.md).

---

## When it does not understand you

Repair runs as a **ladder**, cheapest first, each rung answering before the next
is asked:

| Rung | What it does | Cost |
|---|---|---|
| ① compile | The deterministic pipeline | ~7 µs |
| ② typo repair | Nearest-match against the language's own vocabulary | microseconds, offline |
| ③ retrieval | What *you* corrected last time, matched by pattern | microseconds, offline |
| ④ model | Optional, only for what the rungs above could not answer | opt-in |
| ⑤ verify | Every candidate is compiled; anything that fails to parse is discarded | ~7 µs each |
| ⑥ you | Suggestions are offered, never applied | — |

![Repair suggestions](docs/images/suggestions.png)

Measured against 122 hand-written real failures, with **zero** false alarms
across all 149 corpus entries:

| | |
|---|---|
| ② alone | 19.7% — and 85% of typos, which is its whole job |
| ② + ③ | 24.6% |
| ② + ③ + settled gate | **27.0%** |

Rungs ② and ③ are complementary rather than competing: edit distance cannot move
a word, so every retrieval gain lands in a category the matcher scores zero on.
`npm run eval` reproduces the table.

Rung ③ learns without being asked. When you fix a line yourself, the before/after
pair is recorded **locally, permanently** — plain JSON under one key, no network
code in the module, readable and deletable with your browser's own tools.

Rung ④ is off unless you start the proxy:

```bash
ANTHROPIC_API_KEY=sk-ant-... npm run proxy   # in a second terminal
```

The key stays in the proxy and never reaches the bundle. Three rules constrain
this layer, enforced in code rather than merely documented:

1. **AI never produces LaTeX.** Suggestions are rewritten *English* that goes
   back through the same compiler. A reply containing a backslash is discarded.
2. **AI is never in the render path.** Your mathematics is on screen before any
   request is made.
3. **AI never applies itself.** You accept a suggestion; it does not.

---

## Documentation

| | |
|---|---|
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the pipeline fits together, and why |
| [LANGUAGE.md](docs/LANGUAGE.md) | The input language, in full |
| [PARSER.md](docs/PARSER.md) | Grammar, precedence, recovery, ambiguity |
| [PERFORMANCE.md](docs/PERFORMANCE.md) | Measurements and what they decided |
| [LIMITATIONS.md](docs/LIMITATIONS.md) | What does not work yet, stated plainly |
| [ROADMAP.md](docs/ROADMAP.md) | What comes next |
| [CONTRIBUTING.md](docs/CONTRIBUTING.md) | Adding notation, running the suite |
| [DEMO.md](docs/DEMO.md) | A five-minute walkthrough |
| [adr/](docs/adr/) | Architecture decision records |

The two that explain the current design: [ADR-0006 — interpretation is a ladder,
and the model is its last rung](docs/adr/0006-interpretation-ladder.md), and
[ADR-0007 — prose and mathematics are told apart lexically](docs/adr/0007-document-mode.md).

## Licence

MIT.
