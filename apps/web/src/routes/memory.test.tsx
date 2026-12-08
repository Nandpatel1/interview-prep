// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { MemoryItem, MemoryResponse } from '@ip/shared';
import { ToastProvider, TooltipProvider } from '@/components/ui';
import Memory from './Memory';

afterEach(cleanup);

const item = (id: string, over: Partial<MemoryItem> = {}): MemoryItem => ({
  id,
  kind: 'weakness',
  typeTags: ['hld'],
  text: `Item ${id}`,
  importance: 3,
  evidenceCount: 1,
  firstSeen: '2026-12-01T10:00:00.000Z',
  lastSeen: '2026-12-01T10:00:00.000Z',
  status: 'active',
  pinned: false,
  dimension: null,
  ...over,
});

let calls: { key: string; body: unknown }[] = [];
let memory: MemoryResponse;
beforeEach(() => {
  calls = [];
  memory = {
    profile: { md: '- Preparing for senior backend roles.', updatedAt: '2026-12-07T10:00:00.000Z' },
    items: [
      item('w1', { text: 'Unsure how to invalidate a cache', evidenceCount: 3, importance: 5 }),
      item('q1', { kind: 'question_asked', text: 'Design a URL shortener' }),
      item('g1', { kind: 'goal', typeTags: ['*'], text: 'Targets fintechs' }),
      item('r1', { text: 'Skips estimation', status: 'resolved' }),
      item('d1', { kind: 'question_asked', typeTags: ['dsa'], text: 'Two sum' }),
    ],
    missing: 2,
    writing: 0,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url}`;
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ key, body });
      if (key === 'GET /api/memory') return new Response(JSON.stringify(memory));
      if (key.startsWith('PATCH /api/memory/items/')) {
        const id = url.split('/').pop()!;
        return new Response(JSON.stringify({ ...memory.items.find((i) => i.id === id), ...body }));
      }
      if (key === 'POST /api/memory/forget')
        return new Response(
          JSON.stringify({ ...memory, items: [], profile: { md: '', updatedAt: '' }, missing: 0 }),
        );
      if (key === 'POST /api/memory/catch-up')
        return new Response(JSON.stringify({ ...memory, missing: 0, writing: 2 }));
      return new Response(JSON.stringify({ ok: true }));
    }),
  );
});

const renderPage = () =>
  render(
    <TooltipProvider>
      <ToastProvider>
        <MemoryRouter>
          <Memory />
        </MemoryRouter>
      </ToastProvider>
    </TooltipProvider>,
  );

describe('memory viewer (F6.6)', () => {
  it('shows the profile and items grouped by kind, filtered by status and type', async () => {
    renderPage();
    expect(await screen.findByText('Preparing for senior backend roles.')).toBeTruthy();
    const weak = screen.getByText('Weak spots').closest('div.rounded-card') as HTMLElement;
    expect(within(weak).getByText('Unsure how to invalidate a cache')).toBeTruthy();
    expect(within(weak).getByText(/seen 3 times/)).toBeTruthy();
    expect(screen.queryByText('Skips estimation')).toBeNull(); // resolved: another tab
    expect(screen.getByText('Questions already asked')).toBeTruthy();
    expect(screen.getByText('Two sum')).toBeTruthy();
    // Status tabs carry counts.
    fireEvent.click(screen.getByRole('radio', { name: 'Resolved 1' }));
    expect(screen.getByText('Skips estimation')).toBeTruthy();
    expect(screen.queryByText('Two sum')).toBeNull();
    // Catch-up for interviews from before memory existed.
    expect(screen.getByText(/2 scored interviews aren’t in memory/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Add them/ }));
    expect(await screen.findByText(/Adding 2 interviews to memory/)).toBeTruthy();
  });

  it('pins, resolves and deletes an item', async () => {
    renderPage();
    await screen.findByText('Unsure how to invalidate a cache');
    fireEvent.click(screen.getAllByRole('button', { name: 'Pin: never forget this' })[0]!);
    await waitFor(() =>
      expect(calls.at(-1)).toEqual({ key: 'PATCH /api/memory/items/w1', body: { pinned: true } }),
    );
    expect(await screen.findByText(/Pinned/)).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Mark resolved' })[0]!);
    await waitFor(() => expect(calls.at(-1)?.body).toEqual({ status: 'resolved' }));
    await waitFor(() => expect(screen.queryByText('Unsure how to invalidate a cache')).toBeNull());

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    await waitFor(() => expect(calls.at(-1)?.key).toMatch(/^DELETE \/api\/memory\/items\//));
  });

  it('"Forget everything" needs the typed phrase', async () => {
    renderPage();
    await screen.findByText('Unsure how to invalidate a cache');
    fireEvent.click(screen.getByRole('button', { name: 'Forget everything' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Forget everything' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/to confirm/), { target: { value: 'Forget Everything' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(calls.at(-1)).toEqual({
        key: 'POST /api/memory/forget',
        body: { confirm: 'forget everything' },
      }),
    );
    expect(await screen.findByText('Nothing remembered yet')).toBeTruthy();
  });
});
