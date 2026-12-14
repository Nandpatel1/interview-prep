/**
 * Checks that the interviewer picked on the setup screen is the one that really runs, with the
 * real Claude CLI (6 tiny turns on your subscription, ~1 min):
 *
 *   npm run check:interviewer -w @ip/server
 *
 * For each of the six model × effort choices it creates an interview through the same route the
 * setup screen uses, resolves it the way the session does, sends one turn, and reads back:
 *   - the model the API says answered (assistant message), and
 *   - the effort the CLI applied to the turn (Stop hook input).
 * `CLAUDE_CODE_EFFORT_LEVEL=high` is set on purpose: without the env clean-up in options.ts it
 * would silently override the chosen effort.
 */
import Database from 'better-sqlite3';
import { EFFORTS, INTERVIEWER_MODELS, type Interviewer } from '@ip/shared';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import { repos as makeRepos } from '../src/db/repos/index.js';
import { ClaudeConversation } from '../src/claude/conversation.js';
import { interviewerFor } from '../src/interview/interviewer.js';

process.env.CLAUDE_CODE_EFFORT_LEVEL = 'high';

const db = new Database(':memory:');
migrate(db);
const app = await buildApp({
  config: { deepgramApiKey: 'k'.repeat(30), port: 0, dataDir: '', compactAtTokens: 30_000 },
  db,
});
const repos = makeRepos(db);

interface Seen {
  model?: string;
  effort?: string;
}

function oneTurn(cfg: { model: Interviewer['model']; effort: Interviewer['effort'] }): Promise<Seen> {
  const seen: Seen = {};
  return new Promise((resolve, reject) => {
    const c = new ClaudeConversation(
      {
        systemPrompt: 'You are terse. Reply with one word.',
        ...cfg,
        hooks: {
          Stop: [
            {
              hooks: [
                async (input) => {
                  seen.effort = (input as { effort?: { level?: string } }).effort?.level;
                  return {};
                },
              ],
            },
          ],
        },
      },
      {
        onSessionId: () => {},
        onTextDelta: () => {},
        onTurnEnd: ({ usage, failure }) => {
          c.close();
          if (failure) reject(new Error(`${failure.code}: ${failure.message}`));
          else resolve({ ...seen, model: usage?.model });
        },
      },
    );
    c.send('Say ok.');
  });
}

const rows: string[] = [];
let failed = 0;
for (const model of INTERVIEWER_MODELS)
  for (const effort of EFFORTS) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/interviews',
      payload: { config: { type: 'hld', level: 'mid', durationMin: 30, interviewer: { model, effort } } },
    });
    const row = repos.interviews.get(res.json().id)!;
    const asked = interviewerFor(row.config, repos.settings.get());
    const seen = await oneTurn(asked);
    const ok =
      seen.model === model && seen.effort === effort && asked.model === model && asked.effort === effort;
    if (!ok) failed++;
    rows.push(
      `${ok ? '✓' : '✗'}  picked ${model.padEnd(18)} ${effort.padEnd(6)} → ran ${String(seen.model).padEnd(18)} ${seen.effort}`,
    );
    console.log(rows.at(-1));
  }

await app.close();
console.log(
  failed ? `\n${failed} of ${rows.length} did not run as picked.` : `\nAll ${rows.length} ran as picked.`,
);
process.exit(failed ? 1 : 0);
