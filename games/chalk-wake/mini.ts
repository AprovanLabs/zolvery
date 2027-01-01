import {
  defineMini,
  type MiniMove,
  type MiniShape,
  type MiniSpot,
  type Move,
  ORTHO,
  type Steps,
} from 'zolvery';
import {
  apart,
  explained,
  fault,
  g,
  headOf,
  hourOf,
  lanternAt,
  lit,
  NEAR,
  type Night,
  options,
  SIZE,
  unfit,
} from './wake';

const edit = (keep: number, ...more: number[]): Move => ['step', [[keep, more]]];
const WAYS = ['up', 'right', 'down', 'left'] as const;
const way = (a: number, b: number) => WAYS[ORTHO.findIndex((d) => g.step(a, d) === b)];
const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
const away = (n: number) => `${n} ${n === 1 ? 'step' : 'steps'}`;
const W = 60;
const H = 42;
const mid = (i: number): [number, number] => [g.col(i) * W + W / 2, g.row(i) * H + H / 2];

export default defineMini<Night & Steps<number>>({
  accent: 'sky',
  things: {
    skiff: { label: 'skiff', aliases: ['thief', 'boat'] },
    lantern: { label: 'lantern', aliases: ['light', 'lamp', 'patrol'] },
    barge: { label: 'barge', about: ['blocks the way'], aliases: ['ship'] },
    robbed: { label: 'robbed barge', aliases: ['theft', 'target'] },
    wake: { label: 'wake', aliases: ['trail', 'path'] },
    hint: { about: ['traces a few steps for you'], aliases: ['help'], icon: 'choose' },
    reset: { about: ['clears the whole wake'], aliases: ['reset', 'clear'], icon: 'undo' },
  },
  view(s, { result }) {
    const { steps, thefts, loops, caught } = s;
    const n = steps.length;
    const now = hourOf(s);
    const head = headOf(s);
    const wrong = result ? '' : fault(s);
    const good = wrong ? { ...s, steps: steps.slice(0, -1) } : s;
    const from = headOf(good);
    const open = result ? [] : options(good);
    const path = [caught, ...steps];
    const lamps = loops.map((l) => lanternAt(l, now));
    const ahead = thefts.find((t) => t.hour < now);
    const spotsFor = (t: (typeof thefts)[number]) =>
      NEAR[t.barge].filter((i) => !path.includes(i) && !unfit(s, i, t.hour));
    const marks = ahead && !result ? spotsFor(ahead) : [];

    const shapes: MiniShape[] = [{ rect: [0, 0, W * SIZE, H * SIZE, 8], fill: 'tint' }];
    for (const l of lamps) {
      const r0 = Math.max(0, g.row(l) - 1);
      const c0 = Math.max(0, g.col(l) - 1);
      const r1 = Math.min(SIZE, g.row(l) + 2);
      const c1 = Math.min(SIZE, g.col(l) + 2);
      shapes.push({ rect: [c0 * W, r0 * H, (c1 - c0) * W, (r1 - r0) * H, 6], fill: 'hold' });
    }
    for (let k = 1; k < SIZE; k++) {
      shapes.push({ path: [k * W, 0, k * W, H * SIZE], line: 'paper', width: 2 });
      shapes.push({ path: [0, k * H, W * SIZE, k * H], line: 'paper', width: 2 });
    }
    for (const l of loops)
      shapes.push({ path: l.flatMap(mid), closed: true, line: 'muted', width: 2 });
    if (now > 0 && !result)
      loops.forEach((l, k) => {
        const [x1, y1] = mid(lamps[k]);
        const [x2, y2] = mid(lanternAt(l, now - 1));
        const len = Math.hypot(x2 - x1, y2 - y1);
        const dx = (x2 - x1) / len;
        const dy = (y2 - y1) / len;
        const at = (f: number, t: number) => [x1 + dx * f - dy * t, y1 + dy * f + dx * t];
        shapes.push({ path: [...at(14, 0), ...at(len - 8, 0)], line: 'ink', width: 3 });
        shapes.push({
          path: [...at(len, 0), ...at(len - 11, 7), ...at(len - 11, -7)],
          closed: true,
          fill: 'ink',
        });
      });
    if (n) shapes.push({ path: path.flatMap(mid), line: result ? 'good' : 'deep', width: 8 });

    const spots: MiniSpot[] = [];
    const moves: MiniMove[] = [];
    for (const i of g.cells) {
      const [x, y] = mid(i);
      const glow = lit(loops, i, now);
      const k = path.indexOf(i);
      const hour = s.hours - k;
      const lamp = lamps.indexOf(i);
      const loop = loops.findIndex((l) => l.includes(i));
      const about: (string | false)[] = [];
      let what = 'water';
      let thing: string | undefined;
      let value: number | undefined;
      const t = thefts.find((q) => q.barge === i);
      if (t) {
        const done = explained(s, t);
        shapes.push({
          rect: [x - 22, y - 15, 44, 30, 6],
          fill: done ? 'good' : t === ahead ? 'ink' : 'paper',
          line: 'ink',
          width: 2.5,
        });
        shapes.push({
          text: String(t.hour),
          at: [x, y],
          size: 20,
          fill: t === ahead && !done ? 'paper' : 'ink',
        });
        what = `barge robbed at hour ${t.hour}`;
        thing = 'robbed';
        value = t.hour;
        if (done) about.push('explained');
        else if (t.hour >= now) about.push('missed');
        else {
          const can = spotsFor(t);
          about.push(`be beside it in ${away(now - t.hour)}`);
          about.push(
            can.length
              ? `dark squares beside it then: ${can.map((c) => way(i, c)).join(', ')}`
              : 'no dark square beside it then',
          );
          loops.forEach((l, j) => {
            if (about.length < 5)
              about.push(`lantern ${j + 1} then at ${where(lanternAt(l, t.hour))}`);
          });
        }
      } else if (s.barges.includes(i)) {
        shapes.push({ rect: [x - 20, y - 10, 40, 20, 5], fill: 'muted' });
        shapes.push({ rect: [x - 10, y - 5, 20, 10, 2], fill: 'paper' });
        what = 'barge';
        thing = 'barge';
      } else if (i === head) {
        shapes.push({
          path: [x - 22, y + 2, x + 22, y + 2, x + 13, y + 15, x - 13, y + 15],
          closed: true,
          fill: wrong ? 'bad' : 'deep',
          line: 'ink',
          width: 2,
        });
        shapes.push({
          path: [x - 10, y + 2, x - 9, y - 8, x, y - 17, x + 9, y - 8, x + 10, y + 2],
          closed: true,
          smooth: true,
          fill: 'ink',
        });
        shapes.push({ rect: [x - 6, y - 8, 12, 4, 2], fill: 'paper' });
        what = 'skiff';
        thing = 'skiff';
        about.push(
          `at hour ${now}`,
          i === caught && 'where it was caught',
          !!wrong && 'a wrong step',
        );
      } else if (lamp >= 0) {
        shapes.push({ path: [x, y - 18, x, y - 11], line: 'ink', width: 3 });
        shapes.push({ rect: [x - 10, y - 12, 20, 26, 5], fill: 'paper', line: 'ink', width: 3.5 });
        shapes.push({ oval: [x, y + 2, 4, 6], fill: 'ink' });
        what = `lantern ${lamp + 1}`;
        thing = 'lantern';
        if (now > 0 && !result)
          about.push(`moves ${way(i, lanternAt(loops[lamp], now - 1))} as you trace back`);
        if (k >= 0) about.push(`over your wake at hour ${hour}`);
      } else if (k >= 0) {
        shapes.push({
          circle: [x, y, 13],
          fill: 'paper',
          line: 'deep',
          width: 2.5,
        });
        shapes.push({
          text: String(hour),
          at: [x, y],
          size: 15,
          fill: 'ink',
        });
        what = `wake at hour ${hour}`;
        thing = 'wake';
        about.push(i === caught && 'where the skiff was caught');
      } else if (marks.includes(i)) {
        shapes.push({ circle: [x, y, 8], line: 'ink', width: 3 });
        about.push(`beside barge ${ahead!.hour} and dark at hour ${ahead!.hour}`);
      }
      if (glow && lamp < 0 && about.length < 5) about.push('lit');
      if (loop >= 0 && about.length < 5) about.push(`on the loop of lantern ${loop + 1}`);
      const label = `${where(i).replace('r', 'R')}, ${what}`;
      spots.push({
        r: [g.col(i) * W, g.row(i) * H, W, H],
        label,
        a11y: {
          label,
          about,
          ...(thing ? { thing } : {}),
          ...(value === undefined ? {} : { value }),
        },
      });

      if (open.includes(i)) {
        const d = way(from, i);
        const then = hourOf(good) - 1;
        const next = thefts.find((q) => q.hour <= then);
        moves.push({
          to: i,
          move: edit(good.steps.length, i),
          a11y: {
            label: `Trace back ${d}`,
            icon: d,
            aliases: ['go', 'move'],
            about: [
              `to hour ${then}`,
              then === 0
                ? 'reaches the edge at hour 0'
                : next
                  ? next.hour === then
                    ? `explains the theft at hour ${then}`
                    : `${away(apart(i, next.barge) - 1)} from barge ${next.hour}`
                  : false,
            ],
          },
        });
      } else if (k >= 0 && k < n && !result) {
        moves.push({
          to: i,
          move: edit(k),
          a11y: {
            label: `Cut the wake back to hour ${hour}`,
            icon: 'undo',
            about: [`removes ${away(n - k)}`],
          },
        });
      }
    }
    if (n) {
      moves.push({ to: 'choices:undo', move: edit(n - 1), a11y: 'Undo the last step' });
      moves.push({
        to: 'choices:reset',
        move: edit(0),
        a11y: { label: 'Start over', thing: 'reset' },
      });
    }
    moves.push({
      to: 'choices:hint',
      move: ['hint'],
      a11y: { label: 'Get a hint', thing: 'hint' },
    });

    const goal = ahead
      ? `Be beside barge ${ahead.hour} in ${away(now - ahead.hour)}`
      : `Reach the edge in ${away(now)}`;
    const later = thefts.filter((t) => t.hour < now).map((t) => t.hour);
    return {
      score: `Hour ${now}`,
      prompt: result
        ? 'The whole wake is traced'
        : wrong
          ? 'That step breaks a rule. Undo it'
          : !open.length
            ? 'No way back from here. Undo'
            : !n
              ? 'Trace back in time. Avoid the light'
              : goal,
      a11y: {
        label: result
          ? 'The whole wake is traced'
          : `Hour ${now}. The skiff is at ${where(head)}. ${open.length ? goal : 'No way back from here'}`,
        about: result
          ? []
          : [
              later.length > 0 && `thefts still to explain at hours ${later.join(', ')}`,
              'each step goes back one hour',
              'stay out of the light on and around each lantern',
              'be directly beside a robbed barge at its hour',
              'end on the edge at hour 0',
            ],
      },
      parts: [
        {
          a11y: 'Harbor',
          scene: { width: W * SIZE, height: H * SIZE, accent: 'sky', shapes, spots },
        },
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
                    { id: 'hint', label: 'Hint' },
                  ],
                },
              },
            ]),
      ],
      moves,
    };
  },
});
