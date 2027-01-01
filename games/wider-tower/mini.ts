import {
  defineMini,
  type MiniA11y,
  type MiniChoice,
  type MiniMove,
  type MiniPaint,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
} from 'zolvery';
import {
  fromOf,
  gathered,
  legal,
  type Pegs,
  replay,
  solve,
  stranded,
  toOf,
  top,
  WIDEST,
} from './tower';

interface State {
  start: Pegs;
  goal: number;
  known: number[];
  path: number[];
  hints: number;
}

const NAMES = ['left', 'middle', 'right'];
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const many = (n: number, t: string) => `${n} ${t}${n === 1 ? '' : 's'}`;
const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 3)}...` : t);

/** True when a short search proves the tower can't be solved from here. */
function dead(pegs: Pegs, goal: number) {
  if (stranded(pegs, goal)) return true;
  const r = solve(pegs, goal, 120);
  return !r.path && !r.cut;
}

export default defineMini<State>({
  watch: 7,
  accent: 'sea',
  things: {
    goal: { aliases: ['goal', 'flag', 'flagged peg', 'home'], about: ['every disc belongs here'] },
    peg: { aliases: ['post', 'rod', 'stack'] },
    disc: { aliases: ['ring', 'disk'] },
  },
  view(s, { myTurn, result, watching, room }) {
    const live = myTurn && !result && !watching;
    const small = room === 'watch';
    const { start, goal, known, path, hints } = s;
    const pegs = replay(start, path);
    const par = known.length;
    const n = path.length;
    const last = n ? path[n - 1] : -1;
    const count = start.reduce((t, p) => t + p.length, 0);
    const home = pegs[goal].length;
    const steps = live ? legal(pegs) : [];
    const stuck = live && n > 0 && dead(pegs, goal);
    const peg = (i: number) => (i === goal ? 'goal peg' : `${NAMES[i]} peg`);

    const W = small ? 270 : 300;
    const COL = W / 3;
    const H = small ? 150 : 196;
    const HEAD = small ? 22 : 28;
    const BASE = H - 10;
    const DH = Math.min(30, Math.floor((BASE - HEAD - 8) / Math.max(count, 4)));
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });

    pegs.forEach((stack, i) => {
      const x = i * COL;
      const cx = x + COL / 2;
      const isGoal = i === goal;
      const r: MiniSpot['r'] = [x + 3, 2, COL - 6, H - 4];
      shapes.push({ rect: [...r, 12], fill: isGoal ? 'tint' : 'soft' });
      shapes.push({ rect: [cx - 3, HEAD + 2, 6, BASE - HEAD - 6, 3], fill: 'faint' });
      shapes.push({ rect: [x + 8, BASE - 6, COL - 16, 7, 3.5], fill: 'ink' });
      if (isGoal) {
        const fy = HEAD / 2 + 2;
        const fx = cx - (small ? 27 : 23);
        shapes.push({ path: [fx, fy + 8, fx, fy - 8], line: 'ink', width: 2.5 });
        shapes.push({
          path: [fx, fy - 8, fx + 11, fy - 8, fx + 8, fy - 3.5, fx + 11, fy + 1, fx, fy + 1],
          closed: true,
          fill: 'ink',
          line: 'ink',
          width: 1.5,
        });
        text('Goal', cx + 8, fy, small ? 18 : 15, 'deep');
      }
      if (i === (goal === 0 ? 2 : 0))
        text(`Par ${par}`, cx, HEAD / 2 + 2, small ? 17 : 14, 'muted');
      stack.forEach((d, j) => {
        const w = Math.round(30 + ((Math.min(d, WIDEST) - 1) / (WIDEST - 1)) * (COL - 44));
        const y = BASE - 7 - (j + 1) * DH;
        const fill: MiniPaint = d >= WIDEST ? (isGoal ? 'ink' : 'bad') : result ? 'good' : 'accent';
        shapes.push({ rect: [cx - w / 2, y + 1, w, DH - 2, 7], fill, line: 'ink', width: 2 });
        text(
          String(d),
          cx,
          y + DH / 2,
          Math.min(small ? 20 : 18, DH - (small ? 4 : 6)),
          fill === 'ink' ? 'paper' : 'ink',
        );
      });
      const d = top(stack);
      spots.push({
        id: `p${i}`,
        r,
        label: `${cap(NAMES[i])} peg${isGoal ? ', goal' : ''}`,
        a11y: {
          label: clip(
            `${cap(NAMES[i])} peg${isGoal ? ' (goal)' : ''}: ${stack.length ? `disc${stack.length > 1 ? 's' : ''} ${stack.join(', ')}` : 'empty'}`,
            80,
          ),
          thing: isGoal ? 'goal' : 'peg',
          value: d || undefined,
          about: [
            stack.length > 1 && `listed from the bottom; ${d} is on top`,
            d >= WIDEST && `the ${WIDEST} is too wide to move`,
            d >= WIDEST && !isGoal && 'stranded off the goal',
            !result && last >= 0 && toOf(last) === i && `the ${d} just moved here`,
          ],
        },
      });
    });

    const moves: MiniMove[] = steps.map((m) => {
      const a = fromOf(m);
      const b = toOf(m);
      const d = top(pegs[a]);
      const under = top(pegs[b]);
      const grown = d + 1;
      const wins = b === goal && home === count - 1;
      const below = pegs[a][pegs[a].length - 2];
      return {
        from: `scene:p${a}`,
        to: `scene:p${b}`,
        move: ['shift', m],
        ask: small ? `Grows to ${grown}` : `Where does the ${d} go? It grows to ${grown}`,
        a11y: {
          label: `Move the ${d} from the ${peg(a)} to the ${peg(b)}`,
          icon: b < a ? 'left' : 'right',
          thing: 'disc',
          value: grown,
          about: [
            `grows to ${grown}`,
            under ? `lands on the ${under}` : 'lands on an empty peg',
            grown >= WIDEST &&
              (b === goal ? "can't move again" : "can't move again and is stranded off the goal"),
            wins ? 'solves the tower' : below ? `uncovers the ${below}` : `empties the ${peg(a)}`,
          ],
        },
      };
    });

    const parts: MiniPart[] = [
      {
        a11y: {
          label: `Three pegs; the ${NAMES[goal]} peg is the goal`,
          about: [
            'a disc lands only on an empty peg or a wider disc',
            'each move widens the disc by one',
            pegs[goal][0] >= WIDEST && `dark discs are ${WIDEST}s that stay put`,
          ],
        },
        scene: { width: W, height: H, accent: 'sea', shapes, spots },
      },
    ];
    if (live) {
      const menu = small && n > 0 ? { ask: 'Hint or reset?' } : null;
      const items: MiniChoice[] = small
        ? [
            { id: 'undo', label: 'Undo', a11y: 'Undo' },
            { id: 'hint', label: menu ? 'More' : 'Hint', a11y: menu ? 'Hint or reset' : 'Hint' },
          ]
        : [
            { id: 'undo', label: 'Undo', a11y: 'Undo' },
            { id: 'reset', label: 'Reset', a11y: 'Reset' },
            { id: 'hint', label: 'Hint', a11y: 'Hint' },
          ];
      parts.push({
        id: 'act',
        a11y: 'Actions',
        choices: { items, cols: items.length, most: items.length, look: 'chips' },
      });
      const hint: MiniA11y = {
        label: 'Play a hint move',
        icon: 'choose',
        about: ['makes the next move toward the goal, undoing moves first if needed'],
      };
      const reset: MiniA11y = {
        label: 'Reset the tower',
        icon: 'undo',
        about: [`takes back ${many(n, 'move')}`],
      };
      if (n) moves.push({ to: 'act:undo', move: ['undo'], a11y: 'Undo the last move' });
      if (n && !small) moves.push({ to: 'act:reset', move: ['clear'], a11y: reset });
      moves.push({
        to: 'act:hint',
        move: ['hint'],
        ...(menu && { ...menu, label: 'Hint' }),
        a11y: hint,
      });
      if (menu)
        moves.push({ to: 'act:hint', move: ['clear'], ...menu, label: 'Reset', a11y: reset });
    }

    let prompt = '';
    if (result) prompt = n > par ? `${n - par} over par` : 'Right on par';
    else if (watching) prompt = `${home} of ${count} on the goal`;
    else if (live) {
      if (stuck)
        prompt = small
          ? 'Dead end'
          : stranded(pegs, goal)
            ? `A ${WIDEST} is stranded. Undo to try again`
            : 'Dead end. Undo to try another way';
      else if (last >= 0) {
        const d = top(pegs[toOf(last)]);
        prompt = small
          ? `Grew to ${d}`
          : d >= WIDEST
            ? `The 8 grew to ${WIDEST} and stays put`
            : `The ${d - 1} grew to ${d}`;
      } else prompt = small ? 'Fill the goal' : 'Gather every disc on the goal peg';
    }

    return {
      score: n < 100000 && !small ? `${n} move${n === 1 ? '' : 's'}` : n,
      prompt,
      a11y: {
        label: gathered(pegs, goal)
          ? `Solved in ${many(n, 'move')}. Par is ${par}.`
          : `${home} of ${many(count, 'disc')} on the goal, the ${NAMES[goal]} peg. ${many(n, 'move')} made; par is ${par}.`,
        about: [
          !result && `a disc that grows to ${WIDEST} can't move again`,
          stuck && 'this position is a dead end',
          hints > 0 && `${many(hints, 'hint')} used`,
        ],
      },
      parts,
      moves,
    };
  },
});
