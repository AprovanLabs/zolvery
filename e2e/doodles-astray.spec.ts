import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import type { View } from '../games/doodles-astray/rules';
import { fits, signIn, unique } from './people';

async function scribble(page: Page, k: number) {
  const pad = page.frameLocator('iframe').getByRole('application', { name: /Drawing pad/ });
  await pad.scrollIntoViewIfNeeded();
  const b = (await pad.boundingBox())!;
  const at = (x: number, y: number) => page.mouse.move(b.x + b.width * x, b.y + b.height * y);
  await at(0.2, 0.7);
  await page.mouse.down();
  for (const [x, y] of [
    [0.2, 0.4],
    [0.5, 0.2 + k * 0.05],
    [0.8, 0.4],
    [0.8, 0.7],
    [0.2, 0.7],
  ])
    await page.mouse.move(b.x + b.width * x, b.y + b.height * y, { steps: 6 });
  await page.mouse.up();
}

test('passes drawings and guesses around three devices @phone', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  const others: BrowserContext[] = [];
  try {
    for (let i = 0; i < 2; i++)
      others.push(await browser.newContext({ baseURL, viewport: page.viewportSize() }));
    const pages = [page, ...(await Promise.all(others.map((c) => c.newPage())))];
    for (const [i, p] of pages.entries()) {
      p.on('pageerror', (e) => errors.push(e.message));
      await signIn(p.request, unique(['ada', 'bo', 'cy'][i]));
    }
    await page.goto('/play/doodles-astray?mode=online');
    await page.getByRole('button', { name: 'Open a table' }).click();
    const link = await page.getByLabel('Invite link').inputValue();
    const id = link.split('/').pop();
    for (const p of pages.slice(1)) {
      await p.goto(link);
      await p.getByRole('button', { name: 'Join table' }).click();
    }
    await page.getByRole('button', { name: 'Start with 3 players' }).click();
    const games = pages.map((p) => p.frameLocator('iframe'));
    const look = async (i: number) => {
      const { match } = await (await pages[i].request.get(`/api/tables/${id}`)).json();
      return {
        id: match.id as string,
        ...(match.observation as { state: View; me: number; seq: number }),
      };
    };
    const ready = (i: number) => games[i].getByRole('button', { name: "I'm ready" });

    const prompts: string[] = [];
    for (const [i, g] of games.entries()) {
      await expect(g.getByRole('heading', { name: 'Pick something to draw' })).toBeVisible();
      const offer = g.locator('.da-offers button').first();
      prompts.push((await offer.textContent())!);
      await offer.click();
      await expect(g.getByRole('heading', { name: prompts[i] })).toBeVisible();
      await expect(ready(i)).toBeDisabled();
    }
    await scribble(pages[0], 0);
    await scribble(pages[1], 1);
    await ready(0).click();
    await expect(games[0].getByRole('status')).toHaveText('Waiting for 2 players…');
    // Another player's move leaves a drawing in progress alone.
    await expect(games[1].getByRole('img', { name: 'Ready: 1 of 3' })).toBeVisible();
    await expect(ready(1)).toBeEnabled();
    // So does a reload.
    const kept = (i: number) =>
      pages[i].evaluate(() =>
        Object.keys(localStorage)
          .filter((k) => k.startsWith('zolvery.drafts.'))
          .map((k) => localStorage.getItem(k))
          .join(''),
      );
    await expect.poll(() => kept(1)).toContain('pad:sketch');
    await pages[1].reload();
    await expect(games[1].getByRole('heading', { name: prompts[1] })).toBeVisible();
    await expect(ready(1)).toBeEnabled();
    await ready(1).click();
    // The keyboard draws too.
    const pad = games[2].getByRole('application', { name: /Drawing pad/ });
    await pad.focus();
    for (const k of [' ', 'Shift+ArrowRight', 'Shift+ArrowDown', ' ']) await pad.press(k);
    await ready(2).click();

    for (const [i, g] of games.entries()) {
      await expect(g.getByRole('heading', { name: "What's this drawing?" })).toBeVisible();
      await expect(g.getByRole('img', { name: 'The drawing to guess' })).toBeVisible();
      await expect(g.getByText(prompts[(i + 2) % 3])).toHaveCount(0);
      expect(await fits(pages[i])).toBe(true);
    }
    const field = games[0].getByLabel('Your guess');
    await field.fill('see example.com');
    await ready(0).click();
    await expect(games[0].getByText('Leave out links')).toBeVisible();
    await field.fill('Half a gue');
    await expect.poll(() => kept(0)).toContain('Half a gue');
    await page.reload();
    await expect(field).toHaveValue('Half a gue');
    for (const [i, g] of games.entries()) {
      await g.getByLabel('Your guess').fill(`A lopsided house ${'abc'[i]}`);
      await g.getByLabel('Your guess').press('Enter');
    }

    await expect(games[1].getByRole('heading', { name: 'A lopsided house a' })).toBeVisible();
    await scribble(pages[0], 2);
    await ready(0).click();
    const send = async (i: number, move: unknown) => {
      const o = await look(i);
      const r = await pages[i].request.post(`/api/matches/${o.id}/moves`, {
        data: { move, seq: o.seq },
      });
      expect((await r.json()).ok).toBe(true);
    };
    await expect.poll(async () => (await look(0)).state.mine).not.toBeNull();
    const drawing = (await look(0)).state.mine;
    for (const i of [1, 2]) await send(i, ['draw', { drawing }]);
    await expect(field).toHaveValue('');
    await games[0].getByLabel('Your guess').fill('A tent');
    await ready(0).click();
    for (const i of [1, 2]) await send(i, ['guess', 'A mountain']);

    // The first chain's owner leads its reveal, and everyone sees the same step.
    await expect(games[0].getByRole('heading', { name: 'Your chain' })).toBeVisible();
    await expect(games[0].getByRole('heading')).toHaveCount(1);
    await expect(games[1].getByText(prompts[0])).toBeVisible();
    await expect(games[1].getByRole('status')).toContainText('is leading this reveal');
    await expect(games[1].getByRole('button', { name: 'Show the drawing' })).toHaveCount(0);
    // A press right after a new step is ignored, so press until the step moves on.
    const advance = async (label: string) => {
      const button = games[0].getByRole('button', { name: label });
      await expect(button).toBeVisible();
      await expect(async () => {
        if (await button.isVisible()) await button.click({ timeout: 1000 });
        await expect(button).toHaveCount(0, { timeout: 1000 });
      }).toPass({ timeout: 15_000 });
    };
    for (const label of [
      'Show the drawing',
      'Show the guess',
      'Next drawing',
      'Show the guess',
      'How far did it go?',
    ])
      await advance(label);
    await expect(games[2].getByText('and ended up as')).toBeVisible();
    await expect(games[2].getByText('A tent')).toBeVisible();
    await advance('Next chain');

    await expect(games[1].getByRole('heading', { name: 'Your chain' })).toBeVisible();
    await games[1].getByRole('button', { name: 'Skip reveal' }).click();
    await games[1].getByRole('button', { name: 'Tap again to skip' }).click();
    await expect(page.getByText('3 chains revealed')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
    await expect.poll(() => kept(0)).toBe('');
    await expect(games[0].locator('.da-whole li')).toHaveCount(2);
    await games[0].locator('.da-thumbs button').nth(1).click();
    await expect(games[0].getByRole('heading', { name: prompts[1] })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    for (const c of others) await c.close();
  }
});
