import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

/**
 * End-to-end test (F7.7). Starts its own server on spare ports with a throwaway data folder, so
 * it never touches your interviews. Claude and Deepgram are faked unless E2E_REAL_CLAUDE=1, which
 * runs only the real-Claude check (it uses a little of your plan).
 */
const SERVER_PORT = 4391;
const WEB_PORT = 5191;
const real = process.env.E2E_REAL_CLAUDE === '1';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ip-e2e-'));

export default defineConfig({
  testDir: 'e2e',
  timeout: real ? 120_000 : 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  outputDir: path.join(os.tmpdir(), 'ip-e2e-results'),
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    // The installed Chrome: no browser download needed.
    channel: 'chrome',
    headless: true,
    permissions: ['microphone'],
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npm run start -w @ip/server',
      url: `http://127.0.0.1:${SERVER_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        PORT: String(SERVER_PORT),
        DATA_DIR: dataDir,
        FAKE_VOICE: '1',
        FAKE_CLAUDE: real ? '0' : '1',
      },
    },
    {
      command: `npm run dev -w @ip/web -- --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { PORT: String(SERVER_PORT) },
    },
  ],
});
