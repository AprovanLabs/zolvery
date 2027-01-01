import { expect, type Page, test } from '@playwright/test';
import { openParty, type PartyChoices } from './party';
import { pick } from './people';

async function open(page: Page, choices: PartyChoices) {
  const g = await openParty(page, 'watch-me-draw', choices);
  const pad = g.game.getByRole('application', { name: /Drawing pad/ });
  const ink = pad.locator('path:not(:last-of-type)');
  const draw = async (y = 0.5) => {
    const b = (await pad.boundingBox())!;
    await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * y);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * (y - 0.2), { steps: 5 });
    await page.mouse.move(b.x + b.width * 0.8, b.y + b.height * y, { steps: 5 });
    await page.mouse.up();
  };
  const settle = async () => {
    await page.clock.fastForward(1400);
    await page.clock.resume();
    await expect(g.game.locator('.z-recap')).toBeVisible();
  };
  // Prompts can hold the same words as the buttons.
  const button = (name: string | RegExp) => g.game.getByRole('button', { name, exact: true });
  return { ...g, button, pad, ink, draw, settle };
}

test('teams pick a prompt, draw, steal, and see their drawings @phone', async ({ page }) => {
  const g = await open(page, { pick: { 'Turns each': '2' } });
  await g.fits();
  await g.button(/^Animals/).click();
  await g.fits();
  await g.button('Start turn').click();
  await expect(g.game.getByText('Pass to Player 1 for Blue')).toBeVisible();
  await expect(g.game.getByText('Hard · 3 points')).toHaveCount(0);
  await g.peek();
  await g.fits();
  await g.hideAndShow(g.button(/Hard · 3 points/));
  await g.button(/Hard · 3 points/).click();
  await g.begin();
  await g.fits();
  await expect(g.game.locator('.w-what')).toHaveText('Hard · 3 points');
  await expect(g.button('Got it')).toBeInViewport();

  await g.button('Peek').click();
  const prompt = (await g.game.locator('.w-what b').textContent())!;
  await g.button('Hide').click();
  await expect(g.game.getByText(prompt, { exact: true })).toHaveCount(0);

  await g.draw();
  await g.draw(0.8);
  await expect(g.ink).toHaveCount(2);
  await g.button('Undo').click();
  await expect(g.ink).toHaveCount(1);
  // Keys on the pad draw and leave the turn open.
  await g.pad.focus();
  for (const k of ['Space', 'ArrowRight', 'ArrowDown', 'Space']) await page.keyboard.press(k);
  await expect(g.ink).toHaveCount(2);
  await g.button('Got it').click();
  await g.settle();
  await expect(g.game.getByRole('heading', { name: '3 points' })).toBeVisible();
  await expect(g.game.getByRole('img', { name: `Drawing of ${prompt}` })).toBeVisible();

  await g.button('Next: Player 2 for Orange').click();
  await g.regroup((d) => pick(d.getByLabel('Pen'), 'line'));
  await g.button('Start turn').click();
  await g.peek();
  await g.button(/Easy · 1 point/).click();
  await g.begin();
  await expect(g.ink).toHaveCount(0);
  await g.draw();
  await g.draw(0.8);
  await expect(g.ink).toHaveCount(1);
  await page.clock.fastForward(61_000);
  await expect(g.game.getByText('Blue gets one guess.')).toBeVisible();
  await expect(g.ink).toHaveCount(1);
  await expect(g.button('Undo')).toBeDisabled();
  await page.clock.fastForward(1000);
  await g.button('Stolen').click();
  await g.settle();
  await expect(g.game.getByRole('heading', { name: 'Blue stole it' })).toBeVisible();

  await g.button('End game').click();
  await g.button('Tap again to end').click();
  const gallery = g.game.getByRole('region', { name: 'Drawings' });
  await expect(gallery.getByRole('button')).toHaveCount(2);
  await gallery.getByRole('button').first().click();
  await expect(gallery.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
  await g.fits();
  await expect(page.getByText('Blue wins with 4 points')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('a turn of many drawings clears the page after each @phone', async ({ page }) => {
  const g = await open(page, { pick: { Scoring: 'together', 'Each turn': 'many' } });
  await g.button(/Mix of everything/).click();
  await g.button('Start turn').click();
  await g.peek();
  const first = (await g.game.locator('.z-bigtext b').textContent())!;
  await g.button('Ready, start').click();
  await g.begin();
  await g.draw();
  await g.button('Got it').click();
  await expect(g.game.locator('.w-what')).toHaveText(`Guessed: ${first}`);
  await expect(g.ink).toHaveCount(0);
  await g.button('Show prompt').click();
  const second = (await g.game.locator('.w-cover b').textContent())!;
  await g.hideAndShow(g.game.locator('.w-cover b'));
  await g.button('Hide and draw').click();
  await expect(g.game.getByText(second, { exact: true })).toHaveCount(0);
  await g.draw();
  await page.clock.fastForward(400);
  await g.button('Skip').click();
  await expect(g.game.locator('.w-what')).toHaveText(`Skipped: ${second}`);
  await g.timeUp(60);
  await expect(g.game.getByRole('heading', { name: '1 point' })).toBeVisible();
  await expect(g.game.getByRole('region', { name: 'Drawings' }).getByRole('button')).toHaveCount(2);
  expect(g.errors).toEqual([]);
});
