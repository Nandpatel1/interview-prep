-- Initial schema. See plan/architecture.md §3.
-- Ids are ULID text, times are ISO-8601 text, *_json columns hold JSON.

CREATE TABLE settings (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  voice                 TEXT    NOT NULL DEFAULT 'aura-2-arcas-en',
  ptt_key               TEXT    NOT NULL DEFAULT 'Alt+Space',
  mic_device_id         TEXT,
  default_duration_min  INTEGER NOT NULL DEFAULT 30,
  interviewer_model     TEXT    NOT NULL DEFAULT 'claude-opus-5-5',
  interviewer_effort    TEXT    NOT NULL DEFAULT 'medium',
  updated_at            TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO settings (id) VALUES (1);

CREATE TABLE resumes (
  id            TEXT PRIMARY KEY,
  raw_text      TEXT NOT NULL,
  condensed_md  TEXT,
  created_at    TEXT NOT NULL,
  is_active     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE interviews (
  id              TEXT PRIMARY KEY,
  type            TEXT NOT NULL,
  config_json     TEXT NOT NULL DEFAULT '{}',
  status          TEXT NOT NULL DEFAULT 'setup',
  created_at      TEXT NOT NULL,
  started_at      TEXT,
  ended_at        TEXT,
  end_reason      TEXT,
  sdk_session_id  TEXT,
  compaction_md   TEXT
);
CREATE INDEX interviews_type_created ON interviews (type, created_at);

CREATE TABLE turns (
  id            TEXT PRIMARY KEY,
  interview_id  TEXT NOT NULL REFERENCES interviews (id) ON DELETE CASCADE,
  phase         TEXT NOT NULL DEFAULT 'interview' CHECK (phase IN ('interview', 'debrief')),
  role          TEXT NOT NULL CHECK (role IN ('candidate', 'interviewer', 'system')),
  text          TEXT NOT NULL,
  started_at    TEXT NOT NULL,
  ended_at      TEXT,
  usage_json    TEXT
);
CREATE INDEX turns_interview ON turns (interview_id, started_at);

CREATE TABLE board_items (
  id            TEXT PRIMARY KEY,
  interview_id  TEXT NOT NULL REFERENCES interviews (id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('code', 'text', 'mermaid', 'table')),
  title         TEXT,
  language      TEXT,
  content       TEXT NOT NULL,
  created_at    TEXT NOT NULL
);
CREATE INDEX board_items_interview ON board_items (interview_id, created_at);

CREATE TABLE workspace_snapshots (
  interview_id  TEXT NOT NULL REFERENCES interviews (id) ON DELETE CASCADE,
  path          TEXT NOT NULL,
  content_hash  TEXT NOT NULL,
  content       TEXT NOT NULL,
  seen_at       TEXT NOT NULL,
  PRIMARY KEY (interview_id, path)
);

CREATE TABLE evaluations (
  interview_id     TEXT PRIMARY KEY REFERENCES interviews (id) ON DELETE CASCADE,
  overall          INTEGER NOT NULL CHECK (overall BETWEEN 0 AND 100),
  dimensions_json  TEXT NOT NULL,
  report_json      TEXT NOT NULL,
  hire_signal      TEXT,
  created_at       TEXT NOT NULL
);

CREATE TABLE digests (
  interview_id    TEXT PRIMARY KEY REFERENCES interviews (id) ON DELETE CASCADE,
  type            TEXT NOT NULL,
  digest_md       TEXT NOT NULL,
  questions_json  TEXT NOT NULL DEFAULT '[]',
  created_at      TEXT NOT NULL
);

CREATE TABLE memory_items (
  id              TEXT PRIMARY KEY,
  kind            TEXT NOT NULL,
  type_tags       TEXT NOT NULL DEFAULT '',
  text            TEXT NOT NULL,
  importance      INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  evidence_count  INTEGER NOT NULL DEFAULT 1,
  first_seen      TEXT NOT NULL,
  last_seen       TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'resolved', 'archived')),
  pinned          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX memory_items_status ON memory_items (status, importance);

CREATE TABLE profile (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  profile_md  TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO profile (id) VALUES (1);

CREATE TABLE usage (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  interview_id  TEXT REFERENCES interviews (id) ON DELETE SET NULL,
  model         TEXT,
  purpose       TEXT NOT NULL DEFAULT 'interview',
  input         INTEGER NOT NULL DEFAULT 0,
  cache_read    INTEGER NOT NULL DEFAULT 0,
  cache_write   INTEGER NOT NULL DEFAULT 0,
  output        INTEGER NOT NULL DEFAULT 0,
  stt_seconds   REAL    NOT NULL DEFAULT 0,
  tts_chars     INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL
);
CREATE INDEX usage_interview ON usage (interview_id);

CREATE VIRTUAL TABLE fts_memory USING fts5 (
  interview_id UNINDEXED,
  source UNINDEXED,
  text,
  tokenize = 'porter unicode61'
);
