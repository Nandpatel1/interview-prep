/**
 * F0.4 — Claude Agent SDK spike.
 *
 * Runs a scripted mock-interview conversation through the Agent SDK, configured the way
 * the real interviewer will be (plan/architecture.md §4, §6), and prints per-turn token
 * usage + time to first text delta.
 *
 *   npm run spike:claude -w @ip/server                 # 9-turn run
 *   npm run spike:claude -w @ip/server -- --turns 3    # shorter
 *   npm run spike:claude -w @ip/server -- --resume <sessionId>   # restart + resume check
 *   … --no-thinking   ask for thinking disabled (F0.4: Opus 5.5 still emits a short
 *                     thinking block on later turns, so this barely changes latency)
 *   … --model claude-sonnet-5-5 --effort low   compare models / effort levels
 *
 * Uses the logged-in Claude Code subscription. No API key.
 */
import { performance } from 'node:perf_hooks';
import { createSdkMcpServer, query, tool, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { isolatedClaudeOptions } from '../src/claude/options.js';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const resumeId = opt('resume');
const maxTurns = Number(opt('turns') ?? 9);

// A realistic, lean interviewer prompt (the real one lives in prompts/persona.md, Phase 2).
const SYSTEM_PROMPT = `You are Maya, a senior staff engineer interviewing a candidate for a mid-level backend role.
This is a live VOICE interview: everything you write is spoken aloud by a text-to-speech engine.

How you speak:
- Talk like a real person on a call: warm, direct, concise. 1–3 short sentences per reply, ~60 words max.
- Never use markdown, lists, headings, emoji or code in your spoken reply.
- Ask exactly one question at a time. Wait for the answer.
- React briefly to what the candidate said before moving on ("Okay, makes sense." / "Hm, interesting.").
- Follow up on vague answers: ask for specifics, trade-offs, numbers, failure modes.
- Don't lecture or give away answers during the interview. Nudge with a hint if they are stuck.
- If the candidate asks you to repeat or clarify, do so plainly.

Visual material:
- When code, a schema, a table or a diagram would help, call the show_on_board tool and say
  "I've put it on the board" — never read code aloud.

Interview: HLD / system design, 30 minutes. Topic: design a URL shortener.
Structure: requirements → API → data model → scaling (caching, sharding) → failure modes → wrap-up.
Each candidate message starts with a clock tag like [04:10 / 30:00] (elapsed / total). Use it to pace yourself.`;

const SCRIPT = [
  "Hi! Yeah, I'm ready. Should I start with requirements?",
  'So functional requirements: shorten a long URL, redirect from the short one, maybe custom aliases and expiry. Non-functional: low latency redirects, high availability, and it is very read heavy, like 100 to 1 reads to writes.',
  'Maybe 100 million new URLs a month, so around 40 writes per second, and reads around 4000 per second average, maybe 20k at peak.',
  'For the API, POST /urls with the long URL and optional alias returns the short code, and GET /{code} returns a 301 or 302 redirect.',
  'Could you show me the data model you have in mind on the board? I want to make sure we are aligned before I go on.',
  'Okay. For key generation I would use a base62 encoding of a unique ID from a counter service, maybe with ranges handed out to each app server so they do not coordinate on every write.',
  'For reads I would put Redis in front of the database, cache-aside, with an LRU policy. Most traffic goes to a small set of hot links, so the hit rate should be high.',
  'If Redis goes down, reads fall back to the database, which could get overloaded, so I would add request coalescing and maybe a small in-process cache on each server.',
  "I think I've covered the main parts. Do you have any feedback on how I did?",
];

const showOnBoard = tool(
  'show_on_board',
  'Show code, a table, a schema or a diagram to the candidate on the interviewer board. Use instead of reading code aloud.',
  {
    kind: z.enum(['code', 'text', 'mermaid', 'table']),
    title: z.string(),
    content: z.string(),
    language: z.string().optional(),
  },
  async (input) => {
    console.log(`\n   📋 board ← [${input.kind}] ${input.title} (${input.content.length} chars)`);
    return { content: [{ type: 'text', text: 'shown' }] };
  },
);
const board = createSdkMcpServer({ name: 'board', version: '0.1.0', tools: [showOnBoard] });

// ---- streaming input: a queue the generator reads from ----------------------------------
let pending: ((m: SDKUserMessage) => void) | null = null;
const backlog: SDKUserMessage[] = [];
let closed = false;
function push(text: string) {
  const m: SDKUserMessage = {
    type: 'user',
    message: { role: 'user', content: text },
    parent_tool_use_id: null,
  };
  if (pending) {
    pending(m);
    pending = null;
  } else backlog.push(m);
}
async function* input(): AsyncGenerator<SDKUserMessage> {
  while (!closed) {
    yield backlog.shift() ?? (await new Promise<SDKUserMessage>((r) => (pending = r)));
  }
}

const q = query({
  prompt: input(),
  options: {
    model: opt('model') ?? 'claude-opus-5-5',
    effort: (opt('effort') ?? 'medium') as 'low' | 'medium' | 'high',
    ...(flag('no-thinking') ? { thinking: { type: 'disabled' as const } } : {}),
    systemPrompt: SYSTEM_PROMPT,
    ...isolatedClaudeOptions(),
    mcpServers: { board },
    allowedTools: ['mcp__board__show_on_board'],
    includePartialMessages: true,
    ...(resumeId ? { resume: resumeId } : {}),
    stderr: (d) => process.env.SPIKE_DEBUG && process.stderr.write(d),
  },
});

const clock = (turn: number) => {
  const s = turn * 150; // pretend ~2.5 min per turn
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `[${mm}:${ss} / 30:00]`;
};

interface Row {
  turn: number;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  ttftMs: number | null;
  totalMs: number;
  blocks: string;
}
const rows: Row[] = [];
let sessionId: string | undefined;

const turns = resumeId
  ? [
      'Sorry, my connection dropped. Can you remind me what the very first thing I said I would start with was, and where we were?',
    ]
  : SCRIPT.slice(0, maxTurns);

const it = q[Symbol.asyncIterator]();

try {
  for (let i = 0; i < turns.length; i++) {
    const text = `${clock(i + (resumeId ? 9 : 0))} ${turns[i]}`;
    console.log(`\n\x1b[2m── turn ${i + 1}\x1b[0m\n\x1b[36mcandidate:\x1b[0m ${turns[i]}`);
    process.stdout.write('\x1b[35minterviewer:\x1b[0m ');
    const t0 = performance.now();
    let ttft: number | null = null;
    const blocks: string[] = [];
    push(text);

    for (;;) {
      const { value: msg, done } = await it.next();
      if (done) throw new Error('session ended unexpectedly');
      if (msg.type === 'system' && msg.subtype === 'init') sessionId = msg.session_id;
      if (msg.type === 'stream_event') {
        const ev = msg.event;
        if (ev.type === 'content_block_start') blocks.push(ev.content_block.type);
        if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
          ttft ??= performance.now() - t0;
          process.stdout.write(ev.delta.text);
        }
      }
      if (msg.type === 'result') {
        sessionId = msg.session_id;
        if (msg.subtype !== 'success' || msg.is_error) {
          const detail = 'result' in msg ? msg.result : msg.subtype;
          throw new Error(String(detail));
        }
        const u = msg.usage;
        rows.push({
          turn: i + 1,
          input: u.input_tokens,
          cacheRead: u.cache_read_input_tokens,
          cacheWrite: u.cache_creation_input_tokens,
          output: u.output_tokens,
          ttftMs: ttft,
          totalMs: performance.now() - t0,
          blocks: blocks.join(','),
        });
        break;
      }
    }
    console.log();
  }
} catch (err) {
  const m = err instanceof Error ? err.message : String(err);
  if (/log ?in|\/login|auth|credential|api key/i.test(m)) {
    console.error('\n✖ Claude Code is not logged in. Run `claude` and log in first, then retry.');
  } else {
    console.error(`\n✖ ${m}`);
  }
  process.exitCode = 1;
} finally {
  closed = true;
  q.close();
}

