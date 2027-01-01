import { expect, type Locator, type Page, test } from '@playwright/test';
import type { Json } from 'zolvery/runtime';
import { boardsServer } from './boards-server';
import { openPanel } from './people';

let s: Awaited<ReturnType<typeof boardsServer>>;
test.beforeAll(async () => {
  s = await boardsServer();
});
test.afterAll(() => s?.close());

const fixture = (name: string, board: string) =>
  s.custom(`
  import { Board, Button, defineGame } from 'zolvery';
  export const game = defineGame({
    name: '${name}',
    daily: {},
    setup: ({ dealt }) => ({ dealt, done: false }),
    moves: { enter(s) { s.done = true; } },
    end: (s) => (s.done ? { winners: [0], label: 'All done' } : null),
    boards: { today: { title: 'Favorites', period: 'day', ...${board} } },
  });
  export default function View({ state, move, myTurn }) {
    return <Board width={440}>
      {state.dealt.map((d, i) => <p key={i}>{d.entry.text}</p>)}
      {myTurn ? <Button primary onClick={() => move('enter')}>Enter</Button> : <p>Thanks</p>}
    </Board>;
  }`);

const scene = (x: number, more = {}): Json => ({
  width: 320,
  height: 320,
  accent: 'clay',
  label: `Shape ${x}`,
  shapes: [
    { rect: [40, 200, 240, 50, 12], fill: 'soft', line: 'ink' },
    { circle: [x, 140, 40], fill: 'accent', line: 'ink' },
  ],
  ...more,
});

const signIn = async (page: Page, name: string) =>
  page.context().addCookies([await s.cookie(name)]);
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const enter = async (page: Page, slug: string) => {
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  await page.frameLocator('iframe').getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByText('All done')).toBeVisible();
};

test('picks favorites, rests after five, and reads results @phone', async ({ page }) => {
  const slug = await fixture(
    'Critters',
    `{ prompt: () => ({ title: 'A windy cliff' }), entry: () => ({ title: 'Mine', scene: ${JSON.stringify(scene(100))} }),
       votes: { style: 'pick', ask: 'Which critter wins?' } }`,
  );
  const day = s.finished(slug, 'today');
  for (let i = 0; i < 16; i++) {
    await s.put(slug, 'today', `p${i}`, { title: `Critter ${i}`, scene: scene(80 + i * 10) });
    if (i < 7)
      await s.put(slug, 'today', `p${i}`, `Old critter ${i}`, { day, prompt: 'A quiet pond' });
  }
  for (let i = 0; i < 6; i++) await s.rate(slug, 'today', `j${i}`, () => 0, 4, day);

  await signIn(page, 'p0');
  await enter(page, slug);
  await expect(page.getByRole('link', { name: /of 7|picked yours|saw yours/ })).toBeVisible();
  const ballot = page.getByRole('region', { name: 'Which critter wins?' });
  for (let i = 1; i <= 3; i++) {
    await expect(ballot.getByRole('status')).toHaveText(`${i} of 3`);
    await expect(ballot.getByRole('img', { name: /Shape/ })).toHaveCount(2);
    await ballot.getByRole('button', { name: 'Pick entry 1' }).click();
  }
  await expect(page.getByText("You've judged 3.")).toBeVisible();
  await page.getByRole('button', { name: 'Keep picking' }).click();
  await expect(ballot.getByRole('status')).toHaveText('4 of 6');
  expect(await fits(page)).toBe(true);

  const panel = await openPanel(page);
  await expect(panel.getByText('A quiet pond')).toBeVisible();
  await panel.getByRole('link', { name: 'All results' }).click();
  const rows = page.getByRole('list', { name: 'Favorites' }).getByRole('listitem');
  await expect(rows).toHaveCount(7);
  await expect(rows.first()).toContainText(/^1.*Picked \d+ of \d+/);
  for (const rank of await rows.locator('.board-rank').allTextContents())
    expect(rank).toMatch(/^[1-3]?$/);
  await page.getByRole('button', { name: 'Earlier' }).click();
  await expect(page.getByText('No one entered then')).toBeVisible();
  await page.getByRole('button', { name: 'Later' }).click();
  await page.getByRole('button', { name: 'Vote', exact: true }).click();
  await expect(page.getByText('A windy cliff')).toBeVisible();
  await expect(page.getByText('Critter 0', { exact: true })).toBeVisible();
  expect(await fits(page)).toBe(true);
});

