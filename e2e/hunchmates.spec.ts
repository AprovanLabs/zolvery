import { readFileSync } from 'node:fs';
import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { choose, seatTwo, startGame } from './people';

const LEAD = new Map<string, string>();
for (const line of readFileSync('games/hunchmates/prompts.txt', 'utf8').split('\n'))
  if (line.startsWith('Where')) {
    const [text, kinds] = line.split('|');
    LEAD.set(text, kinds.split(' ')[0]);
  }

const mapOf = (g: FrameLocator) => g.locator('.z-map > svg');
const pinsOf = (g: FrameLocator) => g.locator('.h-pin');
const questionOf = async (g: FrameLocator) => (await g.locator('.z-heading h2').textContent())!;
const fits = async (g: FrameLocator) =>
  expect(
    await g.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);

async function tap(g: FrameLocator, x: number, y: number) {
  const box = (await mapOf(g).boundingBox())!;
  await mapOf(g).click({ position: { x: (x / 600) * box.width, y: (y / 600) * box.height } });
}

async function tapLead(g: FrameLocator) {
  const kind = LEAD.get(await questionOf(g));
  const at = await g.locator(`[data-place="${kind}"]`).getAttribute('transform');
  const [x, y] = at!.match(/[\d.]+/g)!.map(Number);
  await tap(g, x, y);
}

async function begin(page: Page, ...choices: [string, string][]) {
  await page.goto('/play/hunchmates');
  for (const [label, value] of choices) await choose(page, label, value);
  await startGame(page);
  return page.frameLocator('iframe');
}

test('plays Hunchmates with computer teammates @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const g = await begin(page, ['Players', '4'], ['Rounds', '5']);
  const lock = g.getByRole('button', { name: 'Lock in' });
  const next = g.getByRole('button', { name: 'Next round' });
  const round = g.locator('.z-stat b').first();
  await expect(lock).toBeDisabled();
  await fits(g);
  const topOf = () => mapOf(g).evaluate((el) => el.getBoundingClientRect().top);
  const top = await topOf();

  let first = '';
  let total = 0;
  for (let i = 1; i <= 5; i++) {
    await expect(round).toHaveText(`${i}/5`);
    await expect(pinsOf(g)).toHaveCount(0);
    if (i === 1) first = await questionOf(g);
    await tapLead(g);
    await expect(pinsOf(g)).toHaveCount(1);
    await lock.click();
    await expect(pinsOf(g)).toHaveCount(4, { timeout: 20_000 });
    const status = g.getByRole('status');
    await expect(status).toContainText(/\+\d+ point/);
    total += Number(/\+(\d+)/.exec((await status.textContent())!)![1]);
    await expect(g.locator('.z-stat b').nth(1)).toHaveText(String(total));
    if (i < 5) {
      expect(Math.abs((await topOf()) - top)).toBeLessThan(2);
      await next.click();
    }
  }
  // Computer teammates may fall short, so expect the outcome the points earned.
  await expect(page.locator('.play-result strong')).toHaveText(
    total >= 30 ? `Won together with ${total} points` : `${total} of 30 points needed`,
  );
  await fits(g);
  await g.getByRole('button', { name: /^Round 1,/ }).click();
  await expect(g.locator('.z-heading h2')).toHaveText(first);
  await expect(round).toHaveText('1/5');
  expect(errors).toEqual([]);
});

test('passes one device between two players @phone', async ({ page }) => {
  const g = await begin(page, ['Players', '2'], ['Teammate', 'person'], ['Rounds', '5']);
  const ready = g.getByRole('button', { name: "I'm ready" });
  const lock = g.getByRole('button', { name: 'Lock in' });
  await expect(g.getByRole('status')).toContainText('Pass to');
  const before = await g.getByRole('status').textContent();
  await tap(g, 200, 200);
  await expect(pinsOf(g)).toHaveCount(0);
  await ready.click();
  await tap(g, 200, 200);
  await lock.click();

  await expect(ready).toBeVisible();
  await expect(g.getByRole('status')).not.toHaveText(before!);
  await expect(pinsOf(g)).toHaveCount(0);
  await ready.click();
  await expect(lock).toBeDisabled();
  await tap(g, 210, 205);
  await lock.click();
  await expect(pinsOf(g)).toHaveCount(2);
  await expect(g.getByRole('status')).toContainText('Same hunch! +10 points');
  await fits(g);

  for (let i = 2; i <= 5; i++) {
    await g.getByRole('button', { name: 'Next round' }).click();
    for (const x of [300, 310]) {
      await ready.click();
      await tap(g, x, 300);
      await lock.click();
    }
    await expect(pinsOf(g)).toHaveCount(2);
  }
  await expect(page.locator('.play-result strong')).toHaveText('Won together with 50 points');
});

test('pins with the keyboard', async ({ page }) => {
  const g = await begin(page, ['Players', '2']);
  await mapOf(g).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(g.locator('.h-pin').locator('..')).toHaveAttribute(
    'transform',
    'translate(316 300) rotate(0)',
  );
  await page.keyboard.press('Enter');
  await expect(g.getByRole('button', { name: 'Next round' })).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press('Enter');
  await expect(g.locator('.z-stat b').first()).toHaveText('2/8');
});

test('keeps pins secret across two devices', async ({ page, browser, baseURL }) => {
  const t = await seatTwo(page, browser, baseURL!, 'hunchmates', false, true);
  try {
    await tap(t.away, 300, 300);
    await tap(t.host, 310, 300);
    await t.host.getByRole('button', { name: 'Lock in' }).click();
    await expect(t.host.getByRole('status')).toContainText('Waiting for 1 more');
    await expect(pinsOf(t.away)).toHaveCount(1);
    await t.away.getByRole('button', { name: 'Lock in' }).click();
    for (const g of [t.host, t.away]) {
      await expect(pinsOf(g)).toHaveCount(2);
      await expect(g.locator('.h-pin[data-own]')).toHaveCount(1);
      await expect(g.getByRole('status')).toContainText('+10 points');
    }
  } finally {
    await t.close();
  }
});
