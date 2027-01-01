import { describe, expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  BOLT,
  deduce,
  lastChance,
  look,
  outcome,
  printAt,
  printsOf,
  ROUNDS,
  replan,
  type State,
  sneak,
  start,
  steps,
  ways,
} from './rules';
import summary from './summary';
import { areas, channel, g, knownField, makeField, PRIZES, playable, ROCK, SNOW } from './terrain';

const at = (r: number, c: number) => g.at(r, c);
const seeded = (k: number) => chance(k.toString(16).padStart(64, '0'));

async function setup(more: Partial<State> = {}) {
  const m = await play(game);
  const pos = more.at ?? [at(8, 0), at(0, 7)];
  Object.assign(m.state, {
    ground: g.fill(SNOW),
    stream: [],
    eggs: [at(4, 4), at(2, 2), at(6, 6)],
    at: pos,
    guess: pos.map((i) => [i]),
    ...more,
  });
  return m;
}

describe('fields', () => {
  it('generates fair fields with cover near every square', () => {
    const seen = new Set<string>();
    for (let k = 1; k <= 30; k++) {
      const f = makeField(seeded(k));
      expect(playable(f)).toBe(true);
      expect(new Set(f.prizes).size).toBe(PRIZES);
      for (let j = 1; j < f.stream.length; j++) expect(steps(f.stream[j - 1], f.stream[j])).toBe(1);
      seen.add(f.ground.join(''));
    }
    expect(seen.size).toBeGreaterThan(25);
    expect(makeField(seeded(3))).toEqual(makeField(seeded(3)));
  });

  it('keeps a playable fallback', () => {
    const f = knownField();
    expect(playable(f)).toBe(true);
    for (let j = 1; j < f.stream.length; j++) expect(steps(f.stream[j - 1], f.stream[j])).toBe(1);
  });

  it('winds channels from edge to edge without touching themselves', () => {
    for (let k = 1; k <= 20; k++) {
      const c = channel(g, seeded(k), k % 2 === 0, 1);
      const along = k % 2 === 0 ? g.row : g.col;
      expect(along(c[0])).toBe(0);
      expect(along(c[c.length - 1])).toBe((k % 2 === 0 ? g.rows : g.cols) - 1);
      for (const i of c) expect(g.neighbors(i).filter((j) => c.includes(j)).length).toBeLessThan(3);
      expect(areas(g, (i) => c.includes(i))).toHaveLength(1);
    }
  });
});