test('picks a moving scene by pressing its picture @phone', async ({ page, hasTouch }) => {
  const slug = await fixture(
    'Runners',
    `{ entry: () => 'Mine', votes: { style: 'pick', ask: 'Which runner wins?' } }`,
  );
  const run = scene(60, {
    time: 1,
    shapes: [{ path: [40, 160, 280, 160], line: 'ink', trace: [0, 1] }],
  });
  for (const name of ['mira', 'theo', 'ines', 'omar'])
    await s.put(slug, 'today', name, { scene: run });
  await signIn(page, 'ann');
  await enter(page, slug);
  const ballot = page.getByRole('region', { name: 'Which runner wins?' });
  await expect(ballot.getByRole('status')).toHaveText(/^1 of/);
  const press = async (target: Locator) => {
    await target.scrollIntoViewIfNeeded();
    const b = (await target.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await (hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  };

  // Playing the scene again picks nothing.
  const again = ballot.getByRole('button', { name: 'Play again' });
  await ballot.locator('.judge-batch').scrollIntoViewIfNeeded();
  await expect(again).toHaveCount(0);
  await expect(again).toHaveCount(2);
  await press(again.first());
  await expect(again).toHaveCount(1);
  await expect(again).toHaveCount(2);
  await expect(ballot.getByRole('status')).toHaveText(/^1 of/);

  await press(ballot.getByRole('img', { name: /Shape/ }).first());
  await expect(ballot.getByRole('status')).toHaveText(/^2 of/);
});

test('rates moving scenes with labels', async ({ page }) => {
  const slug = await fixture(
    'Runs',
    `{ entry: () => 'Mine', votes: { style: 'rate', labels: ['Meh', 'Neat', 'Brilliant'] } }`,
  );
  const run = scene(60, {
    time: 0.4,
    shapes: [{ circle: [60, 160, 20], fill: 'accent', move: [0, 0, 0, 0.4, 200, 0] }],
  });
  await s.put(slug, 'today', 'mira', { scene: run });
  await s.put(slug, 'today', 'theo', {
    lines: ['Under the lantern', 'I stir the gravy'],
    bold: ['lantern', 'gravy'],
  });
  await signIn(page, 'ann');
  await enter(page, slug);
  const ballot = page.getByRole('region', { name: 'How was this one?' });
  for (const i of [1, 2]) {
    await expect(ballot.getByRole('status')).toHaveText(`${i} of 3`);
    if (await ballot.getByText('gravy').count())
      await expect(ballot.locator('strong')).toHaveText(['lantern', 'gravy']);
    else {
      await ballot.getByRole('img', { name: /Shape/ }).scrollIntoViewIfNeeded();
      await ballot.getByRole('button', { name: 'Play again' }).click();
    }
    await ballot.getByRole('button', { name: 'Brilliant' }).click();
  }
  await expect(page.getByText("You've judged every entry so far.")).toBeVisible();
});

test('shows the split once answered @phone', async ({ page }) => {
  const slug = await fixture(
    'Torn',
    `{ entry: () => ({ choices: ['Fly', 'Swim'] }), votes: { style: 'split', minimum: 2 } }`,
  );
  await s.put(slug, 'today', 'mira', { choices: ['Tea forever', 'Coffee forever'] });
  await s.rate(slug, 'today', 'j1', () => 1);
  const day = s.finished(slug, 'today');
  await s.put(slug, 'today', 'mira', { choices: ['Cats', 'Dogs'] }, { day });
  for (const i of [0, 1]) await s.rate(slug, 'today', `j${i}`, () => i, 1, day);

  await signIn(page, 'ann');
  await enter(page, slug);
  const ballot = page.getByRole('region', { name: 'Which would you choose?' });
  await expect(ballot.getByText('%')).toHaveCount(0);
  await ballot.getByRole('button', { name: 'Tea forever' }).click();
  await expect(ballot.getByRole('button', { name: /Tea forever\s*50%/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(ballot.getByText('2 answers so far')).toBeVisible();
  expect(await fits(page)).toBe(true);
  await ballot.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('link', { name: 'See results' }).click();
  await expect(page.getByRole('list', { name: 'Favorites' })).toContainText(
    /Cats\s*50%\s*Dogs\s*50%/,
  );
});

test('deals entries into matches and lists what was played @phone', async ({ page }) => {
  const slug = await fixture(
    'Fibs',
    `{ entry: () => ({ text: 'My fib', reveal: 'Truth' }),
       examples: () => [{ entry: { text: 'House fib' }, secret: 'x' }],
       votes: { style: 'play', unit: 'fooled' },
       deal: { count: 2, secret: () => 'hidden', judge: (s) => s.dealt.map(() => 1) } }`,
  );
  await s.put(
    slug,
    'today',
    'mira',
    { text: 'A real fib', reveal: 'Secret truth' },
    { secret: 'y' },
  );
  const game = page.frameLocator('iframe');
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  await expect(game.getByText('House fib')).toBeVisible();
  await expect(game.getByText('A real fib')).toHaveCount(0);

  await signIn(page, 'ann');
  await enter(page, slug);
  await expect(game.getByText('A real fib')).toBeVisible();
  const after = page.getByRole('region', { name: "You're in" });
  await after.getByRole('button', { name: 'What you played (1)' }).click();
  await expect(after.getByRole('article')).toContainText('Fooled you');
  await expect(after).not.toContainText('Secret truth');
  await after.getByRole('button', { name: 'Options for entry 1' }).click();
  await expect(page.getByRole('button', { name: 'Report entry' })).toBeVisible();
});

test('speaks of the week in a weekly game and veils previews @phone', async ({ page }) => {
  const slug = await fixture(
    'Weekly',
    `{ period: 'week', entry: () => 'Mine', votes: { style: 'rate' } }`,
  );
  const day = s.finished(slug, 'today');
  await s.put(slug, 'today', 'mira', { text: 'The whole story', preview: 'A teaser' }, { day });
  await signIn(page, 'ann');
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  await expect(page.getByText('One attempt a week')).toBeVisible();
  await page.frameLocator('iframe').getByRole('button', { name: 'Enter' }).click();
  await expect(page.getByText('Done for this week')).toBeVisible();
  await page.goto(`${s.url}/boards/${slug}`);
  await expect(page.getByText('A teaser')).toBeVisible();
  await expect(page.getByText('The whole story')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reveal' }).click();
  await expect(page.getByText('The whole story')).toBeVisible();
});

test('fits a picture and its words in results @phone', async ({ page }) => {
  const slug = await fixture('Beasts', `{ entry: () => 'Mine', votes: { style: 'pick' } }`);
  const day = s.finished(slug, 'today');
  const beast = (i: number, text: string): Json => ({
    title: `Clasping Gripwhistle ${i}`,
    scene: scene(80 + i * 10),
    text,
    tags: ['Hold on', 'Toughen up'],
    caption: 'Habitat: A stormy harbor',
  });
  const note = 'It sticks fast to slick rock and shields its face from grit.';
  for (let i = 0; i < 6; i++)
    await s.put(
      slug,
      'today',
      `p${i}`,
      beast(i, i === 5 ? Array(10).fill('It sticks fast to slick rock.').join('\n') : note),
      { day },
    );
  for (let i = 0; i < 6; i++) await s.rate(slug, 'today', `j${i}`, () => 0, 6, day);

  const check = async (within: Page | Locator) => {
    const rows = within.locator('.board-row');
    await expect(rows.first().getByRole('img', { name: /Shape/ })).toBeVisible();
    for (const row of await rows.all()) {
      const parts = await row
        .locator('.entry-body > *')
        .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON()));
      expect(parts).toHaveLength(5);
      const [, picture] = parts;
      expect(Math.abs(picture.height - picture.width)).toBeLessThan(2);
      for (let i = 1; i < parts.length; i++)
        expect(parts[i].top).toBeGreaterThanOrEqual(parts[i - 1].bottom);
      const more = row.getByRole('button', { name: 'Show more' });
      if (await row.getByText('Clasping Gripwhistle 5').count()) {
        await more.click();
        await expect(row.getByRole('button', { name: 'Show less' })).toBeVisible();
      } else {
        await expect(more).toHaveCount(0);
        const body = (await row.locator('.entry-body').boundingBox())!;
        expect(parts[4].bottom).toBeLessThanOrEqual(body.y + body.height + 1);
      }
    }
  };

  await signIn(page, 'p5');
  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  const panel = await openPanel(page);
  await check(panel);
  await panel.getByRole('link', { name: 'All results' }).click();
  await expect(page.getByRole('button', { name: 'Earlier' })).toBeVisible();
  await check(page);
  expect(await fits(page)).toBe(true);
});

test('plays a scene once it scrolls into view', async ({ page }) => {
  const slug = await fixture('Rollers', `{ entry: () => 'Mine', votes: { style: 'rate' } }`);
  const day = s.finished(slug, 'today');
  const run = scene(60, {
    time: 2,
    shapes: [{ circle: [60, 160, 20], fill: 'accent', move: [0, 0, 0, 2, 200, 0] }],
  });
  for (let i = 0; i < 6; i++) await s.put(slug, 'today', `p${i}`, { scene: run }, { day });
  for (let i = 0; i < 3; i++) await s.rate(slug, 'today', `j${i}`, () => 2, 6, day);

  await signIn(page, 'ann');
  await page.goto(`${s.url}/boards/${slug}`);
  const last = page.locator('.board-row').last();
  const again = last.getByRole('button', { name: 'Play again' });
  // Out of view it rests on its last moment.
  await expect(again).toHaveCount(1);
  await expect(last).not.toBeInViewport();
  await last.scrollIntoViewIfNeeded();
  await expect(again).toHaveCount(0);
  await expect(again).toHaveCount(1);

  await page.goto(`${s.url}/play/${slug}?mode=daily`);
  const panel = await openPanel(page);
  const small = panel.getByRole('button', { name: 'Play again' }).first();
  await expect(small).toBeVisible();
  expect((await small.boundingBox())!.width).toBeLessThan(26);
  await small.click();
});
