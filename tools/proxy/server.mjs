#!/usr/bin/env node
/**
 * The AI key proxy — optional, dev-only, ~120 lines.
 *
 * MathTyper runs entirely in the browser with no network access. This process
 * exists for exactly one reason: an API key must never reach a browser bundle.
 * Anything shipped to the client is published, so the key stays here and the
 * page calls this origin instead.
 *
 * Start it only if you want model-backed repair suggestions:
 *
 *   ANTHROPIC_API_KEY=sk-ant-... npm run proxy
 *
 * Without it the editor is fully functional — the offline heuristic provider
 * handles repairs, and the compiler itself never consults a model at all.
 */
import { createServer } from 'node:http';
import Anthropic from '@anthropic-ai/sdk';

const PORT = Number(process.env.MATHTYPER_PROXY_PORT ?? 8787);
const MODEL = process.env.MATHTYPER_MODEL ?? 'claude-opus-5';

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error('ANTHROPIC_API_KEY is not set. The editor works without this proxy;');
  console.error('start it only when you want model-backed repair suggestions.');
  process.exit(1);
}

const client = new Anthropic({ apiKey });

/**
 * The model returns rewritten *MathTyper input*, never LaTeX.
 *
 * This is the load-bearing instruction. The compiler must stay the only thing
 * that produces LaTeX, or the output stops being explainable and the parser
 * stops being the source of truth. The client enforces it too — a reply
 * containing a backslash is discarded — so the rule holds even if the model
 * ignores it.
 */
const SYSTEM = `You repair input for MathTyper, an editor that compiles mathematical English into LaTeX.

The user typed something the parser could not fully understand. Propose up to three corrected versions.

Rules:
- Reply with MathTyper input language only: plain English mathematics such as
  "integral from zero to infinity of x squared dx" or "sum from i equals 1 to n of i squared".
- Never reply with LaTeX. No backslashes, no $ signs, no \\frac, no \\int.
- Preserve the user's intent. Fix spelling and phrasing; do not solve, simplify, or extend the mathematics.
- If the input already looks correct, return an empty suggestion list.

Vocabulary the parser understands includes: integral/sum/product from X to Y of, limit as X approaches Y,
derivative/partial derivative of X with respect to Y, square root of, fraction A over B, X squared/cubed,
X to the power of Y, X sub Y, absolute value of, norm of, matrix [a, b; c, d], vector [a, b],
piecewise V if C; V otherwise, set of all X such that P, for all, there exists, probability of A given B,
Greek letter names, and function names such as sin, cos, log, ln, det, gcd.`;

const SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          replacement: { type: 'string', description: 'The corrected MathTyper input. No LaTeX.' },
          label: { type: 'string', description: 'Short description of the change, under 60 characters.' },
          rationale: { type: 'string', description: 'One sentence on why this reading is likely.' },
          confidence: { type: 'number', description: 'Between 0 and 1.' },
        },
        required: ['replacement', 'label', 'rationale', 'confidence'],
        additionalProperties: false,
      },
    },
  },
  required: ['suggestions'],
  additionalProperties: false,
};

const send = (res, status, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(payload),
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
  });
  res.end(payload);
};

async function readJson(req, limitBytes = 32_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limitBytes) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = createServer((req, res) => {
  void handle(req, res).catch((error) => {
    console.error('[proxy]', error);
    send(res, 500, { error: 'Suggestion request failed.' });
  });
});

async function handle(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
    });
    res.end();
    return;
  }

  // The client probes this before offering model suggestions, so the editor
  // never advertises a capability that is not actually running.
  if (req.method === 'GET' && req.url === '/api/ai/health') {
    send(res, 200, { ok: true, model: MODEL });
    return;
  }

  if (req.method !== 'POST' || req.url !== '/api/ai/repair') {
    send(res, 404, { error: 'Not found' });
    return;
  }

  const body = await readJson(req);
  const source = typeof body.source === 'string' ? body.source.slice(0, 2000) : '';
  if (source.trim().length === 0) {
    send(res, 200, { suggestions: [] });
    return;
  }

  const diagnostics = Array.isArray(body.diagnostics) ? body.diagnostics.slice(0, 10) : [];
  const unknownWords = Array.isArray(body.unknownWords) ? body.unknownWords.slice(0, 10) : [];

  const message = await client.messages.create({
    model: MODEL,
    max_tokens: 1024,
    system: SYSTEM,
    // Effort `low` rather than disabling thinking: on Opus 5 a disabled-thinking
    // request can leak internal tags into the response, and low effort already
    // gives the latency this path needs.
    output_config: {
      effort: 'low',
      format: { type: 'json_schema', schema: SCHEMA },
    },
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: [
              `Input: ${source}`,
              diagnostics.length > 0
                ? `Parser reported: ${diagnostics.map((d) => `${d.code}: ${d.message}`).join('; ')}`
                : '',
              unknownWords.length > 0 ? `Words not recognised: ${unknownWords.join(', ')}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
          },
        ],
      },
    ],
  });

  const text = message.content.find((block) => block.type === 'text')?.text ?? '{}';
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { suggestions: [] };
  }
  send(res, 200, { suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [] });
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`MathTyper AI proxy listening on http://127.0.0.1:${PORT}`);
  console.log(`Model: ${MODEL}`);
  console.log('The editor works without this process; it only adds repair suggestions.');
});
