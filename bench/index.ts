import { performance } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';
import { fileURLToPath, URL } from 'node:url';
import { writeFileSync, mkdirSync } from 'node:fs';
import katex from 'katex';
import { scan } from '../src/core/tokenizer/scanner.ts';
import { normalize } from '../src/core/normalizer/normalize.ts';
import { parse } from '../src/core/parser/parser.ts';
import { validate } from '../src/core/validator/validate.ts';
import { toLatex } from '../src/core/latex/emit.ts';
import { compile } from '../src/core/pipeline/compile.ts';
import type { CompileResult } from '../src/core/pipeline/compile.ts';
import { CORPUS } from '../tests/corpus.ts';

/**
 * The benchmark that decides the architecture.
 *
 * The plan reserved the right to move compilation into a Web Worker if it
 * turned out to be too slow for the main thread. That is a claim about numbers,
 * so this measures the numbers — including the cost of the worker itself, since
 * a `postMessage` round trip is not free and would be pure added latency if the
 * compile is already fast.
 *
 * Everything here is reported honestly into docs/PERFORMANCE.md, whichever way
 * the answer comes out.
 */

interface Stats {
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly mean: number;
}

function stats(samples: number[]): Stats {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
  return {
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: sorted[sorted.length - 1] ?? 0,
    mean: sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length),
  };
}

const fmt = (ms: number): string =>
  ms < 1 ? `${(ms * 1000).toFixed(0)} µs` : `${ms.toFixed(2)} ms`;

function row(label: string, s: Stats): string {
  return `| ${label.padEnd(28)} | ${fmt(s.p50).padStart(9)} | ${fmt(s.p95).padStart(9)} | ${fmt(s.p99).padStart(9)} | ${fmt(s.max).padStart(9)} |`;
}

const INPUTS = CORPUS.map((entry) => entry.input);

/** Runs `fn` over every corpus input, `rounds` times, collecting per-call times. */
function measure(fn: (input: string) => unknown, rounds = 200): Stats {
  // Warm up so JIT compilation is not attributed to the measurement.
  for (let i = 0; i < 20; i++) for (const input of INPUTS) fn(input);

  const samples: number[] = [];
  for (let round = 0; round < rounds; round++) {
    for (const input of INPUTS) {
      const started = performance.now();
      fn(input);
      samples.push(performance.now() - started);
    }
  }
  return stats(samples);
}

/**
 * The cost of *not* compiling on the main thread.
 *
 * Measures a full round trip to a worker and back with a realistic payload.
 * If this is larger than the compile itself, a worker cannot make the editor
 * feel faster — it can only make it slower while adding a second code path.
 */
async function measureWorkerRoundTrip(): Promise<Stats> {
  const workerSource = `
    const { parentPort } = require('node:worker_threads');
    parentPort.on('message', (msg) => parentPort.postMessage(msg));
  `;
  const worker = new Worker(workerSource, { eval: true });
  const payload = { source: INPUTS[0] ?? 'x', latex: 'x^2', diagnostics: [], tokens: [] };

  const samples: number[] = [];
  for (let i = 0; i < 500; i++) {
    const started = performance.now();
    await new Promise<void>((resolve) => {
      worker.once('message', () => resolve());
      worker.postMessage(payload);
    });
    samples.push(performance.now() - started);
  }
  await worker.terminate();
  return stats(samples);
}

/** Every prefix of a long expression — what typing it actually costs. */
function measureTypingSequence(): { total: number; keystrokes: number; perKeystroke: Stats } {
  const full = 'integral from zero to infinity of x squared e to the minus x dx';
  const samples: number[] = [];
  const started = performance.now();
  for (let round = 0; round < 50; round++) {
    for (let i = 0; i <= full.length; i++) {
      const t0 = performance.now();
      compile(full.slice(0, i));
      samples.push(performance.now() - t0);
    }
  }
  return {
    total: performance.now() - started,
    keystrokes: (full.length + 1) * 50,
    perKeystroke: stats(samples),
  };
}

