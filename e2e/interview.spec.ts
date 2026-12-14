import { expect, test, type Page } from '@playwright/test';

const real = process.env.E2E_REAL_CLAUDE === '1';

const ANSWERS = [
  'I would start by clarifying the functional requirements, the expected read and write traffic, and how long links should live.',
  'I would generate short codes with a base62 encoding of a unique counter, handed out in ranges so servers never collide.',
  'Redirects are read heavy, so I would put a cache in front of the database and serve popular links from memory and the CDN.',
];

/** Types an answer with "Type instead" and waits for the interviewer's next reply. */
async function answer(page: Page, text: string, repliesBefore: number) {
  const input = page.getByRole('textbox', { name: 'Your answer' });
  if (!(await input.isVisible())) await page.getByRole('button', { name: 'Type instead' }).click();
  await input.fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('candidate-turn').filter({ hasText: text })).toBeVisible();
  await expect
    .poll(async () => page.getByTestId('interviewer-turn').count(), { timeout: 15_000 })
    .toBeGreaterThan(repliesBefore);
}

test('text-mode interview: setup → 3 turns → end → report → dashboard', async ({ page }) => {
  test.skip(real, 'Fake-provider flow; E2E_REAL_CLAUDE runs the real-Claude check instead.');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // The scripted report should only appear after the first interview.
  const initial = await page.request.get('/api/export');
  expect(initial.ok()).toBe(true);
  expect(await initial.json()).toMatchObject({
    interviews: [],
    resumes: [],
    memoryItems: [],
    usage: [],
    profile: { profileMd: '' },
    settings: { onboarded: false, micDeviceId: null },
  });

  // First run: the welcome screen checks the prerequisites (all fine with fake providers).
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Practise interviews out loud' })).toBeVisible();
  await expect(page.getByText('Claude Code is logged in')).toBeVisible();
  // The mic test streams Chrome's fake mic through the server and shows the caption.
  await page.getByRole('button', { name: 'Test mic' }).click();
  await expect(page.getByText('Sounds good: your words came through.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/I would start by clarifying the requirements/)).toBeVisible();
  await page.getByRole('button', { name: 'Skip for now' }).click();

  // Setup: system design, defaults (interviewer: Opus 5.5 at medium effort), then the ready step.
  await page.getByRole('link', { name: /Start your first interview/ }).click();
  await page.getByRole('button', { name: /HLD \/ System design/ }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expectInterviewer(page, 'Opus 5.5', 'Medium');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('summary-interviewer')).toHaveText('Interviewer: Opus 5.5 · Medium effort');
  await page.getByRole('button', { name: 'Start interview' }).click();

  // The room: the interviewer opens, then three typed answers.
  await expect(page).toHaveURL(/\/interview\//);
  await expect(page.getByTestId('room-interviewer')).toHaveText('Opus 5.5 · Medium effort');
  expect((await interviewOf(page)).config.interviewer).toEqual({
    model: 'claude-opus-5-5',
    effort: 'medium',
  });
  await page.getByRole('button', { name: /Show transcript/ }).click();
  await expect(page.getByTestId('interviewer-turn').first()).toContainText("Let's design a URL shortener", {
    timeout: 15_000,
  });
  for (const [i, text] of ANSWERS.entries()) await answer(page, text, i + 1);

  // End by button → evaluation (fake Opus) → the summary.
  await page.getByRole('button', { name: 'End interview' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'End interview' }).click();
  await expect(page.getByRole('img', { name: 'Overall score 64 out of 100' })).toBeVisible({
    timeout: 20_000,
  });

  // The full report.
  await page.getByRole('link', { name: /View (the full )?report/ }).click();
  await expect(page).toHaveURL(/\/report\//);
  await expect(page.getByText(/A clear, structured start/)).toBeVisible();
  await expect(page.getByText('Clarifies requirements first')).toBeVisible();

  // The dashboard now shows the interview.
  await page.goto('/');
  await expect(page.getByText('HLD / System design').first()).toBeVisible();
  await expect(page.getByText('64').first()).toBeVisible();

  expect(errors).toEqual([]);
});

test('the interviewer picked on the setup screen is the one the interview gets', async ({ page }) => {
  test.skip(real, 'Fake-provider flow.');
  const picks = [
    { label: 'Sonnet 5.5', model: 'claude-sonnet-5-5', effort: 'high', effortLabel: 'High' },
    { label: 'Opus 5.5', model: 'claude-opus-5-5', effort: 'low', effortLabel: 'Low' },
    { label: 'Sonnet 5.5', model: 'claude-sonnet-5-5', effort: 'medium', effortLabel: 'Medium' },
  ] as const;
  for (const p of picks) {
    await page.goto('/new');
    const skip = page.getByRole('button', { name: 'Skip for now' });
    if (await skip.isVisible().catch(() => false)) await skip.click();
    await page.getByRole('button', { name: /DSA \/ Problem solving/ }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    // Opus 5.5 · Medium is pre-selected every time; the last pick doesn't stick.
    await expectInterviewer(page, 'Opus 5.5', 'Medium');
    await page
      .getByRole('radiogroup', { name: 'Interviewer model' })
      .getByRole('radio', { name: p.label })
      .click();
    await page
      .getByRole('radiogroup', { name: 'Interviewer effort' })
      .getByRole('radio', { name: p.effortLabel })
      .click();
    await expectInterviewer(page, p.label, p.effortLabel);
    await page.getByRole('button', { name: 'Next' }).click();
    const label = `${p.label} · ${p.effortLabel} effort`;
    await expect(page.getByTestId('summary-interviewer')).toHaveText(`Interviewer: ${label}`);
    await page.getByRole('button', { name: 'Start interview' }).click();
    await expect(page).toHaveURL(/\/interview\//);
    await expect(page.getByTestId('room-interviewer')).toHaveText(label);
    // Only the chosen pair is stored: that is what the server starts Claude with.
    expect((await interviewOf(page)).config.interviewer).toEqual({ model: p.model, effort: p.effort });
    await page.getByRole('button', { name: 'End interview' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'End interview' }).click();
    // No answers, so nothing to score; ending it keeps the next setup free of "rejoin".
    await expect(page.getByRole('heading', { name: 'Interview complete' })).toBeVisible({ timeout: 20_000 });
  }
});

test('the mic test works when the mic is slow to open (e.g. the permission prompt)', async ({ page }) => {
  test.skip(real, 'Fake-provider flow.');
  // Opening the mic takes 1.5 s, as when you click "Allow" on Chrome's prompt. The server says
  // `ready` as soon as the test socket connects; this used to be lost and the check hung.
  await page.addInitScript(() => {
    const md = navigator.mediaDevices;
    const real = md.getUserMedia.bind(md);
    md.getUserMedia = (c) => new Promise((r) => setTimeout(r, 1500)).then(() => real(c));
  });
  await page.goto('/settings');
  const skip = page.getByRole('button', { name: 'Skip for now' });
  if (await skip.isVisible().catch(() => false)) {
    await skip.click();
    await page.goto('/settings');
  }
  await page.getByRole('button', { name: 'Test mic' }).click();
  await expect(page.getByText('Sounds good: your words came through.')).toBeVisible({ timeout: 15_000 });
});

/** Exactly one model and one effort are selected on the setup screen, and they are these. */
async function expectInterviewer(page: Page, model: string, effort: string) {
  const models = page.getByRole('radiogroup', { name: 'Interviewer model' }).getByRole('radio');
  const efforts = page.getByRole('radiogroup', { name: 'Interviewer effort' }).getByRole('radio');
  await expect(models).toHaveText(['Opus 5.5', 'Sonnet 5.5']);
  await expect(efforts).toHaveText(['Low', 'Medium', 'High']);
  await expect(models.and(page.locator('[aria-checked="true"]'))).toHaveText([model]);
  await expect(efforts.and(page.locator('[aria-checked="true"]'))).toHaveText([effort]);
}

/** The interview the room is showing, as the server stored it. */
async function interviewOf(page: Page) {
  const id = new URL(page.url()).pathname.split('/').pop()!;
  const res = await page.request.get(`/api/interviews/${id}`);
  expect(res.ok()).toBe(true);
  return (await res.json()) as { config: { interviewer?: { model: string; effort: string } } };
}

test('real Claude answers in the room (E2E_REAL_CLAUDE=1)', async ({ page }) => {
  test.skip(!real, 'Uses your Claude plan; run with E2E_REAL_CLAUDE=1.');
  await page.goto('/');
  const skip = page.getByRole('button', { name: 'Skip for now' });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await page.goto('/new');
  await page.getByRole('button', { name: /HLD \/ System design/ }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Start interview' }).click();
  await page.getByRole('button', { name: /Show transcript/ }).click();
  // The real interviewer opens, then replies to one typed answer.
  await expect(page.getByTestId('interviewer-turn').first()).toBeVisible({ timeout: 60_000 });
  await answer(page, ANSWERS[0]!, 1);
});
