import { leaders, type Random, type Replays, remember, replays } from 'zolvery';
import { checkThrow, FULL, isSplit, roll, type Throw } from './lane';
import { nextBall, streak, total } from './score';

export type Call = '' | 'strike' | 'spare' | 'split' | 'gutter' | 'miss';

export interface Play {
  seat: number;
  throw: Throw;
  /** Pins standing before the throw. */
  rack: number;
  seed: number;
  /** Index of this throw among the seat's rolls. */
  n: number;
  frame: number;
  knocked: number;
  call: Call;
  /** Strikes in a row, counting this one. */
  streak: number;
}

export interface State {
  frames: number;
  rolls: number[][];
  turn: number;
  rack: number;
  seed: number;
  over: boolean;
  replays: Replays<Play>;
}

const newSeed = (random: Random) => random.int(1, 1_000_000);

export function start(seats: number, frames: number, random: Random): State {
  return {
    frames,
    rolls: Array.from({ length: seats }, () => []),
    turn: 0,
    rack: FULL,
    seed: newSeed(random),
    over: false,
    replays: replays(),
  };
}

export const frameOf = (s: State, seat: number) =>
  nextBall(s.rolls[seat], s.frames)?.frame ?? s.frames;

export function bowl(s: State, args: unknown, random: Random) {
  const t = checkThrow(args);
  const seat = s.turn;
  const mine = s.rolls[seat];
  const now = nextBall(mine, s.frames)!;
  const r = roll(s.rack, t, s.seed);
  mine.push(r.knocked);
  let call: Call = '';
  if (r.left === 0) call = now.fresh ? 'strike' : 'spare';
  else if (r.gutter) call = 'gutter';
  else if (r.knocked === 0) call = 'miss';
  else if (now.fresh && isSplit(r.left)) call = 'split';
  remember(
    s.replays,
    {
      seat,
      throw: t,
      rack: s.rack,
      seed: s.seed,
      n: mine.length - 1,
      frame: now.frame,
      knocked: r.knocked,
      call,
      streak: call === 'strike' ? streak(mine, s.frames) : 0,
    },
    12,
  );
  const next = nextBall(mine, s.frames);
  if (next && next.frame === now.frame) {
    s.rack = next.fresh ? FULL : r.left;
    if (next.fresh) s.seed = newSeed(random);
    return;
  }
  s.rack = FULL;
  s.seed = newSeed(random);
  const after = (seat + 1) % s.rolls.length;
  if (after === 0 && !next) s.over = true;
  else s.turn = after;
}

export const totals = (s: State) => s.rolls.map((r) => total(r, s.frames));
export const winners = (s: State) => leaders(totals(s));

/** Every seat's rolls as they stood before play `p`, or just after it. */
export function rollsAt(s: State, p: Play, after: boolean): number[][] {
  const recent = s.replays.recent;
  const from = recent.findIndex((q) => q.seat === p.seat && q.n === p.n);
  const cut = s.rolls.map((r) => r.length);
  for (let i = recent.length - 1; i >= from && from >= 0; i--) cut[recent[i].seat] = recent[i].n;
  if (after) cut[p.seat] = p.n + 1;
  return s.rolls.map((r, i) => r.slice(0, cut[i]));
}
