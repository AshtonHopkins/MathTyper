# Performance

Every number here comes from `npm run bench`
([`bench/index.ts`](../bench/index.ts)) and is reproducible. Environment:
Node v24.13.0, win32/x64, 149-expression corpus, 200 rounds per stage after a
20-round warm-up.

## Pipeline latency

| Stage | p50 | p95 | p99 | max |
|---|---|---|---|---|
| scan | 1 µs | 2 µs | 4 µs | 670 µs |
| scan + normalize | 2 µs | 3 µs | 5 µs | 356 µs |
| … + parse | 2 µs | 6 µs | 13 µs | 553 µs |
| … + validate | 2 µs | 6 µs | 9 µs | 351 µs |
| **full compile** | **7 µs** | **18 µs** | **35 µs** | 1.19 ms |
| emit only (from parsed) | 3 µs | 6 µs | 11 µs | 611 µs |
| KaTeX render (uncached) | 30 µs | 95 µs | 179 µs | 599 µs |
| Web Worker round trip | 46 µs | 87 µs | 292 µs | 97 ms |

The `max` column is garbage collection and JIT deoptimisation, not a slow path
in the compiler — it appears in every row including `scan`, which does almost
nothing.

**Full compile got slower, and it is worth saying why rather than quietly
restating the number.** It was 3 µs p50 / 8 µs p95 before shattered-word
detection was added; it is now 7 µs / 18 µs. Roughly double. `checkVocabulary`
walks the token stream on every compile looking for runs of single-letter
identifiers with touching spans.

That cost buys the repair gate's recall on misread input going from 31% to 75%,
and it is what makes document mode possible at all — the same signal tells prose
from mathematics. Against a 30 ms budget, doubling 8 µs is not a decision that
needs agonising over. It is recorded here because a benchmark that only gets
updated when the number improves is not a benchmark.

## Against the target

The brief asked for under **30 ms** from keystroke to rendered output. The
compiler is at **18 µs p95** — roughly 1,600× under budget. Even including an
uncached KaTeX render, the whole path is ~110 µs, still 270× under.

Typing the reference expression one character at a time:

```
3,200 keystrokes
per keystroke — p50 13 µs, p95 37 µs, max 1.09 ms
```

Every prefix compiles. There is no debounce anywhere in the render path.

## The Web Worker decision

The plan reserved the right to move compilation off the main thread if it proved
too slow. It measured the cost of doing so first:

```
full compile      p95   18 µs
worker round trip p50   46 µs
```

**A `postMessage` round trip costs ~2.6× more than the entire compile.** Moving
compilation into a worker could not make the editor faster — it could only add
latency, while introducing a second code path, an async boundary in the render
loop, and structured-clone costs on every result.

So there is no worker, and the benchmark that says so is committed and rerunnable.
If the language ever grows a stage that changes the arithmetic, the same command
will say so. ([ADR-0003](adr/0003-no-worker.md))

This is the one place the plan explicitly deferred to measurement, and the
measurement came back the opposite way from the usual intuition. Worth stating
plainly: *the common advice to offload work to a worker is wrong at this scale.*
Below roughly 30 µs of work, the transport dominates.

## Where the time actually goes

KaTeX is the expensive stage — 30 µs p50, an order of magnitude more than the
whole compiler. Two caches address it:

- **Render cache** keyed on the *emitted LaTeX*, not the source. Most keystrokes
  change the source without changing the output (whitespace, a synonym, a word
  still being typed), so those become a map lookup instead of a re-render.
- **Line cache** keyed on line content, so a keystroke recompiles one line
  regardless of document length.

Both are bounded (200 and 500 entries) and evict oldest-first, which for typing
is also least-recently-used.

Honest framing: at ~7 µs per compile, a 100-line document would recompile fully
in under a millisecond without the line cache. It is not what makes the editor
fast — it is what keeps it fast as documents grow past what anyone has currently
tried.

## Memory

```
Heap retained by 2,980 compile results: 3,774 KB
  ≈ 1.27 KB per compiled expression
```

An expression retains its AST, token stream, diagnostics and LaTeX for about
1.2 KB. A 500-line document with everything cached is well under a megabyte.

*Measurement note:* this needs `--expose-gc` (the `npm run bench` script passes
it) and several drain passes. An earlier version called `gc()` once and reported
a **negative** retained size, because one call is a hint rather than a command
and left a partial heap behind. A negative number is at least obviously wrong;
the more dangerous failure would have been a plausible one.

## Bundle size

```
dist/assets/index.js    860 kB   (268 kB gzipped)
dist/assets/index.css    41 kB   ( 11 kB gzipped)
KaTeX fonts             ~1.1 MB  (woff2/woff/ttf, loaded on demand by the browser)
```

Honest assessment: **the JavaScript bundle is larger than it should be.** KaTeX
and CodeMirror together account for the bulk of it. The compiler itself is a
small fraction — `src/core` is a few tens of kilobytes.

This has not been optimised, and it is the clearest remaining performance gap.
Route-splitting KaTeX behind a dynamic import so the editor becomes interactive
before the renderer loads is the obvious first move; see
[ROADMAP.md](ROADMAP.md). Nothing in the current architecture prevents it.

## The desktop shell

Measured on Windows 11, release build, 2026-08-08:

| | |
|---|---|
| Binary | **5.2 MB** |
| Installer (NSIS) | **3.0 MB** |
| Working set, idle with a document loaded | **30–34 MB** |
| First `cargo build --release` | 12 min 27 s |

The bundle-size problem above is a browser problem, and shipping as a desktop app
sidesteps most of it: the 271 kB of gzipped JavaScript is read from local disk
rather than fetched, so it never costs a network round trip. It still costs parse
time, and code-splitting KaTeX remains the right fix.

For comparison, the same application under Electron would ship Chromium and Node
— conventionally a ~150 MB installer and ~250 MB resident. Tauri uses the
platform's own webview instead, which is where the ~50× difference comes from.
That was the deciding argument for Tauri over Electron, against the real cost of
adding Rust to the contributor toolchain.

**Only Windows has been built.** macOS and Linux targets are declared and
unexercised; see [LIMITATIONS.md](LIMITATIONS.md).

## Reproducing

```bash
npm run bench                 # deterministic seed
npm run eval                  # repair accuracy against the 122-case set
FUZZ_SEED=random npm test     # explore new fuzz inputs
npm run tauri:build           # binary and installer sizes
```

The fuzz suite is seeded by default so a failure is reproducible and CI does not
go red for reasons nobody can re-create. `FUZZ_SEED=random` explores further —
worth doing after grammar changes, since new seeds are how the
double-superscript and `\operatorname` bugs were found in the first place.
