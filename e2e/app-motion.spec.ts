import { expect, type Locator, type Page, test } from '@playwright/test';
import { closePanel, openPanel, startGame } from './people';

type Watched = Window & { left: { inert: boolean; hidden: string | null; children: number }[] };

/** Notes each picture a closing layer leaves behind. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    if (window !== window.top) return;
    const w = window as unknown as Watched;
    w.left = [];
    new MutationObserver((all) => {
      for (const m of all)
        for (const n of m.addedNodes)
          if (n instanceof HTMLElement && n.classList.contains('leaving'))
            w.left.push({
              inert: n.inert,
              hidden: n.getAttribute('aria-hidden'),
              children: n.childElementCount,
            });
    }).observe(document, { childList: true, subtree: true });
  });
const left = (page: Page) => page.evaluate(() => (window as unknown as Watched).left);
const style = (l: Locator, name: string) =>
  l.evaluate((e, name) => getComputedStyle(e).getPropertyValue(name), name);
const level = (page: Page) => page.getByRole('combobox', { name: 'Difficulty', exact: true });
const layer = (page: Page, phone: boolean) =>
  phone ? page.getByRole('dialog') : page.getByRole('listbox');

test('opens and closes menus and dialogs without holding input @phone', async ({
  page,
  isMobile,
}) => {
  await watch(page);
  await page.goto('/play/tic-tac-toe');
  await level(page).click();
  expect(await style(layer(page, isMobile), 'animation-name')).toBe('appear');
  expect(await left(page)).toEqual([]);

  // The choice counts at once, and focus is back before the picture has gone.
  await page.getByRole('option', { name: 'Hard' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(level(page)).toHaveText('Hard');
  await expect(level(page)).toBeFocused();
  await expect.poll(() => left(page)).toEqual([{ inert: true, hidden: 'true', children: 0 }]);
  await expect(page.locator('.leaving')).toHaveCount(0);

  const panel = await openPanel(page);
  expect(await style(panel, 'animation-name')).toBe('appear');
  await closePanel(page);
  await expect.poll(async () => (await left(page)).length).toBe(2);
  // Opening again straight away works.
  await openPanel(page);
  await closePanel(page);
  await expect(page.locator('.leaving')).toHaveCount(0);
});

test('moves the More menu and the dialogs it opens @phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only phones fold actions into the details dialog.');
  await watch(page);
  await page.goto('/play/tic-tac-toe?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const more = await openPanel(page);
  await expect(more).toHaveAccessibleName('More');
  await expect(more).toHaveCSS('animation-name', 'appear');
  const share = more.getByRole('button', { name: 'Share', exact: true });
  await expect(share).toHaveCSS('user-select', 'none');
  await share.click();
  const next = page.getByRole('dialog', { name: 'Share', exact: true });
  await expect(next).toHaveCSS('animation-name', 'appear');
  await expect(next).toHaveAttribute('data-shaded');
  await expect(next.locator('.copy-field input')).toHaveCSS('user-select', 'text');
  await expect.poll(async () => (await left(page)).length).toBe(1);
  await page.keyboard.press('Escape');
  await expect(next).toHaveCount(0);
  await expect.poll(async () => (await left(page)).length).toBe(2);
});

test('answers a press without moving what is around it', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  const start = page.getByRole('button', { name: 'Start game' });
  const place = () => start.evaluate((e: HTMLElement) => [e.offsetTop, e.offsetWidth]);
  const before = await place();
  await start.hover();
  await page.mouse.down();
  await expect.poll(async () => Number(await style(start, 'scale'))).toBeLessThan(1);
  expect(await place()).toEqual(before);
  await page.mouse.move(2, 400);
  await page.mouse.up();
  await expect(start).toHaveCSS('scale', 'none');
});

test('stays still for people who prefer reduced motion @phone', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await watch(page);
  await page.goto('/play/tic-tac-toe');
  await level(page).click();
  await expect(layer(page, isMobile)).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  const panel = await openPanel(page);
  await expect(panel).toHaveCSS('animation-name', 'none');
  await closePanel(page);
  expect(await left(page)).toEqual([]);
});

test('selects prose and keeps controls and games clear of selection @phone', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  const label = page.locator('.pick-row').getByText('Difficulty', { exact: true });
  for (const control of [
    label,
    level(page),
    page.locator('.topbar'),
    page.locator('.tabs button').first(),
    page.getByRole('button', { name: 'Start game' }),
  ]) {
    await expect(control).toHaveCSS('user-select', 'none');
    expect(await style(control, '-webkit-tap-highlight-color')).toBe('rgba(0, 0, 0, 0)');
  }
  await expect(page.getByRole('heading', { name: 'Tic Tac Toe', level: 2 })).not.toHaveCSS(
    'user-select',
    'none',
  );

  // What a dialog says stays selectable, and its title bar does not.
  const panel = await openPanel(page);
  await expect(panel.locator('.dialog-body')).toHaveCSS('user-select', 'text');
  await expect(panel.locator('.dialog-head')).toHaveCSS('user-select', 'none');
  await closePanel(page);

  await startGame(page);
  const game = page.frameLocator('iframe');
  const board = game.locator('body');
  await expect(board).toHaveCSS('user-select', 'none');
  expect(await style(board, '-webkit-tap-highlight-color')).toBe('rgba(0, 0, 0, 0)');
  const inside = await board.evaluate((body) =>
    ['input', 'textarea', 'code', 'p'].map((tag) => {
      const e = document.createElement(tag);
      if (tag === 'p') e.className = 'z-selectable';
      body.append(e);
      const s = getComputedStyle(e).userSelect;
      e.remove();
      return s;
    }),
  );
  expect(inside).toEqual(['text', 'text', 'text', 'text']);
});

test('double clicks select words only where they are meant to be read', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  const chosen = () => page.evaluate(() => getSelection()!.toString().trim());
  await page.getByRole('heading', { name: 'Tic Tac Toe', level: 2 }).dblclick({
    position: { x: 8, y: 10 },
  });
  expect(await chosen()).toBe('Tic');
  await page.evaluate(() => getSelection()!.removeAllRanges());
  await page.locator('.tabs button').first().dblclick();
  expect(await chosen()).toBe('');
});
