import { defineMini, type MiniPaint, type MiniShape, type MiniSpot, type MiniTap } from 'zolvery';
import { heightOf, holds, nameOf, type Puzzle, reaches, strained, tall } from './towers';

type Seen = Puzzle & { towers: number[][]; hints: number; treat: number };

const W = 300;
const H = 270;
const SNACKS = ['cookie', 'cupcake', 'cheese'];
const SIDES: Record<number, string[]> = {
  1: ['only'],
  2: ['left', 'right'],
  3: ['left', 'middle', 'right'],
};
const ALSO: Record<string, string[]> = {
  Moose: ['elk'],
  Hippo: ['hippopotamus'],
  Heron: ['bird', 'crane'],
  Tortoise: ['turtle'],
  Rabbit: ['bunny', 'hare'],
  Dog: ['puppy'],
  Cat: ['kitten'],
};
const load = (a: number) => (holds(a) ? `holds ${holds(a)}` : 'top only');
const facts = (a: number) => [`${tall(a)} tall`, holds(a) ? load(a) : 'holds nobody'];

export default defineMini<Seen>({
  settings: { level: 'easy' },
  accent: 'sand',
  watch: false,
  things: {
    put: { icon: 'place' },
    down: { icon: 'discard', aliases: ['remove'] },
  },
  view(s, { result }) {
    const { cast, snacks, towers } = s;
    const n = snacks.length;
    const sides = SIDES[n];
    const tower = (i: number) => (sides ? `the ${sides[i]} tower` : `tower ${i + 1}`);
    const done = snacks.map((x, i) => reaches(x, towers[i]));
    const where = (a: number) => towers.findIndex((t) => t.includes(a));
    const free = cast.filter((a) => where(a) < 0);
    const snack = (i: number) =>
      snacks[i].owner >= 0 ? `${nameOf(snacks[i].owner)}'s snack` : SNACKS[(s.treat + i) % 3];
    const goal = (i: number) =>
      snacks[i].owner >= 0
        ? `needs ${snacks[i].height} with ${nameOf(snacks[i].owner)} on top`
        : `needs height ${snacks[i].height}`;

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });

    const perRow = cast.length > 6 ? 3 : Math.min(3, cast.length);
    const trayRows = Math.ceil(cast.length / perRow);
    const trayH = trayRows * 30;
    const floor = H - trayH - 6;
    const head = 34;
    const most = Math.max(4, ...towers.map((t) => t.length));
    const block = Math.min(36, (floor - head) / Math.max(most, 4));
    const colW = W / n;

    snacks.forEach((sn, i) => {
      const t = towers[i];
      const h = heightOf(t);
      const weak = strained(t);
      const off = !done[i] && (weak >= 0 || h >= sn.height);
      const x = i * colW;
      const cx = x + colW / 2;
      shapes.push({
        rect: [x + 3, 0, colW - 6, floor, 8],
        fill: done[i] ? 'good' : off ? 'bad' : 'soft',
      });
      text(
        `${sides ? sides[i][0].toUpperCase() + sides[i].slice(1) : i + 1}  ${h}/${sn.height}`,
        cx,
        11,
        13,
      );
      text(sn.owner >= 0 ? `${nameOf(sn.owner)} on top` : SNACKS[(s.treat + i) % 3], cx, 25, 10);
      t.forEach((a, k) => {
        const y = floor - (k + 1) * block;
        shapes.push({
          rect: [x + 8, y + 1, colW - 16, block - 2, 5],
          fill: 'paper',
          line: weak === a ? 'bad' : 'deep',
          width: weak === a ? 3 : 1.5,
        });
        text(`${nameOf(a)} ${tall(a)}`, cx, y + block * 0.36, Math.min(12, block * 0.4));
        text(load(a), cx, y + block * 0.72, Math.min(9.5, block * 0.32), 'muted');
      });
      const label = tower(i).replace(/^the /, '');
      const said = label[0].toUpperCase() + label.slice(1);
      spots.push({
        r: [x + 3, 0, colW - 6, floor],
        label: said,
        a11y: {
          label: `${said}, ${h} of ${sn.height}`,
          aliases: [`tower ${i + 1}`],
          about: [
            `${snack(i)} ${goal(i)}`,
            t.length > 0 && `from the bottom: ${t.map(nameOf).join(', ')}`.slice(0, 100),
            done[i] ? 'reached' : weak >= 0 ? `${nameOf(weak)} carries too many` : off && 'off',
          ],
        },
      });
    });

    const cellW = W / perRow;
    if (!free.length)
      text(result ? 'Snacks all round!' : 'Everyone is in a tower', W / 2, floor + 20, 12, 'muted');
    free.forEach((a, k) => {
      const x = (k % perRow) * cellW;
      const y = floor + 6 + Math.floor(k / perRow) * 30;
      text(`${nameOf(a)} ${tall(a)}`, x + cellW / 2, y + 9, 12);
      text(load(a), x + cellW / 2, y + 22, 10, 'muted');
      spots.push({
        r: [x, y, cellW, 30],
        label: nameOf(a),
        a11y: {
          label: `${nameOf(a)}, ${facts(a).join(', ')}`,
          about: ['waiting'],
          aliases: ALSO[nameOf(a)],
        },
      });
    });

    const moves: MiniTap[] = [];
    if (!result) {
      snacks.forEach((sn, i) => {
        const t = towers[i];
        const ask = `${tower(i).replace(/^the /, 'The ')}: ${goal(i)}`;
        const now = t.length ? `now ${heightOf(t)} tall` : 'empty now';
        const order = [
          ...free,
          ...cast.filter((a) => where(a) >= 0 && where(a) !== i),
          ...t.slice(0, -1),
        ];
        for (const a of order) {
          const from = where(a);
          const who = nameOf(a);
          const also = (ALSO[who] ?? []).map((x) => `${x} on ${tower(i)}`);
          moves.push({
            to: i,
            label: `${who} ${tall(a)} · ${load(a)}${from >= 0 ? ' (move)' : ''}`,
            ask,
            move: ['stack', [[a, i]]],
            a11y: {
              label:
                from === i
                  ? `Move ${who} to the top of ${tower(i)}`
                  : from >= 0
                    ? `Move ${who} to ${tower(i)}`
                    : `Put ${who} on ${tower(i)}`,
              thing: 'put',
              value: tall(a),
              aliases: [`${who} on tower ${i + 1}`, `${who} in tower ${i + 1}`, ...also],
              about: [
                ...facts(a),
                from >= 0 && from !== i && `now in ${tower(from)}`,
                `${goal(i)}, ${now}`,
                sn.owner < 0 && `for the ${snack(i)}`,
              ],
            },
          });
        }
        for (const a of [...t].reverse())
          moves.push({
            to: i,
            label: `Take ${nameOf(a)} down`,
            mark: 'cross',
            ask,
            move: ['stack', [[a, -1]]],
            a11y: {
              label: `Take ${nameOf(a)} down`,
              thing: 'down',
              aliases: [`remove ${nameOf(a)}`, `take down ${nameOf(a)}`, `take ${nameOf(a)} off`],
              about: [`from ${tower(i)}`],
            },
          });
      });
      moves.push({
        to: 'menu',
        label: 'Hint',
        move: ['hint'],
        a11y: { label: 'Get a hint', aliases: ['hint'], about: ['builds one tower'] },
      });
      if (free.length < cast.length)
        moves.push({
          to: 'menu',
          label: 'Clear',
          move: ['stack', [[-1, -1]]],
          a11y: { label: 'Clear all towers', caution: 'Takes every animal down' },
        });
    }

    const weak = towers.map(strained).find((a) => a >= 0);
    const high = towers.findIndex((t, i) => heightOf(t) > snacks[i].height);
    const wrong = towers.findIndex(
      (t, i) => t.length && heightOf(t) === snacks[i].height && !done[i] && strained(t) < 0,
    );
    const reached = done.filter(Boolean).length;
    return {
      score: `${reached}/${n}`,
      prompt: result
        ? ''
        : weak !== undefined
          ? holds(weak)
            ? `${nameOf(weak)} can only hold ${holds(weak)}`
            : `Nobody can stand on ${nameOf(weak)}`
          : high >= 0
            ? 'That tower is too tall'
            : wrong >= 0
              ? `${nameOf(snacks[wrong].owner)} has to be on top`
              : 'Tap a tower to add an animal',
      a11y: {
        label: result ? 'Every snack reached' : `${reached} of ${n} snacks reached`,
        about: result
          ? []
          : [
              'each tower must be exactly as tall as its snack',
              'an animal holds only so many friends above it',
              ...snacks.map((_, i) => `${tower(i)} ${goal(i)}`).slice(0, 3),
            ],
      },
      parts: [{ a11y: 'Towers', scene: { width: W, height: H, accent: 'sand', shapes, spots } }],
      moves,
    };
  },
});
