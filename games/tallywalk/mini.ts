import {
  defineMini,
  type MiniCell,
  type MiniMove,
  type Move,
  miniGrid,
  ORTHO,
  type Steps,
} from 'zolvery';
import { broken, clueAt, count, length, pathOf, picked, shapeOf, type Woods } from './trail';

const edit = (keep: number, more: number[] = []): Move => ['step', [[keep, more]]];
const many = (n: number) => `${n} ${n === 1 ? 'mushroom' : 'mushrooms'}`;
const WAYS = ['up', 'right', 'down', 'left'] as const;

export default defineMini<Woods & Steps<number>>({
  accent: 'leaf',
  art: {
    mushroom: [
      { rect: [38, 50, 24, 36, 8] },
      { d: 'M12 56C12 28 30 14 50 14C70 14 88 28 88 56Z' },
      { circle: [38, 36, 7], paint: 'detail' },
      { circle: [62, 40, 6], paint: 'detail' },
    ],
    picked: [{ rect: [43, 52, 14, 22, 5] }, { d: 'M26 56C26 38 37 28 50 28C63 28 74 38 74 56Z' }],
    tree: [{ rect: [43, 62, 14, 26, 3] }, { d: 'M50 10L80 66H20Z' }, { d: 'M50 10L72 46H28Z' }],
    house: [
      { d: 'M22 48V86H78V48L50 22Z' },
      { d: 'M12 50L50 14L88 50', stroke: 8 },
      { rect: [42, 60, 16, 26, 3], paint: 'detail' },
    ],
  },
  things: {
    mushroom: { label: 'mushroom', about: ['adds one to your count'], aliases: ['toadstool'] },
    picked: { label: 'picked mushroom', aliases: ['mushroom'] },
    tree: { label: 'tree', about: ['blocks the way'] },
    house: { label: 'house', about: ['the path ends here'], aliases: ['home', 'finish', 'goal'] },
    flag: { label: 'start flag', aliases: ['flag', 'start'] },
    path: { label: 'path', aliases: ['trail'] },
    clue: {
      label: 'number',
      about: ['mushrooms you must hold here'],
      aliases: ['number', 'tally'],
    },
    hint: { about: ['walks a few squares for you'], aliases: ['help'], icon: 'choose' },
    reset: { about: ['clears the whole path'], aliases: ['reset', 'clear'], icon: 'undo' },
  },
  view(s, { result }) {
    const { map, steps } = s;
    const g = shapeOf(map);
    const path = pathOf(s);
    const n = steps.length;
    const head = path[n];
    const basket = picked(map, steps);
    const all = count(map, '*');
    const bad = broken(s);
    const order = new Map(path.map((c, k) => [c, k]));
    const left = length(map) - path.length;
    const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;

    const cell = (i: number): MiniCell | null => {
      const what = map[i];
      const clue = clueAt(map, i);
      const k = order.get(i);
      const on = k !== undefined;
      const here = !result && i === head;
      const next = on ? path[k + 1] : undefined;
      const way =
        next === undefined ? undefined : WAYS[ORTHO.findIndex((d) => g.step(i, d) === next)];
      const wrong = !result && bad.includes(i);
      const about = [
        here ? 'end of your path' : on && k > 0 && `step ${k} of your path`,
        way && `path goes ${way}`,
        wrong && 'wrong mushroom count',
      ];
      const base: MiniCell = { tint: here ? 'hold' : on ? 'accent' : undefined, alert: wrong };
      if (what === 'S') return { ...base, piece: { mark: 'flag', a11y: { thing: 'flag', about } } };
      if (what === 'H') return { ...base, won: !!result, piece: { art: 'house', a11y: { about } } };
      if (what === '*')
        return {
          ...base,
          piece: way
            ? { mark: way, a11y: { thing: 'picked', about } }
            : { art: 'mushroom', tone: 'hold', a11y: { about } },
        };
      if (what === '#')
        return { tint: 'quiet', piece: { art: 'tree', tone: 'dark', a11y: { label: 'tree' } } };
      if (clue >= 0) return { ...base, text: String(clue), a11y: { thing: 'clue', about } };
      if (!on) return null;
      return {
        ...base,
        piece: way
          ? { mark: way, a11y: { thing: 'path', about } }
          : { tone: 'dark', a11y: { label: 'you', about } },
      };
    };

    const moves: MiniMove[] = [];
    ORTHO.forEach((d, w) => {
      const run: number[] = [];
      let held = basket;
      for (const c of g.ray(head, d)) {
        if (map[c] === '#' || order.has(c)) break;
        run.push(c);
        if (map[c] === '*') held++;
        const clue = clueAt(map, c);
        const onto =
          map[c] === '*'
            ? ' onto a mushroom'
            : map[c] === 'H'
              ? ' to the house'
              : clue >= 0
                ? ` onto ${clue}`
                : '';
        moves.push({
          to: c,
          move: edit(n, run.slice()),
          unmarked: run.length > 1,
          a11y: {
            label:
              run.length === 1
                ? `Go ${WAYS[w]}${onto}`
                : `Go ${WAYS[w]} ${run.length} squares${onto}`,
            icon: WAYS[w],
            value: held,
            about: [
              held > basket && (clue < 0 || clue === held) && `you will hold ${many(held)}`,
              clue >= 0 &&
                (clue === held
                  ? `matches the ${clue}`
                  : `needs ${many(clue)}, you will hold ${held}`),
              map[c] === 'H' && run.length < left && `leaves ${left - run.length} squares unwalked`,
            ],
          },
        });
      }
    });
    const ahead = moves.length;
    path.slice(0, -1).forEach((c, k) => {
      moves.push({
        to: c,
        move: edit(k),
        unmarked: true,
        a11y: {
          label: `Go back to ${where(c)}`,
          icon: 'undo',
          about: [`takes back ${n - k} ${n - k === 1 ? 'step' : 'steps'}`],
        },
      });
    });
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

    let prompt = n ? 'Numbers count mushrooms picked' : 'Walk every square to the house';
    if (bad.length) {
      const c = clueAt(map, bad[0]);
      const k = order.get(bad[0]);
      prompt =
        k === undefined
          ? `You have ${basket}, but a ${c} is still ahead`
          : `That ${c} needs ${c}. You had ${picked(map, steps.slice(0, k))}`;
    } else if (map[head] === 'H') prompt = 'Home too early. Walk every square';
    else if (!ahead) prompt = 'No way on. Go back a little';

    return {
      score: `${basket}/${all}`,
      prompt: result ? 'Home through every square' : prompt,
      a11y: {
        label: result
          ? `You picked ${many(basket)} on the way home`
          : `You hold ${basket} of ${many(all)}. ${left} ${left === 1 ? 'square' : 'squares'} left to walk. You are at ${where(head)}`,
        about: [
          'walk every open square once, from the flag to the house',
          'each number is how many mushrooms you must hold there',
        ],
      },
      parts: [
        {
          a11y: 'Woods',
          ...miniGrid(g.rows, g.cols, cell, { marks: true }),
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
