import { expect, test } from '@playwright/test';
import { cleanUp, finish, fits, maker, publish, signIn, source, unique } from './people';

test.afterEach(({ page }) => cleanUp(page));

test('shows makers plays, completion, and errors @phone', async ({ page, baseURL, browser }) => {
  await maker(page, baseURL!);
  const name = unique('Stats');
  const { id, slug } = await publish(page, {
    'game.tsx': source(name).replace(
      'setup:',
      "boards: { best: { title: 'Best', score: () => 5 } },\n  setup:",
    ),
  });
  const stats = async () => (await page.request.get(`/api/stats/${id}`)).json();

  await page.goto('/make');
  await expect(page.getByText('No plays yet')).toBeVisible();
  await page.getByRole('button', { name: `Stats for ${name}` }).click();
  await expect(page.getByText('Numbers appear here once people start playing.')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  const guest = await (await browser.newContext({ baseURL })).newPage();
  await guest.goto(`/play/${slug}`);
  const game = guest.frameLocator('iframe');
  for (let i = 1; i <= 3; i++) {
    await game.getByRole('button', { name: 'Tap' }).click();
    if (i < 3) await expect(game.getByText(`Taps: ${i}`)).toBeVisible();
  }
  await expect.poll(async () => (await stats()).practice).toEqual({ plays: 1, finished: 1 });
  const { version } = await (await guest.request.get(`/api/games/${slug}`)).json();
  await guest.request.post(`/api/games/${slug}/activity`, {
    data: { kind: 'error', source: 'view', message: 'Kaboom in the view', version },
  });
  await signIn(guest.request, unique('pl'));
  await finish(guest.request, slug);
  await guest.request.post('/api/matches', { data: { game: slug, fresh: true } });
  await guest.context().close();

  await page.reload();
  await expect(page.getByText('3 plays · 67% finished · 1 error')).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: `Stats for ${name}` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2 plays, 50% finished');
  await expect(dialog).toContainText('Kaboom in the view');
  await expect(dialog).toContainText('View · Once · version 1');

  await page.goto(`/make/${id}`);
  await page.getByRole('button', { name: 'Versions' }).click();
  const panel = page.getByRole('complementary');
  await expect(panel.locator('.stats-cells')).toContainText('67%');
  await expect(panel.getByText('Kaboom in the view')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Show details' }).click();
  await expect(panel.getByText('Kaboom in the view')).toBeVisible();
});

test('reports a broken view and a failed load', async ({ page, baseURL, browser }) => {
  await maker(page, baseURL!);
  const name = unique('Broken');
  const { id, slug } = await publish(page, {
    'game.tsx': source(name).replace(
      'return (',
      "if (state.count === 1 && navigator.userAgent.includes('fragile')) throw new Error('View fell over');\n  return (",
    ),
  });
  const guest = await (await browser.newContext({ baseURL, userAgent: 'fragile' })).newPage();
  await guest.goto(`/play/${slug}`);
  await guest.frameLocator('iframe').getByRole('button', { name: 'Tap' }).click();
  await expect(guest.getByText('This game stopped')).toBeVisible();
  await expect
    .poll(async () => (await (await page.request.get(`/api/stats/${id}`)).json()).recent[0])
    .toMatchObject({ source: 'view', message: expect.stringContaining('View fell over') });
  await guest.context().close();

  await page.route(`**/api/stats/${id}`, (r) =>
    r.fulfill({ status: 500, json: { error: 'Busy now' } }),
  );
  await page.goto('/make');
  await page.getByRole('button', { name: `Stats for ${name}` }).click();
  await expect(page.getByText('Busy now')).toBeVisible();
});

test('counts real-time practice from the start of a run', async ({ page, baseURL, browser }) => {
  await maker(page, baseURL!);
  const { id, slug } = await publish(page, {
    'game.tsx': `import { useState } from 'react';
import { Board, Button, defineGame, useRealtime } from 'zolvery';
export const game = defineGame({
  name: '${unique('Run')}',
  setup: () => ({ n: 0 }),
  moves: {},
  realtime: { rate: 30, maxSteps: 600, tick(s, inputs) { s.n += inputs.length; }, sample: () => 1 },
  end: (s) => (s.n >= 1 ? { winners: [0], label: 'Dashed' } : null),
});
export default function View() {
  const [go, setGo] = useState(false);
  const run = useRealtime({ running: go });
  return <Board>
    {!run.over && <Button primary onClick={() => (go ? run.input(1) : setGo(true))}>{go ? 'Dash' : 'Go'}</Button>}
  </Board>;
}`,
  });
  const practice = async () => (await (await page.request.get(`/api/stats/${id}`)).json()).practice;
  const guest = await (await browser.newContext({ baseURL })).newPage();
  await guest.goto(`/play/${slug}`);
  const game = guest.frameLocator('iframe');
  await game.getByRole('button', { name: 'Go' }).click();
  await expect.poll(practice).toEqual({ plays: 1, finished: 0 });
  await game.getByRole('button', { name: 'Dash' }).click();
  await expect(guest.getByText('Dashed')).toBeVisible();
  await expect.poll(practice).toEqual({ plays: 1, finished: 1 });
  await guest.context().close();
});
