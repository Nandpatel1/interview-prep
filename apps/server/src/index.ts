import { loadEnvFile, parseConfig } from './config.js';
import { openDb } from './db/index.js';
import { buildApp } from './app.js';
import { SessionRegistry } from './interview/registry.js';

loadEnvFile();
const parsed = parseConfig(process.env);
if (!parsed.ok) {
  console.error(`\n  ✖ ${parsed.message}\n`);
  process.exit(1);
}
const { config } = parsed;

const db = openDb(config.dataDir);
const sessions = new SessionRegistry(config, db);
const app = await buildApp({ config, db, sessions }, { logger: true });

const shutdown = async () => {
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: config.port, host: '127.0.0.1' });
console.log(`  ✓ server on http://127.0.0.1:${config.port} · data in ${config.dataDir}`);
