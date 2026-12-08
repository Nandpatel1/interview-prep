-- Phase 3: files the interviewer created with seed_workspace keep a "from interviewer" marker (F3.6).
ALTER TABLE workspace_snapshots ADD COLUMN seeded INTEGER NOT NULL DEFAULT 0;
