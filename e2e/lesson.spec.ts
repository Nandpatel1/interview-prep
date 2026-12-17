import { expect, test } from '@playwright/test';

const real = process.env.E2E_REAL_CLAUDE === '1';

/**
 * Phase 8: Learn → a lesson with a voice-cued walkthrough, a quiz, a reaction chip, then notes
 * and flashcards. Scripted teacher (fake providers).
 */
test('lesson: learn page → walkthrough follows the voice → quiz → "I\'m lost" → notes + cards', async ({ page }) => {
  test.skip(real, 'Fake-provider flow.');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.request.patch('/api/settings', { data: { onboarded: true } });

  await page.goto('/');
  await page.getByRole('link', { name: 'Learn' }).click();
  await expect(page.getByRole('heading', { name: 'Learn' })).toBeVisible();
  await page.getByRole('textbox', { name: 'What do you want to learn?' }).fill('Consistent hashing');
  await page.getByRole('radiogroup', { name: 'Goal' }).getByRole('radio', { name: 'Understand deeply' }).click();
  await page.getByRole('button', { name: 'Start lesson' }).click();

  // The room starts by itself; the roadmap and the walkthrough arrive with the opening.
  await expect(page).toHaveURL(/\/lesson\//);
  const lessonId = page.url().split('/').pop()!;
  const rail = page.getByRole('navigation', { name: 'Lesson roadmap' });
  await expect(rail.getByText('The big idea')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Keys on a ring')).toBeVisible();
  // "[step 2]" in the speech moves the board to frame 2 as the voice gets there, and is never shown.
  await expect(page.getByText('2 / 2')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('The key goes to the next node clockwise')).toBeVisible();
  await expect(page.getByText('[step 2]')).toHaveCount(0);

  // A typed answer → the teacher puts a quiz on the board.
  await page.getByRole('button', { name: /Show transcript/ }).click();
  await expect(page.getByTestId('interviewer-turn').first()).toContainText('Picture a ring of servers');
  const input = page.getByRole('textbox', { name: 'Your answer' });
  if (!(await input.isVisible())) await page.getByRole('button', { name: 'Type instead' }).click();
  await input.fill('I know what a hash function is.');
  await page.getByRole('button', { name: 'Send' }).click();
  const right = page.getByRole('radio', { name: /The next node clockwise/ });
  await expect(right).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('interviewer-turn')).toHaveCount(2, { timeout: 15_000 });
  await right.click();
  await expect(page.getByRole('status').filter({ hasText: 'Yes!' })).toBeVisible();

  // Answering is saved on the board.
  const detail = await (await page.request.get(`/api/lessons/${lessonId}`)).json();
  expect(detail.plan).toEqual({ steps: ['The big idea', 'How keys find nodes', 'Try it'], current: 0 });

  // A reaction chip: the teacher re-explains.
  await page.getByRole('button', { name: "I'm lost" }).click();
  await expect(page.getByTestId('interviewer-turn').filter({ hasText: 'think of a clock face' })).toBeVisible({
    timeout: 15_000,
  });

  // End → notes and flashcards, written in the background.
  await page.getByRole('button', { name: 'End lesson' }).click();
  await expect(page.getByRole('heading', { name: 'Nice work' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Keys walk clockwise to the next node on the ring.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('1 flashcard')).toBeVisible();
  await page.getByRole('button', { name: 'Practise now' }).click();
  await page.getByRole('dialog').getByText('Where does a key go on the ring?').click();
  await expect(page.getByRole('dialog').getByText('To the first node clockwise.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: /Got it/ }).click();
  await expect(page.getByRole('dialog').getByText('All done')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();

  // Learn lists it; it's not an interview.
  await page.getByRole('link', { name: 'Back to Learn' }).first().click();
  await expect(page.getByRole('link', { name: /Consistent hashing/ })).toBeVisible();
  await expect(page.getByText('Notes ready')).toBeVisible();
  const history = await (await page.request.get('/api/history')).json();
  expect(history.some((h: { id: string }) => h.id === lessonId)).toBe(false);

  expect(errors).toEqual([]);
});

test('real Claude teaches with the board (E2E_REAL_CLAUDE=1)', async ({ page }) => {
  test.skip(!real, 'Uses your Claude plan; run with E2E_REAL_CLAUDE=1.');
  test.setTimeout(300_000);
  await page.request.patch('/api/settings', { data: { onboarded: true } });
  await page.goto('/learn');
  await page.getByRole('textbox', { name: 'What do you want to learn?' }).fill('Consistent hashing');
  await page.getByRole('radiogroup', { name: 'How well you know it' }).getByRole('radio', { name: 'New to me' }).click();
  await page.getByRole('button', { name: 'Start lesson' }).click();
  await expect(page).toHaveURL(/\/lesson\//);
  const lessonId = page.url().split('/').pop()!;
  await page.getByRole('button', { name: /Show transcript/ }).click();
  const turns = page.getByTestId('interviewer-turn');
  await expect(turns.first()).toBeVisible({ timeout: 90_000 });

  for (const [i, text] of ['Sounds good, go ahead.', 'Okay, I think I follow. What happens when a server is added?'].entries()) {
    const input = page.getByRole('textbox', { name: 'Your answer' });
    if (!(await input.isVisible())) await page.getByRole('button', { name: 'Type instead' }).click();
    await input.fill(text);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect.poll(() => turns.count(), { timeout: 120_000 }).toBeGreaterThan(i + 1);
    await expect(page.getByText('is thinking…')).toHaveCount(0, { timeout: 120_000 });
  }

  const said = await turns.allInnerTexts();
  const detail = await (await page.request.get(`/api/lessons/${lessonId}`)).json();
  const items = page.getByTestId('board-item');
  const board = await items.evaluateAll((els) => els.map((e) => `${e.getAttribute('data-kind')}: ${e.querySelector('button')?.textContent?.trim()}`));
  console.log(JSON.stringify({ said, plan: detail.plan, board }, null, 2));
  // It taught visually, and cues never reach the captions.
  expect(said.join(' ')).not.toMatch(/\[(step|hint)/i);
  expect(detail.plan?.steps.length).toBeGreaterThan(1);
  expect(board.length).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'End lesson' }).click();
  await expect(page.getByRole('heading', { name: 'Nice work' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/flashcards?$/)).toBeVisible({ timeout: 120_000 });
  const done = await (await page.request.get(`/api/lessons/${lessonId}`)).json();
  console.log(JSON.stringify({ notes: done.notes, cards: done.cards.map((c: { front: string }) => c.front) }, null, 2));
});
