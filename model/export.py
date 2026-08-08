"""Exports the trained model for the desktop app.

    trained checkpoint -> ONNX -> int8 -> src-tauri/models/

Inference runs on a CPU inside a Tauri binary, so size and latency both matter
and quantisation is not optional. Combined with the vocabulary pruning in
`prune.py`, the target is 8-9 MB.

**The artifact pins a lexicon hash, and loading refuses a mismatch.** If PHRASES
changes, token meanings shift underneath the weights and the model would emit
confident wrong-but-plausible repairs. That is the kind of bug that surfaces six
months later as "the suggestions got weird" and takes a week to trace, so it is
made impossible rather than unlikely.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
from pathlib import Path


def lexicon_hash(repo: Path) -> str:
    """Fingerprints the language the model was trained against.

    Hashes the lexicon source itself rather than a version number, because a
    version number relies on somebody remembering to bump it and the failure mode
    is silent.
    """
    source = (repo / "src" / "core" / "grammar" / "lexicon.ts").read_bytes()
    return hashlib.sha256(source).hexdigest()[:16]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=Path("model/out"))
    parser.add_argument("--out", type=Path, default=Path("src-tauri/models"))
    parser.add_argument("--repo", type=Path, default=Path("."))
    parser.add_argument("--no-quantize", action="store_true")
    args = parser.parse_args()

    # Imported here rather than at module scope: `optimum` pulls in a large tree,
    # and `--help` should not pay for it.
    from optimum.onnxruntime import ORTModelForSeq2SeqLM, ORTQuantizer
    from optimum.onnxruntime.configuration import AutoQuantizationConfig
    from transformers import AutoTokenizer

    args.out.mkdir(parents=True, exist_ok=True)
    staging = args.out / "_onnx"

    print("exporting to ONNX...")
    model = ORTModelForSeq2SeqLM.from_pretrained(args.model, export=True)
    model.save_pretrained(staging)
    AutoTokenizer.from_pretrained(args.model, legacy=False).save_pretrained(staging)

    if not args.no_quantize:
        print("quantising to int8...")
        # Dynamic quantisation, per-channel, AVX512-VNNI where available. Static
        # quantisation would need a calibration set and buys little on a model
        # this small; QAT is the upgrade path if accuracy drops materially.
        config = AutoQuantizationConfig.avx512_vnni(is_static=False, per_channel=True)
        for onnx_file in sorted(staging.glob("*.onnx")):
            quantizer = ORTQuantizer.from_pretrained(staging, file_name=onnx_file.name)
            quantizer.quantize(save_dir=args.out, quantization_config=config)
    else:
        for item in staging.iterdir():
            shutil.copy2(item, args.out / item.name)

    shutil.rmtree(staging, ignore_errors=True)

    training = args.model / "training.json"
    manifest = {
        "lexicon_sha256": lexicon_hash(args.repo),
        "quantized": not args.no_quantize,
        "training": json.loads(training.read_text(encoding="utf8")) if training.exists() else None,
    }
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf8")

    total = sum(f.stat().st_size for f in args.out.rglob("*") if f.is_file())
    print(f"\nwrote {args.out}  ({total / 1e6:.1f} MB)")
    for f in sorted(args.out.rglob("*")):
        if f.is_file():
            print(f"  {f.relative_to(args.out)}  {f.stat().st_size / 1e6:.2f} MB")

    print(f"\nlexicon {manifest['lexicon_sha256']} — the app refuses a mismatch")


if __name__ == "__main__":
    main()
