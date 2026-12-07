import type { Database } from 'better-sqlite3';
import type { Resume } from '@ip/shared';
import { newId } from '../id.js';

interface Raw {
  id: string;
  name: string;
  raw_text: string;
  condensed_md: string | null;
  created_at: string;
  is_active: number;
}

const toResume = (r: Raw): Resume => ({
  id: r.id,
  name: r.name,
  condensedMd: r.condensed_md ?? '',
  isActive: r.is_active === 1,
  createdAt: r.created_at,
  rawChars: r.raw_text.length,
});

/** Stored resumes (F2.2). Exactly one is active once any exists. */
export function resumesRepo(db: Database) {
  const byId = db.prepare<[string], Raw>('SELECT * FROM resumes WHERE id = ?');
  const setActive = db.transaction((id: string) => {
    db.prepare('UPDATE resumes SET is_active = (id = ?)').run(id);
  });
  return {
    list(): Resume[] {
      return db.prepare<[], Raw>('SELECT * FROM resumes ORDER BY created_at DESC').all().map(toResume);
    },
    get(id: string): Resume | undefined {
      const r = byId.get(id);
      return r && toResume(r);
    },
    active(): Resume | undefined {
      const r = db.prepare<[], Raw>('SELECT * FROM resumes WHERE is_active = 1 LIMIT 1').get();
      return r && toResume(r);
    },
    rawText(id: string): string | undefined {
      return byId.get(id)?.raw_text;
    },
    /** Adds a resume and makes it the active one. */
    create(name: string, rawText: string, condensedMd: string): Resume {
      const id = newId();
      db.prepare(
        'INSERT INTO resumes (id, name, raw_text, condensed_md, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run(id, name, rawText, condensedMd, new Date().toISOString());
      setActive(id);
      return this.get(id)!;
    },
    update(
      id: string,
      patch: { name?: string; condensedMd?: string; isActive?: boolean },
    ): Resume | undefined {
      if (!byId.get(id)) return undefined;
      if (patch.name !== undefined)
        db.prepare('UPDATE resumes SET name = ? WHERE id = ?').run(patch.name, id);
      if (patch.condensedMd !== undefined)
        db.prepare('UPDATE resumes SET condensed_md = ? WHERE id = ?').run(patch.condensedMd, id);
      if (patch.isActive) setActive(id);
      return this.get(id);
    },
    remove(id: string): void {
      const wasActive = byId.get(id)?.is_active === 1;
      db.prepare('DELETE FROM resumes WHERE id = ?').run(id);
      if (wasActive) {
        const next = db
          .prepare<[], { id: string }>('SELECT id FROM resumes ORDER BY created_at DESC LIMIT 1')
          .get();
        if (next) setActive(next.id);
      }
    },
  };
}
