import type {
  AppSettings,
  CardResult,
  CreateInterviewRequest,
  CreateLessonRequest,
  DueCard,
  Flashcard,
  LessonDetail,
  LessonSuggestion,
  LessonSummary,
  DashboardResponse,
  DataInfo,
  EvaluationStatus,
  HealthResponse,
  HistoryItem,
  InterviewConfig,
  InterviewInfo,
  MemoryItem,
  MemoryItemPatch,
  MemoryResponse,
  ReportResponse,
  Resume,
  ResumePatch,
  SettingsPatch,
  SystemStatus,
  TypeProgressResponse,
  UsageResponse,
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

  // Phase 5: dashboard, progress, history, usage, data management.
  dashboard: () => request<DashboardResponse>('GET', '/dashboard'),
  progress: (type: string) => request<TypeProgressResponse>('GET', `/progress/${encodeURIComponent(type)}`),
  history: () => request<HistoryItem[]>('GET', '/history'),
  usage: () => request<UsageResponse>('GET', '/usage'),
  deleteInterview: (id: string) => request<{ ok: true }>('DELETE', `/interviews/${encodeURIComponent(id)}`),
  dataInfo: () => request<DataInfo>('GET', '/data'),
  /** A plain link: the browser downloads the file. */
  exportUrl: '/api/export',

  // Phase 6: memory.
  memory: () => request<MemoryResponse>('GET', '/memory'),
  saveProfile: (md: string) => request<{ md: string; updatedAt: string }>('PUT', '/memory/profile', { md }),
  updateMemoryItem: (id: string, patch: MemoryItemPatch) =>
    request<MemoryItem>('PATCH', `/memory/items/${encodeURIComponent(id)}`, patch),
  deleteMemoryItem: (id: string) =>
    request<{ ok: true }>('DELETE', `/memory/items/${encodeURIComponent(id)}`),
  memoryCatchUp: () => request<MemoryResponse>('POST', '/memory/catch-up'),
  forgetEverything: (confirm: string) => request<MemoryResponse>('POST', '/memory/forget', { confirm }),

  resumes: () => request<Resume[]>('GET', '/resumes'),
  pasteResume: (text: string) => request<Resume>('POST', '/resumes', { text }),
  uploadResume: (file: File) =>
    request<Resume>('POST', `/resumes?name=${encodeURIComponent(file.name)}`, file, {
      'Content-Type': 'application/pdf',
    }),
  updateResume: (id: string, p: ResumePatch) => request<Resume>('PATCH', `/resumes/${id}`, p),
  deleteResume: (id: string) => request<{ ok: true }>('DELETE', `/resumes/${id}`),

  // Phase 8: lessons and flashcards.
  createLesson: (req: CreateLessonRequest) => request<InterviewInfo>('POST', '/lessons', req),
  lessons: () => request<LessonSummary[]>('GET', '/lessons'),
  lesson: (id: string) => request<LessonDetail>('GET', `/lessons/${encodeURIComponent(id)}`),
  lessonSuggestions: () => request<LessonSuggestion[]>('GET', '/lessons/suggestions'),
  dueCards: () => request<DueCard[]>('GET', '/cards/due'),
  reviewCard: (id: string, result: CardResult) =>
    request<Flashcard>('POST', `/cards/${encodeURIComponent(id)}/review`, { result }),

  /** The saved voice, or a preview of `voice`/`speed` before saving (F7.2). */
  voiceSampleUrl: (preview?: { voice: string; speed: number }) =>
    preview
      ? `/api/voice/sample?voice=${encodeURIComponent(preview.voice)}&speed=${preview.speed}`
      : `/api/voice/sample?t=${Date.now()}`,
  /** Prerequisite checks (F7.2/F7.3/F7.6); `refresh` skips the server's 1-minute cache. */
  status: (refresh = false) => request<SystemStatus>('GET', `/status${refresh ? '?refresh=1' : ''}`),
  deleteAllData: () => request<DataInfo>('POST', '/data/delete-all', { confirm: 'delete everything' }),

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
