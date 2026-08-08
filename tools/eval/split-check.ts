/**
 * What does the run-together splitter actually do?
 *
 * Kept because "why did that not split?" is a question with a lot of possible
 * answers — the word is too short, one half is not vocabulary, or the preferred
 * ordering put a worse split first — and guessing between them is slow.
 *
 * Usage: npx tsx tools/eval/split-check.ts [word ...]
 */

import { splitRunTogether, splitWordsInLine } from '../../src/core/rewrite/engine.ts';
import { LEXICON_WORDS } from '../../src/core/grammar/lexicon.ts';

const DEFAULT = ['xsquared', 'sinx', 'squareroot', 'xcubed', 'logx', 'alphaplusbeta', 'cosx'];
const words = process.argv.length > 2 ? process.argv.slice(2) : DEFAULT;

for (const word of words) {
  const splits = splitRunTogether(word);
  console.log(`${word.padEnd(16)} ${splits.length === 0 ? '(none)' : splits.slice(0, 3).join('  |  ')}`);

  if (splits.length === 0) {
    // Show why: which cut points had a recognised half, and which did not.
    const reasons: string[] = [];
    for (let cut = 1; cut < word.length; cut++) {
      const head = word.slice(0, cut);
      const tail = word.slice(cut);
      const headOk = LEXICON_WORDS.has(head) || head.length === 1;
      const tailOk = LEXICON_WORDS.has(tail);
      if (headOk || tailOk) {
        reasons.push(`${head}|${tail} head=${headOk ? 'y' : 'n'} tail=${tailOk ? 'y' : 'n'}`);
      }
    }
    for (const reason of reasons.slice(0, 6)) console.log(`                 ${reason}`);
  }
}

console.log('\nwhole line:');
for (const line of ['xsquared plus 1', 'cosx plus sinx', 'squareroot of x']) {
  console.log(`  ${line.padEnd(20)} → ${JSON.stringify(splitWordsInLine(line))}`);
}
