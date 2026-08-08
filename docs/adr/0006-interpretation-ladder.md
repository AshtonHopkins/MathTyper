# ADR-0006 — Interpretation is a ladder, and the model is its last rung

**Status:** Accepted

## Context

The deterministic compiler handles what the lexicon covers. Everything else was
handled by one thing: edit-distance repair against the phrase registry. The
natural next step looked like "add a model", and the plan was written that way —
a small fine-tuned network as the centrepiece of interpretation.

Before building it we measured. 122 hand-authored real failures, eleven
categories, each with a verified gold reading. The result was not what the plan
assumed:

| | repaired |
|---|---|
| typos | **85%** |
| everything else | **~5%** |
| overall | **19.7%** |

The zeros are structural, not a tuning failure. Edit distance cannot move a
word, so `the integral of f from a to b` is permanently out of its reach no
matter how good the matcher gets.

Two other things fell out of the measurement. Of the 122 failures, 32 never
reached the repair layer at all — the gate did not fire. And of sixteen
realistically *misread* inputs, eleven produced no diagnostic whatsoever:
`antiderivative` was silently read as a product of fourteen variables, which
parses, validates and renders.

## Decision

Interpretation is a ladder of rungs, cheapest first, each allowed to answer
before the next is asked. **The model is the last and smallest component, not the
centrepiece.**

```
① deterministic compile ──► success, ~7 µs
② typo fix, Levenshtein ──► instant, offline, owns typos
③ rewrite rules ────────► exact, deterministic, owns known phrasings
④ retrieval ────────────► exact, untrained, owns repeated phrasings
⑤ model ────────────────► optional, everything left over
⑥ compiler verifies ────► anything that does not parse is discarded
⑦ user approves ────────► readable English, never LaTeX, never auto-applied
```

Rung ③ was added after the residue was enumerated: roughly half of what the
matcher could not fix was phrase synonyms and slot templates — `the reciprocal
of x` means `1 over x` every time. That is a lookup, and a model that gets it
right 95% of the time would be worse than a rule that never gets it wrong.

**Rung ③ is not gated like the others.** The gate asks whether the compiler
failed, and the hardest failures are the ones where it did not: `the product of
a and b` compiles cleanly into a big-operator product over a conjunction. A
matching rule is its own detection, and since every proposal is compiled before
being offered, letting it speak costs nothing and recovered 7 cases the gate had
been hiding.

Each rung is independently testable, explains itself, and degrades to the one
above. Rung ⑤ is why the whole thing is trustworthy: the compiler is an
*independent oracle*, so precision is a property of the system rather than of any
model's weights.

## Consequences

Measured against 122 hand-written failures, with **zero** false alarms across
every corpus entry throughout:

| | resolved | precision |
|---|---|---|
| baseline — edit distance alone | 19.7% | — |
| + retrieval | 24.6% | — |
| + settled gate | 27.0% | 36.2% |
| + domain fixes and synonyms | 32.0% | 36.2% |
| + rewrite rules | 43.4% | 50.0% |
| + ungating rewrites | **49.2%** | **52.0%** |

Every gain landed in a category the rung above scored zero on. That is the ladder
working as designed: rungs are complementary rather than competing, and each one
is answering what the previous one structurally cannot.

**Precision is reported alongside, because hits alone are blind to the cost that
matters most.** A confident wrong suggestion scores identically to offering
nothing, while being far worse — it is what teaches people to ignore the panel.
That number settled an argument: retrieval once answered `the reciprocal of x`
with `derivative of f with respect to x`, and two filters built to stop it both
*lost* on the measurement (37 and 36 resolved against 39, precision flat). Both
were dropped. The real fix was upstream — a rewrite rule handles that phrase now,
so retrieval never sees it.

**The ordering is load-bearing, and getting it wrong is not a nuance.** The first
version of retrieval made things *worse* — 19.7% down to 9.0% — because the
design said "earlier rungs win" and the implementation did a global confidence
sort, letting a plausible retrieval hit displace a correct typo fix from the rung
above. Confidence is comparable between suggestions from one source and is not a
common currency across sources. Suggestions are now ranked *within* a rung and
concatenated *across* rungs.

The model's remit is now known rather than guessed. **It has to beat 49.2%**, and
what remains is enumerated: reordering, hard rewrites, phonetic spellings,
half-remembered LaTeX, and dropped structural words that leave input lexically
perfect and structurally wrong. That is a far better position to train from than
"add a model and hope".

It also changes which architecture is right. An earlier draft of this ADR
proposed an encoder edit-tagger, on the grounds that most repairs are
token-aligned substitutions. After the rules absorbed the token-aligned half,
the residue is dominated by reordering and restructuring — precisely what
token-aligned tagging cannot do. Seq2seq is the prediction now, and the
prediction gets measured rather than assumed.

## Revisit if

Retrieval saturates. Its ceiling is whatever a user repeats, so it improves with
use and then stops. When the gap between rung ④ and the gold reading stops
shrinking, that residue is exactly the model's training target — and it will be
made of real failures rather than synthetic ones.

The rule set stops paying. Forty-five rules bought 22 points, but rules are
written from failures somebody noticed, so the curve flattens as the obvious ones
run out. When a new rule stops moving the number, that is the signal that the
remaining gap needs generalisation rather than enumeration — which is the one
thing a model can do that a lookup table cannot.
