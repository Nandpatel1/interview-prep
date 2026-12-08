import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { SERVER_PORT_DEFAULT } from '@ip/shared';
import { REPO_ROOT } from './paths.js';

const flag = z
  .string()
  .optional()
  .transform((v) => v === '1' || v === 'true');

const ConfigSchema = z.object({
  /** Optional at startup so the welcome screen can explain what's missing (F7.6). */
  DEEPGRAM_API_KEY: z
    .string()
    .trim()
    .optional()
    .refine((k) => !k || k.length >= 20, { error: 'looks too short' }),
  PORT: z.coerce.number().int().positive().default(SERVER_PORT_DEFAULT),
  DATA_DIR: z.string().default(path.join(REPO_ROOT, 'data')),
  /** Context size (tokens) at which the interviewer's context is compacted (F2.10). */
  COMPACT_AT_TOKENS: z.coerce.number().int().min(2000).default(30_000),
  /** End-to-end tests only (F7.7): scripted interviewer and Haiku, no model calls. */
  FAKE_CLAUDE: flag,
  /** End-to-end tests only (F7.7): silent voice and a fixed transcript, no Deepgram calls. */
  FAKE_VOICE: flag,
});

export type Config = {
  /** '' when not configured: voice is unavailable and the welcome screen says how to fix it. */
  deepgramApiKey: string;
  port: number;
  dataDir: string;
  compactAtTokens: number;
  fake?: { claude: boolean; voice: boolean };
};

/** How to add the key; shown at startup and on the welcome screen. */
export const DEEPGRAM_KEY_HELP = `Add DEEPGRAM_API_KEY to ${path.join(REPO_ROOT, '.env')} (see .env.example), then restart.`;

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
  const { DEEPGRAM_API_KEY, PORT, DATA_DIR, COMPACT_AT_TOKENS, FAKE_CLAUDE, FAKE_VOICE } = result.data;
  return {
    ok: true,
    config: {
      deepgramApiKey: DEEPGRAM_API_KEY ?? '',
      port: PORT,
      dataDir: path.resolve(REPO_ROOT, DATA_DIR),
      compactAtTokens: COMPACT_AT_TOKENS,
      ...(FAKE_CLAUDE || FAKE_VOICE ? { fake: { claude: FAKE_CLAUDE, voice: FAKE_VOICE } } : {}),
    },
  };
}
