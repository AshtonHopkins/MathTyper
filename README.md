# MathTyper

Write mathematics in plain English. Get valid LaTeX, live.

```
integral from zero to infinity of x squared e to the minus x dx
```

```latex
\int_0^\infty x^2 e^{-x}\,dx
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
| **Fast** | Full compile p95 **8 µs**. The target was 30 ms. Typing the reference expression character by character — 3,200 keystrokes — takes 27 ms in total. |
| **Offline** | No network. No API key. No account. The compiler never calls anything. |
| **Honest about ambiguity** | `sin x squared` has two readings. It shows you both, rendered, and remembers which you picked. |
| **Never breaks** | Half-typed input still renders. `integral from` produces `\int_\square^\square \square`, not an error. |

AI is present but deliberately marginal: it suggests repairs for input the
parser could not read, always as *rewritten English* that goes back through the
same compiler. It is off the render path, optional, and offline by default.

---

## Run it

Requires Node 20+.

```bash
git clone <this repo>
cd MathTyper
npm install
npm run dev          # http://localhost:5173
```

That is the whole setup. No API key, no services, no configuration.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Production bundle into `dist/` |
| `npm test` | 400 unit, golden-corpus, property, fuzz and architecture tests |
| `npm run e2e` | 11 Playwright tests against the production build |
| `npm run bench` | Re-runs the performance measurements below |
| `npm run typecheck` / `npm run lint` | Strict TypeScript, ESLint with the layering rule |
| `npm run proxy` | Optional AI key proxy — see [AI](#ai-optional) |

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

Run `npm run bench` to reproduce. On Node 24 / win32-x64, over a 131-expression
corpus:

| Stage | p50 | p95 | p99 |
|---|---|---|---|
| scan | 1 µs | 2 µs | 4 µs |
| + normalize | 2 µs | 3 µs | 5 µs |
| + parse | 2 µs | 6 µs | 13 µs |
| + validate | 2 µs | 6 µs | 9 µs |
| **full compile** | **3 µs** | **8 µs** | **14 µs** |
| KaTeX render (uncached) | 30 µs | 95 µs | 179 µs |
| Web Worker round trip | 36 µs | 62 µs | 128 µs |

That last row is why there is no Web Worker: **compiling is ~4× faster than the
cost of shipping the work to a worker and back.** Moving it off the main thread
could only add latency. The full reasoning is in
[docs/PERFORMANCE.md](docs/PERFORMANCE.md).

---

## AI (optional)

Repair suggestions for input the compiler could not read. Two providers:

- **Offline** (default, always on) — nearest-match against the language's own
  vocabulary. No key, no network, sub-millisecond.
- **Claude** (optional) — runs only if you start the proxy.

![Repair suggestions](docs/images/suggestions.png)

```bash
ANTHROPIC_API_KEY=sk-ant-... npm run proxy   # in a second terminal
```

The key stays in the proxy and never reaches the browser bundle. Three rules
constrain this layer, and they are enforced in code, not just documented:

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

## Licence

MIT.
