import { defineMini, type MiniPlace, type MiniTap, type Places } from 'zolvery';
import { CIRCUITS, g, legal, PIECES, QUIET_LIMIT, type State, trailOf, winner } from './board';

type Spot = [number, number];
// Flatter loops than true circles leave more room for the points.
const FLAT = 0.55;
const EDGE = 2 * FLAT + 0.15;
const SIZE = 5 + EDGE * 2;
const STEPS = 12;
const r2 = (v: number) => Math.round(v * 100) / 100;
const squeeze = (v: number) => r2(EDGE + (v < 0 ? v * FLAT : v > 5 ? 5 + (v - 5) * FLAT : v));
const spot = (x: number, y: number): Spot => [squeeze(x), squeeze(y)];

const BENDS: Spot[] = [];
const LINKS: (readonly [number, number])[] = [...g.links];
CIRCUITS.forEach((line, c) => {
  for (let k = 0; k < 4; k++) {
    const a = line[(k * 6 + 23) % 24];
    const b = line[k * 6];
    const cx = g.col(a) < 3 ? 0 : 5;
    const cy = g.row(a) < 3 ? 0 : 5;
    const from = Math.atan2(g.row(a) - cy, g.col(a) - cx);
    const to = Math.atan2(g.row(b) - cy, g.col(b) - cx);
    const short = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    const turn = short - Math.sign(short) * 2 * Math.PI;
    const ids = [a];
    for (let s = 1; s < STEPS; s++) {
      const t = from + (turn * s) / STEPS;
      ids.push(36 + BENDS.length);
      BENDS.push(spot(cx + (c + 1) * Math.cos(t), cy + (c + 1) * Math.sin(t)));
    }
    ids.push(b);
    for (let i = 1; i < ids.length; i++) LINKS.push([ids[i - 1], ids[i]]);
  }
});
const SHAPE: Places = {
  width: r2(SIZE),
  height: r2(SIZE),
  at: g.cells.map((i) => spot(g.col(i), g.row(i))),
  bends: BENDS,
};

export default defineMini<State>({
  scored: true,
  accent: 'sand',
  lines: 0,
  things: {
    piece: { label: 'piece', aliases: ['stone', 'counter', 'man'] },
    loop: { aliases: ['go around the loop', 'loop around', 'take'], icon: 'attack' },
  },
  view(s, { me, myTurn, result }) {
    const { board, turn, taken, goal, last, quiet, over } = s;
    const live = !result && !over;
    const prev = 1 - turn;
    const open = live && myTurn ? legal(board, me) : [];
    const hunters = new Set(open.filter((m) => m.run).map((m) => m.from));

    const cells = board.map((p, i): MiniPlace => {
      const ready = hunters.has(i);
      return {
        label: p ? `${g.name(i)}, {${p - 1}'s} piece` : g.name(i),
        tint: ready ? 'hold' : undefined,
        last: live && !ready && !!last && (last.to === i || last.from === i),
        won: over === 'taken' && last?.to === i,
        piece: p
          ? { seat: p - 1, a11y: { thing: 'piece', about: [ready && 'can capture'] } }
          : undefined,
      };
    });

    const moves = open.map(({ from, to, run }): MiniTap => {
      const move: [string, { from: number; to: number }] = ['move', { from, to }];
      if (!run)
        return {
          from,
          to,
          move,
          ask: hunters.has(from) ? 'Capture or step' : 'Where to?',
          a11y: `Move ${g.name(from)} to ${g.name(to)}`,
        };
      const loops = trailOf(run).filter((i) => i < 0).length;
      return {
        from,
        to,
        move,
        ask: 'Capture or step',
        a11y: {
          label: `Capture ${g.name(to)} from ${g.name(from)}`,
          thing: 'loop',
          about: [
            `goes around ${loops === 1 ? '1 loop' : `${loops} loops`}`,
            taken[me] + 1 >= goal ? 'wins the game' : `${taken[me] + 1} of ${goal} captured`,
          ],
        },
      };
    });

    const left = QUIET_LIMIT - quiet;
    const ending = !over
      ? ''
      : over === 'taken'
        ? goal === PIECES
          ? 'Every piece is captured.'
          : `${goal} pieces captured.`
        : over === 'stuck'
          ? `{${turn}} {${turn}:have|has} no moves left.`
          : `${over === 'repeat' ? 'Same position three times.' : 'No capture for 20 moves each.'} ${winner(s) < 0 ? 'A draw.' : 'More captures wins.'}`;
    const news = !last
      ? `Capture ${goal} pieces by going around the loops.`
      : last.run
        ? `{${prev}} captured the piece on ${g.name(last.to)} from ${g.name(last.from)}.`
        : `{${prev}} moved from ${g.name(last.from)} to ${g.name(last.to)}.`;
    return {
      prompt: !live
        ? undefined
        : !open.length
          ? ''
          : hunters.size
            ? 'Can capture'
            : !last
              ? `Capture ${goal}`
              : `First to ${goal}`,
      parts: [
        {
          a11y: 'Board',
          track: {
            places: SHAPE,
            cells,
            links: LINKS,
            look: 'dots',
            flip: me === 1,
          },
        },
      ],
      moves,
      a11y: {
        label: ending || news,
        about: [
          live && `first to capture ${goal} wins`,
          hunters.size > 0 &&
            (hunters.size === 1
              ? '1 of your pieces can capture'
              : `${hunters.size} of your pieces can capture`),
          live &&
            left <= 10 &&
            `the game ends after ${left === 1 ? '1 more move' : `${left} more moves`} without a capture`,
        ],
      },
    };
  },
});
