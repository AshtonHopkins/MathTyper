/**
 * Prints how a document is split into blocks.
 *
 * Kept because "why did that line become prose?" is the question document mode
 * generates most often, and reading the classifier's own reasons beats guessing
 * from the rendered output.
 *
 * Usage: npx tsx tools/eval/dbg.ts "line one" "line two"
 */

import { DocumentCompiler } from '../../src/core/pipeline/document.ts';
import { classifyLine } from '../../src/core/document/classify.ts';

const DEFAULT = [
  '# The Gaussian integral',
  '',
  '> We evaluate the integral over the whole real line, where $a > 0$ is fixed.',
  '',
  'integral from minus infinity to infinity of e to the minus a x squared dx',
];

const source = (process.argv.length > 2 ? process.argv.slice(2) : DEFAULT).join('\n');

for (const block of new DocumentCompiler().compile(source).blocks) {
  const label = block.kind.padEnd(8);
  const text = block.source.slice(0, 58);

  if (block.kind === 'Math' || block.kind === 'Prose') {
    const { confidence, reasons } = block.classification;
    console.log(`${label} ${JSON.stringify(text)}`);
    console.log(`         confidence ${confidence.toFixed(2)} — ${reasons.join('; ')}`);
    if (block.kind === 'Math') console.log(`         → ${block.result.latex}`);
  } else {
    console.log(`${label} ${JSON.stringify(text)}`);
  }
}

if (process.argv.length > 2) {
  console.log('\nper line:');
  for (const line of process.argv.slice(2)) {
    const { mode, confidence } = classifyLine(line);
    console.log(`  ${mode.padEnd(6)} ${confidence.toFixed(2)}  ${line}`);
  }
}
