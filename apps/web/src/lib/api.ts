import type { AppSettings, HealthResponse, SettingsPatch } from '@ip/shared';

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`);
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function patch<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
  return (await res.json()) as T;
}

export const api = {
  health: () => get<HealthResponse>('/health'),
  settings: () => get<AppSettings>('/settings'),
  updateSettings: (p: SettingsPatch) => patch<AppSettings>('/settings', p),
};
