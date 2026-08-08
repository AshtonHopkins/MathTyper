import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/**
 * Peer-collected evaluation data, if any exists.
 *
 * The only independent measurement available. Everything else in the evaluation
 * set was written by the same person who wrote the rules being measured, and a
 * measurement drawn from the same imagination as its subject is not really a
 * measurement.
 *
 * **Evaluation only.** These must never reach the dataset generator. Training
 * data can be synthetic and voluminous; independent evaluation data cannot be
 * manufactured at all, so spending it on training would destroy the one thing it
 * is for. See `docs/COLLECTING.md`.
 *
 * Returns an empty array when nothing has been collected, which is the current
 * state and which nothing blocks on.
 */

export interface HumanCase {
  /** Exactly what the person wrote, verbatim. */
  readonly typed: string;
  /** The intended mathematics, in whatever form they gave it. */
  readonly meant: string;
  readonly field: string;
  /** Grouping key for the split. Never shuffled across authors. */
  readonly author: string;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIRECTORY = path.join(HERE, 'human');

export function loadHumanCases(): HumanCase[] {
  let files: string[];
  try {
    files = readdirSync(DIRECTORY).filter((name) => name.endsWith('.jsonl'));
  } catch {
    return [];
  }

  const cases: HumanCase[] = [];
  for (const file of files) {
    const contents = readFileSync(path.join(DIRECTORY, file), 'utf8');
    for (const [index, line] of contents.split('\n').entries()) {
      if (line.trim().length === 0) continue;
      try {
        const parsed: unknown = JSON.parse(line);
        if (isHumanCase(parsed)) cases.push(parsed);
        else console.warn(`${file}:${index + 1} is missing a required field`);
      } catch {
        // One malformed line should not lose the rest of somebody's afternoon.
        console.warn(`${file}:${index + 1} is not valid JSON`);
      }
    }
  }
  return cases;
}

function isHumanCase(value: unknown): value is HumanCase {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.typed === 'string' &&
    typeof entry.meant === 'string' &&
    typeof entry.field === 'string' &&
    typeof entry.author === 'string'
  );
}

/**
 * Groups by author, for a split that tests against unseen phrasing.
 *
 * Shuffling forty examples each from five people and splitting at random means
 * training on a style and testing on the same style. Grouping by author is what
 * makes the held-out portion a genuine test of generalisation.
 */
export function byAuthor(cases: readonly HumanCase[]): Map<string, HumanCase[]> {
  const grouped = new Map<string, HumanCase[]>();
  for (const entry of cases) {
    const existing = grouped.get(entry.author);
    if (existing) existing.push(entry);
    else grouped.set(entry.author, [entry]);
  }
  return grouped;
}

export function byField(cases: readonly HumanCase[]): Map<string, HumanCase[]> {
  const grouped = new Map<string, HumanCase[]>();
  for (const entry of cases) {
    const existing = grouped.get(entry.field);
    if (existing) existing.push(entry);
    else grouped.set(entry.field, [entry]);
  }
  return grouped;
}
