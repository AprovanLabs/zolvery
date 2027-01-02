import { defineMini, type MiniPaint, type MiniShape, type MiniSpot, type MiniTap } from 'zolvery';
import {
  apply,
  canMove,
  G,
  isOfficer,
  legalMoves,
  owner,
  type Play,
  promotes,
  QUIET_LIMIT,
  SQUARES,
  type State,
  samePath,
  side,
  tally,
  top,
} from './board';

const U = 40;
const SIDE = U * 7;
const r1 = (v: number) => Math.round(v * 10) / 10;
const rank = (p: number) => (isOfficer(p) ? 'officer' : 'soldier');
const pieces = (n: number) => (n === 1 ? '1 piece' : `${n} pieces`);

function group(list: number[]) {
  const o = list.filter(isOfficer).length;
  const s = list.length - o;
  return [s && `${s} soldier${s > 1 ? 's' : ''}`, o && `${o} officer${o > 1 ? 's' : ''}`]
    .filter(Boolean)
    .join(' and ');
}

/** The order of a column from the top down, in runs. */
function runs(col: number[]) {
  const out: string[] = [];
  for (let k = col.length - 1; k >= 0; ) {
    let j = k;
    while (j > 0 && col[j - 1] === col[k]) j--;
    const n = k - j + 1;
    out.push(`${n > 1 ? `${n} of ` : ''}{${owner(col[k])}'s} ${rank(col[k])}${n > 1 ? 's' : ''}`);
    k = j - 1;
  }
  const text = `top to bottom: ${out.join(', ')}`;
  return text.length <= 100 ? text : '';
}

const endOf = (m: Play) => m.path[m.path.length - 1];

/** Whether routes from one square are told apart by where they end. */
function direct(mine: Play[]) {
  const ends = mine.map(endOf);
  return !ends.includes(mine[0].path[0]) && new Set(ends).size === ends.length;
}

/** The fewest taps that single out a route: its two ends, or jumps until only it is left. */
function tapsFor(m: Play, mine: Play[]): number[] {
  if (direct(mine)) return [m.path[0], endOf(m)];
  let n = 2;
  while (n < m.path.length && n < 8) {
    const head = m.path.slice(0, n);
    if (mine.filter((o) => samePath(head, o.path.slice(0, n))).length === 1) break;
    n++;
  }
  return m.path.slice(0, n);
}

