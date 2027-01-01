import { afterEach, beforeEach, expect, it } from 'vitest';
import { coopResult, defineGame } from 'zolvery/guest';
import type { Table, TableBrief } from 'zolvery/platform';
import { MATCHES } from '../matches/service';
import { arena } from '../matches/testing';
import moderation from '../moderation';
import { type News, wordsFor } from '../notifications/alerts';
import { summarize, wording } from '../previews/summary';
import tables from '.';
import { atTable, rally } from './testing';
import { lineup, outcome } from './words';

const crew = defineGame({
  ...rally,
  name: 'Crew',
  coop: true,
  end: (s: { n: number[] }) =>
    s.n[0] >= 1 ? coopResult(2, true, 'Made it home') : s.n[0] ? coopResult(2, false) : null,
  boards: { wins: { title: 'Wins', score: (_: unknown, f: { won: boolean }) => +f.won } },
} as any);

let a: Awaited<ReturnType<typeof arena>>;
let t: ReturnType<typeof atTable>;
beforeEach(async () => {
  a = await arena({ crew }, ['ann', 'bob'], [tables, moderation]);
  t = atTable(a);
});
afterEach(() => a.close());

const brief = async (x: Table): Promise<TableBrief> =>
  (await a.as(null)(`/tables/${x.id}/brief`)).body;
const told = async (x: Table, kind: News['kind']) => {
  const b = await brief(x);
  return wordsFor({ kind, table: x.id, to: a.ids.bob, by: a.ids.ann, match: x.match!.id }, b);
};
const wins = async (who: string) => (await a.app.services.get(MATCHES).history(a.ids[who])).won;

it('credits every teammate with a shared win', async () => {
  const x = await t.started({ game: 'crew', casual: false });
  expect(lineup((await brief(x)).match!)).toBe('Ann and Bob');
  expect(wording(summarize(await brief(x))).description).toBe('Ann and Bob');
  await t.move('ann', x);
  expect([await wins('ann'), await wins('bob')]).toEqual([1, 1]);

  const b = await brief(x);
  expect(b.match).toMatchObject({ coop: true, outcome: 'won', winners: [0, 1] });
  expect(outcome(b.match!)).toBe('Won together');
  expect(await told(x, 'over')).toEqual({
    title: 'You won Crew together',
    body: 'Ann and Bob · Game over',
  });
  const s = summarize(b, null, 'Made it home');
  expect(s.players.every((p) => p.won)).toBe(true);
  expect(wording(s)).toEqual({
    title: 'Won together · Crew',
    description: 'Ann and Bob · Made it home',
  });
  expect(wording(summarize(b, { scores: [1, 0] })).description).toBe('Ann 1 · Bob 0');

  await t.act('ann', x, 'rematch', { ready: true });
  expect((await told(x, 'rematch'))?.title).toBe('Ann wants to play again');
});

it('reports a shared loss and a forfeit without winners', async () => {
  const x = await t.started({ game: 'crew', casual: false });
  await t.move('ann', x, 'again');
  expect((await told(x, 'over'))?.title).toBe('You lost Crew together');
  expect(wording(summarize(await brief(x))).title).toBe('Lost together · Crew');

  const y = await t.started({ game: 'crew', casual: false });
  await t.act('ann', y, 'forfeit', { match: y.match!.id });
  expect((await t.see('bob', y)).match!.observation.result).toEqual({
    winners: [],
    coop: 'lost',
    forfeit: 0,
  });
  expect(await wins('bob')).toBe(0);
  expect(await told(y, 'over')).toEqual({
    title: 'Crew ended early',
    body: 'Ann and Bob · Ann forfeited',
  });
  expect(wording(summarize(await brief(y))).title).toBe('Game ended early · Crew');
});
