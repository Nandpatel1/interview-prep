/**
 * Phase 2 smoke test against a running server (`npm run dev`): creates an interview, joins it
 * like the browser, lets the interviewer open, answers by text, then ends it.
 *
 *   npx tsx apps/server/scripts/smoke-interview.ts [--type lld] [--answers "a" "b" …] [--end button|voice|none]
 *
 * Prints a timeline of server messages (state changes, replies, clock) and the final status.
 */
import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import type { InterviewInfo, ServerMessage } from '@ip/shared';

const args = process.argv.slice(2);
const opt = (n: string, d: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1]! : d;
};
const type = opt('type', 'lld');
const endMode = opt('end', 'button');
const ai = args.indexOf('--answers');
const answers =
  ai >= 0
    ? args.slice(ai + 1, args.findIndex((a, i) => i > ai && a.startsWith('--')) >>> 0)
    : [
        'Can I assume a single process to start, and per-user limits?',
        'I would use a token bucket per user in a concurrent map.',
      ];
const port = process.env.PORT ?? '4317';
const base = `http://127.0.0.1:${port}`;

const res = await fetch(`${base}/api/interviews`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ config: { type, level: 'mid', durationMin: 15 } }),
});
const iv = (await res.json()) as InterviewInfo;
console.log(`interview ${iv.id} (${type})`);

const t0 = performance.now();
const at = () => `${String(Math.round(performance.now() - t0)).padStart(6)} ms`;
const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?interviewId=${iv.id}`);
let idle: (() => void) | null = null;
let status = iv.status;
let finished!: () => void;
const done = new Promise<void>((r) => (finished = r));
const waitIdle = () => new Promise<void>((r) => (idle = r));
let text = '';

ws.on('message', (data, isBinary) => {
  if (isBinary) return;
  const m = JSON.parse(data.toString()) as ServerMessage;
  switch (m.type) {
    case 'state.changed':
      status = m.interview.status;
      console.log(`${at()}  ◆ ${status}${m.interview.endReason ? ` (${m.interview.endReason})` : ''}`);
      if (status === 'evaluating') finished();
      break;
    case 'interviewer.delta':
      text += m.text;
      break;
    case 'interviewer.done':
      console.log(`${at()}  ◀ ${m.turn.text}`);
      text = '';
      break;
    case 'interviewer.state':
      if (m.state === 'idle') {
        if (text) console.log(`${at()}  ◀ (unsaved) ${text}`);
        text = '';
        const r = idle;
        idle = null;
        r?.();
      }
      break;
    case 'error':
      console.log(`${at()}  ✖ ${m.code}: ${m.message}`);
      break;
  }
});
await new Promise((r) => ws.once('open', r));
ws.send(JSON.stringify({ type: 'interview.start' }));
await waitIdle();
for (const a of answers) {
  console.log(`${at()}  ▶ ${a}`);
  ws.send(JSON.stringify({ type: 'text.answer', text: a }));
  await waitIdle();
}
if (endMode === 'button') {
  console.log(`${at()}  ▶ [End interview button]`);
  ws.send(JSON.stringify({ type: 'interview.end' }));
} else if (endMode === 'voice') {
  console.log(`${at()}  ▶ I'd like to stop here, thanks.`);
  ws.send(JSON.stringify({ type: 'text.answer', text: "Actually I'd like to stop here, thanks." }));
}
if (endMode !== 'none') await Promise.race([done, new Promise((r) => setTimeout(r, 45_000))]);
console.log(`${at()}  final status: ${status}`);
ws.close();
