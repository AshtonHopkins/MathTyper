/**
 * Classification stability while typing.
 *
 * The editor compiles every prefix of what is being typed, so the classifier
 * runs on every prefix too. A line that flips to prose halfway through a word
 * blanks the preview mid-keystroke, which is the one thing this app promises
 * never to do.
 *
 * Usage: npx tsx tools/eval/prefixes.ts
 */

import { classifyLine } from '../../src/core/document/classify.ts';

const COMPLETE = [
  'sum from i equals 1 to n of i squared',
  'integral from zero to infinity of x squared e to the minus x dx',
  'limit as x approaches 0 of sin x over x',
  'matrix [1, 2; 3, 4]',
  'partial derivative of f with respect to x',
  'probability of A given B',
  'for all epsilon > 0 there exists delta > 0',
];

let totalFlips = 0;

for (const full of COMPLETE) {
  const modes: Array<{ prefix: string; mode: string }> = [];
  for (let i = 1; i <= full.length; i++) {
    const prefix = full.slice(0, i);
    if (prefix.trim().length === 0) continue;
    modes.push({ prefix, mode: classifyLine(prefix).mode });
  }

  // A flip is any transition; the final mode must be maths, and ideally the
  // line reaches maths early and stays there.
  const flips: string[] = [];
  for (let i = 1; i < modes.length; i++) {
    if (modes[i]!.mode !== modes[i - 1]!.mode) {
      flips.push(`${modes[i - 1]!.mode}→${modes[i]!.mode} at "${modes[i]!.prefix}"`);
    }
  }

  const proseCount = modes.filter((m) => m.mode === 'prose').length;
  totalFlips += flips.length;

  const status = flips.length <= 1 ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m';
  console.log(`\n${status} ${full}`);
  console.log(`   ${flips.length} flip(s), prose for ${proseCount}/${modes.length} prefixes`);
  for (const flip of flips.slice(0, 8)) console.log(`     ${flip}`);
  if (flips.length > 8) console.log(`     … and ${flips.length - 8} more`);
}

console.log(`\n${'═'.repeat(70)}`);
console.log(`total flips across all prefixes: ${totalFlips}`);
