import { describe, expect, it } from 'vitest';
import type { SquadStart, Strength } from '../api';
import { defineGame } from '../core';
import { chance } from '../runtime/chance';
import { play } from '../test';
import { lookAtPlay } from '../ui/sportplay';
import { toPad } from './pad';
import { type PlayState, sportPlay } from './sportplay';
import { fixedSquad, squadSeats } from './squad';

const random = () => chance('ab'.repeat(32));
const court = { width: 1000, height: 600, line: 50 };
const sport = sportPlay({
  court,
  size: 3,
  ready: 0,
  meter: { close: 120 },
  dribble: true,
  tackle: { help: 0.3 },
  air: { pass: 20 },
  hold: 15,
  keepers: { mouth: 90 },
  squad: { extra: 'Each side also has a computer goalie.' },
});
const bot = sport.bot();
const squad = (control: SquadStart['control'], bots: (Strength | null)[]): SquadStart => ({
  control,
  bots,
  strength: 'medium',
});
const begin = (q: SquadStart) =>
  sport.start({ goal: 3, seconds: 60, sides: q.bots.length, squad: q }, random());

describe('squads in sportPlay', () => {
  it('carries the choice through a match', async () => {
    const game = defineGame({
      name: 'Squads',
      seats: [2, 6],
      teams: 2,
      squad: sport.squad,
      setup: ({ random, seats, squad }) =>
        sport.start({ goal: 2, seconds: 40, sides: seats, squad }, random),
      moves: {},
      realtime: {
        rate: sport.rate,
        maxSteps: sport.maxSteps,
        tick: (s, inputs, { random }) => sport.tick(s, inputs, random),
        bot: (s, { seat, strength }) => bot(s, seat, strength),
      },
      end: sport.end,
    });
    expect((await play(game, { seats: [null, 'medium'] })).state.seats).toHaveLength(2);
    const m = await play(game, { seats: [null, 'medium'], settings: { squad: 'fixed' } });
    expect(fixedSquad(m.state)).toBe(true);
    await m.autoplay();
    expect(m.result!.winners.every((w) => w < 2)).toBe(true);
  });

  it('keeps each person on one runner with fixed control', () => {
    const s = begin(squad('fixed', [null, 'medium']));
    const r = random();
    expect(s.seats).toHaveLength(6);
    expect(s.kit.meters).toHaveLength(6);
    expect(squadSeats(s)).toHaveLength(2);
    const on = s.seats[0].on;
    const mate = s.seats[2].on;
    sport.pass(s, mate);
    expect(s.seats[0].on).toBe(on);
    sport.take(s, mate, r);
    expect(lookAtPlay(sport, s, 0)).toMatchObject({ second: 'Call', swap: false });
    sport.giveTo(s, 0, r, 0);
    expect(s.ball.has).toBe(on);
    sport.giveTo(s, 0, r, 0);
    expect(s.ball.has).toBe(on);
    sport.take(s, 3, r);
    expect(lookAtPlay(sport, s, 0)).toMatchObject({ second: 'Dash', swap: false });
    sport.tick(s, [toPad({ swapTaps: 1, pick: mate })], r);
    expect(s.seats[0].on).toBe(on);
    let most = 0;
    while (!s.over) {
      sport.tick(s, [bot(s, 0, 'medium'), bot(s, 1, 'medium')], r);
      most = Math.max(most, JSON.stringify(s).length);
      if (s.seats[0].on !== on) break;
    }
    expect(s.seats[0].on).toBe(on);
    expect(most).toBeLessThan(4000);
  });

  it('lets people switch into computer teammates by default', () => {
    const s = begin(squad('switch', [null, null, 'medium', null]));
    const r = random();
    const held = s.seats[2].on;
    sport.pass(s, held);
    expect(s.seats[0].on).toBe(held);
    sport.giveTo(s, 0, r, 0);
    expect(s.ball.has).toBe(s.seats[0].on);
    sport.take(s, 3, r);
    expect(lookAtPlay(sport, s, 0)).toMatchObject({ second: 'Switch', swap: true });
    const other = s.seats[2].on;
    sport.tick(s, [toPad({ swapTaps: 1, pick: other })], r);
    expect(s.seats[0].on).toBe(other);
  });

  it('works with several balls and freezes', () => {
    const many = sportPlay({
      court: { ...court, halves: 10 },
      size: 3,
      ready: 0,
      freeze: 2,
      balls: [
        { x: 450, y: 200 },
        { x: 550, y: 400 },
      ],
    });
    const think = many.bot();
    for (const control of ['switch', 'fixed'] as const) {
      const r = random();
      const s: PlayState = many.start(
        { goal: 5, seconds: 20, squad: squad(control, [null, 'medium']) },
        r,
      );
      const on = s.seats[0].on;
      many.freeze(s, on);
      many.tick(s, [toPad({ swapTaps: 1, pick: 1 })], r);
      expect(s.seats[0].on).toBe(control === 'fixed' ? on : 1);
      while (!s.over) many.tick(s, [think(s, 0, 'medium'), think(s, 1, 'medium')], r);
      expect(many.end(s)).not.toBeNull();
    }
  });
});
