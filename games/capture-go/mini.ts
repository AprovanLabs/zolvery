import {
  defineMini,
  type MiniPart,
  type MiniPiece,
  type MiniPlace,
  type MiniTap,
  type Places,
} from 'zolvery';
import { group, liberties, limit, outcome, put, type State, shape } from './board';

const stones = (n: number) => `${n} stone${n === 1 ? '' : 's'}`;
const stone = (seat: number): MiniPiece => ({ tone: seat ? 'light' : 'dark' });

function layout(n: number) {
  const { g } = shape(n);
  const links: [number, number][] = [];
  for (let k = 0; k < n; k++)
    links.push([g.at(k, 0), g.at(k, n - 1)], [g.at(0, k), g.at(n - 1, k)]);
  // The larger board leaves no room for a button below, so Pass stands beside it.
  const side = n > 7;
  const pad = side ? 0.45 : 0.5;
  const at: [number, number][] = g.cells.map((i) => [g.col(i) + pad, g.row(i) + pad]);
  if (side) at.push([n + pad + 0.1, n - 1 + pad]);
  const span = n - 1 + pad * 2;
  const places: Places = { width: side ? span + 1.1 : span, height: span, at };
  return { links, places, side };
}
const LAYOUTS: Record<number, ReturnType<typeof layout>> = { 7: layout(7), 9: layout(9) };

