# ADR-0007 — Prose and mathematics are told apart lexically, and the decision is an ambiguity

**Status:** Accepted

## Context

MathTyper was an expression editor: one line, one expression. The goal is
documents — headings, paragraphs and equations together, exported as a real
`.tex` file.

That requires answering a question the app had never had to ask: **is this line
mathematics or prose?**

The obvious answer does not work, and the reason is worth stating precisely.
*Prose compiles.* The normalizer splits every unrecognised word into one
identifier per letter — correct for `xy`, and how it reads on paper — so
`We now prove the theorem by induction` parses cleanly into a product of
twenty-eight variables. No error, no hole, a renderable result. "Did it compile"
carries no information here.

## Decision

Classify lexically, on the signal the compiler already computes: **shattered
words**. Prose is made of words the language does not have; mathematics is made
of words it does.

Scores are counted **per word, not per character or per token**, and both choices
were forced by measurement:

- One misspelling is one shattered word in six; an English sentence is five in
  seven. A character ratio blurs them, because a single long typo covers as many
  characters as several short words.
- The denominator must exclude the letters a shattered word exploded into. A
  typo like `intergal` contributes eight identifier tokens, and counting them
  buries the real mathematics beside it — the line looks like prose *precisely
  because* one word is misspelled. Fixing this took broken-mathematics accuracy
  from 48% to 67%; adding bare single-letter identifiers as weak evidence took it
  to 77%, and correct mathematics to 100%.

**The decision is registered as a `block-mode` ambiguity**, not a new concept. It
therefore inherits the whole existing mechanism: a documented default applied
immediately, an explanation, one click to overrule, and the choice remembered by
normalised pattern rather than literal text. Explicit `$` and `>` markers beat a
recorded choice, because a marker typed a moment ago should not lose to one made
last week.

## Consequences

Measured across the two populations already labelled:

| | |
|---|---|
| correct mathematics (149 corpus) | **100%** |
| prose (16 sentences) | **100%** |
| deliberately broken mathematics (122 eval) | 77% |
| **prose read as mathematics** | **0** |

The bias is asymmetric on purpose. Reading someone's sentence as an equation
silently corrupts their document; missing an equation merely leaves it alone.
Ties go to prose.

**Stability while typing turned out to matter as much as accuracy**, and only an
end-to-end test could have caught it. The editor classifies every prefix of a
line, so the preview blanked partway through typing `integral` — `int`, `integ`
and `integr` are all words the lexicon does not have. A trailing fragment that
could still become vocabulary is now discounted: `integ` is a prefix of
`integral`, while `intergal` is a prefix of nothing and still counts. The same
applies one level up for multi-word phrases, where `for` alone shatters on the
way to `for all`. Flips across every prefix of seven expressions: **18 → 0**.

Blocks are a *view over lines*, so the line stays the unit of compilation and
caching. Grouping is free and a keystroke still costs one compile regardless of
document length.

## Revisit if

The 77% on broken mathematics starts to hurt in practice. The residue is lines
where the only mathematical word is the misspelled one — `x squarred` has no
operator left to count. If that becomes a real complaint, the answer is
stickiness (a line that was mathematics stays mathematics while being edited)
rather than a better lexical score, because no lexical signal survives the word
carrying all the meaning being wrong.
