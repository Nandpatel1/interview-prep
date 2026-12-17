import type { Database } from 'better-sqlite3';
import { settingsRepo } from './settings.js';
import { interviewsRepo } from './interviews.js';
import { usageRepo } from './usage.js';
import { turnsRepo } from './turns.js';
import { resumesRepo } from './resumes.js';
import { boardRepo } from './board.js';
import { snapshotsRepo } from './snapshots.js';
import { evaluationsRepo } from './evaluations.js';
import { historyRepo } from './history.js';
import { memoryRepo } from './memory.js';
import { cardsRepo } from './cards.js';

export function repos(db: Database) {
  return {
    settings: settingsRepo(db),
    interviews: interviewsRepo(db),
    usage: usageRepo(db),
    turns: turnsRepo(db),
    resumes: resumesRepo(db),
    board: boardRepo(db),
    snapshots: snapshotsRepo(db),
    evaluations: evaluationsRepo(db),
    history: historyRepo(db),
    memory: memoryRepo(db),
    cards: cardsRepo(db),
  };
}
export type Repos = ReturnType<typeof repos>;
