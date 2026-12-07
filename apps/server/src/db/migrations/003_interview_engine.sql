-- Phase 2: interview engine.
-- Interview clock survives reloads and server restarts (F2.6).
ALTER TABLE interviews ADD COLUMN elapsed_ms INTEGER NOT NULL DEFAULT 0;
-- Display name for stored resumes (file name or "Pasted resume") (F2.2).
ALTER TABLE resumes ADD COLUMN name TEXT NOT NULL DEFAULT 'Resume';
CREATE INDEX interviews_status ON interviews (status);
