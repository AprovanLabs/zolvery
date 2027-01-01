import { defineMini, type MiniCell, type MiniMove, type Move, miniGrid, type Steps } from 'zolvery';
import { Field, type Meadow, walk } from './meadow';

const NAMES = ['Fox', 'Rabbit', 'Mouse', 'Owl', 'Duck', 'Bear'];
const edit = (keep: number, ...more: number[]): Move => ['step', [[keep, more]]];
const squares = (n: number) => `${n} ${n === 1 ? 'square' : 'squares'}`;

export default defineMini<Meadow & Steps<number>>({
  accent: 'leaf',
  settings: { level: 'easy' },
  art: {
    rock: [
      { d: 'M14 78C10 60 22 40 36 30C48 20 66 24 76 38C88 52 92 68 86 78Z' },
      { d: 'M40 40C34 46 30 52 28 60', paint: 'detail', stroke: 6 },
    ],
    pond: [
      { d: 'M16 40Q27 28 39 40Q50 52 61 40Q73 28 84 40', stroke: 8 },
      { d: 'M16 64Q27 52 39 64Q50 76 61 64Q73 52 84 64', stroke: 8 },
    ],
  },
  things: {
    rock: { label: 'rock', about: ['animals walk around it'] },
    pond: { label: 'pond', about: ['animals walk around it'], aliases: ['water'] },
    grass: { label: 'grass', about: ['standing grass'] },
    worn: {
      label: 'worn path',
      about: ['easier for later animals to follow'],
      aliases: ['trail', 'flattened grass'],
    },
    send: { icon: 'move', aliases: ['walk home', 'go home'] },
    hint: { about: ['sends the right animal home next'], aliases: ['help'], icon: 'choose' },
    reset: { about: ['brings every animal back out'], aliases: ['reset'], icon: 'undo' },
    finish: { about: ['ends the game with this much grass'], aliases: ['done'], icon: 'score' },
  },
  view(s, { result }) {
    const field = new Field(s);
    const w = walk(s, s.steps, field);
    const n = s.steps.length;
    const all = s.starts.length;
    const home = n === all;
    const latest = n && !result ? w.ways[n - 1] : [];

    const cell = (i: number): MiniCell => {
      const a = s.starts.includes(i) ? s.starts.indexOf(i) : s.homes.indexOf(i);
      if (a >= 0) {
        const name = NAMES[a].toLowerCase();
        const turn = s.steps.indexOf(a);
        const label = NAMES[a][0];
        if (s.homes[a] === i)
          return turn >= 0
            ? {
                tint: 'quiet',
                won: !!result && w.left >= s.best,
                piece: {
                  label,
                  shape: 'square',
                  tone: 'dark',
                  a11y: { label: `${name} at home`, about: [`went home ${turn + 1} of ${all}`] },
                },
              }
            : {
                tint: 'quiet',
                piece: {
                  label,
                  shape: 'square',
                  a11y: { label: `${name}'s home`, about: ['empty, waiting'] },
                },
              };
        if (turn >= 0)
          return { tint: 'quiet', a11y: { thing: 'worn', about: [`where the ${name} set off`] } };
        return {
          tint: 'quiet',
          piece: { label, tone: 'hold', a11y: { label: name, about: ['waiting to go home'] } },
        };
      }
      if (s.land[i] === '#')
        return { piece: { art: 'rock', tone: 'dark', a11y: { label: 'rock' } } };
      if (s.land[i] === '~') return { piece: { art: 'pond', seat: 0, a11y: { label: 'pond' } } };
      if (w.worn.cells[i])
        return {
          tint: 'quiet',
          a11y: {
            thing: 'worn',
            about: [
              latest.includes(i) && `the ${NAMES[s.steps[n - 1]].toLowerCase()} just walked here`,
            ],
          },
        };
      return { tint: 'accent', a11y: { thing: 'grass' } };
    };

    const moves: MiniMove[] = [];
    s.starts.forEach((from, a) => {
      if (s.steps.includes(a)) return;
      const way = field.way(w.worn, a) ?? [];
      const cost = way.filter((i) => !w.worn.cells[i]).length;
      const name = NAMES[a].toLowerCase();
      const a11y = {
        label: `Send the ${name} home`,
        thing: 'send',
        value: cost,
        about: [
          cost ? `flattens ${squares(cost)} of grass` : 'flattens no grass',
          `leaves ${w.left - cost}`,
          `walks ${squares(way.length - 1)}`,
        ],
      };
      const ask = `${cost ? `Flattens ${squares(cost)}` : 'Flattens no grass'}. Tap to send`;
      moves.push({ from, to: s.homes[a], move: edit(n, a), ask, a11y });
      moves.push({ from: s.homes[a], to: from, move: edit(n, a), ask, a11y });
    });
    if (n) {
      moves.push({
        to: 'choices:undo',
        move: edit(n - 1),
        a11y: `Undo sending the ${NAMES[s.steps[n - 1]].toLowerCase()}`,
      });
      moves.push({
        to: 'choices:reset',
        move: edit(0),
        a11y: { label: 'Start over', thing: 'reset' },
      });
    }
    if (home)
      moves.push({
        to: 'choices:finish',
        move: ['finish'],
        a11y: { label: `Finish with ${w.left} grass`, thing: 'finish' },
      });
    else
      moves.push({
        to: 'choices:hint',
        move: ['hint'],
        a11y: { label: 'Get a hint', thing: 'hint' },
      });

    const short = s.best - w.left;
    return {
      score: `${w.left}/${s.best}`,
      prompt: result
        ? short > 0
          ? `${short} short of the best`
          : 'The most grass possible'
        : home
          ? `${short} short of the best. Finish or undo`
          : n
            ? `${w.left} grass left. Who goes next?`
            : 'Tap an animal, then its matching home',
      a11y: {
        label: `${squares(w.left)} of grass left, best possible ${s.best}. ${n} of ${all} animals home${n ? `: ${s.steps.map((a) => NAMES[a].toLowerCase()).join(', ')}` : ''}`,
        about: [
          !result && 'each animal takes the easiest way home',
          !result && 'worn paths are easier than tall grass',
          !result && 'animals walk around those still waiting',
          result &&
            s.answer &&
            short > 0 &&
            `best order: ${s.answer.map((a) => NAMES[a].toLowerCase()).join(', ')}`,
        ],
      },
      parts: [
        { a11y: 'Meadow', ...miniGrid(s.rows, s.cols, cell) },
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
                    home
                      ? { id: 'finish', label: 'Finish', main: true }
                      : { id: 'hint', label: 'Hint' },
                  ],
                },
              },
            ]),
      ],
      moves,
    };
  },
});
