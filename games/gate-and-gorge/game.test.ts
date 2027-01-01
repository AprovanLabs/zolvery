import { describe, expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { hasArt } from './art';
import { type Step, think } from './bot';
import { CARDS, DECKS, GUILD_IDS, READY } from './cards';
import { game } from './game';
import {
  type Ally,
  advance,
  apply,
  choose,
  endTurn,
  GATE,
  HAND,
  HEAD_START,
  INCOME,
  known,
  MOST_FAVORS,
  MOST_HELD,
  outcome,
  over,
  play as put,
  ROUNDS,
  type State,
  see,
  start,
  tagOf,
  targets,
  textOf,
  turnOf,
} from './rules';
import summary from './summary';

const rng = () => chance('ab'.repeat(32));
const ally = (id: string, grit = CARDS[id].grit!): Ally => ({ id, grit });

/** A match under way with seat 0 to move. */
function match(hand: string[] = [], favors = 8): State {
  const r = rng();
  const s = start(r);
  s.first = 0;
  choose(s, 0, READY[0].cards, r);
  choose(s, 1, READY[1].cards, r);
  s.sides[0].hand = hand;
  s.sides[0].favors = favors;
  return s;
}

describe('gate and gorge', () => {
  it('has legal ready decks and a face and words for every card', () => {
    expect(READY.map((d) => d.id)).toEqual(GUILD_IDS);
    for (const d of READY) expect(DECKS.problem(d.cards)).toBeNull();
    for (const id of Object.keys(CARDS)) {
      expect(hasArt(id)).toBe(true);
      expect(textOf(id)).toMatch(/\.$/);
      if (CARDS[id].effects || CARDS[id].trait) expect(tagOf(id)).not.toBe('');
    }
    expect(textOf('squall')).toBe('Take 2 grit from a rival and make it doze for a turn.');
  });

  it('lets both players choose in secret, then deals', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(false);
    expect(m.turn).toEqual([0, 1]);
    expect(await m.refused(['advance'], 0)).toMatch(/deck/);
    expect(await m.refused(['choose', ['acorn']], 0)).toMatch(/16 cards/);
    expect(await m.refused(['choose', READY[0].cards.map(() => 'toString')], 0)).toMatch(/unknown/);
    const mixed = ['mouse', ...READY[0].cards.slice(1)];
    expect(await m.refused(['choose', mixed], 0)).toMatch(/one group/);
    expect(await m.summary(summary)).toEqual({ note: 'Choosing decks' });
    await m.move(['choose', READY[0].cards.slice()], 0);
    expect((await m.view(1)).sides[0].guild).toBeNull();
    await m.move(['choose', READY[2].cards.slice()], 1);
    const v = await m.view(0);
    expect(v.hand).toHaveLength(HAND);
    expect(v.sides[1].guild).toBe('wind');
    expect(v.sides[1].held).toBe(HAND);
    expect(v.sides[v.first].favors).toBe(INCOME);
    expect(v.sides[1 - v.first].favors).toBe(HEAD_START);
    expect(Object.keys(v.sides[1]).sort()).toEqual([
      'favors',
      'gate',
      'guild',
      'held',
      'lanes',
      'left',
    ]);
    expect((await m.view(null)).hand).toEqual([]);
    for (const bad of [null, 3, {}, { card: 'nope' }, { card: 'constructor' }])
      expect(await m.refused(['play', bad])).toMatch(/hand/);
  });

  it('refuses bad bridges and cards that cost too much', () => {
    const r = rng();
    const s = match(['acorn', 'oak'], 2);
    expect(() => put(s, 0, { card: 'oak', lane: 0 }, r)).toThrow(/3 more favors/);
    for (const lane of [-1, 3, 1.5, undefined])
      expect(() => put(s, 0, { card: 'acorn', lane }, r)).toThrow(/bridge/);
    put(s, 0, { card: 'acorn', lane: 1 }, r);
    expect(s.sides[0].favors).toBe(1);
    expect(s.sides[0].lanes[1]).toEqual({ id: 'acorn', grit: 2, fresh: true });
  });

  it('makes new allies wait a turn before advancing', () => {
    const r = rng();
    const s = match(['acorn']);
    put(s, 0, { card: 'acorn', lane: 0 }, r);
    endTurn(s, 0, r);
    expect(s.sides[1].gate).toBe(GATE);
    endTurn(s, 1, r);
    expect(s.sides[0].hand).toHaveLength(1);
    endTurn(s, 0, r);
    expect(s.sides[1].gate).toBe(GATE - 2);
    expect(s.last!.push![0]).toEqual({ hit: 2, clash: false });
  });

  it('clashes, softens blows on plated allies, and glides past', () => {
    const s = match();
    s.sides[0].lanes = [ally('giant', 5), ally('snail', 3), ally('moth', 2)];
    s.sides[1].lanes = [ally('giant', 3), ally('giant', 3), ally('giant', 7)];
    advance(s, 0);
    expect(s.sides[0].lanes.map((a) => a?.grit)).toEqual([2, 1, 2]);
    expect(s.sides[1].lanes.map((a) => a?.grit)).toEqual([undefined, undefined, 7]);
    expect(s.sides[1].gate).toBe(GATE - 2);
  });

  it('runs effects on arrival, each turn, and on retreat', () => {
    const s = match(['rivet', 'hog']);
    s.sides[0].gate = 5;
    s.sides[1].lanes[0] = ally('acorn', 1);
    s.sides[1].gate = 6;
    apply(s, 0, 'rivet', 0);
    expect(s.sides[1].lanes[0]).toBeNull();
    expect(s.sides[1].gate).toBe(8);
    expect(s.sides[1].used).toEqual(['acorn']);
    apply(s, 0, 'hog', 1);
    advance(s, 0);
    advance(s, 1);
    expect(s.sides[0].lanes[1]!.grit).toBe(3);
  });

  it('aims tricks and puts rivals to sleep for one advance', () => {
    const s = match(['bolt', 'rain', 'vines']);
    expect(targets(s, 0, 'bolt')).toEqual([]);
    expect(targets(s, 0, 'rain')).toEqual([]);
    s.sides[0].lanes[2] = ally('giant');
    s.sides[1].lanes[1] = ally('giant');
    expect(targets(s, 0, 'rain')).toEqual([-1]);
    expect(targets(s, 0, 'bolt')).toEqual([1]);
    put(s, 0, { card: 'rain' }, rng());
    expect(s.sides[0].lanes[2]!.grit).toBe(8);
    apply(s, 0, 'vines', 1);
    advance(s, 0);
    advance(s, 1);
    expect(s.sides[0].gate).toBe(GATE);
    expect(s.sides[1].lanes[1]!.lull).toBeUndefined();
  });

  it('caps favors and cards and reshuffles used cards', () => {
    const r = rng();
    const s = match(['acorn', 'acorn', 'hog', 'hog', 'oak']);
    s.sides[1].deck = [];
    s.sides[1].used = ['bolt'];
    s.sides[1].hand = [];
    endTurn(s, 0, r);
    endTurn(s, 1, r);
    expect(s.sides[0].hand).toHaveLength(MOST_HELD);
    expect(s.sides[0].favors).toBe(MOST_FAVORS);
    endTurn(s, 0, r);
    expect(s.sides[1].hand).toEqual(['bolt']);
  });

  it('ends when a gate falls or after the last round', () => {
    const s = match();
    s.sides[1].gate = 0;
    expect(outcome(s)!.winners).toEqual([0]);
    const t = match();
    t.turns = ROUNDS * 2;
    expect(outcome(t)!.winners).toEqual([0, 1]);
    t.sides[1].lanes[0] = ally('mouse');
    expect(outcome(t)!.winners).toEqual([1]);
    t.sides[1].gate--;
    expect(outcome(t)!.winners).toEqual([0]);
  });
});

