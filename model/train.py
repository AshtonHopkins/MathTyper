"""Fine-tunes the repair model.

Device-agnostic on purpose: the data is generated on a laptop and the training
runs on a machine with a GPU, so the same script has to work in both places
without editing. It will run on CPU, slowly.

    python model/train.py --data data/train.jsonl --out model/out

The interesting choices are documented where they are made. The two worth
knowing up front:

**The validation split is by rewrite rule, never at random.** Splitting rows at
random would put paraphrases of the same pattern on both sides, and the
validation loss would then measure memorisation while looking like
generalisation. Grouping by the rule that produced a row means the held-out
patterns are genuinely unseen -- which is the entire experiment.

**Short sequences.** Almost every line is under 32 tokens. Padding to 128
because a handful are longer would spend most of the compute on padding, so the
cap is 64 and the few casualties are reported rather than silently truncated.
"""

from __future__ import annotations

import argparse
import json
import random
from dataclasses import dataclass
from pathlib import Path

import torch
from torch.utils.data import Dataset
from transformers import (
    AutoTokenizer,
    DataCollatorForSeq2Seq,
    Seq2SeqTrainer,
    Seq2SeqTrainingArguments,
    T5ForConditionalGeneration,
)

MAX_LENGTH = 64
PREFIX = "repair: "


@dataclass
class Pair:
    before: str
    after: str
    kind: str


class RepairDataset(Dataset):
    def __init__(self, pairs: list[Pair], tokenizer) -> None:
        self.pairs = pairs
        self.tokenizer = tokenizer

    def __len__(self) -> int:
        return len(self.pairs)

    def __getitem__(self, index: int) -> dict:
        pair = self.pairs[index]
        # The task prefix is what lets one model carry more than one job later --
        # segmentation and ambiguity heads would share this encoder.
        model_inputs = self.tokenizer(
            PREFIX + pair.before,
            max_length=MAX_LENGTH,
            truncation=True,
        )
        labels = self.tokenizer(
            text_target=pair.after,
            max_length=MAX_LENGTH,
            truncation=True,
        )
        model_inputs["labels"] = labels["input_ids"]
        return model_inputs


def load(path: Path) -> list[Pair]:
    pairs = []
    for line in path.read_text(encoding="utf8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        pairs.append(Pair(row["before"], row["after"], row.get("kind", "unknown")))
    return pairs


def split_by_kind(pairs: list[Pair], seed: int, fraction: float) -> tuple[list[Pair], list[Pair]]:
    """Holds out whole corruption categories rather than random rows.

    Random row splitting would place near-duplicate paraphrases of one pattern on
    both sides of the split, and the validation number would then be reporting
    memorisation. Grouping keeps the two genuinely separate.
    """
    rng = random.Random(seed)
    kinds = sorted({pair.kind for pair in pairs})
    rng.shuffle(kinds)

    held = set(kinds[: max(1, int(len(kinds) * fraction))])
    train = [p for p in pairs if p.kind not in held]
    validate = [p for p in pairs if p.kind in held]
    return train, validate


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("data/train.jsonl"))
    parser.add_argument("--base", default="google/t5-efficient-tiny")
    parser.add_argument("--out", type=Path, default=Path("model/out"))
    parser.add_argument("--epochs", type=float, default=4.0)
    parser.add_argument("--batch", type=int, default=32)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--seed", type=int, default=0x4D415448)
    parser.add_argument(
        "--holdout-fraction",
        type=float,
        default=0.2,
        help="Share of corruption categories reserved for validation.",
    )
    args = parser.parse_args()

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"device: {device}")
    if device == "cpu":
        print("  (no GPU found — this will work but will take hours rather than minutes)")

    pairs = load(args.data)
    train_pairs, validate_pairs = split_by_kind(pairs, args.seed, args.holdout_fraction)
    print(f"pairs: {len(pairs)}  train {len(train_pairs)}  validate {len(validate_pairs)}")

    tokenizer = AutoTokenizer.from_pretrained(args.base, legacy=False)
    model = T5ForConditionalGeneration.from_pretrained(args.base)

    too_long = sum(
        1 for p in pairs if len(tokenizer(PREFIX + p.before).input_ids) > MAX_LENGTH
    )
    if too_long:
        print(f"  {too_long} inputs exceed {MAX_LENGTH} tokens and will be truncated")

    training_args = Seq2SeqTrainingArguments(
        output_dir=str(args.out),
        num_train_epochs=args.epochs,
        per_device_train_batch_size=args.batch,
        per_device_eval_batch_size=args.batch,
        learning_rate=args.lr,
        weight_decay=0.01,
        warmup_ratio=0.06,
        logging_steps=100,
        eval_strategy="epoch",
        save_strategy="epoch",
        save_total_limit=2,
        load_best_model_at_end=True,
        predict_with_generate=True,
        generation_max_length=MAX_LENGTH,
        seed=args.seed,
        # bf16 where the hardware supports it; silently ignored on CPU.
        bf16=torch.cuda.is_available() and torch.cuda.is_bf16_supported(),
        report_to=[],
    )

    trainer = Seq2SeqTrainer(
        model=model,
        args=training_args,
        train_dataset=RepairDataset(train_pairs, tokenizer),
        eval_dataset=RepairDataset(validate_pairs, tokenizer),
        data_collator=DataCollatorForSeq2Seq(tokenizer, model=model),
        processing_class=tokenizer,
    )

    trainer.train()
    trainer.save_model(str(args.out))
    tokenizer.save_pretrained(args.out)

    # The lexicon hash belongs with the weights, not beside them. If PHRASES
    # changes, token meanings shift and the model would emit confident
    # wrong-but-plausible repairs — the kind of bug that surfaces six months
    # later as "the suggestions got weird".
    (args.out / "training.json").write_text(
        json.dumps(
            {
                "base": args.base,
                "pairs": len(pairs),
                "epochs": args.epochs,
                "seed": args.seed,
                "held_out_kinds": sorted({p.kind for p in validate_pairs}),
                "max_length": MAX_LENGTH,
                "prefix": PREFIX,
            },
            indent=2,
        ),
        encoding="utf8",
    )
    print(f"\nsaved to {args.out}")
    print("next: python model/evaluate.py --model", args.out)


if __name__ == "__main__":
    main()
