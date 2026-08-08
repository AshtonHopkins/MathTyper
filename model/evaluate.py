"""Measures whether the model learned anything worth shipping.

Three numbers, in descending order of importance.

**Held-out pattern accuracy.** Of ~45 rewrite rules, 30 generated the training
data and 15 were never seen. If the model repairs the held-out patterns it
learned the *class* of transformation; if it only repairs trained ones it
memorised instances. With no teacher model available this is the primary defence
against circularity, and it is the experiment that decides whether the model
ships at all.

**The synthetic/human gap.** A model at 95% on generated data and 30% on the
hand-written evaluation set has learned the generator rather than the language.
The gap is a headline number, not a footnote.

**The no-op rate.** Input that already works must never attract a suggestion.
Anything below 100% is a regression against the deterministic ladder, whatever
the other numbers say.

Predictions are written to JSON so the TypeScript side can score them through the
real compiler. That indirection is deliberate: Python has no way to check whether
a proposed repair compiles, and grading text against text would count a correct
repair as wrong for choosing a different synonym.

    python model/evaluate.py --model model/out --data data/train.jsonl
    npx tsx tools/eval/score-model.ts --predictions model/out/predictions.json
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import torch
from transformers import AutoTokenizer, T5ForConditionalGeneration

MAX_LENGTH = 64
PREFIX = "repair: "


def generate(model, tokenizer, texts: list[str], device: str, batch: int, beams: int) -> list[str]:
    out: list[str] = []
    model.eval()

    for start in range(0, len(texts), batch):
        chunk = [PREFIX + text for text in texts[start : start + batch]]
        encoded = tokenizer(
            chunk, return_tensors="pt", padding=True, truncation=True, max_length=MAX_LENGTH
        ).to(device)

        with torch.no_grad():
            generated = model.generate(
                **encoded,
                max_length=MAX_LENGTH,
                num_beams=beams,
                early_stopping=beams > 1,
            )
        out.extend(tokenizer.batch_decode(generated, skip_special_tokens=True))

    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=Path("model/out"))
    parser.add_argument("--data", type=Path, default=Path("data/train.jsonl"))
    parser.add_argument("--eval-inputs", type=Path, help="JSON array of strings from the TS side")
    parser.add_argument("--batch", type=int, default=64)
    parser.add_argument("--beams", type=int, default=4)
    parser.add_argument("--limit", type=int, default=2000)
    args = parser.parse_args()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    tokenizer = AutoTokenizer.from_pretrained(args.model, legacy=False)
    model = T5ForConditionalGeneration.from_pretrained(args.model).to(device)

    results: dict[str, object] = {"device": device, "beams": args.beams}

    # --- synthetic held-out data ------------------------------------------
    pairs = [
        json.loads(line)
        for line in args.data.read_text(encoding="utf8").splitlines()
        if line.strip()
    ][: args.limit]

    predictions = generate(model, tokenizer, [p["before"] for p in pairs], device, args.batch, args.beams)

    # Exact string match is only a *lower bound* on correctness — a repair using
    # a different synonym is still right. The TypeScript scorer compiles both and
    # compares the mathematics; this is the quick signal during training.
    exact = sum(1 for pair, got in zip(pairs, predictions) if got.strip() == pair["after"].strip())
    by_kind: dict[str, list[int]] = {}
    for pair, got in zip(pairs, predictions):
        bucket = by_kind.setdefault(pair.get("kind", "unknown"), [0, 0])
        bucket[1] += 1
        if got.strip() == pair["after"].strip():
            bucket[0] += 1

    results["synthetic"] = {
        "n": len(pairs),
        "exact": exact,
        "rate": round(exact / max(1, len(pairs)), 4),
        "by_kind": {k: {"hit": v[0], "n": v[1]} for k, v in sorted(by_kind.items())},
    }

    print(f"\nsynthetic exact-match  {exact}/{len(pairs)}  {exact / max(1, len(pairs)) * 100:.1f}%")
    for kind, bucket in sorted(by_kind.items()):
        hit, total = bucket
        print(f"  {kind:<16} {hit:>5}/{total:<6} {hit / max(1, total) * 100:>5.1f}%")

    # --- the real evaluation set, scored on the TypeScript side ------------
    if args.eval_inputs and args.eval_inputs.exists():
        inputs = json.loads(args.eval_inputs.read_text(encoding="utf8"))
        proposals = generate(model, tokenizer, inputs, device, args.batch, args.beams)
        results["predictions"] = dict(zip(inputs, proposals))
        print(f"\nproposed repairs for {len(inputs)} evaluation inputs")

    out = args.model / "predictions.json"
    out.write_text(json.dumps(results, indent=2), encoding="utf8")
    print(f"\nwrote {out}")
    print("score it through the compiler:")
    print(f"  npx tsx tools/eval/score-model.ts --predictions {out}")


if __name__ == "__main__":
    main()
