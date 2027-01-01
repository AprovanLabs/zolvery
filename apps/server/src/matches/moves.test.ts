import type { IncomingMessage } from 'node:http';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type Actor, GUEST } from 'zolvery/platform';
import { PLAYERS } from '../core/app';
import { MOVES, type Moves } from './caller';
import { MATCHES, type Matches } from './service';
import { arena } from './testing';

/** Both seats move at once until each has moved three times. */
const both = defineGame({
  name: 'Both',
  seats: 2,
  setup: () => ({ n: [0, 0] }),
  turn: (s) => [0, 1].filter((i) => s.n[i] < 3),
  moves: {
    go(s, _, { seat }) {
      s.n[seat]++;
    },
  },
  end: (s) => (s.n.every((n) => n >= 3) ? { winners: [] } : null),
});

let a: Awaited<ReturnType<typeof arena>>;
let matches: Matches;
let moves: Moves;
let ann: Actor;
let bob: Actor;
const req = { headers: {}, socket: {} } as IncomingMessage;
const actor = async (who: string) => (await a.app.services.get(PLAYERS).get(a.ids[who]))!;
beforeEach(async () => {
  a = await arena({ both }, ['ann', 'bob', 'cy']);
  matches = a.app.services.get(MATCHES);
  moves = a.app.services.get(MOVES);
  [ann, bob] = [await actor('ann'), await actor('bob')];
});
afterEach(() => a.close());

const game = async () => (await a.app.catalog.get('both'))!;
const start = async (direct = false) =>
  matches.create({
    game: await game(),
    seats: [ann, bob].map((p) => ({ player: p.id, name: p.name })),
    casual: true,
    direct,
  });

it('plays only at the seq shown', async () => {
  const { id } = await start();
  expect((await moves.play(ann, req, id, ['go'], 0)).ok).toBe(true);
  const late = await moves.play(bob, req, id, ['go'], 0);
  expect(late).toMatchObject({ ok: false, stale: true, record: { match: { seq: 1 } } });
  expect(await moves.play(bob, req, id, ['go'], 5)).toMatchObject({ ok: false, stale: true });
  // The route still takes the same late move.
  const r = await a.as('bob')(`/matches/${id}/moves`, { move: ['go'], seq: 0 });
  expect(r.body.ok).toBe(true);
  expect(r.body.stale).toBeUndefined();
});

it('takes a repeated move once', async () => {
  const { id } = await start();
  const [one, two] = await Promise.all([1, 2].map(() => moves.play(ann, req, id, ['go'], 0)));
  expect([one.ok, two.ok]).toEqual([true, true]);
  await moves.play(bob, req, id, ['go'], 1);
  const again = await moves.play(ann, req, id, ['go'], 0);
  expect(again).toMatchObject({ ok: true, record: { match: { seq: 2 } } });
});

it('answers stale once the match has ended, and refuses direct matches', async () => {
  const { id } = await start();
  const refused = await moves.play(ann, req, id, ['nope'], 0);
  expect(refused.ok).toBe(false);
  expect(refused.stale).toBeUndefined();
  await matches.close(id);
  expect(await moves.play(ann, req, id, ['go'], 0)).toMatchObject({ ok: false, stale: true });
  const other = await start();
  await matches.forfeit(other.id, a.ids.bob);
  expect(await moves.play(ann, req, other.id, ['go'], 0)).toMatchObject({ stale: true });
  const direct = await start(true);
  expect((await moves.play(ann, req, direct.id, ['go'], 0)).ok).toBe(false);
});

it('checks and limits moves as the route does', async () => {
  const r = await start();
  const g = await game();
  const cy = await actor('cy');
  const due = { ...ann, terms: {} as Actor['terms'] };
  expect(moves.allowed(ann, r, g)).toBe(true);
  for (const who of [cy, due, GUEST]) expect(moves.allowed(who, r, g)).toBe(false);
  await expect(moves.play(GUEST, req, r.id, ['go'], 0)).rejects.toMatchObject({ status: 401 });
  await expect(moves.play(cy, req, r.id, ['go'], 0)).rejects.toMatchObject({ status: 404 });
  await expect(moves.play(due, req, r.id, ['go'], 0)).rejects.toMatchObject({
    status: 403,
    code: 'terms',
  });
  await expect(moves.play(ann, req, r.id, ['go'], -1)).rejects.toMatchObject({ status: 400 });
  for (let i = 0; i < 300; i++) await moves.play(ann, req, r.id, ['go'], 9);
  await expect(moves.play(ann, req, r.id, ['go'], 0)).rejects.toMatchObject({ status: 429 });
  expect((await a.as('ann')(`/matches/${r.id}/moves`, { move: ['go'], seq: 0 })).status).toBe(429);
});