export default defineMini<State>({
  scored: true,
  accent: 'sky',
  things: {
    soldier: { label: 'soldier', aliases: ['man', 'pawn', 'checker', 'piece'] },
    officer: {
      label: 'officer',
      aliases: ['king', 'star', 'crowned piece'],
      about: ['moves and jumps any diagonal way'],
    },
    jump: { aliases: ['jump', 'take', 'capture'], icon: 'attack' },
  },
  view(s, { me, myTurn, result }) {
    const { board, turn, last, took, freed, promoted, quiet, over } = s;
    const live = !result && !over;
    const them = 1 - me;
    const open = live && myTurn ? legalMoves(board, me) : [];
    const mustJump = !!open[0]?.taken.length;
    const jumpers = new Set(mustJump ? open.map((m) => m.path[0]) : []);
    const at = (i: number): [number, number] => {
      const k = me === 1 ? 48 - i : i;
      return [(G.col(k) + 0.5) * U, (G.row(k) + 0.5) * U];
    };

    const shapes: MiniShape[] = [{ rect: [0, 0, SIDE, SIDE, 6], fill: 'paper' }];
    const spots: MiniSpot[] = [];
    for (const i of SQUARES) {
      const [x, y] = at(i);
      const col = board[i];
      const recent = live && last.includes(i);
      const fill: MiniPaint = jumpers.has(i)
        ? 'hold'
        : over === 'win' && side(col) === turn
          ? 'good'
          : recent
            ? 'tint'
            : 'soft';
      shapes.push({ rect: [x - U / 2 + 1, y - U / 2 + 1, U - 2, U - 2, 5], fill });
      const r: MiniSpot['r'] = [x - U / 2 + 1, y - U / 2 + 1, U - 2, U - 2];
      if (!col.length) {
        spots.push({ r, label: G.name(i), a11y: `${G.name(i)}, empty` });
        continue;
      }
      const seat = side(col);
      const p = top(col);
      const below = col.slice(0, -1);
      const own = below.filter((q) => owner(q) === seat);
      const held = below.filter((q) => owner(q) !== seat);
      const label = `${G.name(i)}, {${seat}'s} ${rank(p)}${below.length ? ` on ${pieces(below.length)}` : ''}`;
      spots.push({
        r,
        label,
        a11y: {
          label,
          thing: rank(p),
          value: col.length,
          about: [
            own.length > 0 && `${group(own)} of the same side below`,
            held.length > 0 && `holds ${group(held)} prisoner`,
            below.length > 0 && `next down is {${owner(top(below))}'s} ${rank(top(below))}`,
            below.length > 1 && runs(col),
            jumpers.has(i) && 'can jump',
          ],
        },
      });
    }
    if (live && last.length > 1) shapes.push({ path: last.flatMap(at), line: 'muted', width: 2 });

    for (const i of SQUARES) {
      const col = board[i];
      if (!col.length) continue;
      const [x, y] = at(i);
      const n = col.length - 1;
      const step = n ? Math.min(6.5, 17 / n) : 0;
      const rise = step * n;
      const rx = n ? 13 : 14;
      const ry = n ? 9 : 12;
      const base = y + rise / 2;
      for (let k = 0; k < n; k++) {
        const cy = r1(base - k * step);
        shapes.push({ oval: [x, cy, rx, ry], fill: owner(col[k]), line: 'ink', width: 1.5 });
        if (isOfficer(col[k]) && step >= 3)
          shapes.push({
            path: [x - 5, r1(cy + ry - step / 2 - 0.3), x + 5, r1(cy + ry - step / 2 - 0.3)],
            line: 'ink',
            width: 1.6,
          });
      }
      const cy = r1(base - rise);
      shapes.push({ oval: [x, cy, rx, ry], fill: side(col), line: 'ink', width: 1.8 });
      if (isOfficer(top(col))) shapes.push({ piece: { mark: 'star' }, at: [x, cy], size: 24 });
    }

    const moves = open.map((m, k): MiniTap => {
      const from = m.path[0];
      const routes = open.filter((o) => o.path[0] === from);
      const taps = tapsFor(m, routes);
      const to = endOf(m);
      const p = top(board[from]);
      const b = apply(board.slice(), m);
      const wins = !canMove(b, them);
      const n = m.taken.length;
      const free = m.taken.reduce((a, v) => a + (side(b[v]) === me ? b[v].length : 0), 0);
      const left = m.taken.filter((v) => side(b[v]) === them).length;
      const go = `${G.name(from)} to ${G.name(to)}`;
      const twin = open.some((o) => o !== m && o.path[0] === from && endOf(o) === to);
      const via = twin
        ? ` via ${m.taken.length > 5 ? `route ${k + 1}` : m.taken.map((v) => G.name(v)).join(' ')}`
        : '';
      const clash = routes.some((o) => o !== m && samePath(tapsFor(o, routes), taps));
      const what =
        n === 1 ? `the ${rank(top(board[m.taken[0]]))} on ${G.name(m.taken[0])}` : `${n} pieces`;
      return {
        path: taps.map((i) => i / 2),
        move: ['move', m.path],
        label: clash ? `Take ${n}${free ? `, free ${free}` : ''}, route ${k + 1}` : undefined,
        ask: !n
          ? 'Choose a square'
          : direct(routes)
            ? 'Choose where to land'
            : 'Choose each jump in turn',
        a11y: {
          label: n ? `Capture ${what}${via}, ${go}` : `Move ${rank(p)} from ${go}`,
          thing: n ? 'jump' : undefined,
          value: n || undefined,
          about: [
            wins && 'wins the game',
            free > 0 && `frees ${pieces(free)} of yours`,
            left > 0 && `leaves ${left} of their columns standing`,
            promotes(p, to) && 'becomes an officer',
            n > 0 && `your column grows to ${b[to].length}`,
          ],
        },
      };
    });

    const mover = over ? turn : 1 - turn;
    const end = last[last.length - 1];
    const mine = tally(board, me);
    const theirs = tally(board, them);
    const quietLeft = QUIET_LIMIT - quiet;
    const brief = freed
      ? `They freed ${freed}. `
      : took > 1
        ? `They took ${took}. `
        : promoted
          ? 'They made an officer. '
          : '';
    const prompt = !open.length
      ? ''
      : mustJump
        ? `${brief}You must jump`
        : quietLeft <= 20
          ? `Draw after ${quietLeft} more quiet moves`
          : !last.length
            ? 'Move a soldier diagonally forward'
            : `${brief}Move a piece`;
    const ending =
      over === 'win'
        ? `{${1 - turn}} {${1 - turn}:have|has} no ${tally(board, 1 - turn).free ? 'moves' : 'free pieces'} left.`
        : over === 'repeat'
          ? 'The same position came up three times.'
          : over === 'quiet'
            ? 'Thirty moves each without progress.'
            : '';
    const news = !last.length
      ? 'Captured pieces go under yours. Capture or block them all.'
      : `{${mover}} ${took ? `captured ${pieces(took)}${freed ? `, freed ${freed},` : ''} and landed on ${G.name(end)}` : `moved from ${G.name(last[0])} to ${G.name(end)}`}.${promoted ? ' A soldier became an officer.' : ''}`;
    return {
      prompt: live ? prompt : undefined,
      parts: [
        { a11y: 'Board', scene: { width: SIDE, height: SIDE, accent: 'sky', shapes, spots } },
      ],
      moves,
      a11y: {
        label: ending || news,
        about: [
          mustJump && 'you must jump',
          mine.held > 0 && `${pieces(mine.held)} of yours held prisoner`,
          theirs.held > 0 && `you hold ${pieces(theirs.held)} prisoner`,
          live && quietLeft <= 20 && `draw after ${quietLeft} more moves without progress`,
        ],
      },
    };
  },
});
