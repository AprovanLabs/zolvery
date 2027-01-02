import { defineMini, type MiniShape, type MiniSpot, type MiniTap } from 'zolvery';
import {
  FIELDS,
  fieldsLeft,
  harvest,
  lockedGate,
  netOf,
  over,
  roundOf,
  type State,
  TURNS,
  water,
} from './rules';

// The tall valley is stretched across so its places are large enough to tap.
const WIDE = 340;
const TALL = 280;
const R = 16;

const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

export default defineMini<State>({
  scored: true,
  accent: 'sea',
  watch: false,
  lines: 0,
  things: {
    flip: { icon: 'swap', aliases: ['switch', 'turn', 'toggle'] },
    plant: { icon: 'build', aliases: ['sow', 'grow', 'farm'] },
  },
  view(s, { me, myTurn, result, watching }) {
    const { river, plots, width, height } = s.valley;
    const px = (x: number, y: number): [number, number] => [
      Math.round((x / width) * WIDE),
      Math.round((y / height) * (TALL - 16)) + 8,
    ];
    const net = netOf(s.valley);
    const gates = net.forks.length;
    const wet = water(s);
    const lock = lockedGate(s);
    const ended = over(s) || !!result;
    const left = watching ? 0 : fieldsLeft(s, me);
    const round = roundOf(s);
    const live = (f: number) =>
      net.above(f).some((e) => wet[e]) || net.below(f).some((e) => wet[e]);
    // Which way on screen a gate sends the water.
    const way = (f: number, k: number) => {
      const [a, b] = net.below(f).map((e) => river.at[river.channels[e][1]][0]);
      return (k ? b : a) > (k ? a : b) ? 'right' : 'left';
    };

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const ends = (e: number) => river.channels[e].map((i) => river.at[i]);
    const ditch = (p: number) => {
      const [e, x, y] = plots[p];
      const [a, b] = ends(e);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const t = Math.max(
        0.3,
        Math.min(0.7, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)),
      );
      return [...px(a[0] + dx * t, a[1] + dy * t), ...px(x, y)];
    };
    shapes.push({ rect: [0, 0, WIDE, TALL, 10], fill: 'soft' });
    for (const on of [0, 1]) {
      const line = on ? '#3d8fd6' : '#c8b89a';
      plots.forEach(([e], p) => {
        if (wet[e] === on && (!ended || s.owner[p]))
          shapes.push({ path: ditch(p), line, width: 3 });
      });
      river.channels.forEach((_, e) => {
        if (wet[e] === on)
          shapes.push({ path: ends(e).flatMap(([x, y]) => px(x, y)), line, width: on ? 8 : 5 });
      });
    }
    const box = (x: number, y: number): [number, number, number, number] => [
      x - R,
      y - R,
      2 * R,
      2 * R,
    ];
    net.forks.forEach((f, i) => {
      const [x, y] = px(...river.at[f]);
      const dir = way(f, s.gates[f]);
      const k = dir === 'right' ? 1 : -1;
      shapes.push({
        circle: [x, y, 11],
        fill: f === lock ? 'muted' : live(f) ? 'ink' : 'paper',
        line: 'ink',
        width: 2,
      });
      shapes.push({
        path: [x - 3 * k, y - 6, x + 4 * k, y, x - 3 * k, y + 6],
        line: f === lock || live(f) ? 'paper' : 'ink',
        width: 3,
      });
      spots.push({
        r: box(x, y),
        round: true,
        label: `Gate ${i + 1}`,
        a11y: {
          label: `Gate ${i + 1}`,
          about: [`sends water ${dir}`, !live(f) && 'dry', f === lock && 'resting this turn'],
        },
      });
    });
    plots.forEach(([e, px0, py0], p) => {
      const [x, y] = px(px0, py0);
      const by = s.owner[p] - 1;
      const where = wet[e] ? 'on the river' : 'dry';
      if (by >= 0) {
        if (s.last?.plot === p && !ended)
          shapes.push({ rect: [x - 13, y - 13, 26, 26, 6], line: 'hold', width: 3 });
        shapes.push({ piece: { seat: by, shape: 'square' }, at: [x, y], size: 20 });
        spots.push({
          r: box(x, y),
          label: `Plot ${p + 1}`,
          a11y: { label: `{${by}'s} field on plot ${p + 1}`, about: [where] },
        });
      } else {
        if (!ended)
          shapes.push({ rect: [x - 8, y - 8, 16, 16, 4], fill: 'paper', line: 'muted', width: 2 });
        spots.push({
          r: box(x, y),
          label: `Plot ${p + 1}`,
          a11y: { label: `Plot ${p + 1}`, about: [where] },
        });
      }
    });

    const moves: MiniTap[] = [];
    if (myTurn && !ended) {
      const mine = harvest(s, me, wet);
      net.forks.forEach((f, i) => {
        if (f === lock) return;
        const ways = s.gates.slice();
        ways[f] = ways[f] ? 0 : 1;
        const gain = harvest(s, me, water(s, ways));
        moves.push({
          to: i,
          move: ['flip', f],
          a11y: {
            label: `Flip gate ${i + 1}`,
            thing: 'flip',
            value: gain,
            aliases: [
              `gate ${i + 1}`,
              `flip ${i + 1}`,
              `switch gate ${i + 1}`,
              `turn gate ${i + 1}`,
            ],
            about: [
              `sends water ${way(f, ways[f])}`,
              !live(f) && 'dry for now',
              `scores ${points(gain)}`,
            ],
          },
        });
      });
      if (left > 0)
        plots.forEach(([e], p) => {
          if (s.owner[p]) return;
          const gain = mine + (wet[e] ? 1 : 0);
          moves.push({
            to: gates + p,
            move: ['plant', p],
            a11y: {
              label: `Plant on plot ${p + 1}`,
              thing: 'plant',
              value: gain,
              aliases: [
                `plot ${p + 1}`,
                `plant plot ${p + 1}`,
                `plant ${p + 1}`,
                `plant in plot ${p + 1}`,
              ],
              about: [wet[e] ? 'on the river' : 'dry', `scores ${points(gain)}`],
            },
          });
        });
    }

    const l = s.last;
    const did = l
      ? `{${l.seat}} ${l.gate >= 0 ? `flipped gate ${net.forks.indexOf(l.gate) + 1}` : `planted on plot ${l.plot + 1}`} for ${points(l.gain)}`
      : 'The valley is empty';
    return {
      prompt: ended
        ? undefined
        : !myTurn
          ? `Turn ${round} of ${TURNS}`
          : left <= 0
            ? 'Flip a gate'
            : left === FIELDS
              ? 'Plant a field by the river'
              : 'Flip a gate or plant a field',
      a11y: {
        label: did,
        about: ended
          ? []
          : [
              `turn ${round} of ${TURNS}`,
              !watching && `${left} ${left === 1 ? 'field' : 'fields'} left to plant`,
              'each of your fields on the river scores 1 point after your move',
            ],
      },
      sides: s.scores.map((_, seat) => ({
        seat,
        shape: 'square',
        a11y: {
          about: [
            `${harvest(s, seat, wet)} on the river`,
            !ended && `${fieldsLeft(s, seat)} left to plant`,
          ],
        },
      })),
      parts: [
        {
          a11y: 'Valley',
          scene: {
            width: WIDE,
            height: TALL,
            accent: 'sea',
            shapes,
            spots,
          },
        },
      ],
      moves,
    };
  },
});
