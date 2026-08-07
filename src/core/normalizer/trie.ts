import type { PhraseEntry } from '../grammar/lexicon.ts';

/**
 * A word-keyed trie for longest-match multi-word phrase folding.
 *
 * The naive alternative — trying every phrase at every position — is
 * O(tokens × phrases × phraseLength). With ~250 phrases that is measurable on
 * every keystroke. The trie makes a match attempt O(longest phrase) with no
 * dependence on dictionary size, so the lexicon can grow to thousands of
 * phrases without the editor slowing down.
 *
 * Longest match wins: walking records the deepest terminal node reached, so
 * `less than or equal to` is consumed whole rather than yielding `less than`
 * followed by stray words.
 */
interface TrieNode {
  readonly children: Map<string, TrieNode>;
  entry?: PhraseEntry;
}

export interface PhraseMatch {
  readonly entry: PhraseEntry;
  /** Number of words consumed. */
  readonly length: number;
}

export class PhraseTrie {
  private readonly root: TrieNode = { children: new Map() };
  private maxDepth = 0;

  constructor(entries: readonly PhraseEntry[]) {
    for (const entry of entries) this.insert(entry);
  }

  private insert(entry: PhraseEntry): void {
    const words = entry.phrase.split(' ');
    let node = this.root;
    for (const word of words) {
      let next = node.children.get(word);
      if (!next) {
        next = { children: new Map() };
        node.children.set(word, next);
      }
      node = next;
    }
    // First registration wins, so a duplicate phrase in the lexicon is inert
    // rather than silently overriding an earlier, deliberate entry.
    if (node.entry === undefined) node.entry = entry;
    if (words.length > this.maxDepth) this.maxDepth = words.length;
  }

  /** Longest phrase matching `words` starting at `start`, or `null`. */
  match(words: readonly string[], start: number): PhraseMatch | null {
    let node = this.root;
    let best: PhraseMatch | null = null;
    const limit = Math.min(words.length, start + this.maxDepth);

    for (let i = start; i < limit; i++) {
      const word = words[i];
      if (word === undefined) break;
      const next = node.children.get(word);
      if (!next) break;
      node = next;
      if (node.entry !== undefined) best = { entry: node.entry, length: i - start + 1 };
    }
    return best;
  }

  /**
   * Every phrase beginning with `prefix`, for editor autocomplete.
   * Bounded by `limit` so a one-character prefix cannot walk the whole lexicon.
   */
  completions(prefix: string, limit = 50): PhraseEntry[] {
    const out: PhraseEntry[] = [];
    const collect = (node: TrieNode): void => {
      if (out.length >= limit) return;
      if (node.entry) out.push(node.entry);
      for (const child of node.children.values()) {
        if (out.length >= limit) return;
        collect(child);
      }
    };

    const words = prefix.split(' ').filter((w) => w.length > 0);
    let node = this.root;
    for (const word of words) {
      const next = node.children.get(word);
      if (!next) return out;
      node = next;
    }
    collect(node);
    return out;
  }

  /** Phrase words available as the next word after `prefix`. */
  nextWords(prefix: string): string[] {
    const words = prefix.split(' ').filter((w) => w.length > 0);
    let node = this.root;
    for (const word of words) {
      const next = node.children.get(word);
      if (!next) return [];
      node = next;
    }
    return [...node.children.keys()];
  }
}