if (rows.length) {
  const fmt = (n: number) => String(n).padStart(7);
  console.log('\nturn   input  c_read c_write  output  ttft_ms  total_ms  cached%  blocks');
  for (const r of rows) {
    const totalIn = r.input + r.cacheRead + r.cacheWrite;
    const pct = totalIn ? Math.round((100 * r.cacheRead) / totalIn) : 0;
    console.log(
      `${String(r.turn).padStart(4)} ${fmt(r.input)} ${fmt(r.cacheRead)} ${fmt(r.cacheWrite)} ${fmt(r.output)} ${String(Math.round(r.ttftMs ?? -1)).padStart(8)} ${String(Math.round(r.totalMs)).padStart(9)} ${String(pct).padStart(7)}%  ${r.blocks}`,
    );
  }
  const first = rows[0]!;
  console.log(
    `\nprefix (system + tools + turn-1 msg) ≈ ${first.input + first.cacheRead + first.cacheWrite} tokens`,
  );
  const later = rows.slice(1);
  if (later.length) {
    const sum = (k: keyof Row) => later.reduce((a, r) => a + (r[k] as number), 0);
    const share = sum('cacheRead') / (sum('input') + sum('cacheRead') + sum('cacheWrite'));
    const ttfts = later.map((r) => r.ttftMs ?? 0).sort((a, b) => a - b);
    console.log(`cache-read share, turns 2+: ${(share * 100).toFixed(1)}%`);
    console.log(`median ttft, turns 2+: ${Math.round(ttfts[Math.floor(ttfts.length / 2)]!)} ms`);
  }
}
console.log(`\nsession id: ${sessionId}`);
if (!resumeId && sessionId && rows.length)
  console.log(`resume check: npm run spike:claude -w @ip/server -- --resume ${sessionId}`);
