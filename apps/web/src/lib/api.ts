import type {
  AppSettings,
  CreateInterviewRequest,
  HealthResponse,
  InterviewConfig,
  InterviewInfo,
  Resume,
  ResumePatch,
  SettingsPatch,
} from '@ip/shared';

/** Error with the server's message (`{ error }` body) when there is one. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, headers?: HeadersInit): Promise<T> {
  const isRaw = body instanceof Blob || body instanceof ArrayBuffer;
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? headers : (headers ?? { 'Content-Type': 'application/json' }),
    body: body === undefined ? undefined : isRaw ? (body as BodyInit) : JSON.stringify(body),
  });
  if (!res.ok) {
    const msg = await res
      .json()
      .then((j: { error?: string }) => j.error)
      .catch(() => undefined);
    throw new ApiError(msg ?? `${path} → HTTP ${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

export const api = {
  health: () => request<HealthResponse>('GET', '/health'),
  settings: () => request<AppSettings>('GET', '/settings'),
  updateSettings: (p: SettingsPatch) => request<AppSettings>('PATCH', '/settings', p),

  createInterview: (config: CreateInterviewRequest['config']) =>
    request<InterviewInfo>('POST', '/interviews', { config }),
  interview: (id: string) => request<InterviewInfo>('GET', `/interviews/${encodeURIComponent(id)}`),
  lastConfig: () => request<InterviewConfig | null>('GET', '/interviews/last-config'),
  activeInterviews: () => request<InterviewInfo[]>('GET', '/interviews/active'),

  resumes: () => request<Resume[]>('GET', '/resumes'),
  pasteResume: (text: string) => request<Resume>('POST', '/resumes', { text }),
  uploadResume: (file: File) =>
    request<Resume>('POST', `/resumes?name=${encodeURIComponent(file.name)}`, file, {
      'Content-Type': 'application/pdf',
    }),
  updateResume: (id: string, p: ResumePatch) => request<Resume>('PATCH', `/resumes/${id}`, p),
  deleteResume: (id: string) => request<{ ok: true }>('DELETE', `/resumes/${id}`),

  voiceSampleUrl: () => `/api/voice/sample?t=${Date.now()}`,
};
