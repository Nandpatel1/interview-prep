import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { SERVER_PORT_DEFAULT } from '@ip/shared';
import { REPO_ROOT } from './paths.js';

const ConfigSchema = z.object({
  DEEPGRAM_API_KEY: z
    .string({ error: 'is missing' })
    .trim()
    .min(1, { error: 'is missing' })
    .min(20, { error: 'looks too short' }),
  PORT: z.coerce.number().int().positive().default(SERVER_PORT_DEFAULT),
  DATA_DIR: z.string().default(path.join(REPO_ROOT, 'data')),
  /** Context size (tokens) at which the interviewer's context is compacted (F2.10). */
  COMPACT_AT_TOKENS: z.coerce.number().int().min(2000).default(30_000),
});

export type Config = {
  deepgramApiKey: string;
  port: number;
  dataDir: string;
  compactAtTokens: number;
};

export type ConfigResult = { ok: true; config: Config } | { ok: false; message: string };

/** Reads `.env` at the repo root (if present) into process.env, without overriding existing vars. */
export function loadEnvFile(file = path.join(REPO_ROOT, '.env')): void {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}

export function parseConfig(env: NodeJS.ProcessEnv): ConfigResult {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    const keyIssue = result.error.issues.find((i) => i.path[0] === 'DEEPGRAM_API_KEY');
    const message = keyIssue
      ? `DEEPGRAM_API_KEY ${keyIssue.message}. Paste your Deepgram key into ${path.join(REPO_ROOT, '.env')} (see .env.example), then restart.`
      : `Invalid config: ${result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`;
    return { ok: false, message };
  }
  const { DEEPGRAM_API_KEY, PORT, DATA_DIR, COMPACT_AT_TOKENS } = result.data;
  return {
    ok: true,
    config: {
      deepgramApiKey: DEEPGRAM_API_KEY,
      port: PORT,
      dataDir: path.resolve(REPO_ROOT, DATA_DIR),
      compactAtTokens: COMPACT_AT_TOKENS,
    },
  };
}
