import { describe, expect, it } from 'vitest';
import { normalizeManifest, type Observation, type Result, RUNTIME_VERSION } from 'zolvery/runtime';
import { outcome } from '../boards/format';
import { choicesFor, seatWords, summarize, verdict } from './model';

const manifest = (o: object = {}) =>
  normalizeManifest({
    runtime: RUNTIME_VERSION,
    name: 'G',
    seats: { min: 1, max: 3 },
    shared: true,
    hasBot: true,
    coop: true,
    moves: [],
    ...o,
  });

const seen = (result: Result, local = true): Observation => ({
  state: null,
  me: local ? 0 : null,
  seats: ['Ada', 'Bo'].map((name, seat) => ({ seat, name, bot: false, local: local && !seat })),
  turn: [],
  result,
  settings: {},
  day: '2026-12-30',
  seq: 1,
});
const won: Result = { winners: [0, 1], coop: 'won' };
const lost: Result = { winners: [], coop: 'lost' };
const quit: Result = { ...lost, forfeit: 1 };

describe('cooperative games', () => {
  it('start alone where they can and call the others teammates', () => {
    const m = manifest();
    expect(choicesFor(m).count).toBe(1);
    expect(choicesFor(m, { count: 3 }).count).toBe(3);
    expect(choicesFor(manifest({ seats: { min: 3, max: 8 } })).count).toBe(3);
    expect(choicesFor(manifest({ coop: false })).count).toBe(2);
    expect(seatWords(m, 2)).toEqual({ others: 'Teammate', level: 'Teammate skill' });
    expect(seatWords(m, 3).others).toBe('Teammates');
    expect(seatWords(manifest({ coop: false }), 2)).toEqual({
      others: 'Opponent',
      level: 'Difficulty',
    });
    expect(summarize(m, choicesFor(m, { count: 3 }))).toEqual([
      '3 players',
      'medium computer teammates',
    ]);
  });

  it('end with one outcome for everyone', () => {
    expect(verdict(seen(won))).toBe('You won together');
    expect(verdict(seen(lost))).toBe('You lost together');
    expect(verdict(seen(won, false))).toBe('Won together');
    expect(verdict(seen({ ...lost, label: 'Sunk' }))).toBe('Sunk');
    expect(verdict(seen(quit))).toBe('Bo forfeited');
    expect(outcome(won, { won: true })).toBe('Won');
    expect(outcome(lost, { won: false })).toBe('Lost');
    expect(outcome({ winners: [], coop: 'done' }, { won: false })).toBe('Finished');
    expect(outcome(quit, { won: false })).toBe('Ended early');
  });
});
