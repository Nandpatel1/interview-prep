import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Options } from '@anthropic-ai/claude-agent-sdk';

// Capture the options handed to the Agent SDK and replay a scripted session.
const calls = vi.hoisted(() => [] as { options: Options }[]);
const script = vi.hoisted(() => ({ messages: [] as unknown[] }));
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: ({ options }: { options: Options }) => {
    calls.push({ options });
    const it = (async function* () {
      for (const m of script.messages) yield m;
    })();
    return Object.assign(it, { interrupt: async () => {}, close: () => {} });
  },
}));

const { ClaudeConversation } = await import('./conversation.js');
const { MODEL_OVERRIDES } = await import('./options.js');

afterEach(() => {
  calls.length = 0;
  script.messages = [];
  vi.unstubAllEnvs();
});

const usage = {
  input_tokens: 5,
  cache_read_input_tokens: 100,
  cache_creation_input_tokens: 0,
  output_tokens: 7,
};

function run(model: 'claude-opus-5-5' | 'claude-sonnet-5-5', effort: 'low' | 'medium' | 'high') {
  return new Promise<{ model: string } | null>((resolve) => {
    const c = new ClaudeConversation(
      { systemPrompt: 'p', model, effort },
      { onSessionId: () => {}, onTextDelta: () => {}, onTurnEnd: (r) => resolve(r.usage) },
    );
    c.send('hi');
  });
}

describe('ClaudeConversation → Agent SDK', () => {
  it('passes exactly the chosen model and effort', async () => {
    for (const model of ['claude-opus-5-5', 'claude-sonnet-5-5'] as const)
      for (const effort of ['low', 'medium', 'high'] as const) {
        script.messages = [{ type: 'result', subtype: 'success', session_id: 's', usage, result: 'ok' }];
        await run(model, effort);
        expect(calls.at(-1)!.options).toMatchObject({ model, effort });
      }
    expect(calls).toHaveLength(6);
  });

  it('records the model the API says answered, not just the one asked for', async () => {
    script.messages = [
      { type: 'assistant', message: { model: 'claude-sonnet-5-5', content: [] } },
      { type: 'result', subtype: 'success', session_id: 's', usage, result: 'ok' },
    ];
    expect(await run('claude-sonnet-5-5', 'low')).toMatchObject({ model: 'claude-sonnet-5-5' });
    // A mismatch would show up in the usage rows instead of being hidden.
    script.messages[0] = { type: 'assistant', message: { model: 'claude-opus-5-5', content: [] } };
    expect(await run('claude-sonnet-5-5', 'low')).toMatchObject({ model: 'claude-opus-5-5' });
  });

  it('removes inherited env vars that would override the choice', async () => {
    vi.stubEnv('CLAUDE_CODE_EFFORT_LEVEL', 'high');
    vi.stubEnv('ANTHROPIC_MODEL', 'claude-opus-5-5');
    script.messages = [{ type: 'result', subtype: 'success', session_id: 's', usage, result: 'ok' }];
    await run('claude-sonnet-5-5', 'low');
    const env = calls[0]!.options.env!;
    for (const k of MODEL_OVERRIDES) expect(env, k).not.toHaveProperty(k);
    expect(calls[0]!.options).toMatchObject({ model: 'claude-sonnet-5-5', effort: 'low' });
  });
});
