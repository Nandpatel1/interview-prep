/**
 * Phase 4 smoke test against a running server (`npm run dev`): a short scripted interview, the
 * real evaluation (Opus, high effort), and optionally the post-interview discussion.
 *
 *   npx tsx apps/server/scripts/smoke-evaluation.ts [--type hld] [--level mid] [--debrief]
 *
 * Prints the timeline, the scorecard, evaluation time and token usage, and (with --debrief) the
 * discussion and its takeaways.
 */
import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import type { InterviewInfo, InterviewType, Level, ReportResponse, ServerMessage } from '@ip/shared';

const args = process.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const type = opt('type', 'hld') as InterviewType;
const level = opt('level', 'mid') as Level;
const debrief = args.includes('--debrief');
const port = process.env.PORT ?? '4317';
const base = `http://127.0.0.1:${port}/api`;

/** Scripted candidate answers: decent but imperfect, so the scores have something to say. */
const ANSWERS: Partial<Record<InterviewType, { focus: string; answers: string[] }>> = {
  hld: {
    focus: 'URL shortener',
    answers: [
      "Let me clarify scope: users create short links and get redirected; I'd assume about 100 million new links a month and a read to write ratio around 100 to 1. Links don't expire by default, and we want custom aliases as a nice-to-have.",
      'So writes are roughly 40 per second and reads around 4,000 per second at peak maybe 10,000. Storage: 100 million a month times 500 bytes is 50 gigabytes a month, so a few terabytes over five years.',
      "API: POST /links with the long URL returns the short code; GET /{code} returns a 301 or 302 redirect. I'd use 302 if we want analytics. Behind a load balancer, stateless app servers, a key-value store like DynamoDB or Cassandra keyed by the code, and Redis in front for hot links.",
      "For IDs I'd use a base62 encoding of a 64-bit ID from a distributed counter, or ranges handed out per server by something like ZooKeeper, so there are no collisions and no coordination per request. Seven characters of base62 is over three trillion codes.",
      'If Redis goes down, reads fall through to the database, which can take the load for a while since it is a simple key lookup; I would run Redis replicated. I am less sure about how to handle multi-region consistency, probably async replication and accept a short delay for new links.',
    ],
  },
  lld: {
    focus: 'Parking lot, in Java',
    answers: [
      'Scope: one building with several floors, spots for bikes, cars and trucks, a vehicle can take a bigger spot, tickets at entry and payment at exit by hours parked.',
      'Classes: ParkingLot holds Floors, a Floor holds Spots, Spot has a size and an optional parked Vehicle. Vehicle is an abstract class with Bike, Car, Truck subclasses. A Ticket records spot, vehicle and entry time. A SpotAllocator interface picks a spot so we can swap strategies.',
      "Allocation: the default strategy is the smallest spot that fits on the lowest floor. I'd keep a free list per size per floor so allocation is fast instead of scanning.",
      "Pricing would be a PricingStrategy interface with hourly rates per vehicle type, so we can add weekend rates later without touching the lot. For concurrency I'd synchronize allocation per floor, or use a concurrent queue for the free list.",
    ],
  },
  behavioral: {
    focus: '',
    answers: [
      'At my last job I led the migration of our payments service from a monolith to its own service. I owned the plan, split the work across three engineers, and we shipped it in two months with no downtime by running both paths behind a feature flag.',
      'The hardest part was a disagreement with the data team who wanted to keep the shared database. I set up a meeting, wrote down both options with costs, and we agreed on a read replica for their reports, which unblocked us.',
      'One failure: I underestimated the reconciliation work and we slipped a week. I told my manager as soon as I saw it, cut scope on the admin UI, and afterwards I started adding a buffer for data migrations in my estimates.',
      "I'd say I've grown most in communicating early. I used to hold back bad news until I had a fix; now I share the risk first and the plan second.",
    ],
  },
};

const script = ANSWERS[type] ?? ANSWERS.hld!;
const json = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path} → ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
};

