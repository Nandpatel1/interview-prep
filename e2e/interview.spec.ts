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

  // First run: the welcome screen checks the prerequisites (all fine with fake providers).
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Practise interviews out loud' })).toBeVisible();
  await expect(page.getByText('Claude Code is logged in')).toBeVisible();
  // The mic test streams Chrome's fake mic through the server and shows the caption.
  await page.getByRole('button', { name: 'Test mic' }).click();
  await expect(page.getByText('Sounds good: your words came through.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/I would start by clarifying the requirements/)).toBeVisible();
  await page.getByRole('button', { name: 'Skip for now' }).click();

  // Setup: system design, defaults, then the ready step.
  await page.getByRole('link', { name: /Start your first interview/ }).click();
  await page.getByRole('button', { name: /HLD \/ System design/ }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Start interview' }).click();

  // The room: the interviewer opens, then three typed answers.
  await expect(page).toHaveURL(/\/interview\//);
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
