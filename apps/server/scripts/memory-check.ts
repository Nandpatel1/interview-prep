/**
 * F6.7 memory quality check with the real Haiku writer (uses the Claude subscription: 3 fake
 * past HLD interviews → ~9 small Haiku calls, ~40 s). Seeds a throwaway database, writes memory,
 * prints items, the profile, the brief and a recall, then checks the brief.
 *
 *   npm run check:memory -w apps/server [-- path/to/scratch.db]
 *
 * With a path, the seeded database is kept (e.g. as DATA_DIR/app.db for a manual run).
 */
import Database from 'better-sqlite3';
import type { DimensionScore, EvaluationReport } from '@ip/shared';
import { configure } from '../src/db/index.js';
import { migrate } from '../src/db/migrate.js';
import { repos as makeRepos } from '../src/db/repos/index.js';
import { runOneShot, type OneShot } from '../src/claude/oneshot.js';
import { MemoryService } from '../src/memory/service.js';
import { estimateTokens, rubricFor } from '../src/interview/prompt.js';

const db = new Database(process.argv[2] ?? ':memory:');
configure(db);
migrate(db);
const r = makeRepos(db);
const timings: string[] = [];
const oneShot: OneShot = async (req) => {
  const t0 = Date.now();
  const res = await runOneShot(req);
  timings.push(
    `${req.system.slice(0, 30).replace(/\n/g, ' ')}… ${Date.now() - t0} ms in=${res.usage.input + res.usage.cacheRead + res.usage.cacheWrite} out=${res.usage.output}`,
  );
  return res;
};
const memory = new MemoryService({ db, repos: r, oneShot, log: (m) => console.log('  ·', m) });

const rubric = rubricFor('hld');
/** Report fields for a seed, plus the per-dimension advice to put on the scorecard. */
type Seed = Partial<EvaluationReport> & { advice?: Record<string, string> };
function seed(
  day: number,
  turns: [string, string][],
  dims: Record<string, number>,
  report: Seed,
  takeaways?: string,
) {
  const row = r.interviews.create({ type: 'hld', level: 'senior', durationMin: 30 });
  const start = new Date(Date.UTC(2026, 10, day, 10));
  r.interviews.markStarted(row.id, start.toISOString());
  r.interviews.markEnded(row.id, 'interviewer', new Date(+start + 30 * 60_000).toISOString());
  r.interviews.setStatus(row.id, 'closed');
  turns.forEach(([role, text], i) =>
    r.turns.add({
      interviewId: row.id,
      role: role === 'I' ? 'interviewer' : 'candidate',
      text,
      startedAt: new Date(+start + i * 60_000).toISOString(),
    }),
  );
  const dimensions: DimensionScore[] = rubric.map((name) => ({
    name,
    score: dims[name] ?? 3,
    evidence: report.summary ?? '',
    advice: report.advice?.[name] ?? `Keep practising ${name}.`,
  }));
  r.evaluations.save(row.id, {
    overall: 60,
    hireSignal: 'lean_no',
    summary: '',
    dimensions,
    questions: [],
    strengths: [],
    improvements: [],
    studyTopics: [],
    ...report,
  } as EvaluationReport);
  if (takeaways) r.interviews.setDebriefTakeaways(row.id, takeaways);
  return row.id;
}

const a = seed(
  10,
  [
    [
      'I',
      "Hi, I'm Alex. This is a 30 minute system design round. Let's design a URL shortener like bit.ly. Where would you start?",
    ],
    [
      'C',
      "Sure. By the way I'm preparing for senior backend roles, mostly at fintech companies, and I work in Java day to day. So I'd start with the API: a POST to create a short link and a GET that redirects.",
    ],
    ['I', 'Okay. How much traffic are we expecting, roughly?'],
    [
      'C',
      "Hmm, I'm not sure, let's just say it's a lot. I'd skip the numbers and go straight to the design.",
    ],
    ['I', 'Fine. How would you make redirects fast?'],
    [
      'C',
      "I'd put Redis in front of Postgres as a cache. When a link is updated... I guess the cache just expires eventually? I'm not really sure how to keep it consistent.",
    ],
    ['I', 'How would you generate the short codes?'],
    [
      'C',
      'Base62 encoding of an auto-increment ID from a ticket server, with ranges handed out to each app server so they never collide. Trade-off: codes are guessable, so for private links I would add a random suffix.',
    ],
  ],
  {
    'requirements & estimation': 1,
    'data modelling & storage choices': 2,
    communication: 4,
    'high-level architecture': 3,
  },
  {
    overall: 52,
    summary: 'Clear API and ID generation; skipped estimation; unsure about cache consistency.',
    questions: [{ question: 'Design a URL shortener', answerQuality: 3, notes: '', idealAnswerSketch: '' }],
    improvements: [
      'Always do back-of-envelope estimates',
      'Learn cache invalidation strategies (write-through, delete-on-write)',
    ],
    advice: {
      'requirements & estimation': 'Estimate QPS and storage before designing.',
      'data modelling & storage choices': 'Choose an explicit cache invalidation strategy.',
    },
  },
);

