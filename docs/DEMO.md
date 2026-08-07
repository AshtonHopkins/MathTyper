# Demo walkthrough

Five minutes, in order. Each step demonstrates one claim and says what to look
for. Start with `npm run dev` and an empty browser profile (or clear site data —
the app remembers your document and your ambiguity choices).

---

## 1. It compiles, live

The editor opens with the reference expression already loaded. Select all,
delete, and type it back slowly:

```
integral from zero to infinity of x squared e to the minus x dx
```

**Watch the right-hand pane, not the editor.** The mathematics forms as you
type. There is no debounce and no submit step: every keystroke runs the whole
pipeline.

**Watch the status bar.** It publishes the actual compile time — typically
`0.02 ms` — alongside token and node counts. Those counts are the tell that
something structural is happening rather than a model guessing.

Final output:

```latex
\int_0^\infty x^2 e^{-x}\,dx
```

---

## 2. It never breaks

Delete back to just:

```
integral from
```

The preview does **not** go blank and does **not** show an error. It shows:

![Recovery](images/recovery.png)

Those `□` boxes are `Incomplete` nodes — a first-class part of the syntax tree,
not an error state. The status bar reads `incomplete` rather than
`not understood`.

Try the same with `fraction x over`, `matrix`, `limit as`, `sqrt`. Every prefix
of every expression compiles.

---

## 3. It tells you when it guessed

Type:

```
sin x squared
```

The output is `\sin x^2` — the conventional reading, matching how `\sin x^2` is
universally read. But look at the left pane:

![Ambiguity](images/ambiguity.png)

An **Interpretations** panel appears with both readings *rendered as
mathematics*. The ambiguous phrase is underlined in ochre in the editor, and the
status bar counts `1 interpretation to confirm`.

**Click the second option.** The output becomes `\left(\sin x\right)^2`
immediately.

**Now reload the page.** The choice survives — and it is keyed by *pattern*, not
position. Type `sin y squared` and it is already resolved the same way, without
being asked again.

---

## 4. Spoken and symbolic notation differ, on purpose

Type these two lines, one after the other:

```
e to the i pi
e^i pi
```

| Line | Output |
|---|---|
| `e to the i pi` | `e^{i \pi}` |
| `e^i pi` | `e^i \pi` |

Both are correct **for their notation**. Someone writing `e^i\pi` is writing
LaTeX, where `^` takes exactly one token. Someone saying "e to the i pi" means
e^{iπ}. The token records which was written.

This is the clearest single example of the language being designed rather than
pattern-matched.

---

## 5. It handles real notation

Click through the **Try** row, or type these:

```
matrix [1, 2; 3, 4] times vector [x, y]
piecewise x if x > 0; -x otherwise
for all epsilon > 0 there exists delta > 0
probability of A given B equals fraction probability of B given A times probability of A over probability of B
partial derivative of f with respect to x
set of all x such that x is an element of real numbers and x > 0
```

![Matrices](images/matrix.png)

Unicode works too — paste `∫ x² dx` or `α ≤ β` directly.

---

## 6. Multi-line documents

Press Enter and keep typing. Each line is an independent expression, compiled
and cached separately:

```
e to the i pi plus 1 equals 0
sum from i equals 1 to n of i equals fraction n times (n plus 1) over 2
for all epsilon > 0 there exists delta > 0
```

![Multi-line](images/multiline.png)

The status bar now shows a line count and a cache-hit count. Edit one line and
watch the hits: everything else is served from cache, so cost does not grow with
document length.

---

## 7. It offers repairs, offline

Type something misspelled:

```
intergal from zerro to infinnity of x squarred dx
```

![Suggestions](images/suggestions.png)

A **Did you mean** panel appears with a "Fix all 4 words" option plus the
individual corrections. Each is badged **offline** — these came from
nearest-match against the language's own vocabulary, with no network and no API
key.

Note what the preview shows meanwhile: exactly what the parser *did* understand,
with the unrecognised word in red. It does not pretend.

Click **Fix all** and the line compiles cleanly.

> To see model-backed suggestions instead, run
> `ANTHROPIC_API_KEY=sk-ant-... npm run proxy` in a second terminal. Suggestions
> from the model are badged **Claude**. They are still rewritten *English* that
> goes back through the same compiler — the model cannot put LaTeX on screen.

---

## 8. Getting the work out

- **Copy LaTeX** — the raw string.
- **Copy as `$$…$$`** — ready to paste into a document.
- **Export .tex** — a complete, compilable LaTeX document, not a fragment.
- **Save PDF** — goes through the browser's print pipeline, so the mathematics
  stays vector text: sharp at any zoom and still selectable.
- **☾ / ☀** — theme toggle. Note that the proof sheet stays paper-coloured in
  both themes; mathematical notation was cut for dark ink on light paper.

---

## 9. Under the hood, if you want to look

```bash
npm test        # 400 tests — corpus, property, fuzz, architecture
npm run bench   # the measurements in docs/PERFORMANCE.md
npm run e2e     # 11 browser tests against the production build
```

The benchmark is the interesting one. It prints, among other things:

```
full compile      p95    8 µs
worker round trip p50   36 µs
→ Compile is 4.3× FASTER than a round trip.
```

That is why there is no Web Worker — see
[ADR-0003](adr/0003-no-worker.md).
