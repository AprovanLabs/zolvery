import { defineMini, type MiniCell, type MiniMove, miniGrid } from 'zolvery';
import { COLS, cleared, front, ROWS, snatch, tally } from './stall';

interface Seen {
  stall: number[];
  best: number[] | null;
  picks: number[];
  done: boolean;
}

export default defineMini<Seen>({
  accent: 'sand',
  things: {
    mango: { label: 'mango', aliases: ['fruit'] },
    mine: { label: 'your mango', about: ['you took it'] },
    theirs: {
      label: "monkey's mango",
      about: ['the monkey snatched it'],
      aliases: ['stolen mango'],
    },
    take: { icon: 'score', aliases: ['pick', 'grab'] },
    keep: {
      icon: 'score',
      about: ['ends the game with this haul'],
      aliases: ['bank', 'finish', 'done'],
    },
    reset: { icon: 'undo', about: ['puts every mango back'], aliases: ['reset', 'clear'] },
  },
  view(s, { result, room }) {
    const t = tally(s.stall, s.picks);
    const n = s.picks.length;
    const over = cleared(t);
    const reach = result ? [] : front(t.left).filter((i) => i >= 0);

    const cell = (i: number): MiniCell => {
      const text = String(s.stall[i]);
      const mine = t.mine.indexOf(i);
      const theirs = t.theirs.indexOf(i);
      const k = Math.max(mine, theirs);
      if (theirs >= 0)
        return {
          piece: {
            art: 'monkey',
            label: text,
            a11y: { thing: 'theirs', value: s.stall[i], about: [`on pick ${k + 1}`] },
          },
          tint: 'bad',
        };
      if (mine >= 0)
        return {
          text,
          faint: !over,
          tint: 'good',
          a11y: { thing: 'mine', value: s.stall[i], about: [`on pick ${k + 1}`] },
        };
      const can = reach.includes(i);
      return {
        text,
        tint: can ? 'hold' : undefined,
        a11y: { thing: 'mango', about: [can ? 'in reach at the front' : 'behind another mango'] },
      };
    };

    const moves: MiniMove[] = reach.map((i) => {
      const j = snatch(t.left, i);
      const v = t.left[i];
      return {
        to: i,
        move: ['take', i],
        a11y: {
          label: `Take mango ${v}`,
          thing: 'take',
          value: v,
          about: [
            j >= 0 ? `the monkey snatches ${t.left[j]}` : 'the monkey gets nothing',
            `makes it ${t.score + v} to ${t.lost + (j >= 0 ? t.left[j] : 0)}`,
          ],
        },
      };
    });
    if (n) {
      moves.push({
        to: 'choices:undo',
        move: ['undo'],
        a11y: {
          label: 'Undo the last pick',
          about: [`puts mango ${s.stall[s.picks[n - 1]]} back`],
        },
      });
      moves.push({
        to: 'choices:reset',
        move: ['clear'],
        a11y: { label: 'Start over', thing: 'reset' },
      });
    }
    if (over)
      moves.push({
        to: 'choices:keep',
        move: ['keep'],
        a11y: { label: `Keep ${t.score} points`, thing: 'keep' },
      });

    const top = s.best ? tally(s.stall, s.best).score : null;
    const j = n ? t.theirs[n - 1] : -1;
    const news = n
      ? `You took ${s.stall[s.picks[n - 1]]}, monkey ${j >= 0 ? `took ${s.stall[j]}` : 'got nothing'}`
      : '';
    return {
      score: `${t.score}–${t.lost}`,
      prompt:
        top !== null
          ? top === t.score
            ? 'Nobody could have done better!'
            : `The best haul was ${top}`
          : over
            ? 'Stall empty. Keep this haul or undo'
            : news || 'Monkey grabs the best mango beside yours',
      a11y: {
        label: `${news ? `${news}. ` : ''}You have ${t.score}, the monkey has ${t.lost}. ${t.left.filter(Boolean).length} mangoes left`,
        about: [
          top !== null &&
            s.best &&
            `best picks in order: ${s.best.map((i) => s.stall[i]).join(', ')}`,
          !over && 'take the front mango of any column, from the bottom',
          !over && 'the monkey then takes the best mango touching the gap',
        ],
      },
      parts: [
        {
          optional: true,
          stats: [
            { label: 'You', value: t.score, tone: 'good' },
            { art: 'monkey', label: 'Monkey', value: t.lost, tone: 'bad' },
          ],
        },
        {
          a11y: 'Fruit stall, front at the bottom',
          ...miniGrid(ROWS, COLS, cell, { wide: room === 'watch' ? 1 : 1.3 }),
        },
        ...(result
          ? []
          : [
              {
                a11y: 'Controls',
                choices: {
                  look: 'chips' as const,
                  cols: over ? 3 : 2,
                  items: [
                    { id: 'undo', label: 'Undo' },
                    { id: 'reset', label: 'Restart' },
                    ...(over ? [{ id: 'keep', label: `Keep ${t.score}`, main: true }] : []),
                  ],
                },
              },
            ]),
      ],
      moves,
    };
  },
});
