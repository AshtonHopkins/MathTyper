# The MathTyper language

A specification of what you can type. The authoritative source is
[`src/core/grammar/lexicon.ts`](../src/core/grammar/lexicon.ts) — this document
is prose about what lives there, and the golden corpus in
[`tests/corpus.ts`](../tests/corpus.ts) pins every claim below to an actual test.

## Principles

**Several ways to say the same thing.** `to the power of`, `raised to`, `^` and
`**` are one operator. `less than or equal to`, `at most` and `<=` are one
relation. You should not have to remember which spelling the parser prefers.

**Longest phrase wins.** `less than or equal to` is matched before `less than`,
so a phrase is never half-consumed.

**Case is preserved.** `R` and `r` are different variables. The parser lowercases
only when *looking up* vocabulary, never when emitting.

**Only `the` is dropped.** Every other English filler word doubles as a
plausible variable name — `a`, `an`, `is` — and silently dropping those would
corrupt real expressions.

---

## Atoms

| Input | Output | Notes |
|---|---|---|
| `42`, `3.14`, `1e-3` | `42`, `3.14`, `1e-3` | Your exact lexeme is preserved — `0.50` stays `0.50` |
| `seventeen` | `17` | `zero`–`twenty`, `thirty`…`ninety`, `hundred`, `thousand`, `million` |
| `x` | `x` | Single letters are variables |
| `xy` | `x y` | **Multi-letter words split into a product** — see below |
| `alpha`, `theta` | `\alpha`, `\theta` | All 24 Greek names |
| `capital gamma` | `\Gamma` | `capital` / `uppercase` / `upper` / `big` |
| `varepsilon` | `\varepsilon` | `var` prefix on ε, θ, φ, π, ρ, σ |
| `infinity`, `pi` | `\infty`, `\pi` | Also `inf`, `empty set`, `reals`, `integers`, `naturals`, `rationals`, `complexes`, `nabla`, `hbar`, `ell` |
| `"rate"` | `\text{rate}` | Quoted text — the way to get a multi-character name |
| `\aleph` | `\aleph` | Raw LaTeX passthrough (see [Limitations](LIMITATIONS.md)) |

### Why `xy` becomes a product

In written mathematics `xy` means "x times y", not a variable named `xy`. So
that is how it parses — and both spellings emit identical LaTeX anyway, because
`xy` and `x y` typeset the same. A genuine multi-character name is available
through quoting: `"rate" times t`.

The consequence is that a misspelled keyword does not vanish silently — it
becomes a visible product, and the suggestion panel offers the correction.

---

## Arithmetic

| Input | Output |
|---|---|
| `1 plus 2`, `1 + 2` | `1 + 2` |
| `a minus b` | `a - b` |
| `a times b` | `a \times b` |
| `a dot b` | `a \cdot b` |
| `a cross b` | `a \times b` |
| `2 x` | `2 x` (juxtaposition = implicit multiplication) |
| `x plus or minus y` | `x \pm y` |
| `a mod b` | `a \bmod b` |
| `f composed with g` | `f \circ g` |

## Fractions

| Input | Output | Notes |
|---|---|---|
| `a over b`, `a / b` | `\frac{a}{b}` | Binds tightly |
| `a plus b over c` | `a + \frac{b}{c}` | …so only `b` goes under the bar |
| `fraction a plus b over c minus d` | `\frac{a + b}{c - d}` | The keyword **widens both sides** |
| `x divided by y` | `\frac{x}{y}` | |

The `fraction` keyword exists precisely so you can write a fraction with
compound parts without parentheses.

## Powers and roots

| Input | Output |
|---|---|
| `x squared`, `x cubed` | `x^2`, `x^3` |
| `x to the power of n`, `x raised to n`, `x^n` | `x^n` |
| `square root of x` | `\sqrt{x}` |
| `cube root of x`, `fourth root of x`, `nth root of x` | `\sqrt[3]{x}`, `\sqrt[4]{x}`, `\sqrt[n]{x}` |
| `n factorial`, `n!` | `n!` |
| `n choose k` | `\binom{n}{k}` |

### Spoken exponents reach further than symbolic ones

This is the one rule most worth knowing:

