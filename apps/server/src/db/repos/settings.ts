import type { Database } from 'better-sqlite3';
import type { AppSettings, Effort, InterviewerModel } from '@ip/shared';

interface Row {
  voice: string;
  ptt_key: string;
  mic_device_id: string | null;
  default_duration_min: number;
  interviewer_model: string;
  interviewer_effort: string;
}

const COLUMNS: Record<keyof AppSettings, keyof Row> = {
  voice: 'voice',
  pttKey: 'ptt_key',
  micDeviceId: 'mic_device_id',
  defaultDurationMin: 'default_duration_min',
  interviewerModel: 'interviewer_model',
  interviewerEffort: 'interviewer_effort',
};

export function settingsRepo(db: Database) {
  const select = db.prepare<[], Row>(
    'SELECT voice, ptt_key, mic_device_id, default_duration_min, interviewer_model, interviewer_effort FROM settings WHERE id = 1',
  );
  return {
    get(): AppSettings {
      const r = select.get();
      if (!r) throw new Error('settings row missing — migrations not applied?');
      return {
        voice: r.voice,
        pttKey: r.ptt_key,
        micDeviceId: r.mic_device_id,
        defaultDurationMin: r.default_duration_min,
        interviewerModel: r.interviewer_model as InterviewerModel,
        interviewerEffort: r.interviewer_effort as Effort,
      };
    },
    update(patch: Partial<AppSettings>): AppSettings {
      const entries = Object.entries(patch).filter(([k, v]) => k in COLUMNS && v !== undefined);
      if (entries.length > 0) {
        const sets = entries.map(([k]) => `${COLUMNS[k as keyof AppSettings]} = ?`).join(', ');
        db.prepare(
          `UPDATE settings SET ${sets}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 1`,
        ).run(...entries.map(([, v]) => v));
      }
      return this.get();
    },
  };
}
