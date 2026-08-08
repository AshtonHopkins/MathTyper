# ADR-0005 — A hand-written parser, not a generated one

**Status:** Accepted

## Context

The brief offered Tree-sitter, Lezer, or a custom recursive-descent parser.
Both generators are excellent, actively maintained, and give incremental parsing
for free — which sounds exactly right for a live editor.

## Decision

Hand-written recursive descent with Pratt-style precedence climbing.

Three reasons, in order of weight:

**Error recovery is a first-class requirement, not a fallback.** Every prefix of
every expression must compile, because a half-typed line is the *normal* state
of the document. In a generated parser recovery means error productions in the
grammar; here it means `Incomplete` is an ordinary node kind and every parse
function has a defined behaviour when input runs out.

**Ambiguity must be surfaced, not suppressed.** Generator conflicts are things
you resolve at build time to make the grammar deterministic. Here ambiguity is a
product feature — it needs to reach the UI with alternatives and a signature.
That is a strange thing to ask a generator for.

**Natural-language mathematics is context-sensitive in ways a declarative CFG
fights.** `squared` is postfix; `of` changes how far an operator's body reaches;
integral bodies terminate at their differential; `dx` is a differential inside
an integral and a product outside one; a spoken exponent scopes differently from
a symbolic one. Each is a few lines of parser state and an awkward grammar
rewrite.

Incremental parsing — the generators' strongest card — turned out not to matter:
a full compile is ~7 µs, and line-level memoisation covers document scaling
(ADR-0003).

## Consequences

Total control over the two hard requirements, at the cost of writing and
maintaining the grammar by hand. `parser.ts` is 1,360 lines and carries a
documented exception to the module-size limit.

The mitigation is testing rather than structure: 131 golden corpus pairs each
rendered through KaTeX for real, plus property-based fuzzing that asserts the
parser never throws, always terminates, and always produces well-nested spans.
The fuzzer has caught bugs review did not.

## Revisit if

The grammar roughly doubles. At that size the hand-written approach stops paying
for itself, and the honest move would be a generated core with a hand-written
recovery and ambiguity layer on top.
