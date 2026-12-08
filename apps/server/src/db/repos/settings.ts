import type { Database } from 'better-sqlite3';
import type { AppSettings, Effort, InterviewerModel, Level, PttMode } from '@ip/shared';

interface Row {
  voice: string;
  voice_speed: number;
  ptt_key: string;
  ptt_mode: string;
  mic_device_id: string | null;
  default_duration_min: number;
  default_level: string;
  interviewer_model: string;
  interviewer_effort: string;
  deepgram_credit_usd: number;
  onboarded: number;
}

const COLUMNS: Record<keyof AppSettings, keyof Row> = {
  voice: 'voice',
  voiceSpeed: 'voice_speed',
  pttKey: 'ptt_key',
  pttMode: 'ptt_mode',
  micDeviceId: 'mic_device_id',
  defaultDurationMin: 'default_duration_min',
  defaultLevel: 'default_level',
  interviewerModel: 'interviewer_model',
  interviewerEffort: 'interviewer_effort',
  deepgramCreditUsd: 'deepgram_credit_usd',
  onboarded: 'onboarded',
};

export function settingsRepo(db: Database) {
  const select = db.prepare<[], Row>(
    `SELECT ${Object.values(COLUMNS).join(', ')} FROM settings WHERE id = 1`,
  );
  return {
    get(): AppSettings {
      const r = select.get();
      if (!r) throw new Error('settings row missing — migrations not applied?');
      return {
        voice: r.voice,
        voiceSpeed: r.voice_speed,
        pttKey: r.ptt_key,
        pttMode: r.ptt_mode as PttMode,
        micDeviceId: r.mic_device_id,
        defaultDurationMin: r.default_duration_min,
        defaultLevel: r.default_level as Level,
        interviewerModel: r.interviewer_model as InterviewerModel,
        interviewerEffort: r.interviewer_effort as Effort,
        deepgramCreditUsd: r.deepgram_credit_usd,
        onboarded: r.onboarded === 1,
      };
    },
    update(patch: Partial<AppSettings>): AppSettings {
      const entries = Object.entries(patch).filter(([k, v]) => k in COLUMNS && v !== undefined);
      if (entries.length > 0) {
        const sets = entries.map(([k]) => `${COLUMNS[k as keyof AppSettings]} = ?`).join(', ');
        db.prepare(
          `UPDATE settings SET ${sets}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 1`,
        ).run(...entries.map(([, v]) => (typeof v === 'boolean' ? (v ? 1 : 0) : v)));
      }
      return this.get();
    },
  };
}
