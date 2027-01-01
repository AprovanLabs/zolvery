import { defineMini, type MiniShape, type MiniSpot } from 'zolvery';
import { choices, leader, PRIZES, type State, settled } from './rules';

const pts = (n: number) => (n === 1 ? '1 point' : `${n} points`);
const W = 300;
const H = 50;

export default defineMini<State>({
  scored: true,
  order: 5,
  accent: 'sand',
  watch: false,
  view(s, { me, myTurn, result }) {
    const them = 1 - me;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const open = choices(s).filter((i) => !settled(s.scales[i]));
    s.scales.forEach((sc, i) => {
      const y = i * H;
      const c = y + H / 2;
      const done = settled(sc);
      const won = done ? leader(sc.pans) : null;
      const recent = !result && s.last?.at === i;
      shapes.push({
        rect: [2, y + 3, W - 4, H - 6, 12],
        fill: done ? 'soft' : recent ? 'tint' : 'paper',
        line: done ? 'faint' : 'ink',
        width: 2,
      });
      const tilt = Math.max(-1, Math.min(1, (sc.pans[them] - sc.pans[me]) / 8)) * 6;
      shapes.push({
        path: [84, c + 16, 78, c + 18, 90, c + 18],
        closed: true,
        fill: 'ink',
        line: 'ink',
        width: 2,
      });
      shapes.push({ path: [84, c, 84, c + 17], line: 'ink', width: 3 });
      shapes.push({ path: [30, c - tilt, 138, c + tilt], line: 'ink', width: 3 });
      for (const [seat, x, d] of [
        [me, 30, -tilt],
        [them, 138, tilt],
      ]) {
        shapes.push({ circle: [x, c + d, 13], fill: seat, line: 'ink', width: 2 });
        shapes.push({ text: String(sc.pans[seat]), at: [x, c + d], size: 14, fill: 'ink' });
      }
      shapes.push({
        rect: [71, c - 13, 26, 26, 7],
        fill: won ?? (done ? 'soft' : 'accent'),
        line: 'ink',
        width: 2,
      });
      shapes.push({ text: String(PRIZES[i]), at: [84, c], size: 15, fill: 'ink' });
      const [next, ...rest] = sc.queue;
      if (done) {
        shapes.push({
          text: won === null ? 'Level' : `+${PRIZES[i]}`,
          at: [228, c],
          size: 16,
          fill: 'muted',
        });
      } else {
        shapes.push({ rect: [170, c - 15, 30, 30, 8], fill: 'ink' });
        shapes.push({ text: String(next), at: [185, c], size: 17, fill: 'paper' });
        rest.forEach((w, k) => {
          shapes.push({ text: String(w), at: [216 + k * 21, c], size: 14, fill: 'muted' });
        });
      }
      const name = `Scale ${PRIZES[i]}`;
      const sides = `you ${sc.pans[me]}, {${them}} ${sc.pans[them]}`;
      spots.push({
        r: [2, y + 3, W - 4, H - 6],
        label: `${name}: ${sides}`,
        a11y: {
          label: `${name}, worth ${pts(PRIZES[i])}: ${sides}`,
          about: [
            done
              ? won === null
                ? 'nobody scores'
                : `{${won}} {${won}:win|wins} it`
              : `next weight ${next}${rest.length ? `, then ${rest.join(', ')}` : ''}`,
          ],
          value: PRIZES[i],
          aliases: [`scale ${i + 1}`, `${PRIZES[i]} point scale`],
        },
      });
    });
    const news = s.last
      ? `{${s.last.seat}} took ${s.last.weight} on scale ${PRIZES[s.last.at]}`
      : '';
    return {
      prompt: result
        ? 'Every scale is decided'
        : news || (myTurn ? 'Take the next weight at any scale' : ''),
      a11y: {
        label: `${open.length} of 5 scales still open`,
        about: ['the heavier side wins each prize'],
      },
      parts: [
        { a11y: 'Scales', scene: { width: W, height: H * 5, accent: 'sand', shapes, spots } },
      ],
      moves: open.map((i) => {
        const [next, then] = s.scales[i].queue;
        return {
          to: i,
          move: ['take', i] as [string, number],
          a11y: {
            label: `Take ${next} on scale ${PRIZES[i]}`,
            about: [
              `adds ${next} to your side`,
              then ? `leaves ${then} next` : 'the last weight here',
            ],
            icon: 'place',
            value: next,
          },
        };
      }),
    };
  },
});