async function main(): Promise<void> {
  const lines: string[] = [];
  const say = (text = ''): void => {
    lines.push(text);
    console.log(text);
  };

  say(`Node ${process.version} · ${process.platform}/${process.arch}`);
  say(`Corpus: ${INPUTS.length} expressions`);
  say();

  say('| Stage                        |       p50 |       p95 |       p99 |       max |');
  say('| ---------------------------- | --------- | --------- | --------- | --------- |');

  const scanStats = measure((s) => scan(s));
  say(row('scan', scanStats));

  const normalizeStats = measure((s) => normalize(scan(s)));
  say(row('scan + normalize', normalizeStats));

  const parseStats = measure((s) => parse(s));
  say(row('… + parse', parseStats));

  const validateStats = measure((s) => validate(parse(s).ast));
  say(row('… + validate', validateStats));

  const fullStats = measure((s) => compile(s));
  say(row('full compile', fullStats));

  const emitStats = measure((s) => toLatex(parse(s).ast));
  say(row('emit only (from parsed)', emitStats));

  // KaTeX is measured separately because it is the expensive step and is
  // cached by output LaTeX in the app — most keystrokes never reach it.
  const latexes = INPUTS.map((s) => compile(s).latex);
  let katexIndex = 0;
  const katexStats = measure(() => {
    const latex = latexes[katexIndex++ % latexes.length] ?? '';
    return katex.renderToString(latex, { throwOnError: false, displayMode: true });
  }, 20);
  say(row('KaTeX render (uncached)', katexStats));

  const workerStats = await measureWorkerRoundTrip();
  say(row('worker round trip', workerStats));
  say();

  const typing = measureTypingSequence();
  say(`Typing the reference expression character by character:`);
  say(`  ${typing.keystrokes} keystrokes in ${typing.total.toFixed(0)} ms`);
  say(`  per keystroke — p50 ${fmt(typing.perKeystroke.p50)}, p95 ${fmt(typing.perKeystroke.p95)}, max ${fmt(typing.perKeystroke.max)}`);
  say();

  // Memory held by a realistic working set of parsed documents.
  //
  // Without --expose-gc this is not measurable: a collection landing between
  // the two samples produces a negative delta, which is worse than no number
  // at all. Report the limitation rather than a figure that happens to look
  // plausible.
  const gc = globalThis.gc;
  if (typeof gc === 'function') {
    // `gc()` is a hint, not a command — a single call often leaves a partial
    // heap behind, which made an earlier version of this benchmark report a
    // *negative* retained size. Draining repeatedly gives a stable baseline,
    // and holding 20 copies of the corpus lifts the signal clear of the noise.
    const drain = (): void => {
      for (let i = 0; i < 4; i++) gc();
    };

    const COPIES = 20;
    drain();
    const before = process.memoryUsage().heapUsed;

    const retained: CompileResult[][] = [];
    for (let copy = 0; copy < COPIES; copy++) {
      retained.push(INPUTS.map((s) => compile(s)));
    }

    drain();
    const after = process.memoryUsage().heapUsed;
    const total = retained.length * (retained[0]?.length ?? 0);
    const bytesEach = (after - before) / Math.max(1, total);

    say(`Heap retained by ${total} compile results: ${((after - before) / 1024).toFixed(0)} KB`);
    say(`  ≈ ${(bytesEach / 1024).toFixed(2)} KB per compiled expression`);
    // Referenced after the measurement so the optimiser cannot drop it.
    if (retained.length === 0) say('unreachable');
  } else {
    say('Heap: not measured (run `npm run bench`, which passes --expose-gc).');
  }
  say();

  // --- The decision -------------------------------------------------------
  const compileVsWorker = fullStats.p95 / Math.max(workerStats.p50, 1e-9);
  say('Worker decision:');
  say(`  full compile p95      ${fmt(fullStats.p95)}`);
  say(`  worker round trip p50 ${fmt(workerStats.p50)}`);
  say(
    compileVsWorker < 1
      ? `  → Compile is ${(1 / compileVsWorker).toFixed(1)}× FASTER than a round trip. A worker would add latency. Staying on the main thread.`
      : `  → Compile is ${compileVsWorker.toFixed(1)}× slower than a round trip. A worker is justified.`,
  );

  const out = fileURLToPath(new URL('./results/', import.meta.url));
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}latest.md`, lines.join('\n'), 'utf8');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
