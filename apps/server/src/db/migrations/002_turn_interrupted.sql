-- F1.4: remember when the candidate cut the interviewer off (barge-in).
ALTER TABLE turns ADD COLUMN interrupted INTEGER NOT NULL DEFAULT 0;
