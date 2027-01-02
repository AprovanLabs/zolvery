import { expect, type Locator, type Page, test } from '@playwright/test';
import { boardsServer } from './boards-server';
import { closePanel, fits, openPanel, seatTwo, signIn, unique } from './people';

const SOURCE = `
import { useEffect, useRef, useState } from 'react';
import { Board, Button, defineGame, readTokens, watchTokens } from 'zolvery';
export const game = defineGame({
  name: 'Contrast',
  setup: () => ({ n: 0 }),
  moves: { go(s) { s.n++; } },
  end: (s) => (s.n >= 9 ? { winners: [0] } : null),
});
export default function View({ state, move }) {
  const ref = useRef(null);
  const [read, setRead] = useState('');
  useEffect(() => {
    const look = () => setRead(readTokens(ref.current, ['muted']).muted);
    look();
    return watchTokens(look);
  }, []);
  return <Board accent="sea">
    <p ref={ref} data-read style={{ color: 'var(--z-muted)' }}>{read}</p>
    <Button onClick={() => move('go')}>Move {state.n}</Button>
  </Board>;
}`;

const token = (l: Locator, name: string) =>
  l.evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name);
const toggle = (where: Page | Locator) => where.getByRole('switch', { name: 'High contrast' });

async function expectContrast(page: Page, on: boolean) {
  const app = page.locator('html');
  await expect.poll(() => token(app, '--muted')).toBe(on ? '#333' : '#71717a');
  const game = page.frameLocator('iframe');
  await expect(game.locator('[data-read]')).toHaveText(on ? '#262626' : '#5c5c63');
  expect(await token(game.locator('.z-board'), '--z-deep')).toBe(on ? '#0a5864' : '#137584');
}

test('high contrast reaches an open game and stays on @phone', async ({ page, context }) => {
  const s = await boardsServer();
  try {
    const slug = await s.custom(SOURCE);
    await page.goto(`${s.url}/play/${slug}?mode=local`);
    const game = page.frameLocator('iframe');
    await game.getByRole('button', { name: 'Move 0' }).click();
    await expect(game.getByRole('button', { name: 'Move 1' })).toBeVisible();
    await expectContrast(page, false);

    const panel = await openPanel(page);
    await expect(toggle(panel)).not.toBeChecked();
    await toggle(panel).check();
    await expectContrast(page, true);
    expect(await fits(page)).toBe(true);
    await closePanel(page);
    // The match carries on in the same frame.
    await game.getByRole('button', { name: 'Move 1' }).click();
    await expect(game.getByRole('button', { name: 'Move 2' })).toBeVisible();

    await page.reload();
    await expectContrast(page, true);

    const other = await context.newPage();
    await other.goto(`${s.url}/play/${slug}?mode=local`);
    await expectContrast(other, true);
    await toggle(await openPanel(other)).uncheck();
    await expectContrast(other, false);
    await expectContrast(page, false);
  } finally {
    await s.close();
  }
});

test('the account page and tables share the choice @phone', async ({ page, browser, baseURL }) => {
  await signIn(page.request, unique('ada'));
  await page.goto('/account');
  await toggle(page).check();
  await page.reload();
  await expect(toggle(page)).toBeChecked();
  expect(await fits(page)).toBe(true);

  const t = await seatTwo(page, browser, baseURL!, 'tic-tac-toe', true);
  try {
    await expect(t.host.locator('html')).toHaveAttribute('data-contrast', '');
    await expect(t.away.locator('html')).not.toHaveAttribute('data-contrast', '');
    const panel = await openPanel(page);
    await toggle(panel).uncheck();
    await expect(t.host.locator('html')).not.toHaveAttribute('data-contrast', '');
  } finally {
    await t.close();
  }
});
