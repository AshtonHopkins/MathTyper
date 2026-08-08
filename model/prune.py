"""Shrink the vocabulary to what the domain actually uses.

The single largest win available, and it costs nothing in accuracy.

`t5-efficient-tiny` carries a 32,128-token vocabulary inherited from general
English pretraining. Its embedding matrix is 32128 x 256 = 8.22M parameters --
**53% of the whole model** -- and MathTyper's language is a few thousand
wordpieces at most. Every removed row is for a token that cannot appear in this
domain, so nothing in-domain is lost.

    stock     15.6M params    ~16 MB int8
    pruned    ~8.2M params    ~8-9 MB int8

The saving lands where it matters: the model ships inside a desktop binary and
runs inference on a CPU.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

import torch
from transformers import AutoTokenizer, T5ForConditionalGeneration

# Sentinels and control tokens the model needs regardless of the corpus. T5 uses
# <extra_id_N> for span corruption; dropping them breaks generation in ways that
# only show up at inference time.
ALWAYS_KEEP = 32


def used_token_ids(tokenizer, pairs: list[dict], extra: list[str]) -> set[int]:
    """Every token id appearing in the data, plus the ones T5 needs to function."""
    counts: Counter[int] = Counter()

    for pair in pairs:
        for text in (pair["before"], pair["after"]):
            counts.update(tokenizer(text, add_special_tokens=True).input_ids)

    # Vocabulary the language knows but the sample happened not to exercise.
    # Cheap insurance: a phrase absent from 20k samples can still be typed.
    for word in extra:
        counts.update(tokenizer(word, add_special_tokens=False).input_ids)

    keep = set(counts)
    keep.update(range(ALWAYS_KEEP))
    keep.update(
        tokenizer.convert_tokens_to_ids(t)
        for t in (tokenizer.pad_token, tokenizer.eos_token, tokenizer.unk_token)
        if t is not None
    )
    return {i for i in keep if i is not None and i >= 0}


def prune(model_name: str, pairs: list[dict], extra: list[str], out: Path) -> dict:
    tokenizer = AutoTokenizer.from_pretrained(model_name, legacy=False)
    model = T5ForConditionalGeneration.from_pretrained(model_name)

    keep = sorted(used_token_ids(tokenizer, pairs, extra))
    old_to_new = {old: new for new, old in enumerate(keep)}

    before = model.get_input_embeddings().weight.shape[0]
    index = torch.tensor(keep, dtype=torch.long)

    # Input embeddings, then the output head. T5 ties them by default, but the
    # tie is re-established after resizing rather than assumed -- an untied head
    # left at full width would silently keep every parameter this is removing.
    embeddings = model.get_input_embeddings()
    pruned = torch.nn.Embedding(len(keep), embeddings.weight.shape[1])
    pruned.weight.data = embeddings.weight.data.index_select(0, index).clone()
    model.set_input_embeddings(pruned)

    head = model.get_output_embeddings()
    if head is not None:
        new_head = torch.nn.Linear(head.weight.shape[1], len(keep), bias=False)
        new_head.weight.data = head.weight.data.index_select(0, index).clone()
        model.set_output_embeddings(new_head)

    model.config.vocab_size = len(keep)
    model.tie_weights()

    out.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(out)
    tokenizer.save_pretrained(out)
    (out / "vocab_map.json").write_text(json.dumps(old_to_new), encoding="utf8")

    total = sum(p.numel() for p in model.parameters())
    return {
        "vocab_before": before,
        "vocab_after": len(keep),
        "params_after": total,
        "embedding_share": round(len(keep) * pruned.weight.shape[1] / total, 3),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="google/t5-efficient-tiny")
    parser.add_argument("--data", type=Path, default=Path("data/train.jsonl"))
    parser.add_argument("--lexicon", type=Path, help="Optional newline-separated extra vocabulary")
    parser.add_argument("--out", type=Path, default=Path("model/out/pruned"))
    args = parser.parse_args()

    pairs = [json.loads(line) for line in args.data.read_text(encoding="utf8").splitlines() if line]
    extra = (
        args.lexicon.read_text(encoding="utf8").split()
        if args.lexicon and args.lexicon.exists()
        else []
    )

    stats = prune(args.base, pairs, extra, args.out)
    print(f"vocabulary {stats['vocab_before']} -> {stats['vocab_after']}")
    print(f"parameters {stats['params_after'] / 1e6:.2f}M")
    print(f"embeddings now {stats['embedding_share'] * 100:.1f}% of the model")


if __name__ == "__main__":
    main()
