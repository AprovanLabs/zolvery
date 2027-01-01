import { defineMini, type MiniMove, type MiniShape, type MiniSpot } from 'zolvery';
import {
  type Clue,
  LOOKS,
  N,
  PATHS,
  ROUNDS,
  RUNNERS,
  type Runner,
  suspects,
  tracks,
  where,
} from './laps';

interface Seen {
  at: number;
  path: number;
  clues: Clue[];
  scores: number[];
  caught: number[];
  runner: Runner | null;
}

const S = 44;
const X = 2;
const SIDE = 266;
const turns = (n: number) => `${n} turn${n === 1 ? '' : 's'}`;
const mid = (i: number): [number, number] => [
  X + (i % N) * S + S / 2,
  Math.floor(i / N) * S + S / 2,
];
const place = (i: number) => `row ${Math.floor(i / N) + 1}, column ${(i % N) + 1}`;

export default defineMini<Seen>({
  accent: 'lilac',
  things: {
    tracks: { label: 'tracks', aliases: ['footprints', 'prints', 'paw prints'] },
    maybe: {
      label: 'possible spot',
      about: ['the animal could be here now'],
      aliases: ['question mark'],
    },
    look: { icon: 'choose', aliases: ['search', 'check'] },
    next: { icon: 'yes', aliases: ['continue', 'next'] },
  },
  view(s, { result }) {
    const path = PATHS[s.path];
    const n = path.length;
    const used = s.clues.length - 1;
    const done = !!s.runner;
    const t = done ? used - 1 : used;
    const maybe = done ? [] : suspects(n, s.clues);
    const fits = RUNNERS.map((_, i) =>
      s.runner ? s.runner.who === i : maybe.some((r) => r.who === i),
    );
    const could = new Set(maybe.map((r) => where(r, n, t)));
    const latest = new Map<number, Clue>();
    for (const c of s.clues) latest.set(c.spot, c);
    const last = s.clues[used];
    const here = s.runner ? where(s.runner, n, t) : -1;
    const caught = last.age === 0;
    const sum = s.scores.reduce((a, b) => a + b, 0);
    const who = s.runner ? RUNNERS[s.runner.who].name.toLowerCase() : '';

    const shapes: MiniShape[] = [
      { path: [...path, path[0], path[1]].flatMap(mid), line: 'faint', width: 14 },
    ];
    if (s.runner) {
      const k = Math.min(n - 1, RUNNERS[s.runner.who].pace * 3);
      const back = Array.from(
        { length: k + 1 },
        (_, j) => path[(((here - s.runner!.way * j) % n) + n) % n],
      );
      shapes.push({ path: back.flatMap(mid), line: 'accent', width: 14 });
    }
    const spots: MiniSpot[] = [];
    const moves: MiniMove[] = [];
    path.forEach((i, spot) => {
      const [x, y] = mid(i);
      const c = latest.get(spot);
      const age = s.runner ? tracks(s.runner, n, t, spot) : c && c.age > 0 ? c.age + t - c.t : -1;
      const open = could.has(spot);
      const empty = !done && !!c && age < 0 && c === last;
      const recent = !done && used > 0 && c === last;
      let what = 'path';
      let thing: string | undefined;
      const about: (string | false)[] = [];
      if (spot === here) {
        shapes.push({ circle: [x, y, 19], fill: caught ? 'good' : 'bad', line: 'ink', width: 2.5 });
        shapes.push({ art: who, at: [x, y], size: 32 });
        what = `the ${who}`;
        about.push(s.runner!.way === 1 ? 'going clockwise' : 'going counterclockwise');
      } else if (age > 0) {
        shapes.push({
          circle: [x, y, 18],
          fill: open ? 'accent' : 'paper',
          line: recent ? 'hold' : done ? 'ink' : 'deep',
          width: recent ? 4 : done ? 2 : 3,
        });
        if (!done)
          shapes.push({
            art: { name: 'print', tone: open ? 'light' : 'accent' },
            at: [x, y],
            size: 30,
            dim: !open,
          });
        shapes.push({ text: String(age), at: [x, y + (done ? 0 : 3)], size: 18, fill: 'ink' });
        what = `tracks from ${turns(age)} ago`;
        thing = 'tracks';
        about.push(open && 'the animal could be here now');
      } else if (open) {
        shapes.push({
          circle: [x, y, 17],
          fill: 'accent',
          line: recent ? 'hold' : 'ink',
          width: recent ? 4 : 2,
        });
        shapes.push({ text: '?', at: [x, y], size: 20, fill: 'ink' });
        what = 'possible spot';
        thing = 'maybe';
        about.push(empty && 'no tracks when you looked');
      } else {
        shapes.push({
          circle: [x, y, 13],
          fill: 'paper',
          line: recent ? 'ink' : 'faint',
          width: recent ? 3 : 2,
        });
        if (empty) {
          shapes.push(
            { path: [x - 5, y - 5, x + 5, y + 5], line: 'ink', width: 3 },
            { path: [x + 5, y - 5, x - 5, y + 5], line: 'ink', width: 3 },
          );
          what = 'no tracks';
        }
      }
      const label = `Spot ${spot + 1}, ${what}`;
      const ahead = RUNNERS.filter((_, k) =>
        maybe.some((r) => r.who === k && where(r, n, t) === spot),
      ).map((r) => r.name.toLowerCase());
      spots.push({
        r: [x - S / 2, y - S / 2, S, S],
        label,
        a11y: { label, thing, value: age > 0 ? age : undefined, about: [...about, place(i)] },
      });
      if (!done)
        moves.push({
          to: spot,
          move: ['look', spot],
          a11y: {
            label: `Look at spot ${spot + 1}`,
            thing: 'look',
            about: [
              ahead.length > 0 && `could be the ${ahead.join(' or ')}`,
              recent && 'where you just looked',
            ],
          },
        });
    });

    RUNNERS.forEach((r, k) => {
      const y = 4 + k * 64;
      shapes.push({
        rect: [SIDE + 6, y, 112, 58, 10],
        fill: fits[k] ? (done ? 'hold' : 'tint') : 'soft',
        line: fits[k] ? 'ink' : 'faint',
        width: 2,
      });
      shapes.push({ art: r.name.toLowerCase(), at: [SIDE + 27, y + 21], size: 32, dim: !fits[k] });
      shapes.push({
        text: r.name,
        at: [SIDE + 79, y + 21],
        size: 16,
        fill: fits[k] ? 'ink' : 'faint',
      });
      shapes.push({
        text: fits[k] ? `${r.pace} step${r.pace > 1 ? 's' : ''}/turn` : 'ruled out',
        at: [SIDE + 62, y + 46],
        size: 14,
        fill: fits[k] ? 'ink' : 'faint',
      });
    });
    const more = done && !result && s.at < ROUNDS - 1;
    if (more) {
      shapes.push({ rect: [SIDE + 6, 200, 112, 56, 12], fill: 'ink' });
      shapes.push({ text: 'Next round', at: [SIDE + 62, 228], size: 17, fill: 'paper' });
      spots.push({ id: 'next', r: [SIDE + 6, 200, 112, 56], label: 'Next round' });
      moves.push({
        to: 'scene:next',
        move: ['next'],
        a11y: { label: 'Start the next round', thing: 'next' },
      });
    } else {
      shapes.push({
        text: `Round ${s.at + 1} of ${ROUNDS}`,
        at: [SIDE + 62, 212],
        size: 16,
        fill: 'muted',
      });
      if (!done)
        for (let k = 0; k < LOOKS; k++)
          shapes.push({
            circle: [SIDE + 22 + k * 20, 242, 7],
            fill: k < LOOKS - used ? 'deep' : 'paper',
            line: 'deep',
            width: 2,
          });
    }

    const cast = RUNNERS.filter((_, k) => fits[k])
      .map((r) => `${r.name.toLowerCase()} (${r.pace} a turn)`)
      .join(', ');
    const left = could.size === 1 ? 'One spot fits' : `${could.size} spots fit`;
    const prompt = done
      ? caught
        ? `Caught the ${who}! +${s.scores[s.at]}`
        : `It was the ${who} all along`
      : !used
        ? `Tracks ${turns(last.age)} old. Where are they now?`
        : last.age > 0
          ? `Missed. Tracks now ${last.age + 1} old. ${left}`
          : `No tracks there. ${left}`;
    return {
      score: sum,
      prompt,
      a11y: {
        label: done
          ? `Round ${s.at + 1} of ${ROUNDS}: ${caught ? `caught the ${who} in ${used} ${used === 1 ? 'look' : 'looks'}` : `the ${who} got away`}. ${sum} points`
          : `Round ${s.at + 1} of ${ROUNDS}. ${LOOKS - used} ${LOOKS - used === 1 ? 'look' : 'looks'} left. ${left}. Could be the ${cast}`,
        about: [
          `the path is a loop of ${n} spots, numbered clockwise`,
          !done && 'numbers on tracks say how many turns ago the animal passed',
          !done && 'the animal keeps the same direction and pace',
          !done && `catching it now scores ${LOOKS - used}`,
        ],
      },
      parts: [
        {
          a11y: 'Garden path',
          scene: { width: SIDE + 122, height: N * S, accent: 'lilac', shapes, spots },
        },
      ],
      moves,
    };
  },
});
