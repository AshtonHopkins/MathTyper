# Peer-collected evaluation data

Empty, by design. This directory exists so that data can arrive without anything
having to be built first.

Drop `<field>-<name>.jsonl` files here — one JSON object per line, with `typed`,
`meant`, `field` and `author`. The protocol for collecting them, and the reasons
behind each rule, are in [`docs/COLLECTING.md`](../../../docs/COLLECTING.md).

Two things worth repeating here, because they are easy to get wrong at the moment
the data actually shows up:

- **These files are for evaluation only.** They must never be fed to the dataset
  generator. They are the only independent measurement available, and using them
  to train would destroy the one thing they are for.
- **`typed` is verbatim.** Correcting a spelling or tidying spacing before saving
  removes exactly the signal worth having.

Nothing in the project blocks on this being populated. Until it is, every
interpretation number is measured against an authored set and is labelled
directional in the documentation.