describe('gate and gorge bot', () => {
  it('finishes matches', async () => {
    for (const level of ['easy', 'hard'] as Strength[]) {
      const m = await play(game);
      await m.autoplay(level);
      expect(over(m.state)).toBe(true);
      expect((await m.summary(summary))!.scores).toEqual(m.state.sides.map((p) => p.gate));
    }
  });

  it('takes a win and blocks a loss', () => {
    const s = match(['acorn', 'hound']);
    s.sides[1].gate = 2;
    expect(think(see(s, 0), 0, 'hard', rng())![0]).toBe('hound');
    const t = match(['acorn']);
    t.sides[0].gate = 3;
    t.sides[1].lanes[2] = ally('giant', 5);
    expect(think(see(t, 0), 0, 'hard', rng())).toEqual(['acorn', 2]);
  });

  it('beats careless play', () => {
    const r: Random = chance('cd'.repeat(32));
    const careless = (s: State, seat: number): Step => {
      const all: Step[] = [];
      for (const c of s.sides[seat].hand)
        for (const l of targets(known(see(s, seat), seat), seat, c)) all.push([c, l]);
      return all.length ? r.pick(all) : null;
    };
    let won = 0;
    const games = 24;
    for (let g = 0; g < games; g++) {
      const s = start(r);
      const deck = READY[g % 3].cards;
      choose(s, 0, deck, r);
      choose(s, 1, deck, r);
      const me = g % 2;
      while (!over(s)) {
        const t = turnOf(s);
        const m = t === me ? think(see(s, t), t, 'hard', r) : careless(s, t);
        if (m) put(s, t, { card: m[0], lane: m[1] }, r);
        else endTurn(s, t, r);
      }
      const w = outcome(s)!.winners;
      if (w.includes(me)) won += 1 / w.length;
    }
    expect(won / games).toBeGreaterThan(0.6);
  });
});
