import { expect, test } from '@playwright/test';
import { openParty } from './party';
import { cleanUp, maker, publish, unique } from './people';

const ANIMALS = 'Lion Tiger Zebra Giraffe Penguin Owl Camel Koala Otter Moose Llama Gecko'.split(
  ' ',
);
const FOODS = 'Pizza Taco Waffle Pretzel Mango Lemon Carrot Bagel Sushi Muffin Pickle Donut'.split(
  ' ',
);
const deck = (id: string, name: string, figure: string, words: string[]) =>
  [
    `== ${id}|${name}|Act it out|${figure}`,
    ...[1, 2, 3].flatMap((l) => [`--- ${l}`, ...words.slice((l - 1) * 4, l * 4)]),
  ].join('\n');
const BANK = `${deck('animals', 'Animals', 'cat', ANIMALS)}\n${deck('food', 'Food', 'fruit', FOODS)}\n`;

const flow = (name: string) => `
import bank from './prompts.txt';
import { defineGame, partyGame, PartyView, promptBank } from 'zolvery';
const b = promptBank(bank);
const party = partyGame({
  name: '${name}', description: 'Act it out.', bank: b, rounds: [1], seconds: [30, 60], startSeconds: 30, fewest: 5,
  group: { players: [2, 8], scoring: ['teams', 'players', 'together'] },
  options: { mode: { label: 'Prompts', options: [{ value: 'many', label: 'Many' }, { value: 'pick', label: 'Pick one' }] } },
  plan: (c) => (c.mode === 'pick' ? { levels: [1, 2, 3], steal: true } : {}),
  worth: (p, c) => ({ got: c.mode === 'pick' ? b.level(p) : 1 }),
});
export const game = defineGame(party.rules);
export default function View({ move }) {
  return <PartyView party={party} move={move} accent="clay" intro="Act while others guess." how="Act out each prompt without a word." />;
}`;

const pieces = (name: string) => `
import { useState } from 'react';
import { addPoints, BigText, Board, Countdown, defineGame, Handoff, PartyScores, partyResult, partyRoster, promptBank, regroup, Roster } from 'zolvery';
const bank = promptBank('Kayak|Canoe\\nTea|Coffee\\n');
export const game = defineGame({
  name: '${name}', description: 'Find the odd one out.',
  setup: ({ random, group }) => ({ roster: partyRoster(group), pair: bank.pair(bank.draw('mix', 1, random)[0], random), odd: 1, over: false }),
  group: { players: [3, 6], start: 3, change: (s, { group }) => regroup(s.roster, group) },
  moves: {
    accuse(s, i) { addPoints(s.roster, i, 1); s.over = true; },
  },
  end: (s) => (s.over ? partyResult(s.roster) : null),
  bot: () => ['accuse', 1],
});
export default function View({ state, move }) {
  const [all, setAll] = useState(false);
  const r = state.roster;
  return <Board accent="sea" fill={false}>
    <PartyScores roster={r} strip turn={0} />
    {!all && !state.over ? <Handoff names={r.names} onDone={() => setAll(true)}>
      {({ who }) => <BigText text={state.pair[who === state.odd ? 1 : 0]} most={64} />}
    </Handoff> : <>
      <Countdown seconds={30} />
      <Roster names={r.names} seat={(i) => ({ value: r.scores[i] })} onPick={(i) => move('accuse', i)} />
    </>}
  </Board>;
}`;

test.afterEach(({ page }) => cleanUp(page));

test('plays a party game of timed turns @phone', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': flow(unique('Party')), 'prompts.txt': BANK });
  await page.goto(`/play/${slug}`);
  await expect(page.getByText('In person · Team · 2–8 players')).toBeVisible();
  const g = await openParty(page, slug, {
    names: ['Sam'],
    more: async () => {
      await page.getByRole('button', { name: 'Move Sam to Orange' }).click();
      await expect(
        page.getByRole('list', { name: 'Orange' }).getByLabel('Name of Player 1'),
      ).toHaveValue('Sam');
      await page.getByRole('button', { name: 'Move Sam to Blue' }).click();
      await expect(
        page.getByRole('list', { name: 'Blue' }).getByLabel('Name of Player 1'),
      ).toHaveValue('Sam');
    },
  });
  await g.fits();
  await g.button(/^Animals/).click();
  await g.fits();
  await g.button('Start turn').click();
  await g.begin();
  await g.fits();
  const first = await g.answer('Got it');
  const second = await g.answer('Pass', 'pass');
  await g.timeUp(30);
  await expect(g.game.getByRole('heading', { name: '1 point' })).toBeVisible();
  await g.button(`${second}: Pass`).click();
  await expect(g.game.getByRole('heading', { name: '2 points' })).toBeVisible();
  await g.regroup(async (d) => {
    await d.getByRole('button', { name: 'Add player' }).click();
    await d.getByLabel('Name of New player').fill('Kim');
    await d.getByLabel('Name of Player 2').fill('Lee');
  });
  await g.button('Next: Lee for Orange').click();
  await g.button('Start turn').click();
  await g.begin();
  expect([first, second]).not.toContain(await g.word.textContent());
  await g.timeUp(30);
  await g.button('See final scores').click();
  await expect(page.getByText('Blue wins with 2 points')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('picks a prompt privately and allows a steal', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': flow(unique('Pick')), 'prompts.txt': BANK });
  const g = await openParty(page, slug, { pick: { Prompts: 'pick' } });
  await g.button(/^Food/).click();
  await g.button('Start turn').click();
  const held = await g.edit();
  await expect(held.getByText('Finish this turn first')).toBeVisible();
  await expect(held.getByRole('button', { name: 'Save' })).toBeDisabled();
  await held.getByRole('button', { name: 'Cancel' }).click();
  await expect(g.game.getByText('Pass to Player 1 for Blue')).toBeVisible();
  await expect(g.game.getByText(/Hard/)).toHaveCount(0);
  await g.peek();
  await g.button(/Hard · 3 points/).click();
  await g.begin();
  await expect(g.button('Pass')).toHaveCount(0);
  await page.clock.fastForward(31_000);
  await expect(g.game.getByText('Orange gets one guess.')).toBeVisible();
  await page.clock.fastForward(1000);
  await g.button('Stolen').click();
  await page.clock.fastForward(100);
  await page.clock.resume();
  await expect(g.game.getByRole('heading', { name: 'Orange stole it' })).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('hands secrets around the table @phone', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': pieces(unique('Secret')) });
  const g = await openParty(page, slug, { names: ['Sam'] });
  const secret = g.game.locator('.z-bigtext b');
  const seen: string[] = [];
  for (const [i, name] of ['Sam', 'Player 2', 'Player 3'].entries()) {
    await expect(g.game.getByText(`Pass to ${name}`)).toBeVisible();
    await expect(secret).toHaveCount(0);
    await g.peek();
    await g.fits();
    seen.push((await secret.textContent())!);
    await g.button(i < 2 ? 'Hide and pass' : 'Hide and continue').click();
  }
  expect(seen[0]).toBe(seen[2]);
  expect(seen[1]).not.toBe(seen[0]);
  await g.button('Start timer').click();
  await page.clock.fastForward(10_000);
  await expect(g.game.getByRole('timer')).toHaveText(/0:(20|19)/);
  await g.button('Pause').click();
  await g.button(/Sam/).click();
  await expect(page.getByText('Sam wins with 1 point')).toBeVisible();
  expect(g.errors).toEqual([]);
});