| Input | Output | Why |
|---|---|---|
| `e to the i pi` | `e^{i \pi}` | Spoken. Speech scopes the exponent over the whole term. |
| `e^i pi` | `e^i \pi` | Symbolic. `^` takes exactly one token, as in LaTeX. |

Both are correct *for their notation*. Someone typing `e^i\pi` is writing LaTeX
and expects LaTeX's rule; someone saying "e to the i pi" means e^{iπ}. The token
records which was written, so both readings are honoured.

## Subscripts

| Input | Output |
|---|---|
| `x sub i`, `x_i` | `x_i` |
| `x sub i plus 1` | `x_i + 1` |
| `x sub (i plus 1)` | `x_{i + 1}` |

A subscript takes exactly one tight operand. Parentheses widen it — and are not
typeset, because the brace already groups.

## Functions

`sin cos tan sec csc cot`, `arcsin arccos arctan`, `sinh cosh tanh`,
`log ln lg exp`, `min max inf sup argmin argmax`, `gcd lcm`,
`det tr trace rank dim ker im span proj adj`, `deg sgn arg erf`,
`curl div grad`.

| Input | Output | Notes |
|---|---|---|
| `sin x` | `\sin x` | |
| `sin x plus 1` | `\sin x + 1` | The argument binds tighter than `+` |
| `sin 2x` | `\sin 2 x` | …but absorbs juxtaposed factors |
| `sin x cos y` | `\sin x \cos y` | …and stops at the next function name |
| `log base 2 of n` | `\log_2 n` | |
| `rank A` | `\operatorname{rank} A` | Names LaTeX lacks get `\operatorname` |
| `f of x` | `f \left(x\right)` | Application written in words |
| `f prime`, `f double prime` | `f'`, `f''` | |

## Big operators

| Input | Output |
|---|---|
| `sum from i equals 1 to n of i squared` | `\sum_{i = 1}^n i^2` |
| `product from k equals 1 to n of k` | `\prod_{k = 1}^n k` |
| `integral from 0 to 1 of x dx` | `\int_0^1 x\,dx` |
| `double integral of f dx` | `\iint f\,dx` |
| `contour integral of f dz` | `\oint f\,dz` |

### How far the body reaches

The subtlest rule in the language, and worth stating precisely:

| Input | Output | Rule |
|---|---|---|
| `sum from i equals 1 to n of i squared plus 1` | `\sum_{i=1}^n \left(i^2 + 1\right)` | **With `of`**, the body runs to the end of the additive expression |
| `sum from i equals 1 to n i squared plus 1` | `\sum_{i=1}^n i^2 + 1` | **Without `of`**, the body is one term |

Saying "of" is how a speaker signals scope, so the parser treats it that way.
Without it, the reading matches how `\sum_{i=1}^n i^2 + 1` is read on paper —
and when a `+` actually follows, the alternative is offered as an ambiguity
rather than silently chosen.

Bounds follow the same logic: with an `of` coming, a bound can be a full
expression; without one, it is tight (`n`, `n - 1`) so it cannot swallow the
body.

## Calculus

| Input | Output |
|---|---|
| `limit as x approaches 0 of sin x over x` | `\lim_{x \to 0} \frac{\sin x}{x}` |
| `limit as x approaches 0 from the right of f` | `\lim_{x \to 0^{+}} f` |
| `derivative of f with respect to x` | `\frac{df}{dx}` |
| `second derivative of f with respect to x` | `\frac{d^2 f}{dx^2}` |
| `derivative of x cubed with respect to x` | `\frac{d}{dx}\left(x^3\right)` |
| `partial derivative of f with respect to x` | `\frac{\partial f}{\partial x}` |

Both limit orders work: `limit as x approaches 0 of f` and
`limit of f as x approaches 0`.

`dx`, `dt`, `du` are differentials inside an integral and ordinary products
(`d · x`) everywhere else.

## Containers

| Input | Output |
|---|---|
| `matrix [1, 2; 3, 4]` | `\begin{bmatrix}1 & 2 \\ 3 & 4\end{bmatrix}` |
| `matrix [[1, 2], [3, 4]]` | same |
| `vector [1, 2, 3]` | column vector |
| `row vector [1, 2, 3]` | row vector |
| `piecewise x if x > 0; -x otherwise` | `\begin{cases}…\end{cases}` |
| `absolute value of x`, `\|x\|` | `\left\lvert x\right\rvert` |
| `norm of v` | `\left\lVert v\right\rVert` |
| `floor of x`, `ceiling of x` | `\lfloor x \rfloor`, `\lceil x \rceil` |

