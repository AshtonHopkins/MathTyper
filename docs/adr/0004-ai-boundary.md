# ADR-0004 — AI proposes input, never output

**Status:** Accepted

## Context

The brief asked for AI on ambiguity resolution, parser recovery and unsupported
language, while insisting the deterministic parser stay authoritative. Those
pull against each other: the easiest useful thing a model could do is emit the
LaTeX the parser failed to produce.

## Decision

Three rules, each enforced in code rather than only documented:

**1. AI never produces LaTeX.** A suggestion is rewritten *natural language*
that goes back through the same compiler as anything typed by hand. The proxy's
system prompt says so; the client independently discards any reply containing a
backslash. So the rule survives a model that ignores its instructions.

**2. AI is never in the render path.** It is consulted only after the
deterministic pipeline has produced output and failed to understand something —
gated on hard errors or unrecognised vocabulary, never on a partial parse
(which is what every line looks like while being typed). Debounced 600 ms and
aborted on the next keystroke.

**3. AI never applies itself.** Suggestions are offered; the user accepts them.

The default provider is **offline**: nearest-match against the language's own
vocabulary, no key, no network. The model provider is additive and runs only if
a proxy is started.

## Consequences

The compiler stays the only thing that produces LaTeX, so every output remains
explainable and attributable to a grammar rule. A model cannot route around the
parser even if it tries.

Because the offline provider is the default, the AI layer is never load-bearing:
a user who configures nothing still gets repairs, so the model is an upgrade
rather than a dependency. That is also why the app works with zero configuration
and no network.

The key lives in `tools/proxy/server.mjs` and never reaches the bundle. A key
shipped to a browser is a published key; there is no client-side arrangement
that makes "bring your own key" honest.

The cost is a second process for anyone who wants model suggestions, and a
narrower contract than a model could otherwise fill — it cannot help with
notation the language has no words for, only with getting to words that exist.

## Revisit if

A local inference path removes the proxy, or the suggestion contract needs to
cover constructs outside the lexicon. The `AiProvider` interface is the seam for
both.