const iv = await json<InterviewInfo>('/interviews', {
  method: 'POST',
  body: JSON.stringify({ config: { type, level, durationMin: 20, focus: script.focus || undefined } }),
});
console.log(`interview ${iv.id} (${type}, ${level})`);

const t0 = performance.now();
const at = () => `${String(Math.round(performance.now() - t0)).padStart(7)} ms`;
const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?interviewId=${iv.id}`);
let idle: (() => void) | null = null;
const waitIdle = () => new Promise<void>((r) => (idle = r));
let status = iv.status;
const statusWaiters: { want: string[]; resolve: () => void }[] = [];
const waitStatus = (...want: string[]) =>
  want.includes(status)
    ? Promise.resolve()
    : new Promise<void>((resolve) => statusWaiters.push({ want, resolve }));
let evalStarted = 0;

ws.on('message', (data, isBinary) => {
  if (isBinary) return;
  const m = JSON.parse(data.toString()) as ServerMessage;
  switch (m.type) {
    case 'state.changed':
      status = m.interview.status;
      console.log(`${at()}  ◆ ${status}`);
      for (const w of statusWaiters.splice(0)) {
        if (w.want.includes(status)) w.resolve();
        else statusWaiters.push(w);
      }
      break;
    case 'evaluation':
      if (m.evaluation.state === 'running') evalStarted = performance.now();
      console.log(
        `${at()}  ⧗ evaluation ${m.evaluation.state}${m.evaluation.state === 'failed' ? `: ${m.evaluation.message}` : ''}${
          m.evaluation.state === 'done'
            ? ` after ${((performance.now() - evalStarted) / 1000).toFixed(1)} s`
            : ''
        }`,
      );
      break;
    case 'interviewer.done':
      console.log(`${at()}  ◀ ${m.turn.text}`);
      break;
    case 'board.item':
      console.log(`${at()}  ▣ board: ${m.item.kind} "${m.item.title}"`);
      break;
    case 'interviewer.state':
      if (m.state === 'idle') {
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
const say = async (text: string) => {
  console.log(`${at()}  ▶ ${text}`);
  ws.send(JSON.stringify({ type: 'text.answer', text }));
  await waitIdle();
};

ws.send(JSON.stringify({ type: 'interview.start' }));
await waitIdle();
for (const a of script.answers) await say(a);
console.log(`${at()}  ▶ [End interview]`);
ws.send(JSON.stringify({ type: 'interview.end' }));
await waitStatus('report', 'closed');

const r = await json<ReportResponse>(`/interviews/${iv.id}/report`);
const rep = r.report!;
console.log(
  `\n── scorecard ── ${rep.overall}/100 · ${rep.hireSignal} · ${r.stats.questions} questions · ${r.stats.hints} hints`,
);
console.log(rep.summary);
for (const d of rep.dimensions)
  console.log(`  ${String(d.score ?? '–').padStart(2)}  ${d.name}: ${d.evidence.slice(0, 110)}`);
for (const q of rep.questions) console.log(`  Q(${q.answerQuality ?? '–'}) ${q.question}`);
console.log(`  strengths: ${rep.strengths.join(' | ')}`);
console.log(`  improve:   ${rep.improvements.join(' | ')}`);
console.log(`  study:     ${rep.studyTopics.join(' | ')}`);

if (debrief) {
  console.log('\n── discussion ──');
  ws.send(JSON.stringify({ type: 'debrief.start' }));
  await waitStatus('debrief');
  await waitIdle();
  await say("How should I have handled the multi-region part? I wasn't sure what to say.");
  await say("Got it, that's really helpful. That's all for today, thanks!");
  await waitStatus('closed');
  for (let i = 0; i < 30; i++) {
    const rr = await json<ReportResponse>(`/interviews/${iv.id}/report`);
    if (rr.takeaways) {
      console.log(`${at()}  takeaways:\n${rr.takeaways}`);
      break;
    }
    await new Promise((res) => setTimeout(res, 1000));
  }
}
console.log(`${at()}  final status: ${status}`);
ws.close();