export default defineMini<State>({
  scored: true,
  accent: 'sand',
  lines: 0,
  things: {
    stone: { label: 'stone', aliases: ['piece', 'counter'] },
    take: { aliases: ['take', 'surround'], icon: 'attack' },
    atari: { aliases: ['atari', 'threaten'], icon: 'attack' },
    save: { aliases: ['save', 'escape', 'rescue', 'extend'], icon: 'defend' },
    pass: { aliases: ['skip'] },
  },
  view(s, { me, myTurn, result, settings }) {
    const { size, goal, board, turn, taken, ko, last, lost, passes, moves: played } = s;
    const { g, near } = shape(size);
    const { links, places, side } = LAYOUTS[size];
    const over = outcome(s);
    const live = !result && !over;
    const acting = live && myTurn;
    const warn = settings?.warn !== false;
    const prev = 1 - turn;
    const color = turn + 1;

    const libs = g.fill(0);
    const sizes = g.fill(0);
    for (const i of g.cells) {
      if (!board[i] || libs[i]) continue;
      const grp = group(near, board, i);
      for (const p of grp.stones) {
        libs[p] = grp.libs.length;
        sizes[p] = grp.stones.length;
      }
    }
    const danger = (p: number) => g.cells.filter((i) => board[i] === p && libs[i] === 1).length;
    const mine = danger(me + 1);
    const theirs = danger(2 - me);

    const cells: MiniPlace[] = board.map((p, i) => {
      if (!p) {
        const gone = lost.includes(i);
        const barred = live && i === ko;
        return {
          label: gone ? `${g.name(i)}, captured` : g.name(i),
          tint: gone ? (over ? 'bad' : 'accent') : undefined,
          piece: gone ? { mark: 'cross' } : undefined,
          a11y: barred ? { about: ['ko: play elsewhere before taking back here'] } : undefined,
        };
      }
      const risk = warn && live && libs[i] === 1;
      return {
        label: `${g.name(i)}, {${p - 1}'s} stone`,
        alert: risk,
        last: i === last,
        piece: {
          ...stone(p - 1),
          label: risk ? '!' : i === last ? '•' : undefined,
          a11y: {
            thing: 'stone',
            about: [
              sizes[i] > 1 && `in a group of ${sizes[i]}`,
              warn &&
                live &&
                (libs[i] === 1 ? 'in danger, one liberty left' : `${libs[i]} liberties`),
            ],
          },
        },
      };
    });

    const moves: MiniTap[] = [];
    let canTake = false;
    if (acting)
      for (const i of g.cells) {
        if (board[i] || i === ko) continue;
        const b = board.slice();
        const got: number[] = [];
        if (!put(near, b, i, color, got)) continue;
        const n = got.length;
        if (n) canTake = true;
        const wins = taken[me] + n >= goal;
        let threatened = 0;
        let saved = 0;
        const seen = new Set<number>();
        for (const q of near[i]) {
          if (seen.has(q) || !board[q]) continue;
          if (board[q] === color) {
            if (libs[q] === 1 && liberties(near, b, i, 2) > 1) saved = sizes[q];
          } else if (b[q] && libs[q] === 2 && liberties(near, b, q, 2) === 1) {
            threatened += sizes[q];
            for (const x of group(near, board, q).stones) seen.add(x);
          }
        }
        const joins = near[i].some((q) => board[q] === color);
        moves.push({
          to: i,
          move: ['place', i],
          unmarked: !(warn && n),
          a11y: {
            label: n ? `Capture ${stones(n)} at ${g.name(i)}` : `Place on ${g.name(i)}`,
            thing: n ? 'take' : warn && threatened ? 'atari' : warn && saved ? 'save' : undefined,
            icon: n ? 'attack' : warn && (threatened || saved) ? undefined : 'place',
            value: n || undefined,
            about: [
              wins && 'wins the game',
              n > 0 && !wins && `${taken[me] + n} of ${goal} captured`,
              warn && !wins && threatened > 0 && `puts ${stones(threatened)} in danger`,
              warn && !wins && saved > 0 && `gets ${stones(saved)} out of danger`,
              warn &&
                !wins &&
                liberties(near, b, i, 2) === 1 &&
                'leaves your stones here with one liberty',
              !n && !threatened && !saved && joins && 'joins your stones',
            ],
          },
        });
      }

    const parts: MiniPart[] = [
      {
        a11y: 'Board',
        track: { places, cells, links, look: side ? 'tiles' : 'none', upright: true },
      },
    ];
    if (side) {
      for (const c of cells) c.bare = true;
      cells.push(live ? { text: 'Pass', label: 'Pass', a11y: { thing: 'pass' } } : { off: true });
    } else if (live)
      parts.push({
        id: 'turn',
        choices: {
          items: [
            {
              id: 'pass',
              label: passes && acting ? 'Pass and end the game' : 'Pass',
              main: acting && !moves.length,
            },
          ],
        },
      });
    const left = limit(size) - played;
    if (acting) {
      const ends = passes > 0 || left === 1;
      moves.push({
        to: side ? size * size : 'turn:pass',
        move: ['pass'],
        unmarked: true,
        a11y: {
          label: 'Pass',
          thing: 'pass',
          about: [
            ends && 'ends the game',
            ends &&
              (taken[me] > taken[1 - me]
                ? 'you win'
                : taken[me] < taken[1 - me]
                  ? 'you lose'
                  : 'a draw'),
          ],
        },
      });
    }

    const stuck = acting && moves.length === 1;
    const prompt = !acting
      ? ''
      : stuck
        ? 'No moves'
        : passes
          ? 'They passed'
          : warn && canTake
            ? 'Capture open'
            : warn && mine
              ? 'In danger!'
              : lost.length
                ? `Lost ${lost.length}`
                : left <= 10
                  ? `${left} left`
                  : goal === 1
                    ? 'Capture 1'
                    : `First to ${goal}`;
    const ending = !over
      ? ''
      : taken[prev] >= goal
        ? `{${prev}} captured ${stones(taken[prev])}.`
        : `${passes >= 2 ? 'Both players passed.' : 'The move limit is up.'} ${over.winners.length ? 'More captures wins.' : "It's a draw."}`;
    const news = lost.length
      ? `{${prev}} captured ${stones(lost.length)} at ${g.name(last)}.`
      : passes
        ? `{${prev}} passed. Passing too ends the game.`
        : last >= 0
          ? `{${prev}} placed on ${g.name(last)}.`
          : `Surround and capture ${stones(goal)} to win.`;
    return {
      prompt: live ? prompt : undefined,
      parts,
      moves,
      sides: [stone(0), stone(1)],
      a11y: {
        label: ending || news,
        about: [
          live && `first to capture ${stones(goal)} wins`,
          warn && live && mine > 0 && `${stones(mine)} of yours in danger`,
          warn && live && theirs > 0 && `${stones(theirs)} of {${1 - me}'s} in danger`,
          live && ko >= 0 && `${g.name(ko)} is barred this turn by the ko rule`,
          live && left <= 10 && `${left} ${left === 1 ? 'move' : 'moves'} left`,
        ],
      },
    };
  },
});
