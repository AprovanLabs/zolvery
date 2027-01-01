import { defineMini, type MiniMove, type MiniShape, type MiniSpot, ORTHO } from 'zolvery';
import { ahead, type Garden, g, N, ROCK, WORTH, walk } from './garden';

type Seen = Garden & { best: number[] | null; steps: number[]; done: boolean };

const WAYS = ['up', 'right', 'down', 'left'] as const;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

const W = 72;
const H = 50;

export default defineMini<Seen>({
  accent: 'sky',
  things: {
    can: { label: 'your watering can', aliases: ['can', 'you'], about: ['drips once every step'] },
    tap: { label: 'tap', about: ['where the can started'], aliases: ['faucet', 'start'] },
    rock: { label: 'rock', about: ['blocks the way'], aliases: ['stone'] },
    flower: { label: 'flower', aliases: ['plant', 'sprout', 'bud'] },
    bloom: {
      label: 'flower in bloom',
      about: ['one more drop floods it'],
      aliases: ['blooming flower'],
    },
    wave: {
      label: 'flooded flower',
      about: ['got too much water'],
      aliases: ['drowned flower', 'overwatered'],
    },
    reset: { icon: 'undo', about: ['takes the can back to the tap'], aliases: ['reset', 'clear'] },
    finish: { icon: 'score', about: ['ends the game with this score'], aliases: ['done', 'stop'] },
  },
  view(s, { result }) {
    const w = walk(s, s.steps);
    const n = s.steps.length;
    const open = result ? [] : ahead(s, s.steps);

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const mid = (i: number): [number, number] => [g.col(i) * W + W / 2, g.row(i) * H + H / 2];
    for (const i of g.cells) {
      const need = s.bed[i];
      const wet = w.wet[i];
      const here = i === w.at;
      const can = open.includes(i);
      const fill =
        here && !result
          ? 'hold'
          : need === ROCK
            ? 'soft'
            : need > 0 && wet > need
              ? '#ffd7d5'
              : need > 0 && wet === need
                ? '#c7eeda'
                : wet
                  ? 'tint'
                  : 'paper';
      shapes.push({
        rect: [g.col(i) * W + 2, g.row(i) * H + 2, W - 4, H - 4, 8],
        fill,
        line: can ? 'deep' : here ? 'ink' : 'faint',
        width: can ? 3.5 : 1.5,
      });
    }
    if (n) shapes.push({ path: [s.tap, ...s.steps].flatMap(mid), line: 'accent', width: 5 });
    for (const i of g.cells) {
      const need = s.bed[i];
      const wet = w.wet[i];
      const here = i === w.at;
      const [x, y] = mid(i);
      const where = `Row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
      const r: [number, number, number, number] = [g.col(i) * W, g.row(i) * H, W, H];
      const spot = (what: string, thing?: string, about: (string | false)[] = [], value?: number) =>
        spots.push({
          r,
          label: `${where}, ${what}`,
          a11y: { label: `${where}, ${what}`, thing, about, value },
        });
      if (need === ROCK) {
        shapes.push({ art: 'rock', at: [x, y], size: 34 });
        spot('rock', 'rock');
      } else if (need <= 0) {
        if (here) {
          shapes.push({ art: 'can', at: [x, y], size: 42 });
          spot('your watering can', 'can');
        } else if (i === s.tap) {
          shapes.push({ art: 'tap', at: [x, y], size: 34 });
          spot('tap', 'tap');
        } else {
          if (open.includes(i)) shapes.push({ circle: [x, y, 6], fill: 'deep' });
          spot(wet ? 'wet soil' : 'soil');
        }
      } else {
        const worth = WORTH[need];
        const sunk = wet > need;
        const bloom = wet === need;
        shapes.push({
          art: here ? 'can' : sunk ? 'wave' : bloom ? { name: 'flower', tone: 'pink' } : 'sprout',
          at: [x - 15, y - 7],
          size: 28,
        });
        shapes.push({
          text: String(worth),
          at: [x + 16, y - 6],
          size: 22,
          fill: sunk ? 'muted' : 'ink',
        });
        for (let k = 0; k < need; k++)
          shapes.push({
            circle: [x + (k - (need - 1) / 2) * 14, y + 14, 5],
            fill: k < wet ? 'deep' : 'paper',
            line: 'deep',
            width: 2,
          });
        const what = sunk ? 'flooded flower' : bloom ? 'flower in bloom' : 'flower';
        spot(
          here ? `can on a ${what}` : what,
          sunk ? 'wave' : bloom ? 'bloom' : 'flower',
          [
            !sunk && !bloom && `needs ${plural(need - wet, wet ? 'more drop' : 'drop')}`,
            !sunk && `worth ${plural(worth, 'point')}`,
          ],
          sunk ? 0 : worth,
        );
      }
    }

    const moves: MiniMove[] = open.map((to) => {
      const d = WAYS[ORTHO.findIndex((o) => g.step(w.at, o) === to)];
      const need = s.bed[to];
      const wet = w.wet[to] + 1;
      const worth = WORTH[need];
      const onto =
        need > 0
          ? wet > need
            ? wet === need + 1
              ? ' onto a bloom'
              : ' onto a flooded flower'
            : ' onto a flower'
          : to === s.tap
            ? ' to the tap'
            : '';
      return {
        to,
        move: ['walk', [to]],
        a11y: {
          label: `Go ${d}${onto}`,
          icon: d,
          value: need > 0 && wet <= need ? worth : 0,
          about: [
            need > 0 &&
              (wet === need
                ? `blooms for ${plural(worth, 'point')}`
                : wet === need + 1
                  ? `floods it and loses ${plural(worth, 'point')}`
                  : wet < need && `leaves it needing ${plural(need - wet, 'more drop')}`),
            w.left === 1 && 'uses your last drop',
          ],
        },
      };
    });
    if (n) {
      moves.push({ to: 'choices:undo', move: ['walk', [-1]], a11y: 'Undo the last step' });
      moves.push({
        to: 'choices:reset',
        move: ['walk', [-2]],
        a11y: { label: 'Start over', thing: 'reset' },
      });
      moves.push({
        to: 'choices:finish',
        move: ['finish'],
        a11y: {
          label: `Finish with ${plural(w.score, 'point')}`,
          thing: 'finish',
          about: [w.left > 0 && `${plural(w.left, 'drop')} unused`],
        },
      });
    }

    const top = s.best ? walk(s, s.best).score : null;
    const need = s.bed[w.at];
    const wet = w.wet[w.at];
    const prompt =
      top !== null
        ? top === w.score
          ? 'Nobody could grow a finer garden!'
          : `The best walk scored ${top}`
        : !w.left
          ? 'The can is empty. Finish or undo'
          : !n
            ? 'Each step drips once. Fill the dots'
            : need > 0 && wet > need
              ? 'Too much water! That flower is flooded'
              : need > 0 && wet === need
                ? `In bloom for ${plural(WORTH[need], 'point')}`
                : need > 0
                  ? `This one needs ${plural(need - wet, 'more drop')}`
                  : 'Keep walking. No stepping straight back';
    return {
      score: w.score,
      prompt,
      a11y: {
        label: `${plural(w.score, 'point')} from ${plural(w.blooms, 'flower')}. ${plural(w.left, 'drop')} left. Can at row ${g.row(w.at) + 1}, column ${g.col(w.at) + 1}`,
        about: [
          !result && 'every step waters the square you step on',
          !result && 'too much water floods a flower',
          !result && 'the can never steps straight back, so loop around',
        ],
      },
      parts: [
        {
          optional: true,
          stats: [{ label: 'Drops left', value: w.left, of: s.drops, tone: 'accent' }],
        },
        { a11y: 'Garden', scene: { width: W * N, height: H * N, accent: 'sky', shapes, spots } },
        ...(result
          ? []
          : [
              {
                a11y: 'Controls',
                choices: {
                  look: 'chips' as const,
                  cols: 3,
                  items: [
                    { id: 'undo', label: 'Undo' },
                    { id: 'reset', label: 'Restart' },
                    { id: 'finish', label: 'Finish', main: !open.length },
                  ],
                },
              },
            ]),
      ],
      moves,
    };
  },
});
