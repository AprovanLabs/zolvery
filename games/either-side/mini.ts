import {
  defineMini,
  MINI_INPUT,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  miniButton,
} from 'zolvery';
import { ask, best, FULL, PENALTY, ROUNDS, type Round, show, sides, skipped } from './rounds';

type Done = { pair: number[]; points: number; round: Round };
interface Seen {
  at: number;
  topic: string;
  prompt: string;
  unit: string;
  target: number;
  names: string[];
  done: Done[];
}

const W = 300;
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
/** Heights and latitudes read best with the greatest on top. */
const downward = (unit: string) => unit === 'm' || unit === 'lat';
const short = (t: string, most: number) => (t.length <= most ? t : `${t.slice(0, most - 3)}...`);
/** A size at which text of this length fits in `room`. */
const fit = (t: string, room: number, most: number) => Math.min(most, room / (t.length * 0.58));

function verdict({ round: r, pair, points }: Done): string {
  const n = skipped(r, pair[0], pair[1]);
  const [low, high] = sides(r.unit);
  if (n < 0)
    return `Both are ${r.facts[pair[0]].value < r.target ? low : high} ${show(r.unit, r.target)}. +0`;
  if (n === 0) return `Right on either side! +${FULL}`;
  return `${n === 1 ? 'One answer' : `${n} answers`} caught in between. +${points}`;
}

/** Every answer in order, split by the target. */
function reveal(d: Done, row: number) {
  const r = d.round;
  const f = r.facts;
  const down = downward(r.unit);
  const list = f.map((_, i) => i).sort((a, b) => (f[a].value - f[b].value) * (down ? -1 : 1));
  const ideal: number[] = best(r);
  const [lo, hi] = d.pair.map((i) => f[i].value).sort((x, y) => x - y);
  const split = list.filter((i) => f[i].value < r.target !== down).length;
  const target = show(r.unit, r.target);
  const shapes: MiniShape[] = [];
  const spots: MiniSpot[] = [];
  const values = f.map((x) => show(r.unit, x.value));
  const vw = Math.max(...values.map((v) => v.length)) * 7.4 + 8;
  const gap = 20;
  list.forEach((i, k) => {
    if (k === split) {
      const y = k * row + gap / 2;
      const half = target.length * 4 + 12;
      shapes.push({ path: [4, y, W / 2 - half, y], line: 'deep', width: 2 });
      shapes.push({ path: [W / 2 + half, y, W - 4, y], line: 'deep', width: 2 });
      shapes.push({ text: target, at: [W / 2, y], size: 13, fill: 'deep' });
    }
    const y = k * row + (k >= split ? gap : 0);
    const cy = y + row / 2;
    const mine = d.pair.includes(i);
    const top = ideal.includes(i);
    const inside = d.points > 0 && f[i].value > lo && f[i].value < hi;
    const fill: MiniPaint = top ? 'good' : mine ? 'accent' : 'soft';
    shapes.push({ rect: [0, y + 1.5, W, row - 3, 7], fill });
    shapes.push({
      rect: [8, cy - 7, 14, 14, 4],
      fill: mine ? 'ink' : 'paper',
      line: mine ? 'ink' : 'faint',
      width: 1.5,
    });
    if (mine) shapes.push({ path: [11, cy, 14, cy + 3, 19, cy - 3.5], line: 'paper', width: 2 });
    const tag = inside && !top ? 30 : 0;
    const room = W - 30 - vw - tag - 8;
    const name = short(f[i].name, 44);
    shapes.push({ text: name, at: [30 + room / 2, cy], size: fit(name, room, 13) });
    if (tag) shapes.push({ text: `-${PENALTY}`, at: [W - vw - 22, cy], size: 11, fill: 'muted' });
    shapes.push({ text: short(values[i], 30), at: [W - vw / 2 - 6, cy], size: 12.5 });
    spots.push({
      r: [0, y + 1.5, W, row - 3],
      label: short(f[i].name, 48),
      a11y: {
        label: short(`${f[i].name}: ${values[i]}`, 80),
        about: [
          mine && 'your pick',
          top && 'one of the closest pair',
          inside && `caught in between, costs ${PENALTY}`,
          `${sides(r.unit)[f[i].value < r.target ? 0 : 1]} ${target}`,
        ],
        value: f[i].value,
      },
    });
  });
  return {
    a11y: `Answers in order around ${target}`,
    scene: { width: W, height: list.length * row + gap, accent: 'sea' as const, shapes, spots },
  };
}