const b = seed(
  17,
  [
    ['I', "Today let's design a news feed, like Twitter's home timeline. Start with the numbers this time?"],
    [
      'C',
      '200 million daily users, each reads the feed 10 times a day, so about 23 thousand reads per second on average and maybe 70 thousand at peak. Writes are around 2 thousand posts per second.',
    ],
    ['I', 'Good. Fan-out on write or on read?'],
    [
      'C',
      'Fan-out on write for normal users into a Redis timeline per user, fan-out on read for celebrities with millions of followers, merged at read time.',
    ],
    ['I', 'If a user deletes a post, what happens to all those cached timelines?'],
    [
      'C',
      "Uh, that's tricky. I suppose the entries just stay until the cache entry expires... I'm honestly not sure how you'd clean that up efficiently.",
    ],
  ],
  { 'requirements & estimation': 4, 'data modelling & storage choices': 2, 'deep dive': 3, communication: 4 },
  {
    overall: 64,
    summary: 'Strong estimates and fan-out reasoning; cache invalidation on delete still unclear.',
    questions: [
      { question: 'Design a news feed', answerQuality: 4, notes: '', idealAnswerSketch: '' },
      { question: 'Fan-out on write vs read', answerQuality: 4, notes: '', idealAnswerSketch: '' },
    ],
    improvements: ['Learn how to invalidate or tombstone cached entries on delete'],
    advice: {
      'data modelling & storage choices': 'Think through cache invalidation on updates and deletes.',
    },
  },
);

const c = seed(
  24,
  [
    ['I', "Let's design a distributed rate limiter for an API gateway."],
    [
      'C',
      'Token bucket per API key, stored in Redis with a Lua script so the check and decrement are atomic. Around 50 thousand requests per second across 20 gateway nodes.',
    ],
    [
      'I',
      'Some gateways cache the limits config locally. If an admin changes a limit, how do the gateways pick it up?',
    ],
    [
      'C',
      "They'd cache it for a while... I don't know, maybe restart them? I always get stuck on cache invalidation.",
    ],
  ],
  {
    'data modelling & storage choices': 2,
    'requirements & estimation': 4,
    'scalability & reliability trade-offs': 3,
  },
  {
    overall: 61,
    summary: 'Solid token-bucket design; config cache invalidation weak again.',
    questions: [
      { question: 'Design a distributed rate limiter', answerQuality: 3, notes: '', idealAnswerSketch: '' },
    ],
    improvements: ['Name an invalidation strategy: pub/sub push, versioned config, short TTL'],
  },
  '- You asked how to invalidate caches; we went through delete-on-write, pub/sub invalidation and versioned keys.\n- You said cache invalidation is your biggest worry for your interview with a payments company in two weeks.\n- You prefer being given a concrete scenario before abstract questions.',
);

const t0 = Date.now();
for (const id of [a, b, c]) memory.afterEvaluation(id);
await memory.idle();
console.log(`\nall memory written in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log('\nHaiku calls:\n' + timings.map((t) => '  ' + t).join('\n'));
console.log('\nITEMS:');
for (const i of r.memory.items())
  console.log(
    `  [${i.status}] ${i.kind} (${i.importance}, ×${i.evidenceCount}, ${i.typeTags.join('/')}${i.dimension ? `, ${i.dimension}` : ''}) ${i.text}`,
  );
console.log('\nDIGEST c:\n' + r.memory.digest(c)!.digestMd);
console.log('\nPROFILE:\n' + r.memory.profile().md);
const next = r.interviews.create({ type: 'hld', level: 'senior', durationMin: 30 });
const brief = memory.briefFor(next.id, next.config);
console.log(`\nBRIEF (~${estimateTokens(brief)} tokens):\n${brief}`);
console.log('\nRECALL "cache invalidation":\n' + memory.recall(next.id, 'cache invalidation').text);

// F6.7 checks on what the real model wrote.
const checks: [string, boolean][] = [
  [`brief ≤ 600 tokens (${estimateTokens(brief)})`, estimateTokens(brief) <= 600],
  ['brief has the recurring cache weakness', /Weak spot: [^\n]*cach[^\n]*\(seen [23]×\)/i.test(brief)],
  [
    'brief lists the past questions',
    ['shortener', 'feed', 'rate limit'].every((q) => brief.toLowerCase().includes(q)),
  ],
  ['the resolved estimation weakness is not in the brief', !/Weak spot: [^\n]*estimat/i.test(brief)],
];
console.log('');
for (const [name, ok] of checks) console.log(`  ${ok ? '✓' : '✗'} ${name}`);
process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
