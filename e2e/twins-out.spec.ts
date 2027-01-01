import { readFileSync } from 'node:fs';
import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { hideAndShow } from './party';
import { signIn, unique } from './people';

const CLUES = new Map<string, string[]>();
for (const line of readFileSync('games/twins-out/prompts.txt', 'utf8').split('\n'))
  if (line && !line.startsWith('==')) {
    const [word, clues] = line.split('|');
    CLUES.set(word, clues.split(' '));
  }
const cluesFor = (w: string) => CLUES.get(w.toLowerCase())!;
const wordOn = async (g: FrameLocator) => (await g.locator('.g-word b').innerText()).toLowerCase();
const fits = async (g: FrameLocator) =>
  expect(
    await g.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);

async function enter(g: FrameLocator, label: string, text: string) {
  const box = g.getByRole('textbox', { name: label });
  await box.fill(text);
  await box.press('Enter');
}

test('plays Twins Out with bots @phone', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/play/twins-out?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const g = page.frameLocator('iframe');
  const clue = g.getByRole('textbox', { name: 'Your clue' });
  const guess = g.getByRole('textbox', { name: 'Your guess' });
  const next = g.getByRole('button', { name: 'Next round' });
  const over = g.getByRole('heading', { name: /You won together|Not this time/ });

  let wrote = 0;
  let guessed = 0;
  for (;;) {
    await expect(clue.or(guess).or(next).or(over).first()).toBeVisible({ timeout: 20_000 });
    if (await over.count()) break;
    if (await next.count()) {
      await fits(g);
      const was = await g.locator('.z-stat b').first().innerText();
      await next.click();
      await expect(g.locator('.z-stat b').first()).not.toHaveText(was);
    } else if (await clue.count()) {
      const word = await wordOn(g);
      if (!wrote) {
        await clue.fill('draft');
        await hideAndShow(g.locator('body'), g.locator('.g-word'), async () => {
          await expect(clue).toHaveValue('');
        });
        await expect(clue).toHaveValue('draft');
        await enter(g, 'Your clue', word);
        await expect(g.getByText('That clue is too close to the answer')).toBeVisible();
        await fits(g);
      }
      const used = await g.getByRole('list', { name: 'Clues' }).innerText();
      const pick = cluesFor(word)
        .slice()
        .reverse()
        .find((c) => !used.split(/\s+/).includes(c))!;
      await clue.fill(pick);
      await g.getByRole('button', { name: 'Send' }).click();
      await expect
        .poll(() =>
          g
            .locator('input')
            .evaluateAll((all) => all.map((x) => (x as HTMLInputElement).value).join('')),
        )
        .toBe('');
      wrote++;
    } else {
      await expect(
        g.getByRole('list', { name: 'Clues' }).getByRole('listitem').first(),
      ).toBeVisible();
      if (guessed++ % 2) {
        await g.getByRole('button', { name: 'Pass' }).click();
        await g.getByRole('button', { name: 'Sure?' }).click();
      } else await enter(g, 'Your guess', 'something');
      await expect(guess).toHaveCount(0);
    }
  }
  expect(wrote).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('plays Twins Out across three devices', async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const others = [await browser.newContext({ baseURL }), await browser.newContext({ baseURL })];
  try {
    const pages: Page[] = [page, ...(await Promise.all(others.map((c) => c.newPage())))];
    for (const [i, p] of pages.entries()) await signIn(p.request, unique(['ada', 'bo', 'cy'][i]));
    await page.goto('/play/twins-out?mode=online');
    await page.getByRole('button', { name: 'Open a table' }).click();
    const link = await page.getByLabel('Invite link').inputValue();
    const id = link.split('/').pop();
    for (const p of pages.slice(1)) {
      await p.goto(link);
      await p.getByRole('button', { name: 'Join table' }).click();
    }
    await page.getByRole('button', { name: /^Start with 3 players/ }).click();
    const games = pages.map((p) => p.frameLocator('iframe'));
    for (const g of games) await expect(g.locator('.g-word b')).toBeVisible();

    const look = async (i: number) =>
      (await (await pages[i].request.get(`/api/tables/${id}`)).json()).match;
    const first = await Promise.all(pages.map((_, i) => look(i)));
    const at = (seat: number) => first.findIndex((m) => m.observation.me === seat);
    const guesser = at(first[0].observation.state.guesser);
    const [a, b] = [0, 1, 2].filter((i) => i !== guesser);
    const word = await wordOn(games[a]);
    const [one, two, three] = cluesFor(word);
    expect(await wordOn(games[b])).toBe(word);
    expect(await wordOn(games[guesser])).toBe('?');

    // A draft survives another player's clue, which stays sealed.
    await games[b].getByRole('textbox', { name: 'Your clue' }).fill(one);
    await enter(games[a], 'Your clue', one);
    await expect(games[b].locator('[data-state="sealed"]')).toHaveCount(1);
    await expect(games[guesser].locator('[data-state="sealed"]')).toHaveCount(1);
    await expect(games[b].getByRole('textbox', { name: 'Your clue' })).toHaveValue(one);
    await games[b].getByRole('button', { name: 'Send' }).click();

    await expect(games[a].getByRole('heading', { name: 'Twins! Try again' })).toBeVisible();
    await expect(games[guesser].getByRole('heading', { name: /Twins!/ })).toBeVisible();
    await enter(games[a], 'Your clue', two);
    await enter(games[b], 'Your clue', three);
    const shown = games[guesser].getByRole('list', { name: 'Clues' });
    await expect(shown).toContainText(two);
    await expect(shown).toContainText(three);
    await expect(shown.getByRole('listitem')).toHaveCount(2);
    await enter(games[guesser], 'Your guess', word);
    for (const g of games) {
      await expect(g.getByRole('heading', { name: 'Correct!' })).toBeVisible();
      await expect(g.locator('[data-struck]')).toContainText(one);
      await g.getByRole('button', { name: 'Next round' }).click();
    }

    // Finish through the API, getting every word.
    await expect.poll(async () => (await look(0)).observation.state.rounds.length).toBe(1);
    let m = await look(0);
    while (!m.observation.result) {
      const seat = m.observation.turn[0];
      const i = at(seat);
      const o = (await look(i)).observation;
      let move: unknown;
      if (o.state.phase === 'guess') {
        const w = (await look((i + 1) % 3)).observation.state.word;
        move = ['guess', w];
      } else move = ['clue', cluesFor(o.state.word)[seat]];
      const r = await pages[i].request.post(`/api/matches/${m.id}/moves`, {
        data: { move, seq: o.seq },
      });
      expect((await r.json()).ok).toBe(true);
      m = await look(0);
    }
    for (const p of pages) await expect(p.getByText('Won together, 6 of 6 guessed')).toBeVisible();
    await expect(games[0].getByRole('heading', { name: 'You won together' })).toBeVisible();
    expect(m.observation.result.coop).toBe('won');
    await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
    const path = encodeURIComponent(`/t/${id}`);
    const preview = await (await page.request.get(`/api/preview?path=${path}`)).json();
    expect(preview.title).toBe('Won together · Twins Out');
  } finally {
    for (const c of others) await c.close();
  }
});
