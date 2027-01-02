import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { type Json, platformDay } from 'zolvery/runtime';
import { createRulesQueue } from '../apps/server/src/core/queue';
import { spawnWorker } from '../apps/server/src/core/worker';
import { boardsServer } from './boards-server';
import { agree, fits, openPanel } from './people';

async function open(page: Page, url = '/play/muddlebeast?mode=local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'warning' && /scene/i.test(m.text())) errors.push(m.text());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.getByRole('img', { name: 'Your creature' })).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    errors,
    parts: game.locator('.m-part'),
    meter: game.getByRole('img', { name: /points spent/ }),
    button: (name: string) => game.getByRole('button', { name, exact: true }),
  };
}

test('builds and names a Muddlebeast @phone', async ({ page }) => {
  const { game, errors, parts, meter, button } = await open(page);
  const before = await meter.getAttribute('aria-label');
  expect(before).toMatch(/\d of 8 points spent, \d left/);
  await expect(button('Undo')).toBeDisabled();

  const other = game.locator('.m-part[aria-pressed="false"]').first();
  const label = (await other.getAttribute('aria-label'))!;
  await other.click();
  await expect(game.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
  await expect(game.getByRole('status')).toContainText('It ');
  await button('Undo').click();
  await expect(game.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'false');
  await expect(meter).toHaveAttribute('aria-label', before!);

  await button('Extras').click();
  await expect(parts).toHaveCount(8);
  await parts.first().click();
  await expect(parts.first()).toHaveAttribute('aria-pressed', 'true');
  await parts.first().click();
  await expect(parts.first()).toHaveAttribute('aria-pressed', 'false');

  await button('Mix up').click();
  await button('Name it').click();
  const first = game.getByRole('group', { name: 'First word' }).getByRole('button').nth(1);
  const second = game.getByRole('group', { name: 'Second word' }).getByRole('button').nth(2);
  await first.click();
  await second.click();
  const name = `${await first.textContent()} ${await second.textContent()}`;
  await button('Back').click();
  await button('Name it').click();
  await button('Finish').click();

  await expect(game.locator('.m-card')).toContainText(name);
  await expect(page.getByText('Practice creature finished')).toBeVisible();
  await button('See examples').click();
  await expect(game.locator('.m-card')).toHaveCount(9);
  expect(errors).toEqual([]);
});

test('builds a Muddlebeast by keyboard', async ({ page }) => {
  const { game, errors, parts, button } = await open(page);
  await button('Legs').focus();
  await page.keyboard.press('Enter');
  await expect(button('Legs')).toHaveAttribute('aria-pressed', 'true');
  const label = (await parts.first().getAttribute('aria-label'))!;
  await parts.first().focus();
  await page.keyboard.press('Space');
  await expect(game.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
  await button('Name it').focus();
  await page.keyboard.press('Enter');
  await expect(
    game.getByRole('group', { name: 'First word' }).locator('[aria-pressed="true"]'),
  ).toBeFocused();
  await button('Finish').focus();
  await page.keyboard.press('Enter');
  await expect(game.locator('.m-card')).toBeVisible();
  expect(errors).toEqual([]);
});

test('keeps the buttons in place and in reach on a short phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const { game, button } = await open(page);
  const top = async (name = 'Name it') => Math.round((await button(name).boundingBox())!.y);
  // Wait for the layout to learn how tall the screen is.
  let first = -1;
  await expect
    .poll(
      async () => {
        const box = (await button('Name it').boundingBox())!;
        const settled = first === Math.round(box.y) && box.y + box.height <= 640;
        first = Math.round(box.y);
        return settled;
      },
      { intervals: [400] },
    )
    .toBe(true);
  for (const tab of ['Legs', 'Extras', 'Eyes']) {
    await button(tab).click();
    await game.locator('.m-part').last().click();
    expect(await top()).toBe(first);
  }
  await button('Mix up').click();
  await button('Name it').click();
  await expect(button('Finish')).toBeVisible();
  expect(await top('Finish')).toBe(first);
});

type Card = { title: string; scene: { label: string } };
interface Made {
  habitat: string;
  problem: string;
  prompt: Json;
  /** Creatures of other players, each with a name of its own. */
  others: { beast: Json; card: Card }[];
}

/** Has the game's own rules build creatures for a day. */
async function creatures(day: string, count: number): Promise<Made> {
  const built: { slug: string; version: string }[] = JSON.parse(
    readFileSync('dist/games/index.json', 'utf8'),
  );
  const { version } = built.find((g) => g.slug === 'muddlebeast')!;
  const queue = createRulesQueue(() =>
    spawnWorker(pathToFileURL(resolve('dist/worker.mjs')), resolve('dist/quickjs.wasm')),
  );
  try {
    const rules = queue.rules(readFileSync(`dist/games/${version}/rules.js`, 'utf8'));
    const out = { others: [] } as unknown as Made;
    for (let i = 0; i < count; i++) {
      const match = await rules.call('start', {
        seed: '1'.repeat(64),
        day,
        daily: true,
        seats: [{ name: 'Other', bot: null }],
      });
      const d = match.content as {
        habitat: string;
        problem: string;
        first: string[];
        second: string[];
        examples: object[];
      };
      // Examples pair words at the same index, so shift one to keep names apart.
      const beast = {
        ...d.examples[i % 4],
        name: `${d.first[i]} ${d.second[(i + 1) % d.second.length]}`,
      } as Json;
      const step = await rules.call('move', { match, seat: 0, move: ['submit', beast] });
      if (!step.ok) throw new Error(step.reason);
      const [e] = await rules.call('entries', { match: step.match });
      if (e.kind !== 'votes') throw new Error('No entry');
      Object.assign(out, { habitat: d.habitat, problem: d.problem, prompt: e.prompt });
      out.others.push({ beast, card: e.entry as unknown as Card });
    }
    return out;
  } finally {
    queue.close();
  }
}

/** A drawn creature, large enough to see. */
async function drawn(scene: Locator) {
  await expect(scene).toBeVisible();
  expect(await scene.locator('path, circle, ellipse, rect').count()).toBeGreaterThan(5);
  expect((await scene.boundingBox())!.width).toBeGreaterThan(100);
}

async function release(page: Page, url: string) {
  const t = await open(page, url);
  await t.button('Mix up').click();
  await t.button('Name it').click();
  const name = (await t.game.locator('.m-called').textContent())!;
  await t.button('Release it').click();
  await expect(t.game.locator('.m-card')).toContainText(name);
  return { ...t, name };
}

test.describe('daily', () => {
  let s: Awaited<ReturnType<typeof boardsServer>>;
  test.beforeAll(async () => {
    s = await boardsServer();
  });
  test.afterAll(() => s?.close());

  test('releases a creature, picks favorites, and reads results @phone', async ({ page }) => {
    const slug = await s.real('muddlebeast');
    const today = await creatures(platformDay(), 2);
    const day = s.finished(slug, 'today');
    const past = await creatures(day, 6);
    for (const [i, o] of today.others.entries())
      await s.moves(slug, `p${i}`, [['submit', o.beast]]);
    for (const [i, o] of past.others.entries())
      await s.put(slug, 'today', i ? `p${i}` : 'ann', o.card as unknown as Json, {
        day,
        prompt: past.prompt,
      });
    for (let i = 0; i < 6; i++) await s.rate(slug, 'today', `j${i}`, () => 0, 6, day);

    await page.context().addCookies([await s.cookie('ann')]);
    const { game, errors } = await release(page, `${s.url}/play/${slug}?mode=daily`);
    await expect(game.getByRole('heading', { name: today.habitat })).toBeVisible();
    await expect(game.getByText(today.problem)).toBeVisible();
    await drawn(game.locator('.m-card svg.z-scene'));
    expect((await game.locator('.muddle').boundingBox())!.height).toBeLessThan(360);

    const ballot = page.getByRole('region', { name: 'Which creature do you like best?' });
    await expect(ballot.getByRole('status')).toHaveText(/^1 of /);
    for (const { card } of today.others) {
      await expect(ballot.getByText(card.title, { exact: true })).toBeVisible();
      await drawn(ballot.getByRole('img', { name: card.scene.label, exact: true }));
    }
    await expect(ballot.getByText('Example', { exact: true })).toHaveCount(0);
    expect(await fits(page)).toBe(true);
    await ballot.getByRole('button', { name: 'Pick entry 1' }).click();
    await expect(ballot.getByRole('status')).toHaveText(/^2 of /);
    await expect(ballot.getByText(today.others[0].card.title, { exact: true })).toHaveCount(0);
    await expect(ballot.getByRole('article')).toHaveCount(2);
    await expect(ballot.getByText('Example', { exact: true })).toHaveCount(0);
    await drawn(ballot.locator('svg.z-scene').first());

    const panel = await openPanel(page);
    await expect(panel.getByText(past.habitat, { exact: true })).toBeVisible();
    await panel.getByRole('link', { name: 'All results' }).click();
    const rows = page.getByRole('list', { name: "Today's creatures" }).getByRole('listitem');
    const ranked = rows.filter({ has: page.locator('svg.z-scene') });
    await expect(ranked).toHaveCount(6);
    await expect(ranked.first()).toContainText(/^1.*Picked \d+ of \d+/);
    await drawn(ranked.first().locator('svg.z-scene'));
    await expect(page.getByText(past.problem)).toBeVisible();
    expect(await fits(page)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('gives a lone player three full ballots', async ({ page }) => {
    const slug = await s.real('muddlebeast');
    await page.context().addCookies([await s.cookie('ann')]);
    const { errors } = await release(page, `${s.url}/play/${slug}?mode=daily`);
    const ballot = page.getByRole('region', { name: 'Which creature do you like best?' });
    for (let i = 1; i <= 3; i++) {
      await expect(ballot.getByRole('status')).toHaveText(`${i} of 3`);
      await expect(ballot.getByRole('article')).toHaveCount(2);
      await expect(ballot).not.toContainText(/example/i);
      await ballot.getByRole('button', { name: 'Pick entry 1' }).click();
    }
    await expect(page.getByText("You've judged 3.")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("carries a visitor's creature into a new account", async ({ page }) => {
    const slug = await s.real('muddlebeast');
    const { game, errors, name } = await release(page, `${s.url}/play/${slug}?mode=daily`);
    const offer = page.getByRole('link', { name: 'Create a free account' });
    await expect(offer).toBeVisible();
    await page.reload();
    await expect(game.locator('.m-card')).toContainText(name);
    await offer.click();
    await page.getByLabel('Test account').fill('gus');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('Display name').fill('gus');
    await agree(page);
    await page.getByRole('button', { name: 'Continue' }).click();
    const ballot = page.getByRole('region', { name: 'Which creature do you like best?' });
    await expect(ballot.getByText('Your entry')).toBeVisible();
    await expect(game.locator('.m-card')).toContainText(name);
    await drawn(ballot.locator('svg.z-scene').first());
    expect(errors).toEqual([]);
  });
});
