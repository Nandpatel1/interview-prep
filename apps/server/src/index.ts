import { DEEPGRAM_KEY_HELP, loadEnvFile, parseConfig } from './config.js';
import { openDb } from './db/index.js';
import { buildApp } from './app.js';
import { SessionRegistry } from './interview/registry.js';
import { EvaluationService } from './evaluation/service.js';
import { repos } from './db/repos/index.js';
import { runOneShot } from './claude/oneshot.js';
import { MemoryService } from './memory/service.js';
import { fakeOneShot } from './fake/providers.js';
import { LessonService } from './lesson/service.js';

loadEnvFile();
const parsed = parseConfig(process.env);
if (!parsed.ok) {
  console.error(`\n  ✖ ${parsed.message}\n`);
  process.exit(1);
}
const { config } = parsed;
if (!config.deepgramApiKey && !config.fake?.voice)
  console.warn(`\n  ! No Deepgram key: voice is off until you add one. ${DEEPGRAM_KEY_HELP}\n`);
if (config.fake) console.warn(`  ! Fake providers on (${JSON.stringify(config.fake)}): for tests only.`);
// Claude (live + Haiku + evaluation); scripted in end-to-end tests (F7.7).
const oneShot = config.fake?.claude ? fakeOneShot : runOneShot;

// F7.4: never crash on a stray rejection mid-interview; log it loudly instead.
process.on('unhandledRejection', (err) => console.error('  ✖ unhandled rejection:', err));

const db = openDb(config.dataDir);
const evaluations = new EvaluationService({
  repos: repos(db),
  dataDir: config.dataDir,
  oneShot,
  log: (m) => console.log(`  · ${m}`),
});
const memory = new MemoryService({
  db,
  repos: repos(db),
  oneShot,
  log: (m) => console.log(`  · ${m}`),
});
// A scored interview goes into memory (F6.2); "insufficient" reports are skipped inside.
evaluations.onChange((id, status) => {
  if (status.state === 'done' && !status.insufficient) memory.afterEvaluation(id);
});
const lessons = new LessonService({ repos: repos(db), oneShot, log: (m) => console.log(`  · ${m}`) });
const sessions = new SessionRegistry(config, db, oneShot, evaluations, memory, lessons);
const app = await buildApp({ config, db, sessions, evaluations, memory, oneShot, lessons }, { logger: true });

const shutdown = async () => {
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: config.port, host: '127.0.0.1' });
console.log(`  ✓ server on http://127.0.0.1:${config.port} · data in ${config.dataDir}`);
