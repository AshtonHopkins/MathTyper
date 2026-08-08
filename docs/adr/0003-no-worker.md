# ADR-0003 — No Web Worker, rejected on measurement

**Status:** Accepted

## Context

The brief suggested a Web Worker so live rendering never blocks typing, and the
plan reserved the right to build one. Standard advice for keeping a UI
responsive is to move computation off the main thread.

That advice is about *expensive* computation. Whether it applied here was a
claim about numbers, so the numbers were measured first — including the cost of
the worker itself, which is not free.

## Decision

No worker. Compilation runs synchronously on the main thread on every keystroke,
with no debounce.

`npm run bench`, Node 24 / win32-x64, 131-expression corpus:

```
full compile        p50   3 µs    p95   18 µs
worker round trip   p50  46 µs    p95  62 µs
```

**A `postMessage` round trip costs about four times the entire compile.**

## Consequences

A worker could not have made the editor faster. It would have added latency to
every keystroke, plus an async boundary in the render loop, structured-clone
costs on every result, and a second code path to keep correct.

Instead the effort went into incremental line-level compilation, which addresses
the real scaling axis (document length) rather than an imagined one (per-compile
cost).

The benchmark is committed and rerunnable, so this decision is falsifiable
rather than asserted. Against the 30 ms target the pipeline has roughly 1,600×
of headroom.

One caveat worth stating: the round-trip figure is Node's `worker_threads`, not
a browser `Worker`. They are comparable in shape but not identical. The
conclusion has ~4× of margin, so it is robust to a good deal of measurement
error, but it has not been reproduced in a browser.

## Revisit if

`npm run bench` shows a stage above ~30 µs — a heavier semantic pass, a
computer-algebra step, or a grammar large enough to change the arithmetic. The
same command that made this decision will unmake it.
