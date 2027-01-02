import {
  defineMini,
  type MiniCell,
  type MiniMove,
  type MiniPart,
  type Move,
  miniGrid,
  miniSteps,
  type Steps,
} from 'zolvery';
import {
  along,
  creaseOf,
  FLOWER,
  type Fold,
  foldName,
  folds,
  type Paper,
  seen,
  THORN,
  tally,
  WAYS,
  WINDOW,
  writeFold,
} from './paper';
import { now } from './play';

const SIDE = ['left', 'top', 'right', 'bottom'];
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export default defineMini<Paper & Steps<Fold>>({
  accent: 'rose',
  watch: false,
  things: {
    bloom: { label: 'flower', about: ['must stay in view'], aliases: ['blossom', 'rose'] },
    thorn: { label: 'thorn', about: ['must be covered'], aliases: ['spike', 'bramble'] },
    window: {
      label: 'window',
      about: ['a hole cut in the paper'],
      aliases: ['hole', 'cutout'],
    },
  },
  view(p, { result, myTurn }) {
    const s = now(p, p.steps);
    const n = p.steps.length;
    const left = p.folds - n;
    const t = tally(p, s);
    const lost = t.flowers - t.showing;
    const thorns = t.thorns - t.hidden;
    const live = myTurn && !result;

    const cell = (i: number): MiniCell => {
      const v = seen(p, s.stacks[i]);
      const covered = v.buried > 0 && `covers ${many(v.buried, 'flower')}`;
      const through = v.through && 'seen through a window';
      const base: MiniCell = {
        ...(v.through && !v.buried && { tint: 'accent' }),
        ...(v.buried > 0 && { alert: true, tint: 'bad' }),
        ...(v.layers > 1 && !v.buried && !v.through && { tint: 'quiet' }),
      };
      if (v.mark === WINDOW) return { art: 'window' };
      if (v.mark === FLOWER)
        return {
          ...base,
          won: !!result,
          piece: { art: 'bloom', a11y: { thing: 'bloom', about: [through, covered] } },
        };
      if (v.mark === THORN)
        return {
          ...base,
          piece: { art: 'thorn', a11y: { thing: 'thorn', about: [through, covered] } },
        };
      return { ...base, a11y: { label: 'blank paper', about: [through, covered] } };
    };

    const moves: MiniMove[] = [];
    if (live && left > 0 && !lost) {
      for (const turn of folds(s)) {
        const len = along(s, turn.way);
        const c = creaseOf(s, turn);
        const across = turn.way % 2 ? s.cols : s.rows;
        const fwd = turn.way < 2;
        const a11y = {
          // "Fold" alone reads as giving up a hand of cards.
          label: foldName(turn).replace('Fold', 'Turn'),
          icon: WAYS[turn.way],
          aliases: [
            foldName(turn).toLowerCase(),
            `fold ${SIDE[turn.way]} ${turn.size}`,
            turn.size === 1 && `fold the ${SIDE[turn.way]} edge`,
            turn.size * 2 === len && `fold in half ${WAYS[turn.way]}`,
          ].filter((a): a is string => !!a),
          about: [
            `${turn.way % 2 ? 'between rows' : 'between columns'} ${c} and ${c + 1}`,
            turn.size * 2 > len && 'hangs past the far edge',
          ],
        };
        const move: Move = ['step', [[n, [writeFold(turn)]]]];
        // Carry a square beside the crease onto the square across it.
        const from = fwd ? c - 1 : c;
        const to = fwd ? c : c - 1;
        for (let k = 0; k < across; k++) {
          const at = (i: number) => (turn.way % 2 ? i * s.cols + k : k * s.cols + i);
          moves.push({ from: at(from), to: at(to), move, ask: 'Fold it onto which square?', a11y });
        }
      }
    }

    const parts: MiniPart[] = [
      {
        a11y: 'Paper',
        directions: false,
        ...miniGrid(s.rows, s.cols, cell, { look: 'framed', accent: 'rose' }),
      },
    ];
    if (live)
      parts.push({
        id: 'tools',
        a11y: 'Controls',
        choices: {
          look: 'chips',
          cols: 2,
          items: [
            { id: 'undo', label: 'Undo' },
            { id: 'hint', label: 'Hint' },
          ],
        },
      });

    const prompt = result
      ? 'Every thorn is hidden'
      : lost
        ? 'A flower is covered. Undo'
        : !left
          ? 'Out of folds. Undo one'
          : `${many(thorns, 'thorn')} left. Fold a square over`;
    return {
      score: many(left, 'fold'),
      prompt,
      a11y: {
        label: `${t.showing} of ${many(t.flowers, 'flower')} showing`,
        about: ['cover every thorn', 'keep every flower in view', 'the folded side lands on top'],
      },
      parts,
      moves,
      ...miniSteps(p, {
        reset: true,
        at: { undo: 'tools:undo', hint: 'tools:hint' },
        says: {
          undo: { label: 'Undo the last fold', aliases: ['unfold'] },
          clear: { label: 'Start over', aliases: ['reset', 'unfold everything'] },
          hint: { label: 'Get a hint', about: ['makes the next fold for you'] },
        },
      }),
    };
  },
});