`;` separates matrix rows, `,` separates columns.

## Relations, sets, logic

| Input | Output |
|---|---|
| `x equals y`, `x = y` | `x = y` |
| `x less than or equal to y`, `at most`, `<=` | `x \leq y` |
| `0 < x < 1` | `0 < x < 1` — chains stay flat, not `(0<x)<1` |
| `x is an element of S` | `x \in S` |
| `A is a subset of B` | `A \subseteq B` |
| `A union B`, `A intersect B` | `A \cup B`, `A \cap B` |
| `{1, 2, 3}` | `\left\{1, 2, 3\right\}` |
| `set of all x such that x > 0` | `\left\{x \mid x > 0\right\}` |
| `P and Q`, `P or Q`, `not P` | `P \land Q`, `P \lor Q`, `\lnot P` |
| `P implies Q`, `P if and only if Q` | `P \implies Q`, `P \iff Q` |
| `for all x in R, x squared >= 0` | `\forall x \in R,\; x^2 \geq 0` |
| `there exists x such that x > 0` | `\exists x,\; x > 0` |

## Probability

| Input | Output |
|---|---|
| `probability of A` | `P\left(A\right)` |
| `probability of A given B` | `P\left(A \mid B\right)` |
| `expected value of X` | `\mathbb{E}\left[X\right]` |
| `variance of X`, `covariance of X` | `\operatorname{Var}(X)`, `\operatorname{Cov}(X)` |

## Accents and linear algebra

| Input | Output |
|---|---|
| `x hat`, `x bar`, `x tilde` | `\hat{x}`, `\bar{x}`, `\tilde{x}` |
| `A transpose` | `A^{\mathsf{T}}` |
| `A inverse` | `A^{-1}` |
| `determinant of A` | `\det A` |
| `z conjugate` | `\overline{z}` |

## Unicode

Type it directly and it works: `α β γ`, `∫ ∑ ∏ ∂ ∇`, `≤ ≥ ≠ ≈ ≡`,
`∈ ∉ ⊂ ⊆ ∪ ∩ ∅`, `∀ ∃ ∧ ∨ ¬`, `→ ↦ ⇒ ⇔`, `± ∓ × ÷ ·`, `∞`, `ℕ ℤ ℚ ℝ ℂ`.

## Precedence

Loosest to tightest:

```
iff  <  implies  <  or/xor  <  and  <  not
     <  relations (= < ≤ ∈ ⊆ …)
     <  additive (+ −)
     <  choose
     <  multiplicative (× · / mod, and juxtaposition)
     <  unary (− + ±)
     <  power (right-associative)
     <  postfix (squared, !, ', transpose, subscript)
     <  atoms
```

Juxtaposition sits at the same level as explicit multiplication, so `a / b c`
reads left-to-right as `(a/b)·c` — with the alternative offered as an ambiguity,
because enough people read it the other way.

## Ambiguity

Five constructs admit more than one reading. In each case the parser uses the
documented default, records the alternative, and shows both as rendered
mathematics:

| Kind | Example | Default |
|---|---|---|
| `function-postfix` | `sin x squared` | `sin(x²)` — matches `\sin x^2` |
| `function-juxtaposition` | `sin 2x` | `sin(2x)` |
| `division-juxtaposition` | `a / b c` | `(a/b)·c` |
| `bigop-extent` | `sum … i squared plus 1` | narrow — `+1` outside |
| `root-extent` | `square root of x plus 1` | `√x + 1` — matches `\sqrt x + 1` |

Your choice is stored against a normalised pattern signature, so it survives
edits and applies to the same pattern elsewhere.

## Comments

`#` to end of line. Used in this document's own examples.

## Adding vocabulary

One line in [`lexicon.ts`](../src/core/grammar/lexicon.ts):

```ts
p('is congruent modulo', 'equiv'),
```

No parser change. See [CONTRIBUTING.md](CONTRIBUTING.md).
