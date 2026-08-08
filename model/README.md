# The model

Rung ⑤ of the interpretation ladder, and the last one. Everything above it is
deterministic; this is the only part that guesses, and it is asked only for what
the rungs above could not answer.

**It has to beat 49.2%.** That is what the deterministic ladder resolves of 122
hand-written real failures, measured by `npm run eval`. A model that does not
beat it does not ship, and that outcome is a real finding rather than a failure —
see [ADR-0006](../docs/adr/0006-interpretation-ladder.md).

## What it does

Rewrites input the compiler could not read into canonical MathTyper English.
Never LaTeX: the architecture has the model propose *input* for the compiler,
never output from it, so every proposal is compiled and discarded if it fails to
parse. Precision is a property of the system rather than of the weights.

```
"lim as eks approaches 2 of gamma"  →  "limit as x approaches 2 of gamma"
                                            ↓
                                    compile() verifies
                                            ↓
                                    user accepts or ignores
```

## Running it

Training happens on a machine with an NVIDIA GPU; the data is generated on the
laptop and copied across. The script is device-agnostic and will run on CPU,
slowly.

```bash
# On the laptop
npm run dataset -- --out data/train.jsonl --count 40000

# On the training machine
pip install -r model/requirements.txt
python model/train.py  --data data/train.jsonl --out model/out
python model/evaluate.py --model model/out --data data/train.jsonl
python model/export.py --model model/out --out src-tauri/models
```

## Architecture, and why

**Seq2seq**, `google/t5-efficient-tiny` (15.6M, Apache-2.0).

This reverses an earlier decision, on evidence. The first plan proposed an
encoder edit-tagger, because most repairs looked like token-aligned
substitutions. Then the rules absorbed the token-aligned half — that is what
took 27.0% to 49.2% — and what remains is dominated by reordering and
restructuring, which token-aligned tagging structurally cannot do.

**Vocabulary pruning is the single largest win, and it is free.** The embedding
matrix is `32128 × 256` = 8.22M parameters, **53% of the model**, almost all of
it for tokens this domain never uses. Pruned to the wordpieces that actually
occur in the data:

| | params | int8 ONNX |
|---|---|---|
| stock | 15.6M | ~16 MB |
| pruned | **~8.2M** | **~8–9 MB** |

The removed rows are for tokens that cannot appear, so there is no in-domain
accuracy cost.

## The experiment that decides it

No teacher model was available, so training data comes from paraphrase templates
*I* wrote. A model trained on them learns them — and if the evaluation set shared
that imagination the resulting number would be fiction.

**The held-out pattern split is the defence.** Of ~45 rewrite rules, 30 generate
training data and **15 are never seen**. `evaluate.py` reports them separately:

- **Held-out pattern accuracy** — the headline. Near zero means the model
  memorised instances rather than learning the class of transformation, and the
  rest of the numbers do not mean what they appear to.
- **Synthetic minus human gap** — a model at 95% on generated data and 30% on
  hand-written data has learned the generator.
- **No-op rate on the 173 corpus entries** — must be 100%. Input that already
  works must never attract a suggestion.

`tests/dataset.test.ts` asserts the split cannot leak.

## Honest ceiling

Even with all of this, the training data is one person's idea of how people
mistype mathematics. The only real fix is data from other people, which is what
[`docs/COLLECTING.md`](../docs/COLLECTING.md) is for — about fifteen minutes each
from a handful of people in different fields. Until some exists, every number
here is directional and is labelled that way.
