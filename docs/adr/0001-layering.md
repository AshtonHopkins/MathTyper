# ADR-0001 — One package with enforced layers, not a monorepo

**Status:** Accepted

## Context

The brief asked for a modular system with clear ownership between the compiler,
the editor, the renderer and the AI layer. The obvious expression of that is a
monorepo: `packages/core`, `apps/web`, and so on.

But one of the completion criteria was that the project can be cloned and run
from scratch. Cross-package build ordering is the most common way that criterion
fails — a stale `dist`, a workspace link that resolves differently under a
different package manager, a dev server that needs core built before it can
alias it.

## Decision

A single package, with `src/core/**` as a hard boundary: it imports nothing
outside itself. No React, no KaTeX, no CodeMirror, no `window`, no `document`.

Enforced twice, because the two mechanisms fail differently:

- **ESLint** — a `no-restricted-imports` boundary on `src/core/**`.
- **`tests/architecture.test.ts`** — reads the source directly, so it also
  catches dynamic `import()`, bare global access, and new sibling directories
  the lint config has not been told about.

## Consequences

`src/core` runs unmodified in Node — the benchmark and the whole test suite
import it directly, with no build step and no DOM shim. It could be extracted
into a published package by moving the directory, because there is nothing to
untangle.

The cost is that the boundary is a convention backed by tests rather than a
physical impossibility. A determined contributor could add a React import and
would be stopped by CI rather than by the module resolver. In practice a test
that names the violated file is a clearer failure than a resolution error.

## Revisit if

Core needs to ship to consumers on a different release cadence from the app, or
a second application wants to depend on it. At that point the extraction is
mechanical, precisely because the boundary was enforced from the start.
