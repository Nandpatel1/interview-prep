import type {
  AppSettings,
  CreateInterviewRequest,
  EvaluationStatus,
  HealthResponse,
  InterviewConfig,
  InterviewInfo,
  ReportResponse,
  Resume,
  ResumePatch,
  SettingsPatch,
  WorkspaceTree,
} from '@ip/shared';

/** Error with the server's message (`{ error }` body) when there is one. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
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
    const j = await res
      .json()
      .then((x: { error?: string; code?: string }) => x)
      .catch(() => ({}) as { error?: string; code?: string });
    throw new ApiError(j.error ?? `${path} → HTTP ${res.status}`, res.status, j.code);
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
  report: (id: string) => request<ReportResponse>('GET', `/interviews/${encodeURIComponent(id)}/report`),
  retryEvaluation: (id: string) =>
    request<EvaluationStatus>('POST', `/interviews/${encodeURIComponent(id)}/evaluate`),
  /** "Not now" on the discussion offer (F4.4). */
  closeInterview: (id: string) =>
    request<InterviewInfo>('POST', `/interviews/${encodeURIComponent(id)}/close`),

  resumes: () => request<Resume[]>('GET', '/resumes'),
  pasteResume: (text: string) => request<Resume>('POST', '/resumes', { text }),
  uploadResume: (file: File) =>
    request<Resume>('POST', `/resumes?name=${encodeURIComponent(file.name)}`, file, {
      'Content-Type': 'application/pdf',
    }),
  updateResume: (id: string, p: ResumePatch) => request<Resume>('PATCH', `/resumes/${id}`, p),
  deleteResume: (id: string) => request<{ ok: true }>('DELETE', `/resumes/${id}`),

  voiceSampleUrl: () => `/api/voice/sample?t=${Date.now()}`,

  workspace: {
    tree: (id: string) => request<WorkspaceTree>('GET', ws(id)),
    read: (id: string, path: string) =>
      request<{ path: string; content: string }>('GET', `${ws(id)}/file?path=${encodeURIComponent(path)}`),
    write: (id: string, path: string, content: string) =>
      request<{ created: boolean }>('PUT', `${ws(id)}/file`, { path, content }),
    mkdir: (id: string, path: string) => request<{ ok: true }>('POST', `${ws(id)}/dir`, { path }),
    move: (id: string, from: string, to: string) =>
      request<{ ok: true }>('POST', `${ws(id)}/move`, { from, to }),
    remove: (id: string, path: string) =>
      request<{ ok: true }>('DELETE', `${ws(id)}/entry?path=${encodeURIComponent(path)}`),
    whiteboard: (id: string) => request<WhiteboardScene | null>('GET', `${ws(id)}/whiteboard`),
    saveWhiteboard: (id: string, scene: WhiteboardScene) =>
      request<{ ok: true }>('PUT', `${ws(id)}/whiteboard`, scene),
  },
};

const ws = (id: string) => `/interviews/${encodeURIComponent(id)}/workspace`;

/** Excalidraw scene as stored on disk (elements + a little app state + image files). */
export interface WhiteboardScene {
  elements: readonly unknown[];
  appState?: Record<string, unknown>;
  files?: Record<string, unknown>;
}
