-- Phase 4: evaluation and post-interview discussion.
-- The debrief runs in its own SDK session (F4.5); resumed when the discussion is started again.
ALTER TABLE interviews ADD COLUMN debrief_session_id TEXT;
-- "From your discussion" takeaways (F4.6), kept for Phase 6 memory.
ALTER TABLE interviews ADD COLUMN debrief_md TEXT;
-- Board items shown during the discussion are not part of the interview (the evaluator skips them).
ALTER TABLE board_items ADD COLUMN phase TEXT NOT NULL DEFAULT 'interview';
