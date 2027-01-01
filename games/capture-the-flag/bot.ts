import {
  gapBetween as gap,
  type PadInput,
  type Random,
  type Seat,
  type Strength,
  toPad,
} from 'zolvery';
import { CARRYING, CHASE, help, MATE, RAID, RESCUE, SKILL, SUPPORT, think } from './brain';
import { field, home } from './field';
import {
  active,
  advance,
  flagOf,
  holder,
  open,
  playedBy,
  prize,
  type State,
  second,
  spare,
  sport,
} from './play';

export const step = (s: State, inputs: readonly unknown[], random: Random) =>
  advance(s, inputs, random, help);

/** How much a computer seat wants to steer runner `i`. */
function pull(s: State, i: number) {
  if (!active(s, i)) return -1000;
  const m = s.mind[i];
  const side = sport.sideOf(i);
  const p = s.p[i];
  if (m.j === CARRYING) return 1000;
  if (m.j === CHASE && m.o >= 0)
    return (holder(flagOf(s, side)) === m.o ? 700 : 380) - gap(p, s.p[m.o]) * 0.5;
  if (m.j === RAID) return 400 - gap(p, field.goal(side)) * 0.3;
  if (m.j === RESCUE) return 250;
  if (m.j === SUPPORT) return 150;
  return 100;
}

export function choose(s: State, seat: Seat, strength: Strength): PadInput {
  const t = s.seats[seat];
  // Teammates added beside a person play steadily whatever the difficulty.
  const k =
    s.squad && seat >= s.squad.n && !s.level[t.side] ? MATE : (SKILL[strength] ?? SKILL.medium);
  const pad = (
    x: number,
    y: number,
    more: { taps?: number; altTaps?: number; swapTaps?: number; pick?: number } = {},
  ) => toPad({ x, y, taps: t.taps, altTaps: t.alts, swapTaps: t.swaps, ...more });
  if (s.phase !== 'play' || s.over) return pad(0, 0);
  const i = t.on;
  const f = prize(s, t.side);

  if (t.lock === 0 && holder(f) !== i && s.p[i].dash === 0 && (s.t + seat) % 10 === 0) {
    let best = i;
    let top = pull(s, i) + 120;
    for (const j of open(s, seat)) {
      const v = pull(s, j);
      if (v > top) {
        top = v;
        best = j;
      }
    }
    if (best !== i) return pad(0, 0, { swapTaps: t.swaps + 1, pick: best });
  }
  if (!active(s, i)) return pad(0, 0);

  const mv = think(s, i, k);
  if (mv.toss >= 0) return pad(mv.dx, mv.dy, { swapTaps: t.swaps + 1, pick: mv.toss });
  // Ask a teammate for the flag when wide open at the line.
  if (
    f.has >= 0 &&
    f.has !== i &&
    !t.ask &&
    s.mind[i].j === SUPPORT &&
    (s.t + seat) % 60 === 0 &&
    home(t.side, s.p[i]) &&
    spare(s, t.side, s.p[f.has], s.p[i]) > 40 &&
    second(s, seat) === 'Call'
  )
    return pad(mv.dx, mv.dy, { altTaps: t.alts + 1 });
  return pad(mv.dx * mv.v, mv.dy * mv.v, mv.dash ? { taps: t.taps + 1 } : {});
}

playedBy(choose);
