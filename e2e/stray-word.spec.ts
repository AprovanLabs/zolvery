import { expect, type Page, test } from '@playwright/test';
import { openParty } from './party';

/** Walks the handoff and returns each player's word and who strays. */
async function look(g: Awaited<ReturnType<typeof openParty>>, names: string[]) {
  const secret = g.game.locator('.z-handoff .z-bigtext b');
  const words: string[] = [];
  const strays: number[] = [];
  for (const [i, name] of names.entries()) {
    await expect(g.game.getByText(`Pass to ${name}`, { exact: true })).toBeVisible();
    await expect(secret).toHaveCount(0);
    await g.peek();
    await g.fits();
    words.push((await secret.textContent())!);
    if (i === 0) {
      await g.hideAndShow(secret);
      await expect(secret).toHaveText(words[0]);
    }
    if (await g.game.getByText(/^You are (the|a) Stray$/).count()) strays.push(i);
    await g.button(i < names.length - 1 ? 'Hide and pass' : 'Hide and continue').click();
  }
  return { words, strays };
}

const suspect = (g: Awaited<ReturnType<typeof openParty>>, i: number) =>
  g.game.getByRole('list', { name: 'Suspects' }).getByRole('button').nth(i);

const heading = (page: Page, name: string | RegExp) =>
  page.frameLocator('iframe').getByRole('heading', { name });

test('plays two rounds of Stray Word @phone', async ({ page }) => {
  const g = await openParty(page, 'stray-word');
  const names = ['Ada', 'Bo', 'Cy', 'Di'];
  await g.button('Fewer players').click();
  for (const [i, n] of names.entries()) await g.game.getByLabel(`Name of Player ${i + 1}`).fill(n);
  await g.button('1 min').click();
  await g.fits();
  await g.button('Deal words').click();

  const one = await look(g, names);
  expect(one.strays).toHaveLength(1);
  const stray = one.strays[0];
  const other = (stray + 1) % 4;
  expect(new Set(one.words).size).toBe(2);

  const turn = heading(page, /your clue/);
  await expect(turn).toBeVisible();
  const opener = (await turn.textContent())!;
  expect(opener).not.toContain(names[stray]);
  await expect(g.game.getByText(one.words[0], { exact: true })).toHaveCount(0);
  await g.fits();
  for (let i = 0; i < 4; i++) await g.button('Next clue').click();
  await expect(g.game.getByText(/Second time around/)).toBeVisible();
  await expect(turn).toHaveText(opener);
  for (let i = 0; i < 3; i++) await g.button('Next clue').click();
  await g.button('Talk it over').click();

  await expect(heading(page, 'Who is the Stray?')).toBeVisible();
  await expect(g.button('Pick a suspect')).toBeDisabled();
  await page.clock.fastForward(61_000);
  await expect(g.game.getByRole('timer')).toHaveText("Time's up");
  await suspect(g, stray).click();
  await g.fits();
  await g.button(`Accuse ${names[stray]}`).click();
  await expect(heading(page, 'The group wins')).toBeVisible();
  await expect(g.game.getByText(one.words[other], { exact: true })).toBeVisible();
  await expect(g.game.getByText(one.words[stray], { exact: true })).toBeVisible();
  await g.fits();

  await g.button('Next round').click();
  const two = await look(g, names);
  expect(one.words).not.toContain(two.words[0]);
  const was = (await turn.textContent())!;
  await g.button('Next clue').click();
  await expect(turn).not.toHaveText(was);
  await g.button('Back').click();
  await expect(turn).toHaveText(was);
  await g.button('Skip to the vote').click();
  const escaped = two.strays[0];
  await suspect(g, (escaped + 1) % 4).click();
  await g.button(/^Accuse/).click();
  await expect(heading(page, 'The Stray wins')).toBeVisible();

  await g.button('End game').click();
  await g.button('Tap again to end').click();
  await expect(page.getByText(new RegExp(`${names[escaped]} wins with [34] points`))).toBeVisible();
  await expect(g.game.getByText('Escaped')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('plays Stray Word with two Strays and a theme', async ({ page }) => {
  const g = await openParty(page, 'stray-word');
  await expect(g.game.getByRole('group', { name: 'Strays' })).toHaveCount(0);
  for (let i = 0; i < 3; i++) await g.button('More players').click();
  await g.game.getByRole('group', { name: 'Strays' }).getByRole('button', { name: '2' }).click();
  await g.button('Hard').click();
  await g.button('All themes').click();
  await g.button(/^Animals/).click();
  await expect(g.button('Animals')).toBeVisible();
  await g.button('Deal words').click();

  const names = Array.from({ length: 8 }, (_, i) => `Player ${i + 1}`);
  const { strays } = await look(g, names);
  expect(strays).toHaveLength(2);
  const turn = heading(page, /your clue/);
  for (let i = 0; i < 16; i++) {
    const was = (await turn.textContent())!;
    await page.keyboard.press('ArrowRight');
    await expect(g.game.getByText(was)).toHaveCount(0);
  }
  await expect(heading(page, 'Who is a Stray?')).toBeVisible();
  await suspect(g, strays[1]).click();
  await g.button(/^Accuse/).click();
  await expect(g.game.getByText('Round 1 · Animals')).toBeVisible();
  await g.button('End game').click();
  await g.button('Tap again to end').click();
  await expect(page.getByText(`The group caught ${names[strays[1]]}`)).toBeVisible();
  expect(g.errors).toEqual([]);
});
