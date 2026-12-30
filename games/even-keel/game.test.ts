import { describe, expect, it } from 'vitest';
import { parseCards, type Settings, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { suspicion } from './bot';
import { game } from './game';
import { GOAL, HAND, legal, PACK, type Range, type Role, type State, TRICKS, taken } from './rules';

const HIT: Range = [0, 99];
const MISS: Range = [90, 99];

/** Seat 0 leads and the last seat is the stowaway. */
function start(patch: Partial<State> = {}, settings: Settings = {}, seats = 3) {
  const roles: Role[] = Array(seats).fill('crew');
  roles[seats - 1] = 'stowaway';
  const fixed = {
    ...game,
    setup: (ctx: any) => ({ ...game.setup(ctx), roles, turn: 0, ...patch }),
  };
  return play(fixed as typeof game, { seats, settings });
}
type M = Awaited<ReturnType<typeof start>>;

const all = (r: Range) => Array<Range>(TRICKS).fill(r);

async function trick(m: M) {
  const before = m.state.done.length;
  while (m.state.done.length === before) {
    const seat = m.turn[0];
    await m.move(['play', legal(m.state.hands[seat], m.state.trick, false)[0]]);
  }
}
async function sail(m: M) {
  while (m.state.phase === 'play') await trick(m);
}
async function quiet(m: M) {
  while (m.state.phase === 'talk') await m.move(['speak', {}]);
}

const hands = ['5S 9S 2H', '7S 8H 3H', '4S 6D 2D'].map(parseCards);

describe('even keel', () => {
  it('deals one stowaway and six cards each', async () => {
    expect(PACK).toHaveLength(32);
    for (const seats of [3, 4, 5]) {
      const m = await play(game, { seats });
      expect(m.state.roles.filter((r) => r === 'stowaway')).toHaveLength(1);
      expect(m.state.hands.every((h) => h.length === HAND)).toBe(true);
      expect(new Set(m.state.hands.flat()).size).toBe(seats * HAND);
      for (const [low, high] of m.state.ranges) {
        expect(high - low).toBe(3);
        expect(low).toBeGreaterThanOrEqual(2 * seats);
        expect(high).toBeLessThanOrEqual(9 * seats);
      }
    }
  });

  it('hides roles, hands, and later ranges', async () => {
    const m = await start();
    expect(m.manifest.serverHosted).toBe(true);
    expect(m.manifest.shared).toBe(false);
    const v = await m.view(0);
    expect(v.roles).toEqual(['crew', null, null]);
    expect(v.cards).toEqual(m.state.hands[0]);
    expect(v.hands).toBe(null);
    expect(v.ranges).toHaveLength(2);
    expect((await m.view(2)).roles).toEqual([null, null, 'stowaway']);
    const watcher = await m.view(null);
    expect(watcher.roles).toEqual([null, null, null]);
    expect(watcher.cards).toEqual([]);
  });

  it('makes the crew follow suit and lets the stowaway break it', async () => {
    const m = await start({ hands, ranges: all([15, 18]) });
    expect(await m.refused(['play', '7S'])).toMatch(/not in your hand/);
    expect(await m.refused(['play', 'nope'])).toMatch(/not in your hand/);
    expect(await m.refused(['vote', 1])).toMatch(/no vote/);
    expect(await m.refused(['speak', {}])).toMatch(/not time/);
    await m.move(['play', '5S']);
    expect(await m.refused(['play', '8H'])).toMatch(/Follow spades/);
    await m.move(['play', '7S']);
    await m.move(['play', '6D']);
    expect(m.state.done[0].winner).toBe(1);
    expect(m.turn).toEqual([1]);
    expect(taken(m.state.done, 1)).toEqual({ tricks: 1, tipped: 0 });
  });

  it('counts a total just outside the range as tipped', async () => {
    const m = await start({ hands, ranges: all([14, 17]) });
    for (const c of parseCards('5S 7S 6D')) await m.move(['play', c]);
    expect(taken(m.state.done, 1)).toEqual({ tricks: 1, tipped: 1 });
  });

  it('deals again for the second leg and ends when the crew reaches home', async () => {
    const m = await start({ ranges: all(HIT) });
    for (let i = 0; i < 4; i++) await trick(m);
    expect(m.state.hands.every((h) => h.length === HAND)).toBe(true);
    await sail(m);
    expect(m.state.done).toHaveLength(GOAL);
    expect(m.result).toEqual({ winners: [0, 1], label: 'The crew sails home' });
    const v = await m.view(0);
    expect(v.roles).toEqual(['crew', 'crew', 'stowaway']);
    expect(v.hands).toEqual(m.state.hands);
  });

  it('takes statements in turn and keeps votes secret', async () => {
    const m = await start({ ranges: all(MISS) });
    await sail(m);
    expect(m.state.done).toHaveLength(3);
    expect(m.state.phase).toBe('talk');
    const first = m.turn[0];
    expect(first).toBe(m.state.done[2].winner);
    const other = (first + 1) % 3;
    expect(await m.refused(['play', m.state.hands[first][0]])).toMatch(/No more cards/);
    expect(await m.refused(['speak', { stance: { kind: 'suspect', target: first } }])).toMatch(
      /another player/,
    );
    expect(await m.refused(['speak', { trick: 3 }])).toMatch(/trick that was played/);
    const said = { stance: { kind: 'suspect' as const, target: other }, trick: 1 };
    await m.move(['speak', said]);
    expect((await m.view(other)).said[first]).toEqual(said);
    expect((await m.view(other)).acted[first]).toBe(true);
    await quiet(m);
    expect(m.turn).toEqual([0, 1, 2]);

    expect(await m.refused(['vote', 0], 0)).toMatch(/someone else/);
    expect(await m.refused(['vote', 7], 0)).toMatch(/Vote for a player/);
    await m.move(['vote', 2], 0);
    expect((await m.view(0)).votes).toEqual([2, null, null]);
    const seen = await m.view(1);
    expect(seen.votes).toEqual([null, null, null]);
    expect(seen.acted).toEqual([true, false, false]);
    await m.move(['vote', 2], 1);
    await m.move(['vote', 0], 2);
    expect(m.result).toEqual({ winners: [0, 1], label: 'The crew finds the stowaway' });
    expect((await m.view(1)).votes).toEqual([2, 2, 0]);
  });

  it('gives a tie or a wrong guess to the stowaway', async () => {
    for (const votes of [
      [1, 2, 0],
      [1, 0, 1],
    ]) {
      const m = await start({ ranges: all(MISS) }, { talk: 'aloud' });
      await sail(m);
      expect(m.state.phase).toBe('vote');
      for (const [seat, target] of votes.entries()) await m.move(['vote', target], seat);
      expect(m.result).toEqual({ winners: [2], label: 'The stowaway gets away' });
    }
  });
});

describe('even keel bots', () => {
  it('choose the card that lands the total', async () => {
    const m = await start({
      roles: ['stowaway', 'crew', 'crew'],
      hands: ['5S 9S', '8S 3S', '2S 6S 9S'].map(parseCards),
      ranges: all([17, 20]),
    });
    await m.move(['play', '5S']);
    await m.move(['play', '8S']);
    expect(await m.bot(2, 'hard')).toEqual(['play', '6S']);
  });

  it('name a player caught holding a suit they refused', async () => {
    const m = await start({
      hands: ['5S 9S 2H 3H', '7S 8S 3D 4D', '4S 6D 2D 5D'].map(parseCards),
      ranges: all(MISS),
    });
    for (const c of parseCards('5S 7S 6D 8S 4S 9S 2H 3D 2D')) await m.move(['play', c]);
    expect(suspicion(await m.view(0), 0)[2]).toBeGreaterThan(0.9);
    await quiet(m);
    expect(await m.bot(0, 'hard')).toEqual(['vote', 2]);
  });

  it.each([
    [3, 'easy'],
    [4, 'medium'],
    [5, 'hard'],
  ])('finish a game of %i on %s', async (n, level) => {
    const m = await play(game, { seats: n as number, seed: `bots${n}` });
    await m.autoplay(level as Strength, 100);
    expect(m.result).not.toBe(null);
  });
});
