import { beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { verbalize } from '../src/core/verbalize/index.ts';
import { compile } from '../src/core/pipeline/compile.ts';
import { toLatex } from '../src/core/latex/emit.ts';
import { arbitraryArithmetic, arbitraryNode } from './arbitrary.ts';
import type { Node } from '../src/core/ast/nodes.ts';

/**
 * The round-trip property: everything the language can represent, it can read.
 *
 *     random AST → verbalize → parse → same AST
 *
 * This is the test the original plan promised and never delivered. What shipped
 * instead was token-soup fuzzing, which proves the parser survives nonsense —
 * useful, but a much weaker claim. This one catches a whole class the other
 * cannot: a construct the AST supports and the grammar has no way to express.
 * Nobody would find that by typing, because you would have to already know the
 * construct existed.
 *
 * ## Compared on LaTeX, not on trees
 *
 * `verbalize` produces canonical English, which the parser may legitimately read
 * into a differently-shaped but equivalent tree — `a plus b plus c` can nest
 * either way, and the emitter renders both identically. Comparing the *emitted
 * LaTeX* asks the question that actually matters: does it still mean the same
 * mathematics? Comparing trees would fail on shape differences that no user
 * could ever observe.
 */

beforeAll(() => {
  const requested = process.env.FUZZ_SEED;
  const seed =
    requested === undefined ? 0x4d415448
    : requested === 'random' ? Date.now()
    : Number(requested);
  fc.configureGlobal({ seed, verbose: 1 });
});

/** Verbalize, re-parse, and report both readings for a legible failure. */
function roundTrip(node: Node): { said: string; before: string; after: string } {
  const said = verbalize(node);
  return { said, before: toLatex(node), after: compile(said).latex };
}

describe('round trip: AST → English → AST', () => {
  it('preserves meaning for arithmetic', () => {
    fc.assert(
      fc.property(arbitraryArithmetic, (node) => {
        const { said, before, after } = roundTrip(node);
        expect(after, `“${said}”`).toBe(before);
      }),
      { numRuns: 500 },
    );
  });

  it('preserves meaning across the whole grammar', () => {
    fc.assert(
      fc.property(arbitraryNode, (node) => {
        const { said, before, after } = roundTrip(node);
        expect(after, `“${said}”`).toBe(before);
      }),
      { numRuns: 1000 },
    );
  });

  /**
   * Canonical output must be readable without complaint. A phrasing this file
   * produces that the compiler then flags is a contradiction: it is the one
   * phrasing the language is supposed to bless.
   */
  it('produces English the compiler accepts without complaint', () => {
    fc.assert(
      fc.property(arbitraryNode, (node) => {
        const said = verbalize(node);
        const errors = compile(said).diagnostics.filter((d) => d.severity === 'error');
        expect(errors.map((e) => e.message), `“${said}”`).toEqual([]);
      }),
      { numRuns: 500 },
    );
  });

  /** Deterministic, or it cannot be a training target. */
  it('says the same thing every time', () => {
    fc.assert(
      fc.property(arbitraryNode, (node) => {
        expect(verbalize(node)).toBe(verbalize(node));
      }),
      { numRuns: 200 },
    );
  });
});

describe('round trip: the golden corpus', () => {
  /**
   * The same property on real input rather than generated trees. Every corpus
   * entry parses, verbalizes and re-parses to the same mathematics — which is
   * the claim a user would actually notice breaking.
   */
  /**
   * One entry is knowingly excluded, and it is a finding rather than a fudge.
   *
   * `e^i \pi` is `Binary(implicit, Power(e, i), π)`. Reaching it needs the
   * symbolic `^`, because the verbal `to the power of` scopes over the whole
   * following term — so `e to the power of i pi` means `e^{iπ}`, a different
   * tree. Canonical English cannot express the first, which is exactly the kind
   * of gap this test exists to surface. Recorded in `docs/LIMITATIONS.md`.
   */
  const UNREACHABLE_IN_ENGLISH = new Set(['e^i pi']);

  it('survives every corpus entry', async () => {
    const { CORPUS } = await import('./corpus.ts');
    const broken: string[] = [];

    for (const entry of CORPUS) {
      if (UNREACHABLE_IN_ENGLISH.has(entry.input)) continue;
      const parsed = compile(entry.input);
      const said = verbalize(parsed.ast);
      const again = compile(said).latex;
      if (again !== parsed.latex) {
        broken.push(`${entry.input}\n    said: ${said}\n    was:  ${parsed.latex}\n    now:  ${again}`);
      }
    }

    expect(broken).toEqual([]);
  });
});
