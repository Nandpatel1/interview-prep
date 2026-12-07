import type { Database } from 'better-sqlite3';
import { settingsRepo } from './settings.js';
import { interviewsRepo } from './interviews.js';
import { usageRepo } from './usage.js';
import { turnsRepo } from './turns.js';
import { resumesRepo } from './resumes.js';

export function repos(db: Database) {
  return {
    settings: settingsRepo(db),
    interviews: interviewsRepo(db),
    usage: usageRepo(db),
    turns: turnsRepo(db),
    resumes: resumesRepo(db),
  };
}
export type Repos = ReturnType<typeof repos>;
