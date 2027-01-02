import { expect, test } from '@playwright/test';
import { openParty } from './party';
import { choose, closePanel, fits, gameAction, pick, toSetup } from './people';

test('lists in-person games by the people who play', async ({ page }) => {
  await page.goto('/?q=charades');
  await expect(page.locator('.rows a[href="/play/charades"]').first()).toContainText(
    'In person · Team · 2–12 players',
  );
  await page.goto('/play/where-it-lands');
  await expect(page.locator('.entry-head')).toContainText('In person · Group · 2–8 players');
});

test('keeps a group through changes, reloads, and the next game @phone', async ({ page }) => {
  const g = await openParty(page, 'where-it-lands', {
    pick: { Players: '3' },
    names: ['Ana', 'Ben'],
    more: async () => {
      expect(await fits(page)).toBe(true);
    },
  });
  const heading = g.game.getByRole('heading');
  await expect(heading).toHaveText('Pass to Ana');
  await g.regroup(async (d) => {
    await d.getByRole('button', { name: 'Remove Ana' }).click();
    await expect(d.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
    await d.getByRole('button', { name: 'Add player' }).click();
    await d.getByLabel('Name of New player').fill('Cy');
  });
  await expect(heading).toHaveText('Pass to Ben');

  await page.reload();
  await expect(heading).toHaveText('Pass to Ben');
  await toSetup(page);
  await expect(page.getByRole('region', { name: 'Unfinished games' })).toContainText('3 players');
  await expect(page.getByLabel('Name of Player 3')).toHaveValue('Cy');
  expect(g.errors).toEqual([]);
});

test('arranges teams before and during a game @phone', async ({ page }) => {
  const g = await openParty(page, 'charades', {
    pick: { Players: '7', Teams: '3' },
    more: async () => {
      expect(await fits(page)).toBe(true);
      await page.getByRole('button', { name: 'Shuffle' }).click();
      await expect(page.getByRole('list', { name: 'Green' }).getByRole('listitem')).toHaveCount(2);
    },
  });
  const d = await g.edit();
  const team = (name: string) => d.getByRole('list', { name });
  const moves = (name: string) => team(name).getByRole('button', { name: /^Move/ });
  // Leaving a team short trades places with someone.
  const mover = await moves('Green').first().getAttribute('aria-label');
  await moves('Green').first().click();
  await expect(moves('Green')).toHaveCount(2);
  await expect(
    team('Blue').getByRole('button', { name: mover!.replace('Blue', 'Orange') }),
  ).toBeVisible();
  await moves('Blue').first().click();
  await expect(moves('Blue')).toHaveCount(2);
  await team('Blue').getByRole('button', { name: 'Add player' }).click();
  await expect(moves('Blue')).toHaveCount(3);
  await moves('Blue').first().click();
  await moves('Orange').first().click();
  await moves('Green').first().click();
  await team('Green')
    .getByRole('button', { name: /^Remove/ })
    .first()
    .click();
  await expect(d.getByText('Green needs at least 2 players')).toBeVisible();
  await expect(d.getByRole('button', { name: 'Save' })).toBeDisabled();
  await d.getByRole('button', { name: 'Cancel' }).click();

  await toSetup(page);
  await choose(page, 'Scoring', 'together');
  await expect(page.getByLabel('Players', { exact: true })).toHaveCount(0);
  await choose(page, 'Scoring', 'players');
  await expect(page.getByLabel('Players', { exact: true })).toHaveAttribute('data-value', '7');
  expect(g.errors).toEqual([]);
});

test('plays in teams without names and remembers the choice @phone', async ({ page }) => {
  const add = page.getByRole('button', { name: 'Add names' });
  const count = page.getByLabel('Players', { exact: true });
  const g = await openParty(page, 'charades', {
    pick: { Teams: '3', 'Turns each': '3', 'Each turn': 'many' },
    more: async () => {
      await expect(count).toHaveCount(0);
      await add.click();
      await expect(count).toHaveAttribute('data-value', '6');
      await page.getByLabel('Name of Player 1').fill('Ana');
      await page.getByRole('button', { name: 'Remove names' }).click();
      await expect(count).toHaveCount(0);
      expect(await fits(page)).toBe(true);
    },
  });
  await expect(g.game.getByText('Turn 1 of 9 · Blue', { exact: true })).toBeVisible();
  await g.button(/^Movies/).click();
  await g.button('Start turn').click();
  await g.begin();
  await g.answer('Got it');
  await g.timeUp(90);
  await expect(g.button('Next: Orange')).toBeVisible();

  await g.regroup(async (d) => {
    await d.getByRole('button', { name: 'Add names' }).click();
    await d.getByLabel('Name of New player').nth(2).fill('Bo');
  });
  await expect(g.button('Next: Bo for Orange')).toBeVisible();
  await g.regroup((d) => d.getByRole('button', { name: 'Remove names' }).click());
  await expect(g.button('Next: Orange')).toBeVisible();

  await g.button('End game').click();
  await g.button('Tap again to end').click();
  await expect(page.getByText('Blue wins with 1 point')).toBeVisible();
  await page.goto('/play/charades');
  await expect(add).toBeVisible();
  await expect(page.getByLabel('Teams', { exact: true })).toHaveAttribute('data-value', '3');
  expect(g.errors).toEqual([]);
});

test('changes settings of an embedded game @phone', async ({ page }) => {
  await page.goto('/embed/above-your-eyes');
  await page.locator('.embed-foot').getByRole('button', { name: 'Settings' }).click();
  const d = page.getByRole('dialog', { name: 'Settings' });
  await pick(d.getByLabel('Round length'), '30');
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(d).toHaveCount(0);
  await page.locator('.embed-foot').getByRole('button', { name: 'Settings' }).click();
  await expect(d.getByLabel('Round length')).toHaveAttribute('data-value', '30');
});

test('changes settings on a phone held sideways @phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only handheld devices turn');
  await page.setViewportSize({ width: 844, height: 390 });
  const g = await openParty(page, 'above-your-eyes');
  await expect(page.locator('.play[data-sideways]')).toBeVisible();
  await g.regroup((d) => pick(d.getByLabel('Round length'), '30'), 'Settings');
  const d = await g.edit('Settings');
  await expect(d.getByLabel('Round length')).toHaveAttribute('data-value', '30');
});

test('keeps room for the title beside Players @phone', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
  const g = await openParty(page, 'where-it-lands');
  const bar = page.locator('.topbar');
  await expect(bar.getByRole('button', { name: 'Restart' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Players' })).toHaveCount(0);
  expect((await bar.locator('.topbar-title').boundingBox())!.width).toBeGreaterThan(120);
  await expect(await gameAction(page, 'Players')).toBeVisible();
  const cut = await page
    .locator('.folded .bar-btn')
    .evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth).length);
  expect(cut).toBe(0);
  if (isMobile) await closePanel(page);
  else await page.keyboard.press('Escape');
  const d = await g.edit();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await d.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(g.errors).toEqual([]);
});