describe('thief in fresh snow', () => {
  it('hides each fox from the other', async () => {
    const m = await play(game);
    expect(m.turn).toEqual([0]);
    expect(g.row(m.state.at[0])).toBe(8);
    expect(g.row(m.state.at[1])).toBe(1);
    expect((await m.view(0)).at).toEqual([m.state.at[0], -1]);
    expect((await m.view(1)).at).toEqual([-1, m.state.at[1]]);
    expect((await m.view(null)).at).toEqual([-1, -1]);
  });

  it('refuses impossible routes', async () => {
    const m = await setup();
    expect(await m.refused(['sneak', null])).toMatch(/Choose/);
    expect(await m.refused(['sneak', [at(7, 0), at(6, 0), at(5, 0), at(4, 0)]])).toMatch(/3/);
    expect(await m.refused(['sneak', [at(6, 0)]])).toMatch(/one square/);
    expect(await m.refused(['sneak', [at(7, 0), at(8, 0)]])).toMatch(/double back/);
    await m.refused(['sneak', []], 1);
  });

  it('leaves prints only in snow and covers them after two turns', async () => {
    const ground = g.fill(SNOW);
    ground[at(7, 0)] = ROCK;
    const m = await setup({ ground });
    await m.move(['sneak', [at(7, 0), at(6, 0), at(5, 0)]]);
    const seen = await m.view(1);
    expect(seen.trails[0][0].prints.map(printAt)).toEqual([at(6, 0), at(5, 0)]);
    expect(seen.walked).toEqual([]);
    expect(seen.news).toEqual({ by: 0, kind: 'move', at: -1, prints: 2 });
    expect((await m.view(0)).walked).toHaveLength(4);
    for (let k = 0; k < 4; k++) await m.move(['sneak', []]);
    expect(m.state.trails[0].flatMap((t) => t.prints)).toEqual([]);
  });

  it('takes an egg only by ending on it, and shows the taker', async () => {
    const m = await setup({ eggs: [at(7, 0), at(6, 0), at(2, 2)] });
    await m.move(['sneak', [at(7, 0), at(6, 0)]]);
    expect(m.state.held).toEqual([1, 0]);
    expect(m.state.eggs).toEqual([at(7, 0), at(2, 2)]);
    expect((await m.view(1)).news).toMatchObject({ kind: 'egg', at: at(6, 0) });
  });

  it('steals an egg and sends the robbed fox away', async () => {
    const m = await setup({ at: [at(8, 0), at(6, 0)], held: [0, 1] });
    await m.move(['sneak', [at(7, 0), at(6, 0)]]);
    expect(m.state.held).toEqual([1, 0]);
    expect(steps(m.state.at[0], m.state.at[1])).toBe(BOLT);
    expect(m.state.guess[1]).toContain(m.state.at[1]);
    expect((await m.view(0)).at[1]).toBe(-1);
  });

  it('lets foxes pass unnoticed when there is nothing to steal', async () => {
    const m = await setup({ at: [at(8, 0), at(7, 0)] });
    await m.move(['sneak', [at(7, 0)]]);
    expect(m.state.news?.kind).toBe('move');
    expect(m.state.at).toEqual([at(7, 0), at(7, 0)]);
  });

  it('ends at once on a clear lead', async () => {
    const m = await setup({ eggs: [at(7, 0)], held: [3, 1] });
    await m.move(['sneak', [at(7, 0)]]);
    expect(m.result).toMatchObject({ winners: [0], label: '4–1 in eggs' });
    expect((await m.view(null)).at).toEqual(m.state.at);
  });

  it('gives the rival one last chance after a narrow lead', async () => {
    const m = await setup({ at: [at(8, 0), at(6, 1)], eggs: [at(7, 0)], held: [2, 2] });
    await m.move(['sneak', [at(7, 0)]]);
    expect(m.result).toBeNull();
    expect(lastChance(m.state)).toBe(true);
    expect((await m.summary(summary))?.note).toBe('Last chance to steal');
    await m.move((await m.bot(1, 'hard'))!);
    expect(m.result).toMatchObject({ winners: [1], label: '3–2 in eggs' });
  });

  it('ends in a draw when time runs out level', async () => {
    const m = await setup({ n: ROUNDS * 2 - 1 });
    await m.move(['sneak', []]);
    expect(m.result).toMatchObject({ winners: [], label: 'Tied with 0 eggs each' });
  });

  it('deduces where a fox could be from its prints', () => {
    const ground = g.fill(SNOW);
    ground[at(5, 0)] = ROCK;
    const prints = printsOf(ground, at(8, 0), [at(7, 0), at(6, 0)]);
    expect(deduce(ground, [at(8, 0)], prints, []).sort()).toEqual([at(5, 0), at(6, 0)].sort());
    expect(deduce(ground, [at(8, 0)], [], [])).toEqual([at(8, 0)]);
  });

  it('plans the quietest route and lets players reshape it', () => {
    const ground = g.fill(SNOW);
    ground[at(8, 1)] = ROCK;
    const reach = ways(ground, at(8, 0));
    expect(reach.get(at(7, 1))).toEqual([at(8, 1), at(7, 1)]);
    let plan = replan(at(8, 0), [], at(7, 0), reach);
    plan = replan(at(8, 0), plan, at(7, 1), reach);
    expect(plan).toEqual([at(7, 0), at(7, 1)]);
    expect(replan(at(8, 0), plan, at(7, 0), reach)).toEqual([at(7, 0)]);
    expect(replan(at(8, 0), plan, at(8, 0), reach)).toEqual([]);
  });
});

describe('bots', () => {
  it('finish a match and never lose track of the truth', async () => {
    const m = await play(game, { seed: 'bots' });
    expect((await m.summary(summary))?.board?.cells).toHaveLength(g.size);
    await m.autoplay('medium');
    expect(m.result).not.toBeNull();

    for (let k = 1; k <= 8; k++) {
      const r = seeded(k);
      const s = start(r);
      while (!outcome(s)) {
        const seat = s.n % 2;
        sneak(s, seat, choose(look(s, seat), 'medium', r), r);
        for (const f of [0, 1]) expect(s.guess[f]).toContain(s.at[f]);
      }
    }
  });

  it('play better on hard than on easy', () => {
    const levels: Strength[] = ['hard', 'easy'];
    let won = 0;
    for (let k = 0; k < 40; k++) {
      const r = seeded(100 + (k >> 1));
      const s = start(r);
      while (!outcome(s)) {
        const seat = s.n % 2;
        sneak(s, seat, choose(look(s, seat), levels[(seat + k) % 2], r), r);
      }
      if (outcome(s)!.winners[0] === k % 2) won++;
    }
    expect(won).toBeGreaterThan(22);
  });
});
