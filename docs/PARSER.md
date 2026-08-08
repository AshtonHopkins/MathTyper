# Parser specification

Implementation: [`src/core/parser/`](../src/core/parser/).

## Shape

Recursive descent with Pratt-style precedence climbing, hand-written. Three
invariants hold for *any* input, and the fuzz suite exists to keep them true:

1. **It never throws.** Every failure becomes an `Incomplete` or `Error` node
   plus a diagnostic.
2. **It always terminates.** Every loop either consumes a token or breaks;
   `guard()` catches any path that would otherwise spin.
3. **Spans nest.** A child's span never escapes its parent's, so every
   span-driven editor feature can trust the tree.

The third matters more than it looks. Span violations are invisible in the
LaTeX output and corrupt everything downstream — squiggles land on the wrong
words, ambiguity chips attach to the wrong phrase. `checkSpanNesting` is
asserted over thousands of random inputs precisely because it cannot be caught
by reading the output.

## Files

| File | Responsibility |
|---|---|
| `stream.ts` | Cursor over tokens. Reads past the end return a synthetic `eof` rather than `undefined`, which removes null checks from every lookahead. |
| `parser.ts` | The precedence chain, primaries, functions, big operators, calculus, recovery, ambiguity. |
| `constructs.ts` | Container grammars — matrices, vectors, sets, piecewise, quantifiers, delimiters. |
| `context.ts` | The interface `constructs.ts` needs from the parser. Keeps the dependency one-directional. |

`constructs.ts` came out of `parser.ts` because those grammars only ever call
back into `parseExpression` — a real seam. What remains is deliberately one
file: the precedence chain, the bounded-extent rule and the ambiguity sites are
the same decision viewed three ways, and splitting them would mean widening
`ParserContext` until it were the class again.

## Precedence chain

Each level calls the next-tighter one. Loosest first:

```
parseExpression       quantifiers, then ↓
parseIff              iff                      left
parseImplies          implies                  right
parseOr               or, xor                  left
parseAnd              and                      left
parseNot              not (prefix)
parseRelation         = ≠ < > ≤ ≥ ∈ ⊆ …        flat chain
parseAdditive         + − ±                    left
parseChoose           choose
parseMultiplicative   × · / mod, juxtaposition left
parseUnary            − + ± (prefix)
parsePower            ^                        right
parsePostfix          squared ! ' ᵀ ⁻¹ _
parsePrimary          atoms and constructs
```

### Relations are flat

`0 < x < 1` produces one `Relation` node with three operands and two operators,
not a tree implying `(0 < x) < 1`. Chained comparison is how mathematicians
write, and flattening it keeps the emitter — and any future evaluator — honest
about what was meant.

### Juxtaposition

Implicit multiplication sits at the multiplicative level, so `a / b c` is
`(a/b)·c`. `canStartJuxtaposition()` decides when a factor may begin, and
deliberately excludes `+`/`−` — otherwise every subtraction would become a
product.

## Contextual suppression

Three counters make a token's meaning depend on where it appears. Each exists
because a token is genuinely structural in one place and an operator in another:

| Counter | Set while | Effect |
|---|---|---|
| `suppressOver` | parsing the numerator of `fraction A over B` | `over` stops being infix, so the keyword form reserves its own `over` |
| `suppressOf` | parsing a bound, or a tight operand | `of` stays structural — `sum from 1 to n of …` does not parse `n` applied to the body |
| `barDepth` | inside `\|…\|` | a `\|` closes rather than opens, so `\|x\|` is not `\|x · \|…\|` |
| `integralDepth` | inside an integral | `dx` is a differential; outside, it demotes to `d · x` |

Each of these was a real bug before it was a counter.

## Bounded extent

The subtlest rule in the grammar: how far does a big operator's body reach?

```
with "of"      → body is a full additive expression
without "of"   → body is one multiplicative term
```

Saying "of" is how a speaker marks scope. Without it, the reading matches how
`\sum_{i=1}^n i^2 + 1` is read on paper. When a `+` or `−` actually follows in
the no-`of` case, both readings are registered as a `bigop-extent` ambiguity
rather than one being silently chosen.

