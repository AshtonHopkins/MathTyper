# Architecture decision records

One file per decision that shaped the system. Each records what was decided,
what the alternatives were, and — most usefully — what would make us revisit it.

| # | Decision | Status |
|---|---|---|
| [0001](0001-layering.md) | One package with enforced layers, not a monorepo | Accepted |
| [0002](0002-ambiguity.md) | Ambiguity is recorded data, not a modal dialog | Accepted |
| [0003](0003-no-worker.md) | No Web Worker — rejected on measurement | Accepted |
| [0004](0004-ai-boundary.md) | AI proposes input, never output | Accepted |
| [0005](0005-handwritten-parser.md) | A hand-written parser, not a generated one | Accepted |
| [0006](0006-interpretation-ladder.md) | Interpretation is a ladder, and the model is its last rung | Accepted |
| [0007](0007-document-mode.md) | Prose and mathematics told apart lexically; the decision is an ambiguity | Accepted |

Three of these were settled by measurement rather than argument — [0003](0003-no-worker.md)
(a worker would have *added* latency), [0006](0006-interpretation-ladder.md) (the
model was demoted after the baseline came in at 19.7%), and [0007](0007-document-mode.md)
(the obvious classifier does not work, because prose compiles). Each records the
number that decided it.
