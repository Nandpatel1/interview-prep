import { describe, expect, it } from 'vitest';
import { parseConfig } from './config.js';

describe('parseConfig', () => {
  it('starts without a key (the welcome screen explains it) but rejects a malformed one', () => {
    const r = parseConfig({});
    expect(r.ok && r.config.deepgramApiKey).toBe('');
    const bad = parseConfig({ DEEPGRAM_API_KEY: 'short' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toMatch(/DEEPGRAM_API_KEY looks too short.*\.env/);
  });

  it('enables fake providers only when asked', () => {
    expect(parseConfig({}).ok && (parseConfig({}) as { config: { fake?: unknown } }).config.fake).toBeFalsy();
    const r = parseConfig({ FAKE_CLAUDE: '1', FAKE_VOICE: 'true' });
    expect(r.ok && r.config.fake).toEqual({ claude: true, voice: true });
  });

  it('applies defaults', () => {
    const r = parseConfig({ DEEPGRAM_API_KEY: 'x'.repeat(40) });
    expect(r.ok && r.config.port).toBe(4317);
  });
});
