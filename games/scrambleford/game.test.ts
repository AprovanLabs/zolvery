import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { around, income, mapOf, type State, scores, type Unit, walks } from './rules';
import summary from './summary';

const { g } = mapOf(10);
const at = (r: number, c: number) => g.at(r, c);
const unit = (id: number, seat: number, cell: number, more: Partial<Unit> = {}): Unit => ({
  id,
  seat,
  kind: 'guard',
  at: cell,
  hp: 5,
  did: 0,
  ...more,
});
const ground = (f: (i: number) => string) => g.cells.map(f).join('');

/** An open, explored meadow with a town in each corner and a village between. */
async function meadow(more?: (s: State) => void, fog = false) {
  const rigged = {
    ...game,
    setup: (ctx: any) => {
      const s = game.setup(ctx);
      s.land = 'm'.repeat(100);
      s.caches = [];
      s.towns = [
        { at: at(8, 1), owner: 0, level: 1 },
        { at: at(1, 8), owner: 1, level: 1 },
        { at: at(6, 3), owner: -1, level: 1 },
      ];
      s.units = [unit(0, 0, at(8, 1)), unit(1, 1, at(1, 8))];
      s.sides = s.towns.slice(0, 2).map((t) => ({
        coins: 20,
        crafts: [],
        fog: ground((i) => (!fog || around(10, t.at, 2).includes(i) ? '1' : '0')),
        met: fog ? [] : [1 - t.owner],
        home: t.at,
        hired: 5,
      }));
      more?.(s);
      return s;
    },
  } as typeof game;
  return play(rigged, { seats: 2 });
}