Bounds use the same signal via a **bounded lookahead**: `hasUpcomingOf()` scans
up to 40 tokens for an `of` before a terminator. If one is coming, the bound may
be a full relation, because the `of` will stop it. If not, the bound is tight
(`n`, `n − 1`, `i = 1`) so it cannot swallow the body.

Without that lookahead, `sum from i equals 1 to n i squared plus 1` parses its
upper bound as `n i² + 1` and leaves nothing to sum.

## Verbal versus symbolic exponents

`Token.verbal` records whether an operator came from an English phrase or a
symbol, and exponentiation reads it:

```
e^i\pi          → e^i · π      symbolic: ^ takes one token, as in LaTeX
e to the i pi   → e^{iπ}       verbal: speech scopes over the whole term
```

Both are correct for their notation. Nothing else in the grammar depends on
`verbal`, but this one case is common enough — `e to the i pi` — to be worth the
field.

## Error recovery

Failure is representable, not exceptional:

- **`Incomplete { expected, partial? }`** — the parser knows what should come
  next and it is not there yet. This is the normal state of a line being typed:
  every character of "integral from" passes through it. Emits `\square`.
- **`Error { message, raw }`** — input that could not be interpreted at all.
  The text is preserved and echoed so the user can see exactly what was
  rejected. Emits red text.

`parsePrimary` always consumes the offending token before returning an `Error`,
which is what guarantees progress and therefore termination.

At the top level, trailing input that could not attach to anything is wrapped
into a `List` rather than discarded — so nothing the user typed silently
vanishes.

## Ambiguity

At each ambiguous decision point the parser calls:

```ts
ambiguity.choose(kind, span, question, choices, defaultId) → chosen id
```

and continues immediately with whatever comes back. It never waits, never
branches into a parse forest, never asks the user mid-keystroke. That is what
keeps the pipeline synchronous and sub-millisecond while still honouring "never
silently guess" — the guess is recorded, surfaced, and reversible.

A resolution is keyed by **signature**, not position. The signature is the
ambiguity kind plus the ambiguous text, with three normalisations: whitespace
collapsed, case folded, and **every standalone variable replaced by `_`** (both
single letters and Greek letter names). So:

```
sin x squared      →  function-postfix:sin _ squared
sin theta squared  →  function-postfix:sin _ squared
a / b c            →  division-juxtaposition:_ / _ _
```

Offsets shift on every edit, so an offset-keyed choice would be forgotten as
soon as the user typed anything before it. Normalising variables matters just as
much: the user's preference is about how `fn <var> squared` reads, not about `x`
specifically, and asking again for every variable they ever write would be a
worse experience than guessing. One decision covers the pattern.

Different constructs stay distinct — `sin x squared` and `cos x squared` do not
share a signature.

Previews are produced by re-running the whole compiler with one signature
pinned (`compileWithChoice`). A compile is ~7 µs, so rendering a live preview
per option costs less than the click that requested it — and no parse forest is
needed.

The five detected classes and their defaults are tabulated in
[LANGUAGE.md](LANGUAGE.md#ambiguity).

## Emitter agreement

`latex/emit.ts` mirrors the precedence ladder. The two must agree or
round-tripping breaks: the parser decides what binds to what, and the emitter's
job is to write LaTeX that reads back the same way. `emit(node, minPrec)` wraps
a subtree exactly when its precedence is looser than its position allows —
never "just in case", so `x + 1` does not come back as `\left(x\right) + 1`.

Two emitter rules are worth knowing because they were bugs first:

- **`scriptBase()`** braces any base that already carries a script.
  `A^{\mathsf{T}}^{\mathsf{T}}` is a hard KaTeX error and is reachable from
  "A transpose transpose". Primes count — a prime *is* a superscript.
- **`KATEX_BUILTIN_FUNCTIONS` is an allow-list**, not a deny-list. Anything
  unlisted becomes `\operatorname{…}`. The inverse fails open: adding `im` to
  `FUNCTIONS` silently emitted the undefined command `\im`.

Both were found by the fuzzer, not by review.