export default defineMini<Seen>({
  accent: 'sea',
  lines: 2,
  watch: false,
  things: {
    check: {
      icon: 'yes',
      aliases: ['submit', 'lock in'],
      about: ['reveals every value'],
    },
  },
  view(s, { result }) {
    const total = s.done.reduce((n, d) => n + d.points, 0);
    const score = `${total}/${ROUNDS * FULL}`;
    const done = s.done[s.at];

    if (result) {
      const last = s.done[s.done.length - 1];
      return {
        score,
        prompt: last ? `Last round: ${verdict(last)}` : `You scored ${pts(total)}`,
        a11y: {
          label: `You scored ${total} of ${ROUNDS * FULL} points`,
          about: s.done.map((d, i) => short(`round ${i + 1}, ${d.round.topic}: ${d.points}`, 100)),
        },
        parts: last ? [reveal(last, 30)] : [{ stats: [{ label: 'Score', value: total }] }],
      };
    }

    if (done) {
      const go = miniButton('Next round', ['next'], 'next', `Start round ${s.at + 2}`);
      return {
        score,
        prompt: verdict(done),
        a11y: {
          label: `${verdict(done)}. Closest pair: ${best(done.round)
            .map((i) => done.round.facts[i].name)
            .join(' and ')}`,
          about: [`round ${s.at + 1} of ${ROUNDS} over`, `total ${pts(total)}`],
        },
        parts: [reveal(done, 25), go.part],
        moves: go.moves,
      };
    }

    const target = show(s.unit, s.target);
    const [low, high] = sides(s.unit);
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const row = 30;
    s.names.forEach((n, i) => {
      const y = i * row;
      const name = short(n, 44);
      // Chosen answers get a dark outline, so the rest go without one.
      shapes.push({ rect: [2, y + 2, W - 4, row - 4, 8], fill: 'soft' });
      shapes.push({ text: name, at: [W / 2, y + row / 2], size: fit(name, W - 30, 15) });
      spots.push({ id: `f${i}`, r: [2, y + 0.5, W - 4, row - 1], label: short(n, 48), a11y: n });
    });
    return {
      score,
      prompt: short(
        `${target}. ${s.prompt}: ${ask(s.unit).replace('Pick the one', 'pick one').replace(' and the one', ' and one')}`,
        140,
      ),
      a11y: {
        label: `Round ${s.at + 1} of ${ROUNDS}, ${s.prompt}. The target is ${target}`,
        about: [ask(s.unit), `topic: ${s.topic}`],
      },
      parts: [
        {
          a11y: 'Answers',
          scene: { width: W, height: s.names.length * row, accent: 'sea', shapes, spots },
        },
        { id: 'go', choices: { items: [{ id: 'check', label: 'Check these two', main: true }] } },
      ],
      moves: [
        {
          pick: {
            from: s.names.map((_, i) => `scene:f${i}`),
            min: 2,
            max: 2,
            submit: 'go:check',
            move: ['pick', MINI_INPUT],
            a11y: {
              label: `Pick the two answers either side of ${target}`,
              about: [
                `one just ${low} it and one just ${high} it`,
                `the closest pair scores ${FULL}`,
                `each answer caught between costs ${PENALTY}`,
                'two on the same side score nothing',
              ],
              icon: 'choose',
            },
          },
        },
      ],
    };
  },
});
