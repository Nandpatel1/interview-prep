-- Phase 5: dashboard, history and usage.
-- Starting Deepgram credit for the "credit left" estimate (F5.6); editable in Settings.
ALTER TABLE settings ADD COLUMN deepgram_credit_usd REAL NOT NULL DEFAULT 200;
-- Usage totals per period (F5.6).
CREATE INDEX usage_created ON usage (created_at);
