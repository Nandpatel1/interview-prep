/**
 * F2.10 check with the real interviewer (Opus) and real Haiku notes, but no voice and an
 * in-memory database: runs a few scripted LLD turns, forces a compaction, then asks the
 * interviewer what it has asked so far. Prints per-turn latency and token usage.
 *
 *   npx tsx apps/server/scripts/compaction-check.ts
 */
import { performance } from 'node:perf_hooks';
import Database from 'better-sqlite3';
import type { InterviewConfig } from '@ip/shared';
import { configure } from '../src/db/index.js';
import { migrate } from '../src/db/migrate.js';
import { repos as makeRepos } from '../src/db/repos/index.js';
import { ClaudeConversation } from '../src/claude/conversation.js';
import { runOneShot } from '../src/claude/oneshot.js';
import { InterviewSession } from '../src/interview/session.js';
import { buildSystemPrompt } from '../src/interview/prompt.js';
import { interviewTools, toolGuide, TOOL_SERVER } from '../src/interview/tools.js';

const db = new Database(':memory:');
configure(db);
migrate(db);
const repos = makeRepos(db);
const config: InterviewConfig = { type: 'lld', level: 'mid', durationMin: 30 };
repos.interviews.create(config, 'check');
const systemPrompt = buildSystemPrompt({ config, toolGuide: toolGuide(config.type) });

let onIdle: (() => void) | null = null;
const replies: string[] = [];
const session = new InterviewSession({
  interviewId: 'check',
  repos,
  oneShot: runOneShot,
  compactAtTokens: 1_000_000, // only the forced compaction
  stt: {
    start: () => ({ pushAudio() {}, finalize: async () => ({ text: '', audioSeconds: 0 }), cancel() {} }),
  },
  createTts: (events) => {
    // "Speaks" instantly: one fake audio frame, then drained.
    return {
      warm() {},
      speak(id) {
        queueMicrotask(() => {
          events.onAudio(id, Buffer.alloc(2));
          events.onDrained(id);
        });
      },
      clear() {},
      close() {},
      hasPending: () => false,
    };
  },
  createConversation: (events, { resume, tools }) => {
    const t = interviewTools(config.type, tools);
    return new ClaudeConversation(
      {
        systemPrompt,
        model: 'claude-opus-5-5',
        effort: 'medium',
        resume,
        mcpServers: { [TOOL_SERVER]: t.server },
        allowedTools: t.allowedTools,
      },
      events,
    );
  },
  log: (m) => console.log(`   · ${m}`),
});
session.attach({
  send: (m) => {
    if (m.type === 'interviewer.done') replies.push(m.turn.text);
    if (m.type === 'interviewer.state' && m.state === 'idle') {
      const r = onIdle;
      onIdle = null;
      r?.();
    }
  },
  sendBinary() {},
});

const idle = () => new Promise<void>((r) => (onIdle = r));
async function turn(label: string, fn: () => Promise<void>) {
  const t = performance.now();
  const wait = idle();
  await fn();
  await wait;
  const ms = Math.round(performance.now() - t);
  console.log(`\n${label} (${ms} ms)\n  interviewer: ${replies.at(-1)}`);
}

const ANSWERS = [
  'Sure. Can I assume a single building with multiple floors, and cars, bikes and trucks?',
  "I'd have ParkingLot with a list of Floors, each Floor has Spots typed by size, and a Ticket issued on entry with the spot and time.",
  'For assigning spots I would use a strategy interface, say nearest-first, behind a SpotAllocator, so it can change later.',
];

await turn('opening', () => session.start());
for (const a of ANSWERS) await turn(`▶ ${a}`, () => session.textAnswer(a));

console.log('\n— forcing compaction —');
const t = performance.now();
await session.compactNow();
console.log(`   notes written in ${Math.round(performance.now() - t)} ms:\n`);
console.log(repos.interviews.get('check')?.compactionMd);

await turn('▶ (after compaction) Quick check before I go on: which questions have you asked me so far?', () =>
  session.textAnswer('Quick check before I go on: which questions have you asked me so far?'),
);
await turn('▶ Pricing would be hourly by vehicle type.', () =>
  session.textAnswer('Okay. Pricing would be hourly by vehicle type, computed on exit from the ticket.'),
);

const rows = db
  .prepare('SELECT model, purpose, input, cache_read, cache_write, output FROM usage WHERE model LIKE ?')
  .all('claude%');
console.log('\nusage:');
console.table(rows);
session.dispose();
process.exit(0);
