// Mini mode for a device that holds only what its player sees of a match.
import type { Observation } from '../../api';
import type { Manifest, Match } from '../protocol';
import { type Rules, RulesError } from '../rules';
import { type MiniSeatLook, type SeatMini, seatMini } from './play';

/**
 * `seatMini()` for the seat an observation belongs to, wherever the match runs.
 * The caller plays any move through its `MatchHost`.
 */
export async function observedMini(
  rules: Rules,
  m: Manifest,
  seen: Observation,
  look: Partial<Omit<MiniSeatLook, 'view' | 'watching'>> = {},
): Promise<SeatMini> {
  if (seen.me === null) throw new RulesError('Spectators have no seat in this match');
  // Mini views read only these public fields. The rest stays empty.
  const match: Match = {
    seed: '',
    cursor: 0,
    day: seen.day,
    seats: seen.seats.map((s) => ({ name: s.name, bot: s.bot ? 'medium' : null })),
    settings: seen.settings,
    daily: seen.daily,
    content: null,
    state: null,
    turn: seen.turn,
    result: seen.result,
    seq: seen.seq,
    step: 0,
  };
  return seatMini(rules, m, match, seen.me, { cell: null, ...look, view: seen.state ?? null });
}
