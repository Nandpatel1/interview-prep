-- Phase 7: settings page (F7.2) and first-run welcome (F7.6).
-- Aura-2 speaking speed (0.7–1.5, 1 = normal).
ALTER TABLE settings ADD COLUMN voice_speed REAL NOT NULL DEFAULT 1.0;
-- Push-to-talk: 'toggle' (press to start, press to send) or 'hold' (talk while held).
ALTER TABLE settings ADD COLUMN ptt_mode TEXT NOT NULL DEFAULT 'toggle';
-- Interview defaults on the setup screen.
ALTER TABLE settings ADD COLUMN default_level TEXT NOT NULL DEFAULT 'mid';
-- The first-run welcome has been completed or skipped.
ALTER TABLE settings ADD COLUMN onboarded INTEGER NOT NULL DEFAULT 0;
-- Anyone who already has interviews has clearly got it running: skip the welcome for them.
UPDATE settings SET onboarded = 1 WHERE EXISTS (SELECT 1 FROM interviews);
