/**
 * Soak test (F7.4): runs a real server with fake Claude and fake voice for SOAK_MINUTES (default
 * 15) and drives one long interview hard: typed answers, push-to-talk recordings with audio,
 * barge-ins, pauses, workspace shares, socket drops with reconnects, and frequent compactions. Fails on a crash, an
 * unhandled rejection, a stuck turn or runaway memory.
 *
 *   npm run soak -w @ip/server            (SOAK_MINUTES=2 for a quick run, 45 for the full plan length)
 */
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import Database from 'better-sqlite3';
import type { InterviewInfo, ServerMessage } from '@ip/shared';

const MINUTES = Number(process.env.SOAK_MINUTES ?? 15);
const PORT = Number(process.env.SOAK_PORT ?? 4393);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-soak-'));
const log = (m: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

const server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
  cwd: path.resolve(import.meta.dirname, '..'),
  env: {
    ...process.env,
    PORT: String(PORT),
    DATA_DIR: dataDir,
    FAKE_CLAUDE: '1',
    FAKE_VOICE: '1',
    // Compact every ~25 turns so the run goes through many compactions.
    COMPACT_AT_TOKENS: '4000',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const problems: string[] = [];
let serverExited = false;
const watch = (chunk: Buffer) => {
  const text = chunk.toString();
  if (/unhandled rejection|uncaught/i.test(text)) problems.push(`server: ${text.trim().slice(0, 300)}`);
  if (/"level":50|"level":60/.test(text)) problems.push(`server error log: ${text.trim().slice(0, 300)}`);
};
server.stdout.on('data', watch);
server.stderr.on('data', watch);
server.on('exit', (code) => {
  serverExited = true;
  problems.push(`server exited (code ${code})`);
});

const rssMb = () => {
  try {
    return Math.round(
      Number(
        execFileSync('ps', ['-o', 'rss=', '-p', String(server.pid)])
          .toString()
          .trim(),
      ) / 1024,
    );
  } catch {
    return -1;
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const api = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
  const res = await fetch(`${BASE}/api${url}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status}`);
  return (await res.json()) as T;
};

async function waitHealthy() {
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(`${BASE}/api/health`)
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await sleep(500);
  }
  throw new Error('server did not start');
}

/** One room connection; resolves `idle()` when the interviewer has finished a reply. */
class Room {
  ws!: WebSocket;
  status = '';
  replies = 0;
  candidateTurns = 0;
  errors: string[] = [];
  private waiters: (() => void)[] = [];
  constructor(private readonly id: string) {}

  async open() {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?interviewId=${this.id}`);
    this.ws.on('message', (data, binary) => {
      if (binary) return;
      const m = JSON.parse(data.toString()) as ServerMessage;
      if (m.type === 'session.ready' || m.type === 'state.changed') this.status = m.interview.status;
      if (m.type === 'interviewer.done') this.replies++;
      if (m.type === 'stt.final') this.candidateTurns++;
      if (m.type === 'interviewer.state' && m.state === 'idle') this.waiters.splice(0).forEach((w) => w());
      if (m.type === 'error' && m.code !== 'bad_state') this.errors.push(`${m.code}: ${m.message}`);
    });
    await new Promise<void>((resolve, reject) => {
      this.ws.once('open', () => resolve());
      this.ws.once('error', reject);
    });
  }
  send(m: object | Buffer) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(Buffer.isBuffer(m) ? m : JSON.stringify(m));
  }
  /** Waits for the interviewer to go idle; a reply that never finishes is a stuck turn. */
  idle(ms = 10_000) {
    return Promise.race([
      new Promise<void>((r) => this.waiters.push(r)),
      sleep(ms).then(() => {
        throw new Error('stuck: no reply finished in 10 s');
      }),
    ]);
  }
  close() {
    this.ws.close();
  }
}

async function main() {
  await waitHealthy();
  const startRss = rssMb();
  log(`server up (pid ${server.pid}, ${startRss} MB); soaking for ${MINUTES} min in ${dataDir}`);
  const iv = await api<InterviewInfo>('POST', '/interviews', {
    config: { type: 'hld', level: 'mid', durationMin: 120 },
  });
  let room = new Room(iv.id);
  await room.open();
  room.send({ type: 'interview.start' });
  await room.idle();

  const end = Date.now() + MINUTES * 60_000;
  const audio = Buffer.alloc(3200); // 100 ms of 16 kHz PCM
  let n = 0;
  let lastReport = Date.now();
  const peak = { rss: startRss };
  while (Date.now() < end && !serverExited) {
    n++;
    try {
      if (n % 97 === 0) {
        // Drop the socket mid-interview and reconnect, like a laptop waking up.
        room.close();
        await sleep(300);
        const prev = room;
        room = new Room(iv.id);
        room.replies = prev.replies;
        room.candidateTurns = prev.candidateTurns;
        room.errors = prev.errors;
        await room.open();
      } else if (n % 41 === 0) {
        room.send({ type: 'interview.pause' });
        await sleep(500);
        room.send({ type: 'interview.resume' });
        await sleep(200);
      } else if (n % 13 === 0) {
        room.send({ type: 'workspace.share' });
        await room.idle();
      } else if (n % 2 === 0) {
        // Voice turn: record ~1 s, sometimes barge in over the interviewer instead of waiting.
        room.send({ type: 'ptt.start' });
        for (let i = 0; i < 10; i++) room.send(audio);
        room.send({ type: 'ptt.stop' });
        await room.idle();
      } else {
        room.send({
          type: 'text.answer',
          text: `Answer ${n}: I would add a cache in front of the database.`,
        });
        if (n % 7 === 0) {
          await sleep(20);
          room.send({ type: 'ptt.start' }); // barge-in while the reply streams
          room.send({ type: 'ptt.cancel' });
        }
        await room.idle();
      }
    } catch (err) {
      problems.push(`turn ${n}: ${(err as Error).message}`);
      if (problems.length > 5) break;
    }
    await sleep(250);
    if (Date.now() - lastReport > 60_000) {
      lastReport = Date.now();
      const rss = rssMb();
      peak.rss = Math.max(peak.rss, rss);
      log(
        `turns ${n} · replies ${room.replies} · rss ${rss} MB · status ${room.status} · problems ${problems.length}`,
      );
    }
  }

  room.send({ type: 'interview.end' });
  await sleep(3000);
  room.close();
  const endRss = rssMb();
  log(
    `done: ${n} turns, ${room.replies} replies, ${room.candidateTurns} answers · rss ${startRss} → ${endRss} MB (peak ${peak.rss})`,
  );
  // Compactions show up as background usage rows (the Haiku summary of older turns).
  const db = new Database(path.join(dataDir, 'app.db'), { readonly: true });
  const compactions = (
    db
      .prepare("SELECT COUNT(*) AS n FROM usage WHERE purpose = 'background' AND interview_id = ?")
      .get(iv.id) as {
      n: number;
    }
  ).n;
  db.close();
  log(`compactions: ${compactions}`);
  if (MINUTES >= 1 && compactions === 0) problems.push('no compaction happened');
  const unexpected = room.errors.filter((e) => !e.startsWith('stt_empty'));
  if (unexpected.length) problems.push(...unexpected.slice(0, 5).map((e) => `room error: ${e}`));
  // Growth beyond this over a long run means something is being kept per turn.
  if (endRss > 0 && endRss - startRss > 400) problems.push(`memory grew by ${endRss - startRss} MB`);
}

main()
  .catch((err: Error) => problems.push(`soak: ${err.message}`))
  .finally(() => {
    server.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (problems.length) {
      console.error(`\n✖ soak failed:\n  ${problems.join('\n  ')}`);
      process.exit(1);
    }
    console.log('\n✓ soak passed: no crashes, no unhandled rejections, no stuck turns');
  });
