# Collecting evaluation data

Everything MathTyper claims about interpretation is measured against 122
failures **I wrote**. The failure *modes* come from probing the real compiler,
but the phrasings are one person's imagination, and a measurement drawn from the
same imagination as the thing it measures is not really a measurement.

This is how to fix that. It needs about fifteen minutes from each person.

---

## What to ask for

> Take three or four equations from work you are actually doing. For each one,
> write how you would *say it out loud* to a colleague — as one line of plain
> English, first thing that comes to mind, no editing.
>
> Then write what it should come out as, in whatever form is easiest for you:
> LaTeX, a description, a photo of the whiteboard. Anything I can check against.

That is the whole request.

### Do not ask for mistakes

The instinct is to ask for "examples of bad input", and it produces useless data.
People asked for errors write errors they think are plausible, which is a
performance of a mistake rather than a mistake. Asked to write naturally, they
write naturally — and whatever the compiler then fails on is a **real** failure.

### Do not correct them

If someone asks "should I write it like this?", the answer is "write it however
you would". A phrasing that seems obviously wrong to me is exactly the datum
worth having.

### Equations from their own work

Not textbook examples, and not mathematics chosen to be interesting. The point is
to sample the notation people actually use in their field — statistics writes
`E[X | Y]`, physics writes `ẍ`, and neither appears in a corpus written by
someone thinking about calculus.

---

## The format

One file per person, at `tests/eval/human/<field>-<name>.jsonl`, one JSON object
per line:

```json
{"typed": "the expectation of X given Y", "meant": "E[X | Y]", "field": "statistics", "author": "sam"}
{"typed": "x double dot plus omega squared x equals nought", "meant": "\\ddot{x} + \\omega^2 x = 0", "field": "physics", "author": "sam"}
```

| Field | Meaning |
|---|---|
| `typed` | Exactly what they wrote. **Verbatim** — do not fix spelling or spacing. |
| `meant` | The intended mathematics, in any checkable form. |
| `field` | For reporting accuracy per domain. |
| `author` | A first name or initials is plenty. |

Names are only used to group the split, and nothing here is transmitted anywhere
— these files sit in the repository and are read by the test suite.

---

## How it is used, and why the rules matter

### Human data goes to evaluation, never to training

Training needs tens of thousands of examples and can be synthetic. Evaluation
needs a few hundred and must be independent. A few hundred human examples is
nowhere near enough to train on and is *plenty* to measure with — and
measurement is the part that is currently broken. Spending scarce independent
data on training would burn the only honest instrument to slightly improve a
model that has plenty of data already.

### The split is by person, never at random

Five people giving forty examples each, shuffled and split, means training on a
style and testing on the same style. Grouping by author means testing against
phrasing never seen — which is the actual question being asked.

### Both sets are reported, separately and permanently

The authored 122 stay as a fast regression guard in CI. The human set becomes the
headline. **The gap between them is the circularity**, quantified rather than
argued about: if the model scores far better on mine than on theirs, that
difference is the measure of how much it learned my imagination.

---

## Running it

```bash
npm run eval                 # authored set — the CI regression guard
npm run eval -- --human      # peer set, reported per field and per author
```

The ingestion path exists and is empty. Nothing in the project blocks on this
data arriving; every number is simply labelled directional until it does.
