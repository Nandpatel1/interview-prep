// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type {
  DashboardResponse,
  HistoryItem,
  InterviewInfo,
  InterviewStatus,
  ScorePoint,
  TypeSummary,
} from '@ip/shared';
import { ToastProvider, TooltipProvider } from '@/components/ui';
import Dashboard from './Dashboard';
import History from './History';
import Setup from './Setup';
import { ScoreChart } from '@/features/charts/ScoreChart';

afterEach(cleanup);

let calls: string[] = [];
let routes: Record<string, unknown> = {};
beforeEach(() => {
  calls = [];
  routes = { '/api/interviews/active': [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`;
      calls.push(key);
      const body = routes[url] ?? routes[key] ?? {};
      return new Response(JSON.stringify(body));
    }),
  );
});

/** Shows where navigation went, with any router state. */
function Where() {
  const loc = useLocation();
  return (
    <p data-testid="where">
      {loc.pathname}
      {loc.search}
      {loc.state ? ` ${JSON.stringify(loc.state)}` : ''}
    </p>
  );
}

function renderAt(path: string, element: React.ReactNode, routePath = path.split('?')[0]!) {
  return render(
    <TooltipProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={routePath} element={element} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </TooltipProvider>,
  );
}

const pt = (id: string, overall: number, day: number): ScorePoint => ({
  id,
  overall,
  at: new Date(Date.UTC(2026, 10, day)).toISOString(),
  level: 'mid',
  hireSignal: 'lean_yes',
});

const HLD: TypeSummary = {
  type: 'hld',
  count: 4,
  latest: 66,
  best: 66,
  average: 58,
  recent: [pt('a', 50, 1), pt('b', 58, 2), pt('c', 66, 4)],
  trend: 'up',
  lastAt: new Date(Date.UTC(2026, 10, 4)).toISOString(),
};

const DASH: DashboardResponse = {
  stats: { interviews: 4, last7Days: 2, averageScore: 58 },
  types: [HLD],
  weakAreas: [
    {
      key: 'deep dive',
      theme: 'Deep dive',
      advice: 'Pick one component and go deep on its failure modes.',
      count: 3,
      lastSeen: new Date().toISOString(),
      types: ['hld'],
      practice: { type: 'hld', focus: 'Deep dive. Pick one component and go deep on its failure modes.' },
    },
  ],
  usage: { remainingUsd: 187.4, startUsd: 200, cacheEfficiency: 0.91 },
};

describe('Dashboard (F5.1, F5.4, F5.6)', () => {
  it('explains the app on first run', async () => {
    routes['/api/dashboard'] = {
      ...DASH,
      stats: { interviews: 0, last7Days: 0, averageScore: null },
      types: [],
      weakAreas: [],
    };
    renderAt('/', <Dashboard />);
    await screen.findByText('Start your first interview');
    expect(screen.queryByText('Progress by type')).toBeNull();
  });

  it('shows stats, type cards with trend, untried types, weak areas and credit', async () => {
    routes['/api/dashboard'] = DASH;
    renderAt('/', <Dashboard />);
    await screen.findByText(/4 interviews done · 2 in the last 7 days · average score 58/);
    const card = screen.getByRole('link', { name: /HLD \/ System design/ });
    expect(card.getAttribute('href')).toBe('/progress/hld');
    expect(within(card).getByText('66')).toBeTruthy();
    expect(within(card).getByText('+12')).toBeTruthy(); // 66 vs mean(50, 58)
    expect(within(card).getByText(/Best 66 · 4 interviews/)).toBeTruthy();
    expect(screen.getAllByText('Try it')).toHaveLength(7);
    expect(screen.getByText('$187.40')).toBeTruthy();
    expect(screen.getByText('91%')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Practice this/ }));
    expect(screen.getByTestId('where').textContent).toBe(
      '/new {"type":"hld","focus":"Deep dive. Pick one component and go deep on its failure modes."}',
    );
  });
});

const iv = (id: string, status: InterviewStatus, type = 'hld', level = 'mid'): InterviewInfo =>
  ({
    id,
    status,
    config: { type, level, durationMin: 30 },
    createdAt: new Date(Date.UTC(2026, 10, 3)).toISOString(),
    startedAt: new Date(Date.UTC(2026, 10, 3, 10)).toISOString(),
    endedAt: null,
    endReason: status === 'closed' ? 'interviewer' : null,
  }) as InterviewInfo;

const HISTORY: HistoryItem[] = [
  {
    interview: iv('live1', 'paused', 'dsa'),
    durationMs: null,
    overall: null,
    hireSignal: null,
    insufficient: false,
  },
  {
    interview: iv('ev1', 'evaluating', 'hld', 'senior'),
    durationMs: 20 * 60_000,
    overall: null,
    hireSignal: null,
    insufficient: false,
  },
  {
    interview: iv('done1', 'closed'),
    durationMs: 25 * 60_000,
    overall: 72,
    hireSignal: 'yes',
    insufficient: false,
  },
];

describe('History (F5.3, F5.5)', () => {
  it('lists interviews with the right action, filters by type and level', async () => {
    routes['/api/history'] = HISTORY;
    renderAt('/history', <History />);
    await screen.findByText('3 interviews');
    expect(screen.getByRole('button', { name: /Resume/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Evaluate/ })).toBeTruthy();
    expect(screen.getByText('72')).toBeTruthy();
    expect(screen.getByText('Interviewer wrapped up')).toBeTruthy();
    cleanup();

    renderAt('/history?type=hld&level=senior', <History />);
    await screen.findByText('1 interview');
    expect(screen.getByRole('button', { name: /Evaluate/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Resume/ })).toBeNull();
  });

  it('opens the report, resumes, evaluates', async () => {
    routes['/api/history'] = HISTORY;
    renderAt('/history', <History />);
    await screen.findByText('3 interviews');
    fireEvent.click(screen.getByRole('button', { name: /Evaluate/ }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/report/ev1'));
    expect(calls).toContain('POST /api/interviews/ev1/evaluate');
    cleanup();

    renderAt('/history', <History />);
    await screen.findByText('3 interviews');
    fireEvent.click(screen.getByRole('button', { name: /Resume/ }));
    expect(screen.getByTestId('where').textContent).toBe('/interview/live1');
    cleanup();

    renderAt('/history', <History />);
    await screen.findByText('3 interviews');
    fireEvent.keyDown(screen.getAllByRole('link')[2]!, { key: 'Enter' });
    expect(screen.getByTestId('where').textContent).toBe('/report/done1');
  });

  it('deletes an interview after confirmation', async () => {
    routes['/api/history'] = HISTORY;
    routes['DELETE /api/interviews/done1'] = { ok: true };
    renderAt('/history', <History />);
    await screen.findByText('3 interviews');
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete interview' })[2]!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/can’t be undone/)).toBeTruthy();
    expect(calls).not.toContain('DELETE /api/interviews/done1');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await screen.findByText('2 interviews');
    expect(calls).toContain('DELETE /api/interviews/done1');
  });
});

describe('ScoreChart (F5.2)', () => {
  it('moves between interviews with the keyboard and opens the report', () => {
    const open = vi.fn();
    render(<ScoreChart points={[pt('a', 50, 1), pt('b', 58, 2), pt('c', 66, 4)]} onOpen={open} />);
    const chart = screen.getByRole('group');
    fireEvent.focus(chart);
    expect(screen.getByRole('status').textContent).toContain('66');
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(screen.getByRole('status').textContent).toContain('58');
    fireEvent.keyDown(chart, { key: 'Enter' });
    expect(open).toHaveBeenCalledWith('b');
  });
});

describe('Setup presets (F5.1 "Try it", F5.4 "Practice this")', () => {
  it('opens on the details step with the type and focus filled in', async () => {
    routes['/api/interviews/last-config'] = {
      type: 'lld',
      level: 'senior',
      durationMin: 45,
      focus: 'old focus',
    };
    routes['/api/settings'] = { defaultDurationMin: 30 };
    routes['/api/resumes'] = [];
    render(
      <TooltipProvider>
        <ToastProvider>
          <MemoryRouter
            initialEntries={[{ pathname: '/new', state: { type: 'hld', focus: 'Deep dive. Go deeper.' } }]}
          >
            <Routes>
              <Route path="/new" element={<Setup />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </TooltipProvider>,
    );
    const focus = await screen.findByDisplayValue('Deep dive. Go deeper.');
    expect(focus).toBeTruthy();
    expect(screen.queryByDisplayValue('old focus')).toBeNull();
    expect(screen.getByText(/HLD \/ System design/)).toBeTruthy();
  });
});
