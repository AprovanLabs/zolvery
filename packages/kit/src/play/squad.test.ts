import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { SquadStart, Strength } from '../api';
import { buildKit, compileGame } from '../compile';
import { defineGame } from '../core';
import { chance } from '../runtime/chance';
import { sandboxRules } from '../runtime/rules';
import { play } from '../test';
import { toPad } from './pad';
import { fixedSquad, squadLeaders, squadSeats, yieldsSeat } from './squad';
import { type SportState, teamSport } from './team';

const random = () => chance('ab'.repeat(32));
const sport = teamSport({
  court: { width: 1000, height: 600, line: 40 },
  size: 3,
  net: 60,
  squad: { extra: 'Each side also has a computer goalie.' },
});
const bot = sport.bot();
const squad = (control: SquadStart['control'], bots: (Strength | null)[]): SquadStart => ({
  control,
  bots,
  strength: 'medium',
});
const begin = (q: SquadStart) => {
  const s = sport.start({ goal: 3, seconds: 60, sides: q.bots.length, squad: q }, random());
  sport.clock.ready(s, 0);
  return s;
};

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

describe('squad', () => {
  it('describes the squad and carries the choice into setup', async () => {
    const usual = await play(game, { seats: [null, 'hard'] });
    expect(usual.manifest.squad).toEqual({
      size: 3,
      control: 'switch',
      choice: true,
      extra: 'Each side also has a computer goalie.',
    });
    expect(usual.manifest.settings.squad).toMatchObject({
      options: [{ label: 'Switch players' }, { label: 'Keep permanent' }],
    });
    expect(usual.match.settings).toEqual({ squad: 'switch' });
    expect(usual.state.squad).toBeUndefined();

    const fixed = await play(game, { seats: [null, 'hard'], settings: { squad: 'fixed' } });
    expect(fixed.state.squad).toEqual({ n: 2, fixed: true, level: 'hard' });
    await fixed.autoplay();
    expect(fixed.result!.winners.every((w) => w < 2)).toBe(true);
  });

  it('offers no setting when the game plays one way', async () => {
    const one = { ...game, squad: { size: 3, control: 'fixed' as const, choice: false } };
    const m = await play(one);
    expect(m.manifest.settings).toEqual({});
    expect(fixedSquad(m.state)).toBe(true);
  });

  it('refuses a squad smaller than the seats', async () => {
    await expect(play({ ...game, squad: { size: 2 } })).rejects.toThrow(/squad.size/);
  });

  it('reaches compiled games', async () => {
    const kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
    const out = await compileGame(
      {
        'game.tsx': `import { defineGame } from 'zolvery';
export const game = defineGame({ name: 'Q', seats: [2, 4], teams: 2, squad: { size: 3 },
  setup: ({ squad }) => ({ squad }), moves: {},
  realtime: { rate: 30, maxSteps: 100, tick() {}, bot: () => null }, end: () => null });
export default function View() { return null; }`,
      },
      kit,
    );
    const rules = sandboxRules(
      { run: (program, args) => runInNewContext(program)(...args) },
      out.rules,
    );
    const m = await play(rules, { seats: [null, 'easy'], settings: { squad: 'fixed' } });
    expect(m.manifest.squad?.size).toBe(3);
    expect(m.state).toEqual({
      squad: { control: 'fixed', bots: [null, 'easy'], strength: 'easy' },
    });
  }, 30000);
});

describe('fixed control', () => {
  it('gives every runner a seat and keeps people where they are', () => {
    const s = begin(squad('fixed', [null, 'medium']));
    expect(s.seats).toHaveLength(6);
    expect(new Set(s.seats.map((t) => t.on)).size).toBe(6);
    expect(squadSeats(s)).toHaveLength(2);
    expect(squadLeaders(s, 0)).toEqual([0]);
    expect(sport.crowded(s, 0)).toBe(true);
    expect(sport.free(s, 0)).toEqual([]);
    const on = s.seats[0].on;
    sport.pass(s, 1);
    expect(s.seats[0].on).toBe(on);
    sport.take(s, 1, random());
    expect(s.seats[0].on).toBe(on);
    expect(sport.askOrDash(s, 0, [0, 0])).toBe(true);
    s.scores[0] = 1;
    sport.restart(s, 0, random());
    expect(s.ball.has).toBe(s.seats[0].on);
  });

  it('lets added teammates play', () => {
    const s = begin(squad('fixed', [null, 'medium']));
    sport.take(s, s.seats[2].on, random());
    const from = { ...s.p[s.ball.has] };
    const r = random();
    for (let i = 0; i < 120; i++) sport.tick(s, [null, bot(s, 1, 'medium')], r);
    const p = s.p[s.seats[2].on];
    expect(Math.hypot(p.x - from.x, p.y - from.y)).toBeGreaterThan(50);
  });

  it('can leave teammates to the game', () => {
    const own = teamSport({ court: { width: 1000, height: 600 }, size: 3, squad: { fill: false } });
    const s = own.start({ squad: squad('fixed', [null, 'easy']) }, random());
    expect(s.seats).toHaveLength(2);
    expect(own.free(s, 0)).toEqual([]);
    own.take(s, 2, random());
    expect(s.seats[0].on).toBe(0);
    const still = teamSport({ court: { width: 1000, height: 600 }, size: 3, switching: false });
    expect(still.squad).toEqual({ size: 3, control: 'fixed', choice: false });
  });
});

describe('switching beside a computer seat', () => {
  const mixed = (): SportState => begin(squad('switch', [null, null, 'medium', null]));

  it('lets a person switch into every computer teammate', () => {
    const s = mixed();
    expect(yieldsSeat(s, 2)).toBe(true);
    expect(squadLeaders(s, 0)).toEqual([0]);
    expect(sport.free(s, 0)).toEqual([1, 2]);
    const held = s.seats[2].on;
    sport.pass(s, held);
    expect(s.seats[0].on).toBe(held);
    expect(s.seats[2].on).toBe(0);
  });

  it('hands over a ball the computer seat wins', () => {
    const s = mixed();
    const held = s.seats[2].on;
    sport.take(s, held, random());
    expect(s.seats[0].on).toBe(held);
    const other = s.seats[2].on;
    s.ball.has = other;
    sport.read(s, []);
    expect(s.seats[0].on).toBe(other);
  });

  it('is not crowded with a full side of seats', () => {
    const s = begin(squad('switch', [null, null, null, null, 'medium', null]));
    expect(sport.crowded(s, 0)).toBe(false);
    expect(sport.crowded(s, 1)).toBe(true);
    const held = s.seats[4].on;
    sport.take(s, 3, random());
    sport.tick(s, [toPad({ swapTaps: 1, pick: held })], random());
    expect(s.seats[0].on).toBe(held);
  });

  it('leaves a side of only computers alone', () => {
    const s = begin(squad('switch', [null, 'medium', null, 'medium']));
    expect(s.squad).toBeUndefined();
  });
});
