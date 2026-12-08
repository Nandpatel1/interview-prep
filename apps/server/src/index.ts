import { loadEnvFile, parseConfig } from './config.js';
import { openDb } from './db/index.js';
import { buildApp } from './app.js';
import { SessionRegistry } from './interview/registry.js';
import { EvaluationService } from './evaluation/service.js';
import { repos } from './db/repos/index.js';
import { runOneShot } from './claude/oneshot.js';

loadEnvFile();
const parsed = parseConfig(process.env);
if (!parsed.ok) {
  console.error(`\n  ✖ ${parsed.message}\n`);
  process.exit(1);
}
const { config } = parsed;

const db = openDb(config.dataDir);
const evaluations = new EvaluationService({
  repos: repos(db),
  dataDir: config.dataDir,
  oneShot: runOneShot,
  log: (m) => console.log(`  · ${m}`),
});
const sessions = new SessionRegistry(config, db, runOneShot, evaluations);
const app = await buildApp({ config, db, sessions, evaluations }, { logger: true });

const shutdown = async () => {
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: config.port, host: '127.0.0.1' });
console.log(`  ✓ server on http://127.0.0.1:${config.port} · data in ${config.dataDir}`);
