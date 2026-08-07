# ADR-0002 — Ambiguity is recorded data, not a modal dialog

**Status:** Accepted

## Context

`sin x squared` has two valid readings: `sin(x²)` and `(sin x)²`. So do
`a / b c`, `sum … i squared plus 1`, and `square root of x plus 1`. The brief
was explicit: never silently guess — detect, present options, let the user
choose, record the choice.

The literal reading of that is a prompt. It is also unusable: the parser runs on
every keystroke, so a modal would fire mid-word, and "detect" would mean
blocking the very output the user is typing toward.

## Decision

The parser resolves ambiguity **inline and immediately**, and records what it
did. At each ambiguous decision point:

1. Consult recorded resolutions for this pattern.
2. If none, use a **documented default** and continue without pausing.
3. Record the site, the alternatives, and which was used.

The editor surfaces unresolved sites in a panel — never a modal — with each
option rendered as real mathematics, so the choice is made by looking rather
than by reading a description. Previews come from re-running the compiler with
one choice pinned (~8 µs), so no parse forest is needed.

Resolutions are keyed by a **normalised pattern signature** rather than by
source offsets: the ambiguity kind plus the ambiguous text, whitespace-collapsed,
case-folded, and with every standalone variable (single letters and Greek names)
replaced by `_`.

## Consequences

Output always exists and typing never blocks. The promise is kept in a stronger
form than a prompt would give: the guess is not merely disclosed, it is
*reversible*, and it generalises — choosing `(sin x)²` once also settles
`sin y squared`.

Signature keying is why. Offsets shift on every edit, so an offset-keyed choice
would be forgotten the moment the user typed anything before it.

The cost is that resolutions are global and permanent, with no review UI. An
early wrong choice is currently hard to undo — see
[LIMITATIONS.md](../LIMITATIONS.md) and the roadmap item for a resolutions panel.

## Revisit if

Re-parsing with a pinned choice stops being cheap. The design assumes previews
cost less than the click that requested them; if a compile grew to milliseconds,
maintaining an actual parse forest would start to look reasonable.
