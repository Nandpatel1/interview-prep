-- Phase 8: teach mode. A lesson is a row in `interviews` with kind = 'lesson', so turns, board,
-- workspace and usage are shared with interviews. Interview-only views filter kind = 'interview'.
ALTER TABLE interviews ADD COLUMN kind TEXT NOT NULL DEFAULT 'interview';
-- The teacher's roadmap (`lesson_plan` tool): {"steps": [...], "current": n}.
ALTER TABLE interviews ADD COLUMN lesson_plan_json TEXT;
-- Notes written by Haiku when a lesson ends (F8.6).
ALTER TABLE interviews ADD COLUMN lesson_notes_md TEXT;
CREATE INDEX interviews_kind ON interviews (kind, created_at);

-- turns.phase gains 'lesson' (a CHECK can only change by rebuilding the table).
CREATE TABLE turns_new (
  id            TEXT PRIMARY KEY,
  interview_id  TEXT NOT NULL REFERENCES interviews (id) ON DELETE CASCADE,
  phase         TEXT NOT NULL DEFAULT 'interview' CHECK (phase IN ('interview', 'debrief', 'lesson')),
  role          TEXT NOT NULL CHECK (role IN ('candidate', 'interviewer', 'system')),
  text          TEXT NOT NULL,
  started_at    TEXT NOT NULL,
  ended_at      TEXT,
  usage_json    TEXT,
  interrupted   INTEGER NOT NULL DEFAULT 0
);
INSERT INTO turns_new (id, interview_id, phase, role, text, started_at, ended_at, usage_json, interrupted)
  SELECT id, interview_id, phase, role, text, started_at, ended_at, usage_json, interrupted FROM turns;
DROP TABLE turns;
ALTER TABLE turns_new RENAME TO turns;
CREATE INDEX turns_interview ON turns (interview_id, started_at);

-- board_items.kind gains the lesson kinds: walkthrough (JSON frames), quiz (JSON), demo (HTML).
CREATE TABLE board_items_new (
  id            TEXT PRIMARY KEY,
  interview_id  TEXT NOT NULL REFERENCES interviews (id) ON DELETE CASCADE,
  kind          TEXT NOT NULL
                CHECK (kind IN ('code', 'text', 'mermaid', 'table', 'walkthrough', 'quiz', 'demo')),
  title         TEXT,
  language      TEXT,
  content       TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  phase         TEXT NOT NULL DEFAULT 'interview'
);
INSERT INTO board_items_new (id, interview_id, kind, title, language, content, created_at, phase)
  SELECT id, interview_id, kind, title, language, content, created_at, phase FROM board_items;
DROP TABLE board_items;
ALTER TABLE board_items_new RENAME TO board_items;
CREATE INDEX board_items_interview ON board_items (interview_id, created_at);

-- Flashcards from lessons (F8.6), reviewed with Leitner boxes 1–5.
CREATE TABLE cards (
  id           TEXT PRIMARY KEY,
  lesson_id    TEXT NOT NULL REFERENCES interviews (id) ON DELETE CASCADE,
  front        TEXT NOT NULL,
  back         TEXT NOT NULL,
  box          INTEGER NOT NULL DEFAULT 1 CHECK (box BETWEEN 1 AND 5),
  due_at       TEXT NOT NULL,
  reviewed_at  TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX cards_due ON cards (due_at);
CREATE INDEX cards_lesson ON cards (lesson_id);