describe('scrambleford', () => {
  it('gives every player a town, two villages, and a stash', async () => {
    for (const [seats, map] of [
      [2, 'continent'],
      [4, 'islands'],
    ] as const) {
      const m = await play(game, { seats, settings: { map } });
      expect(m.state.towns).toHaveLength(seats * 3);
      expect(m.state.caches.length).toBeGreaterThanOrEqual(seats);
      expect(scores(m.state)).toEqual(new Array(seats).fill(1));
      expect(m.state.units).toHaveLength(seats);
    }
    const m = await play(game, { seats: 2 });
    expect((await m.summary(summary))?.note).toBe('Round 1 of 12');
  });

  it('hides everything unexplored from players and spectators', async () => {
    const m = await meadow((s) => {
      s.caches = [
        { at: at(7, 2), loot: 'craft' },
        { at: at(4, 4), loot: 'coins' },
      ];
      s.sides[1].crafts = ['riding'];
    }, true);
    const v = await m.view(0);
    expect(v.land[at(8, 1)]).toBe('m');
    expect(v.land[at(1, 8)]).toBe('?');
    expect(v.units.map((u) => u.seat)).toEqual([0]);
    expect(v.towns.map((t) => t.at)).toEqual([at(8, 1), at(6, 3)]);
    expect(v.caches).toEqual([{ at: at(7, 2) }]);
    expect(v.sides[1]).toMatchObject({ coins: 0, crafts: [], fog: '', home: -1 });
    expect(scores(v)).toEqual([1, 1]);
    expect(await m.refused(['order', { from: at(8, 1), to: at(5, 1) }])).toMatch(/get there/);
    expect(await m.refused(['order', { from: at(1, 8), to: at(1, 7) }])).toMatch(/your units/);
    expect(await m.refused(['order', { from: at(8, 1), hit: at(1, 8) }])).toMatch(/reach/);

    await m.move(['order', { from: at(8, 1), to: at(6, 1) }]);
    expect((await m.view(0)).land[at(5, 1)]).toBe('m');
    expect((await m.view(1)).news).toBeNull();
    const watched = await m.view(null);
    expect(watched.units).toEqual([]);
    expect(watched.towns).toEqual([]);
    expect(watched.land).toBe('?'.repeat(100));
  });

  it('trims the hidden part of a rival move and rewards meeting', async () => {
    const m = await meadow((s) => {
      s.units[0].at = at(6, 1);
      s.sides[1].fog = ground((i) => (g.row(i) <= 5 ? '1' : '0'));
    }, true);
    await m.move(['order', { from: at(6, 1), to: at(6, 2) }]);
    await m.move(['end']);
    await m.move(['end']);
    await m.move(['order', { from: at(6, 2), to: at(5, 2) }]);
    expect((await m.view(1)).news).toMatchObject({ did: 'go', at: at(5, 2) });
    expect((await m.view(1)).news?.paths).toBeUndefined();

    const n = await meadow((s) => {
      s.units = [unit(0, 0, at(6, 1)), unit(1, 1, at(4, 1))];
    }, true);
    await n.move(['order', { from: at(6, 1), to: at(6, 2) }]);
    await n.move(['end']);
    await n.move(['end']);
    const before = n.state.sides[0].coins;
    await n.move(['order', { from: at(6, 2), to: at(5, 2) }]);
    expect(n.state.news?.met).toBe(1);
    expect(n.state.sides[0].coins).toBe(before + 2);
  });

  it('keeps computer players to what they can see', async () => {
    const a = await meadow(undefined, true);
    const b = await meadow((s) => {
      s.land = ground((i) => (g.col(i) > 6 ? 'w' : 'm'));
      s.units.push(unit(3, 1, at(2, 7), { kind: 'rider', hp: 4 }));
      s.sides[1].coins = 99;
    }, true);
    expect(await b.bot(0, 'hard')).toEqual(await a.bot(0, 'hard'));
  });

  it('opens stashes', async () => {
    const m = await meadow((s) => {
      s.caches = [
        { at: at(8, 2), loot: 'coins' },
        { at: at(9, 5), loot: 'recruit' },
      ];
      s.units.push(unit(2, 0, at(9, 4)));
    });
    await m.move(['order', { from: at(8, 1), to: at(8, 2) }]);
    expect(m.state.sides[0].coins).toBe(24);
    await m.move(['order', { from: at(9, 4), to: at(9, 5) }]);
    expect(m.state.units.at(-1)).toMatchObject({ kind: 'rider', seat: 0 });
    expect(m.state.caches).toEqual([]);
  });

  it('claims a village by walking in', async () => {
    const m = await meadow();
    expect(await m.refused(['order', { from: at(8, 1), to: at(5, 1) }])).toMatch(/get there/);
    await m.move(['order', { from: at(8, 1), to: at(6, 3) }]);
    expect(scores(m.state)).toEqual([2, 1]);
    expect(m.state.news).toMatchObject({ took: true, paths: [[at(8, 1), at(7, 2), at(6, 3)]] });
    expect(await m.refused(['order', { from: at(6, 3), to: at(6, 4) }])).toMatch(/done/);
  });

  it('stops in woods unless trails are known', async () => {
    const m = await meadow((s) => {
      s.land = ground((i) => (g.row(i) === 7 ? 'f' : 'm'));
    });
    expect(walks(m.state, m.state.units[0]).steps[at(6, 1)]).toBe(-1);
    expect(await m.refused(['buy', { learn: 'trails' }])).toMatch(/Riding first/);
    await m.move(['buy', { learn: 'riding' }]);
    await m.move(['buy', { learn: 'trails' }]);
    expect(walks(m.state, m.state.units[0]).steps[at(6, 1)]).toBe(2);
    expect(await m.refused(['buy', { learn: 'trails' }])).toMatch(/already/);
  });

  it('needs sails to cross water', async () => {
    const m = await meadow((s) => {
      s.land = ground((i) => (g.col(i) >= 2 && g.col(i) <= 6 && g.row(i) > 6 ? 'w' : 'm'));
    });
    expect(await m.refused(['order', { from: at(8, 1), to: at(8, 2) }])).toMatch(/get there/);
    await m.move(['buy', { learn: 'sails' }]);
    expect(walks(m.state, m.state.units[0]).steps[at(8, 3)]).toBe(-1);
    await m.move(['order', { from: at(8, 1), to: at(8, 2) }]);
    await m.move(['end']);
    await m.move(['end']);
    expect(walks(m.state, m.state.units[0]).steps[at(8, 5)]).toBe(3);
  });

  it('trades blows and steps into a cleared tile', async () => {
    const m = await meadow((s) => {
      s.units = [unit(0, 0, at(4, 4)), unit(1, 1, at(4, 5), { hp: 4 }), unit(2, 0, at(3, 5))];
    });
    await m.move(['order', { from: at(4, 4), hit: at(4, 5) }]);
    expect(m.state.units.map((u) => u.hp)).toEqual([4, 2, 5]);
    await m.move(['order', { from: at(3, 5), hit: at(4, 5) }]);
    expect(m.state.units.map((u) => u.at)).toEqual([at(4, 4), at(4, 5)]);
  });

  it('lets slingers hit from afar and riders run them down', async () => {
    const m = await meadow((s) => {
      s.units = [
        unit(0, 0, at(4, 3), { kind: 'slinger', hp: 3 }),
        unit(1, 1, at(4, 5)),
        unit(3, 1, at(3, 3), { kind: 'rider', hp: 4 }),
      ];
    });
    await m.move(['order', { from: at(4, 3), hit: at(4, 5) }]);
    expect(m.state.units.map((u) => u.hp)).toEqual([3, 3, 4]);
    await m.move(['end']);
    await m.move(['order', { from: at(3, 3), hit: at(4, 3) }]);
    expect(m.state.news).toMatchObject({ n: 4, felled: true });
  });

  it('takes a rival town held for a round', async () => {
    const m = await meadow((s) => {
      s.towns[2].owner = 1;
      s.units[0].at = at(7, 2);
    });
    await m.move(['order', { from: at(7, 2), to: at(6, 3) }]);
    expect(m.state.towns[2].owner).toBe(1);
    await m.move(['end']);
    expect(await m.refused(['buy', { grow: at(6, 3), gift: 'market' }])).toMatch(/rival/);
    await m.move(['end']);
    expect(m.state.towns[2].owner).toBe(0);
    expect(m.state.news?.won).toEqual([{ at: at(6, 3), from: 1 }]);
  });

  it('wins by taking the last town and then shows the whole map', async () => {
    const m = await meadow((s) => {
      s.units = [unit(0, 0, at(2, 7))];
      s.sides[0].fog = ground((i) => (around(10, at(2, 7), 1).includes(i) ? '1' : '0'));
    }, true);
    await m.move(['order', { from: at(2, 7), to: at(1, 8) }]);
    await m.move(['end']);
    await m.move(['end']);
    expect(m.result).toEqual({ winners: [0], label: 'Last band standing' });
    expect((await m.view(1)).land).not.toContain('?');
    expect((await m.summary(summary))?.board).toBeTruthy();
  });

  it('grows towns with rewards and hires unlocked units', async () => {
    const m = await meadow();
    const home = at(8, 1);
    expect(await m.refused(['buy', { hire: 'guard', at: home }])).toMatch(/off this town/);
    expect(await m.refused(['buy', { hire: 'bruiser', at: home }])).toMatch(/No such/);
    expect(await m.refused(['buy', { grow: home, gift: 'walls' }])).toMatch(/on offer/);
    await m.move(['buy', { grow: home, gift: 'market' }]);
    expect(m.state.sides[0].coins).toBe(16);
    expect(income(m.state, 0)).toBe(3);
    await m.move(['order', { from: home, to: at(8, 2) }]);
    expect(await m.refused(['buy', { hire: 'rider', at: home }])).toMatch(/Riding/);
    await m.move(['buy', { learn: 'riding' }]);
    await m.move(['buy', { hire: 'rider', at: home }]);
    expect(m.state.units[2]).toMatchObject({ kind: 'rider', at: home, did: 2 });
    await m.move(['buy', { grow: home, gift: 'bruiser' }]);
    expect(m.state.units[3]).toMatchObject({ kind: 'bruiser', hp: 8 });
    expect(await m.refused(['buy', { learn: 'sails' }])).toMatch(/costs 3/);
  });

  it('raises statues for points in fully grown towns', async () => {
    const m = await meadow((s) => {
      s.towns[0].level = 3;
      s.towns[1].level = 3;
      s.towns[1].statues = 2;
      s.sides[0].coins = 25;
    }, true);
    const raise = ['buy', { grow: at(8, 1), gift: 'statue' as const }] as const;
    await m.move([...raise]);
    await m.move([...raise]);
    expect(m.state.towns[0]).toMatchObject({ level: 3, statues: 2 });
    expect(m.state.sides[0].coins).toBe(5);
    expect(income(m.state, 0)).toBe(3);
    expect(scores(await m.view(1))).toEqual([5, 5]);
    expect((await m.view(1)).news).toBeNull();
    expect(await m.refused([...raise])).toMatch(/statue costs 10/);

    const n = await meadow((s) => {
      s.towns[0].level = 3;
      s.towns[2] = { at: at(6, 3), owner: 1, level: 3, statues: 1 };
      s.units[0].at = at(7, 2);
      s.round = s.rounds - 1;
      s.sides[0].crafts = ['riding', 'slings', 'sails', 'trails', 'padding', 'trade'];
    });
    expect(await n.refused(['buy', { grow: at(8, 1), gift: 'walls' }])).toMatch(/on offer/);
    await n.move(['order', { from: at(7, 2), to: at(6, 3) }]);
    await n.move(['end']);
    await n.move(['end']);
    expect(scores(n.state)).toEqual([7, 1]);
    await n.move((await n.bot(0, 'hard'))!);
    expect(scores(n.state)[0]).toBeGreaterThan(7);
  });

  it('heals resting units and ends after the last round', async () => {
    const m = await meadow((s) => {
      s.round = s.rounds;
      s.units[0].hp = 2;
      s.towns[0].level = 2;
    });
    await m.move(['end']);
    expect(m.state.units[0].hp).toBe(4);
    await m.move(['plan', { buys: [{ grow: at(1, 8), gift: 'market' }], end: true }]);
    expect(m.result).toEqual({ winners: [0, 1], label: 'Tied at 2 points' });
  });

  it('lets computer players finish a short game', async () => {
    const m = await play(game, { seats: 2, settings: { rounds: '10' } });
    await m.autoplay('medium');
    expect(m.result?.winners.length).toBeGreaterThan(0);
  });
});
