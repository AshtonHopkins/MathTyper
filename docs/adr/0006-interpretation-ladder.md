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
③ retrieval ────────────► exact, untrained, owns repeated phrasings
④ model ────────────────► optional, everything left over
⑤ compiler verifies ────► anything that does not parse is discarded
⑥ user approves ────────► readable English, never LaTeX, never auto-applied
```

Each rung is independently testable, explains itself, and degrades to the one
above. Rung ⑤ is why the whole thing is trustworthy: the compiler is an
*independent oracle*, so precision is a property of the system rather than of any
model's weights.

## Consequences

Measured, with zero false alarms across all 149 corpus entries throughout:

| | |
|---|---|
| baseline | 19.7% |
| + retrieval | 24.6% |
| + settled gate | **27.0%** |

Every retrieval gain landed in a category the matcher scored zero on — phrasing,
reordering, dropped-word, preposition. That is the ladder working as designed:
rungs are complementary rather than competing.

**The ordering is load-bearing, and getting it wrong is not a nuance.** The first
version of retrieval made things *worse* — 19.7% down to 9.0% — because the
design said "earlier rungs win" and the implementation did a global confidence
sort, letting a plausible retrieval hit displace a correct typo fix from the rung
above. Confidence is comparable between suggestions from one source and is not a
common currency across sources. Suggestions are now ranked *within* a rung and
concatenated *across* rungs.

The model's remit is now known rather than guessed: everything except typos,
against a measured floor it has to beat. That is a much better position to train
from than "add a model and hope".

## Revisit if

Retrieval saturates. Its ceiling is whatever a user repeats, so it improves with
use and then stops. When the gap between rung ③ and the gold reading stops
shrinking, that residue is exactly the model's training target — and it will be
made of real failures rather than synthetic ones.
