-- Phase 6: memory.
-- Weaknesses and strengths name the rubric dimension they belong to, so a strong score later can
-- resolve them (F6.3). The last interview that confirmed an item stops one interview from counting
-- the same evidence twice (evaluation, then its discussion).
ALTER TABLE memory_items ADD COLUMN dimension TEXT;
ALTER TABLE memory_items ADD COLUMN last_interview_id TEXT;
CREATE INDEX memory_items_kind ON memory_items (kind, status);

-- Candidate pairs for merging (F6.3): full-text search over item text, kept in sync by triggers.
CREATE VIRTUAL TABLE fts_items USING fts5 (
  text,
  content = 'memory_items',
  content_rowid = 'rowid',
  tokenize = 'porter unicode61'
);
CREATE TRIGGER memory_items_ai AFTER INSERT ON memory_items BEGIN
  INSERT INTO fts_items (rowid, text) VALUES (new.rowid, new.text);
END;
CREATE TRIGGER memory_items_ad AFTER DELETE ON memory_items BEGIN
  INSERT INTO fts_items (fts_items, rowid, text) VALUES ('delete', old.rowid, old.text);
END;
CREATE TRIGGER memory_items_au AFTER UPDATE OF text ON memory_items BEGIN
  INSERT INTO fts_items (fts_items, rowid, text) VALUES ('delete', old.rowid, old.text);
  INSERT INTO fts_items (rowid, text) VALUES (new.rowid, new.text);
END;

-- The digest is written after the evaluation and rewritten when a discussion adds takeaways.
ALTER TABLE digests ADD COLUMN debrief_md TEXT;

-- The exact memory brief given to the interviewer (F6.4). Built once when the room first opens
-- and reused after restarts so the cached prompt stays byte-identical. '' = nothing remembered.
ALTER TABLE interviews ADD COLUMN brief_md TEXT;
-- "Forget everything" (F6.6) keeps interviews and reports but takes them out of memory for good.
ALTER TABLE interviews ADD COLUMN forgotten INTEGER NOT NULL DEFAULT 0;
