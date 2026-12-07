import type { Database } from 'better-sqlite3';
import { newId } from '../id.js';
import type { InterviewStatus, InterviewType } from '@ip/shared';

export interface InterviewRow {
  id: string;
  type: InterviewType;
  config: Record<string, unknown>;
  status: InterviewStatus;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  sdkSessionId: string | null;
}

interface Raw {
  id: string;
  type: string;
  config_json: string;
  status: string;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  end_reason: string | null;
  sdk_session_id: string | null;
}

const toRow = (r: Raw): InterviewRow => ({
  id: r.id,
  type: r.type as InterviewType,
  config: JSON.parse(r.config_json) as Record<string, unknown>,
  status: r.status as InterviewStatus,
  createdAt: r.created_at,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  endReason: r.end_reason,
  sdkSessionId: r.sdk_session_id,
});

export function interviewsRepo(db: Database) {
  const byId = db.prepare<[string], Raw>('SELECT * FROM interviews WHERE id = ?');
  return {
    create(type: InterviewType, config: Record<string, unknown>, id: string = newId()): InterviewRow {
      db.prepare('INSERT INTO interviews (id, type, config_json, created_at) VALUES (?, ?, ?, ?)').run(
        id,
        type,
        JSON.stringify(config),
        new Date().toISOString(),
      );
      return this.get(id)!;
    },
    get(id: string): InterviewRow | undefined {
      const r = byId.get(id);
      return r && toRow(r);
    },
    setStatus(id: string, status: InterviewStatus): void {
      db.prepare('UPDATE interviews SET status = ? WHERE id = ?').run(status, id);
    },
    setSdkSession(id: string, sessionId: string): void {
      db.prepare('UPDATE interviews SET sdk_session_id = ? WHERE id = ?').run(sessionId, id);
    },
  };
}
