// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { EvaluationStatus, InterviewInfo, InterviewStatus } from '@ip/shared';
import { AfterInterview } from './AfterInterview';

afterEach(cleanup);

let calls: string[] = [];
beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (String(url).endsWith('/report')) {
        return new Response(JSON.stringify({ stats: { durationMs: 21 * 60_000, questions: 4, hints: 1 } }));
      }
      return new Response(JSON.stringify({}));
    }),
  );
});

const iv = (status: InterviewStatus): InterviewInfo =>
  ({
    id: 'iv1',
    status,
    endReason: 'interviewer',
    config: { type: 'hld', level: 'mid', durationMin: 30 },
  }) as InterviewInfo;

const DONE: EvaluationStatus = { state: 'done', overall: 72, hireSignal: 'yes', summary: 'Solid design.' };

function room(status: InterviewStatus, evaluation: EvaluationStatus, onStartDebrief = () => {}) {
  return render(
    <MemoryRouter initialEntries={['/interview/iv1']}>
      <Routes>
        <Route
          path="/interview/:id"
          element={
            <AfterInterview interview={iv(status)} evaluation={evaluation} onStartDebrief={onStartDebrief} />
          }
        />
        <Route path="/report/:id" element={<p>report page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('AfterInterview (F4.1, F4.4)', () => {
  it('shows progress with duration and questions while evaluating', async () => {
    room('evaluating', { state: 'running', startedAt: 'now' });
    expect(screen.getByText('Evaluating your interview…')).toBeTruthy();
    await screen.findByText(/21 min · 4 questions/);
    expect(screen.queryByText(/talk it through/)).toBeNull();
  });

  it('offers a retry when the evaluation failed', async () => {
    room('evaluating', { state: 'failed', message: 'Claude timed out.' });
    expect(screen.getByText(/Claude timed out\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Retry evaluation/ }));
    await waitFor(() => expect(calls).toContain('POST /api/interviews/iv1/evaluate'));
  });

  it('shows the score and offers the discussion; "Not now" closes and opens the report', async () => {
    const start = vi.fn();
    room('report', DONE, start);
    expect(screen.getByRole('img', { name: 'Overall score 72 out of 100' })).toBeTruthy();
    expect(screen.getByText('Hire')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start discussion' }));
    expect(start).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await screen.findByText('report page');
    expect(calls).toContain('POST /api/interviews/iv1/close');
  });

  it('no offer when there was too little to score', () => {
    room('report', { ...DONE, hireSignal: null, insufficient: true } as EvaluationStatus);
    expect(screen.queryByText(/talk it through/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Discuss/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'View report' })).toBeTruthy();
  });

  it('after "Not now", the discussion can still be opened', () => {
    const start = vi.fn();
    room('closed', DONE, start);
    fireEvent.click(screen.getByRole('button', { name: /Discuss with interviewer/ }));
    expect(start).toHaveBeenCalledOnce();
  });
});
