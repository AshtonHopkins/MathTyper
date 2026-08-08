# Roadmap

Where MathTyper goes next, ordered by value per unit of risk. Each item says what
it unblocks, what it costs, and what would make it a bad idea — because "would be
nice" is not a plan.

**Where things stand.** The compiler resolves 49.2% of 122 hand-written real
failures with no model involved, at 52% precision and zero false alarms across
173 corpus entries. It ships as a 5.2 MB Tauri binary running in ~30 MB. 628
tests, 19 end-to-end.

---

## The short version

| | Item | Why it is where it is |
|---|---|---|
| 1 | [Keyboard-first interaction](#1-keyboard-first-interaction) | Smallest item here, and partly a correctness problem rather than polish |
| 2 | [A LaTeX reader](#2-a-latex-reader) | Pays three times over — the single highest-leverage thing on this list |
| 3 | [Finish the model](#3-finish-the-model) | Apparatus is built; needs a GPU and an afternoon. Runs in parallel with everything else |
| 4 | [Documents, properly](#4-documents-properly) | The largest, and much easier once (2) has landed |
| 5 | [Everything else](#5-everything-else) | Known gaps, honestly listed |

**Do this first, before any of them:** send `docs/COLLECTING.md` to a few people.
It takes them fifteen minutes each and it is the only item gated on *calendar*
time rather than work. Every number in this project is currently measured against
an evaluation set one person wrote, and until some independent data exists,
nothing here can be judged on evidence.

---

## 1. Keyboard-first interaction

The brief said this should feel closer to VS Code than to ChatGPT. It does when
you are typing and stops when you are not: choosing between two readings of
`sin x squared` means noticing a chip, moving to a side panel, and clicking.
That breaks the flow of typing to do the one thing the product is proudest of.

### The model to copy is the quick fix

VS Code's `Ctrl+.` is exactly right for this. The cursor is already on the
ambiguous span; the menu opens *there*, arrow keys move, `Enter` commits, `Esc`
dismisses. Nothing moves the hands off the keys.

| Binding | Does |
|---|---|
| `Ctrl+.` | Open interpretations for the span at the cursor |
| `↑ ↓` `Enter` `Esc` | Move, commit, dismiss |
| `Tab` | Accept the top repair suggestion |
| `Alt+]` / `Alt+[` | Cycle suggestions without accepting |
| `F8` / `Shift+F8` | Jump to next/previous diagnostic |
| `Ctrl+Shift+M` | Toggle this line between mathematics and prose |
| `Ctrl+Shift+P` | Command palette |

Each option should render as real mathematics inside the widget, the way the
panel already does — the choice is made by *looking*, and that should not be the
thing lost by moving to the keyboard.

### One piece of this is a bug, not a preference

The block mode toggle (`¶` / `∑`) appears on hover. It is reachable by `Tab`
because of a `:focus-visible` rule, but reaching the fifth block means tabbing
through four others. For anyone not using a mouse that is not a real path, and
the same applies to a screen reader. `Ctrl+Shift+M` on the current line fixes it
properly.

**Cost:** small — the ambiguity records already carry spans, and the resolution
store already exists. Most of the work is a CodeMirror widget and a keymap.

**Risk:** almost none. It cannot regress the compiler.

---

## 2. A LaTeX reader

`latexToAst` for the subset the AST already covers — roughly 400 lines. The
highest-leverage item here because it pays three separate times.

**As a feature.** The obvious missing door. Paste the LaTeX you already have and
keep editing it in English. For anyone with existing work, its absence is the
reason not to try MathTyper at all.

**As training data.** With `verbalize` already built, `latexToAst` closes the
loop: any public LaTeX corpus becomes `(real mathematics → canonical English)`
pairs. That is the only credible answer to the fact that the training data is
currently one person's idea of how people write.

**As a measured gap.** `latex-input` is one of three evaluation categories
scoring **0%** — `\int_0^1 x^2 dx` needs a reader that does not exist, and no
amount of tuning the existing rungs reaches it.

The subset is the point. It does not need to read all of LaTeX to be useful; it
needs to read the constructs the AST already models, and fall back to
`RawLatexNode` — which exists for exactly this — for everything else.

> An earlier version of this document listed a LaTeX importer under *both*
> "Next" and "Deliberately not planned". The second was written before
> `verbalize` existed, when a reader bought only the feature and not the data.
> That changed; this entry supersedes it.

**Cost:** real. A second parser, though a much smaller one, plus a test corpus.

**Risk:** scope creep. LaTeX is unbounded and the temptation is to keep going.
The discipline is a fixed subset with an escape hatch, and a test that asserts
anything unhandled becomes `RawLatex` rather than an error.

---

## 3. Finish the model

Everything is built except the training run, which needs the GPU machine.

```bash
pip install -r model/requirements.txt
python model/prune.py    --data data/train.jsonl      # 15.6M → ~8.2M params
python model/train.py    --data data/train.jsonl --out model/out
npm run model:inputs
python model/evaluate.py --model model/out --eval-inputs model/out/eval-inputs.json
npm run model:score
```

**The bar is 49.2%.** `score-model.ts` prints it next to the result. A model that
does not clear it does not ship, and that is a real finding rather than a
failure.

### Re-measure the residue before training

The architecture decision — seq2seq over an encoder edit-tagger — was made
against the *pre-rules* residue, when reordering and restructuring dominated.
Phase A then removed 45 patterns, and what is left may have a different shape.
Half an hour with `npm run eval -- --failures` before spending a training run is
cheap insurance against training the wrong architecture.

### What to do when the held-out number comes back low

It might. Synthetic-only data has a real ceiling, and the honest planning
assumption is that held-out pattern accuracy is disappointing.

That is not the end of the model. It is an argument for a **smaller job**:
instead of generating a repair, rank candidates the deterministic rungs already
produced. The output space collapses to a handful of options, the model cannot
invent vocabulary, and it needs far less data to be useful. Rung ② produces
candidates by edit distance and picks wrong in a way context would fix —
`sum for i equals 1 to n` should be `from`, and the matcher picks `or`.

Roughly 19% of the original residue was that shape. Worth re-measuring now.

### Then integration

`src-tauri/src/infer.rs` gains an `ort` session and beam search (k=4), returning
candidates to TypeScript. **All ranking and verification stay in TS**, where the
compiler is. Model weights bundle as a Tauri resource; nothing is downloaded.
The artifact pins a lexicon hash and loading refuses a mismatch.

**Cost:** an afternoon on a GPU, plus a day for the Rust side.

**Risk:** the honest one is that an 8M model cannot restructure sentences, and
that a beam search on CPU costs more latency than the 600 ms debounce allows.
Both are measurable before any of it ships.

---

## 4. Documents, properly

The block model (`Heading | Math | Prose | Blank`) handles a linear document.
Becoming something you would write a paper in needs considerably more.

### What is missing, roughly in order of how much it is missed

| | Notes |
|---|---|
| **Real PDF output** | Today this is `window.print()`. See below — this is the keystone. |
| **Environments** | `theorem`, `proof`, `align`, `itemize`, `figure`, `table`. The `Block` union already declares an `Environment` arm; only the stub exists. |
| **Cross-references** | `\label` / `\ref`, equation numbering, "see equation (3)". Needs document-wide symbol scope, which is also on the list for ambiguity resolution. |
| **Nesting** | Blocks are a flat list. Sections containing subsections containing environments needs a tree. |
| **Citations** | BibTeX parsing, `\cite`, a bibliography. Large and well-understood. |
| **Preamble control** | Packages, custom macros, document class. |
| **Tables** | The worst part of LaTeX by common consent, and therefore the biggest opportunity for a natural-language front end. |
| **Figures** | Insertion, placement, captions. |
| **Outline and navigation** | Jump to section; and with SyncTeX, click the PDF to reach the source. |
| **Templates** | article, report, thesis, IEEE. |
| **Multi-file projects** | `\input` / `\include`, chapters. |

### Tectonic is what makes this possible

The keystone is real PDF compilation, and there is a good answer:
[Tectonic](https://tectonic-typesetting.github.io) is a complete LaTeX engine
written in Rust that fetches only the packages a document needs. It embeds in a
Tauri app directly.

That is the difference between "an editor that exports `.tex`" and "Overleaf, but
local and offline". No server, no Docker, no LaTeX install for the user — which
is precisely the friction Overleaf exists to remove, solved a different way.

It also fixes a known defect: PDF export currently goes through `window.print()`,
which is patchy on WebKitGTK and may simply not work on Linux.

### The architectural question this forces

Right now the compiler is the source of truth: every character the user types
becomes an AST, and the LaTeX is derived. Documents strain that. Nobody wants a
natural-language syntax for `\usepackage`, and a full document contains
structure that is *already* best expressed as LaTeX.

The honest resolution is probably that **MathTyper is a natural-language layer
over LaTeX, not a replacement for it**: mathematics and prose go through the
compiler, document scaffolding is LaTeX the user writes or picks from a template,
and `RawLatexNode` is the seam that already exists between them. Worth deciding
deliberately rather than drifting into it — it changes what the product is.

**Cost:** the largest item here by a wide margin. Months, not days.

**Risk:** becoming a worse LaTeX editor rather than a better mathematics editor.
The thing that makes MathTyper worth using is that typing mathematics is fast; a
document shell that dilutes that focus is a net loss even if every feature works.

---

## 5. Everything else

### Known defects

**`||x||` does not parse.** The bare symbolic norm yields a nested norm
containing a hole. `norm of x` works. Found by the round-trip test, unfixed.

**Seven AST shapes cannot be built by any input**, including `Binary(div)`,
which nothing produces because both `divided by` and `/` make a `Frac`. Either
make them reachable or delete them from the union — a dead arm in a discriminated
union is a trap for whoever adds the next feature. Tabulated in
[LIMITATIONS.md](LIMITATIONS.md).

**Fourteen of 122 failures never reach any rung.** They compile cleanly into
something wrong, so no signal fires. Half-remembered LaTeX is most of what
remains, which item 2 fixes.

**Precision is 52%.** Of the suggestions put in front of someone on genuinely
broken input, roughly half are wrong. That is the number most likely to make the
panel feel untrustworthy, and it deserves attacking directly rather than as a
side effect of accuracy work.

**macOS and Linux have never been built.** The Tauri targets are declared.
Needs CI runners more than it needs code.

**Chromium-only end-to-end tests.** Firefox and WebKit projects are configured
out.

### Deterministic work with a good ratio

**Document symbol scope.** Collect declarations — `let f be a function`, `let A
be an n×n matrix` — and use them to resolve ambiguity *deterministically*. If `f`
is declared a function, `f of x squared` has one reading and needs no chooser at
all. Moving work from the model to the compiler is always the right direction
here, and cross-references need the same machinery.

**A personal lexicon.** Corrections are already recorded, but they only feed
retrieval. Turning an accepted correction into a lexicon entry would make it
*compile* next time rather than being suggested — the architecture was built so
that adding a phrasing is a one-line change, and this is that property used at
runtime.

**More ambiguity classes.** Six are detected. Relation chaining versus logical
grouping, and function application versus multiplication for single letters, are
not. The mechanism generalises: one `choose()` call at the decision point.

**Code-split KaTeX.** 271 kB gzipped, none of it split. Less urgent now the app
reads from local disk, but it still costs parse time on every launch.

### Deliberately not planned

**Collaborative editing.** Excluded by explicit decision. It would mean CRDTs, a
server, and accounts — and it is the one Overleaf feature that is fundamentally
incompatible with "everything runs locally, no network, no telemetry", which is
the more valuable promise.

**Computer algebra.** The AST could support evaluation, but simplification and
solving are a different product with different failure modes.

**A type system for mathematics.** Notation is deliberately polymorphic — `|x|`
is absolute value, determinant, cardinality or norm depending on a type that is
usually never declared. A type system that is wrong is worse than none, and this
codebase already learned that lesson once when `unknownVocabulary` flagged `abc`
as a typo.

---

## What would make me rethink the architecture

**If retrieval and rules stop paying.** Forty-five rules bought 22 points, but
rules are written from failures somebody noticed, so the curve flattens as the
obvious ones run out. When a new rule stops moving the number, the remaining gap
needs generalisation rather than enumeration — and that is the one thing a model
can do that a lookup table cannot.

**If peer data shows the evaluation set is unrepresentative.** Every number here
is measured against 122 failures written by one person. If real users fail in
shapes that set does not contain, the priorities in this document are wrong, and
the honest response is to re-derive them rather than defend them.

**If the compiler stops being the source of truth.** The document work in item 4
pushes in that direction. If it ever becomes easier to generate LaTeX than to
derive it, the property that makes this project defensible — that every output is
explainable by a rule you can point at — is gone, and what is left is a worse
version of tools that already exist.
