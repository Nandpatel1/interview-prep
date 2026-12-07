import { describe, expect, it } from 'vitest';
import { parseConfig } from './config.js';

describe('parseConfig', () => {
  it('explains how to fix a missing key', () => {
    const r = parseConfig({});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/DEEPGRAM_API_KEY is missing.*\.env/);
  });

  it('applies defaults', () => {
    const r = parseConfig({ DEEPGRAM_API_KEY: 'x'.repeat(40) });
    expect(r.ok && r.config.port).toBe(4317);
  });
});
